"""FastAPI REST & SSE endpoints for EF Lab · A-Share Event Study Terminal V3.0."""

from __future__ import annotations

import asyncio
import io
import json
import queue
import tempfile
import threading
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import quote

import numpy as np
import pandas as pd
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, Response, StreamingResponse

from ashare_event import __version__
from ashare_event.audit import audit_grid
from ashare_event.bundle import build_zip
from ashare_event.config import window_suffix
from ashare_event.inference import mean_residual_correlation, summarize_window
from ashare_event.market import MarketDataError, read_factor_frame
from ashare_event.pipeline import _load_inputs, run_study
from ashare_event.placebo import run_placebos
from ashare_event.reference import apply_builtin
from ashare_event.returns import estimate_events, winsorize_events
from ashare_event.schema import SchemaError, load_events, rename_to_standard
from ashare_event.simulate import simulate_factors_frame, simulate_industry_frame
from ashare_event.text_import import events_from_filing_text, read_filing_table
from ashare_event.web.excel_export import build_excel_bytes
from ashare_event.web.presets import (
    SHOWCASE_SLUG,
    build_config_from_request,
    compute_extended_robustness,
    ensure_default_showcase,
    get_presets_summary,
    preset_events_records,
    resolve_events_for_request,
)
from ashare_event.web.schemas import AuditRequest, PlaceboRequest, RobustnessRequest, StudyRunRequest
from ashare_event.web.serializer import (
    build_insights,
    sanitize_json,
    serialize_placebos,
    serialize_study_result,
)
from ashare_event.web.store import (
    get_job,
    get_report,
    list_recent_reports,
    new_slug,
    save_job,
    save_report,
    save_robustness,
    update_report_payload,
)

router = APIRouter(prefix="/api")

_STEP_LABELS = {
    "inputs": ("准备事件与行情数据", 15),
    "download": ("拉取/校验 A 股行情缓存", 35),
    "estimate": ("拟合市场/因子模型与异常收益", 60),
    "tests": ("执行 BMP / KP / 组合检验与聚类回归", 75),
    "placebo": ("执行时间与截面安慰剂蒙特卡洛", 90),
    "export": ("打包交付物与图表数据", 96),
}

_JOB_QUEUES: dict[str, queue.Queue[dict[str, Any]]] = {}


def _execute_study_sync(req: StudyRunRequest, *, emit=None) -> tuple[str, dict[str, Any]]:
    cfg = build_config_from_request(req)
    events_frame, title = resolve_events_for_request(req)
    factors_frame = pd.DataFrame(req.factors) if req.factors else None
    slug = new_slug("ef")

    def on_step(step_key: str) -> None:
        if emit is not None:
            label, pct = _STEP_LABELS.get(step_key, (step_key, 50))
            emit({"type": "progress", "step": step_key, "label": label, "pct": pct})

    def on_download(done: int, total: int, label: str, from_cache: bool = False) -> None:
        if emit is not None and total > 0:
            pct = 15 + int(25 * min(done, total) / total)
            tag = "缓存" if from_cache else "下载"
            emit(
                {
                    "type": "progress",
                    "step": "download",
                    "label": f"拉取行情 {done}/{total} · {label}（{tag}）",
                    "pct": pct,
                }
            )

    with tempfile.TemporaryDirectory() as tmp:
        result = run_study(
            cfg,
            industries=req.industries,
            event_types=req.event_types,
            regression_window=cfg.regression_window,
            run_placebo=bool(req.run_placebo and req.placebo_draws > 0),
            export=True,
            events_frame=events_frame,
            factors_frame=factors_frame,
            output_dir=Path(tmp),
            on_step=on_step,
            on_download=on_download,
        )
        payload = serialize_study_result(
            result,
            slug=slug,
            source=req.source,
            title=title,
        )
        zip_bytes = build_zip(result)
        save_report(
            slug=slug,
            title=payload["meta"]["title"],
            source=req.source,
            payload=payload,
            request_data=req.model_dump(),
            zip_bytes=zip_bytes,
        )
    return slug, payload


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": f"V{__version__}"}


@router.get("/presets")
def get_presets() -> dict[str, Any]:
    default_slug = ensure_default_showcase()
    return {
        "default_slug": default_slug,
        "presets": get_presets_summary(),
    }


@router.get("/presets/{preset_id}/events")
def get_preset_events(preset_id: str) -> dict[str, Any]:
    try:
        rows = preset_events_records(preset_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"未找到预设：{preset_id}") from exc
    return {"preset_id": preset_id, "events": rows, "count": len(rows)}


@router.post("/events/audit")
def audit_events(req: AuditRequest) -> dict[str, Any]:
    if not req.events:
        return {
            "total": 0,
            "errors": 0,
            "warnings": 0,
            "notes": 0,
            "can_run": False,
            "issues": [],
            "summary": "请至少录入一条事件记录。",
        }
    frame = pd.DataFrame(req.events)
    if "code" not in frame.columns or "event_date" not in frame.columns:
        try:
            frame = rename_to_standard(frame)
        except SchemaError as exc:
            return {
                "total": len(frame),
                "errors": 1,
                "warnings": 0,
                "notes": 0,
                "can_run": False,
                "issues": [{"row": 0, "code": "", "level": "错误", "message": str(exc)}],
                "summary": str(exc),
            }
    issues_df = audit_grid(frame)
    issues = [
        {
            "row": int(r["行号"]),
            "code": str(r["代码"]),
            "level": str(r["级别"]),
            "message": str(r["问题"]),
        }
        for r in issues_df.to_dict(orient="records")
    ]
    n_err = sum(1 for x in issues if x["level"] == "错误")
    n_warn = sum(1 for x in issues if x["level"] == "警告")
    n_note = sum(1 for x in issues if x["level"] == "提示")
    valid_rows = int(
        frame["code"].astype(str).str.strip().ne("").sum()
        if "code" in frame.columns
        else len(frame)
    )
    can_run = valid_rows > 0 and n_err == 0
    summary = (
        f"共检测 {len(frame)} 条：{n_err} 处错误，{n_warn} 处警告，{n_note} 处交易日顺延提示。"
        if issues
        else f"共检测 {len(frame)} 条记录，全部通过结构预检，可直接运行。"
    )
    return {
        "total": len(frame),
        "errors": n_err,
        "warnings": n_warn,
        "notes": n_note,
        "can_run": can_run,
        "issues": issues,
        "summary": summary,
    }


@router.post("/events/upload")
async def upload_events(file: UploadFile = File(...)) -> dict[str, Any]:
    raw_bytes = await file.read()
    filename = file.filename or "events.csv"
    suffix = Path(filename).suffix.lower()
    try:
        if suffix in {".parquet", ".dta"}:
            df = read_filing_table(io.BytesIO(raw_bytes), name=filename)
        elif suffix in {".xlsx", ".xls"}:
            df = pd.read_excel(io.BytesIO(raw_bytes), dtype=str)
        else:
            # Try UTF-8 with BOM, fallback to GBK for A-share CSV exports
            try:
                text = raw_bytes.decode("utf-8-sig")
            except UnicodeDecodeError:
                text = raw_bytes.decode("gbk", errors="replace")
            df = pd.read_csv(io.StringIO(text), dtype=str)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"文件解析失败：{exc}") from exc

    if df is None or df.empty:
        raise HTTPException(status_code=400, detail="上传的文件为空。")

    lower_cols = {str(c).strip().lower() for c in df.columns}
    is_filing_panel = bool(
        {"stkcd", "announce_date", "available_date", "mda_digital_per_k", "digital_per_k"} & lower_cols
    )
    import_note = ""
    if is_filing_panel:
        try:
            events_df = events_from_filing_text(df)
            import_note = str(events_df.attrs.get("import_note", ""))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    else:
        try:
            renamed = rename_to_standard(df)
            events_df = load_events(renamed)
        except SchemaError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    keep_cols = [c for c in events_df.columns if c not in {"event_id", "firm_id"}]
    rows = sanitize_json(events_df[keep_cols])
    audit_res = audit_events(AuditRequest(events=rows))
    return {
        "filename": filename,
        "detected_kind": "filing_text_panel" if is_filing_panel else "standard_events",
        "import_note": import_note,
        "events": rows,
        "audit": audit_res,
    }


@router.post("/factors/upload")
async def upload_factors(file: UploadFile = File(...)) -> dict[str, Any]:
    raw_bytes = await file.read()
    filename = file.filename or "factors.csv"
    suffix = Path(filename).suffix.lower()
    try:
        if suffix in {".parquet", ".dta"}:
            df = read_filing_table(io.BytesIO(raw_bytes), name=filename)
        elif suffix in {".xlsx", ".xls"}:
            df = pd.read_excel(io.BytesIO(raw_bytes))
        else:
            try:
                text = raw_bytes.decode("utf-8-sig")
            except UnicodeDecodeError:
                text = raw_bytes.decode("gbk", errors="replace")
            df = pd.read_csv(io.StringIO(text))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"因子文件解析失败：{exc}") from exc

    if df is None or df.empty:
        raise HTTPException(status_code=400, detail="上传的因子文件为空。")

    try:
        clean = read_factor_frame(df)
    except (MarketDataError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    cols = [c for c in clean.columns if c != "date"]
    supported = ["ff3"]
    if {"rmw", "cma"}.issubset(clean.columns):
        supported.append("ff5")
    if "umd" in clean.columns:
        supported.append("carhart")

    start_date = pd.Timestamp(clean["date"].min()).strftime("%Y-%m-%d")
    end_date = pd.Timestamp(clean["date"].max()).strftime("%Y-%m-%d")
    out = clean.copy()
    out["date"] = pd.to_datetime(out["date"]).dt.strftime("%Y-%m-%d")
    return {
        "filename": filename,
        "rows": len(out),
        "start": start_date,
        "end": end_date,
        "columns": cols,
        "supported_models": supported,
        "factors": sanitize_json(out),
    }


@router.post("/studies/run")
def run_study_endpoint(
    req: StudyRunRequest,
    background: bool = Query(default=False),
) -> dict[str, Any]:
    if not background:
        try:
            slug, payload = _execute_study_sync(req)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {
            "status": "complete",
            "slug": slug,
            "payload": payload,
        }

    job_id = uuid.uuid4().hex[:12]
    q: queue.Queue[dict[str, Any]] = queue.Queue()
    _JOB_QUEUES[job_id] = q
    save_job(job_id, "running", {"step": "queued", "label": "任务已进入执行队列", "pct": 5})

    def _emit(event: dict[str, Any]) -> None:
        q.put(event)
        if event.get("type") == "progress":
            save_job(job_id, "running", event)

    def _worker() -> None:
        try:
            slug, payload = _execute_study_sync(req, emit=_emit)
            save_job(job_id, "complete", {"step": "complete", "label": "计算完成", "pct": 100}, slug=slug)
            q.put({"type": "complete", "slug": slug, "payload": payload})
        except Exception as exc:
            err_msg = str(exc)
            save_job(job_id, "error", {"step": "error", "label": err_msg, "pct": 100}, error=err_msg)
            q.put({"type": "error", "message": err_msg})

    thread = threading.Thread(target=_worker, daemon=True)
    thread.start()
    return {"status": "running", "job_id": job_id}


@router.get("/studies/jobs/{job_id}")
def get_job_status(job_id: str) -> dict[str, Any]:
    job = get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="未找到该计算任务。")
    if job["status"] == "complete" and job.get("slug"):
        rep = get_report(job["slug"])
        if rep:
            job["payload"] = rep["payload"]
    return job


@router.get("/studies/jobs/{job_id}/stream")
async def stream_job(job_id: str) -> StreamingResponse:
    q = _JOB_QUEUES.get(job_id)

    async def event_gen():
        if q is None:
            job = get_job(job_id)
            if job is None:
                yield f"data: {json.dumps({'type': 'error', 'message': '任务不存在'}, ensure_ascii=False)}\n\n"
                return
            if job["status"] == "complete" and job.get("slug"):
                rep = get_report(job["slug"])
                done_evt: dict[str, Any] = {"type": "complete", "slug": job["slug"]}
                if rep and rep.get("payload"):
                    done_evt["payload"] = rep["payload"]
                yield f"data: {json.dumps(done_evt, ensure_ascii=False)}\n\n"
                return
            if job["status"] == "error":
                yield f"data: {json.dumps({'type': 'error', 'message': job.get('error') or '计算失败'}, ensure_ascii=False)}\n\n"
                return

        while True:
            try:
                item = q.get_nowait() if q is not None else None
            except queue.Empty:
                item = None

            if item is not None:
                yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"
                if item.get("type") in {"complete", "error"}:
                    _JOB_QUEUES.pop(job_id, None)
                    break
            else:
                yield ": keepalive\n\n"
                await asyncio.sleep(0.25)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/studies/{slug}/robustness")
def run_study_robustness(slug: str, req: RobustnessRequest | None = None) -> dict[str, Any]:
    rep = get_report(slug)
    if rep is None:
        raise HTTPException(status_code=404, detail="未找到该研究快照。")
    if rep.get("robustness") and req is None:
        return rep["robustness"]

    raw_req = rep.get("request")
    if not raw_req:
        raise HTTPException(status_code=400, detail="该历史报告缺少可重跑参数。")
    study_req = StudyRunRequest(**raw_req)
    try:
        cfg = build_config_from_request(study_req)
        events_frame, _ = resolve_events_for_request(study_req)
        factors_frame = pd.DataFrame(study_req.factors) if study_req.factors else None
        rob = compute_extended_robustness(
            cfg,
            events_frame=events_frame,
            factors_frame=factors_frame,
            industries=study_req.industries,
            event_types=study_req.event_types,
            include_ch3=req.include_ch3 if req else True,
            include_industry=req.include_industry if req else True,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    save_robustness(slug, rob)
    return rob


@router.post("/studies/{slug}/placebo")
def run_study_placebo(slug: str, req: PlaceboRequest | None = None) -> dict[str, Any]:
    rep = get_report(slug)
    if rep is None:
        raise HTTPException(status_code=404, detail="未找到该研究快照。")
    raw_req = rep.get("request")
    if not raw_req:
        raise HTTPException(status_code=400, detail="该历史报告缺少可重跑参数。")

    study_req = StudyRunRequest(**raw_req)
    if req is not None:
        study_req.placebo_draws = req.draws
    elif study_req.placebo_draws <= 0:
        study_req.placebo_draws = 100
    study_req.run_placebo = True

    try:
        cfg = build_config_from_request(study_req)
        events_frame, _ = resolve_events_for_request(study_req)
        factors_frame = pd.DataFrame(study_req.factors) if study_req.factors else None
        rng = np.random.default_rng(cfg.seed)
        filtered, prices, market, simulated, _loaded, _screened = _load_inputs(
            cfg,
            rng,
            study_req.industries,
            study_req.event_types,
            events_frame=events_frame,
        )
        industry_frame = None
        if simulated:
            if cfg.model == "industry":
                industry_frame = simulate_industry_frame(filtered, market, cfg.seed)
            if factors_frame is None and cfg.model in {"ff3", "ff5", "carhart"}:
                factors_frame = simulate_factors_frame(market, cfg.seed)
        filtered, industry_frame, factors_frame, _notes = apply_builtin(
            cfg, filtered, industry_frame, factors_frame
        )
        compute_windows = list(cfg.event_windows)
        if cfg.anticipation_window is not None and tuple(cfg.anticipation_window) not in compute_windows:
            compute_windows.append(tuple(cfg.anticipation_window))
        est = estimate_events(
            filtered,
            prices,
            market,
            estimation_window=cfg.estimation_window,
            event_windows=compute_windows,
            path_window=cfg.path_window,
            regression_window=cfg.regression_window,
            model=cfg.model,
            min_estimation_obs=cfg.min_estimation_obs,
            require_complete_window=cfg.require_complete_window,
            industry_frame=industry_frame,
            factors_frame=factors_frame,
            market_lags=int(cfg.market_lags or 0),
            drop_event_day_limit=bool(cfg.drop_event_day_limit),
        )
        suffix = window_suffix(*cfg.regression_window)
        actual = float(est.events[f"car_{suffix}"].mean())
        events_for_placebo = (
            winsorize_events(est.events, float(cfg.winsorize))
            if float(cfg.winsorize or 0) > 0
            else est.events
        )
        anticipation = None
        if cfg.anticipation_window is not None and not est.events.empty:
            r_bar = mean_residual_correlation(
                est.panel, events_for_placebo["event_id"], cfg.rbar_min_periods
            )
            anticipation = summarize_window(
                events_for_placebo,
                est.panel,
                tuple(cfg.anticipation_window),
                window_suffix(*cfg.anticipation_window),
                estimation_window=cfg.estimation_window,
                model=cfg.model,
                r_bar=r_bar,
                min_share=cfg.portfolio_min_share,
            )
        placebos_raw = run_placebos(
            events_for_placebo,
            prices,
            market,
            cfg,
            actual,
            rng,
            industry_frame=industry_frame,
            factors_frame=factors_frame,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    scale = float(cfg.return_scale or 100.0)
    placebos = serialize_placebos(placebos_raw, scale)

    payload = rep["payload"]
    payload["placebos"] = placebos
    p_vals = [p["p_value"] for p in placebos.values() if p.get("p_value") is not None]
    payload["kpis"]["placebo_p_min"] = min(p_vals) if p_vals else None
    payload["insights"] = build_insights(
        meta=payload["meta"],
        kpis=payload["kpis"],
        window_tests=payload["window_tests"],
        group_bars=payload["group_bars"],
        event_panel=payload["event_panel"],
        placebos=placebos,
        anticipation=anticipation,
        scale=scale,
    )
    payload = sanitize_json(payload)
    update_report_payload(slug, payload)
    return {
        "placebos": placebos,
        "kpis": payload["kpis"],
        "insights": payload["insights"],
    }


@router.get("/reports")
def list_reports() -> dict[str, Any]:
    ensure_default_showcase()
    return {"reports": list_recent_reports(20)}


@router.get("/reports/{slug}")
def get_saved_report(slug: str) -> dict[str, Any]:
    if slug == SHOWCASE_SLUG:
        ensure_default_showcase()
    rep = get_report(slug)
    if rep is None:
        raise HTTPException(status_code=404, detail="未找到该分享报告，可能已过期或编号有误。")
    return {
        "slug": rep["slug"],
        "title": rep["title"],
        "source": rep["source"],
        "created_at": rep["created_at"],
        "payload": rep["payload"],
        "robustness": rep.get("robustness"),
        "request": rep.get("request"),
    }


@router.get("/reports/{slug}/download/{kind}")
def download_report_artifact(slug: str, kind: str) -> Response:
    if slug == SHOWCASE_SLUG:
        ensure_default_showcase()
    rep = get_report(slug)
    if rep is None:
        raise HTTPException(status_code=404, detail="未找到该报告。")

    payload = rep["payload"]
    safe_name = f"eflab_{slug}"

    if kind == "zip":
        zpath = Path(rep["zip_path"]) if rep.get("zip_path") else None
        if zpath is not None and zpath.exists():
            data = zpath.read_bytes()
        else:
            raw_req = rep.get("request")
            if not raw_req:
                raise HTTPException(status_code=404, detail="找不到 ZIP 打包文件。")
            study_req = StudyRunRequest(**raw_req)
            cfg = build_config_from_request(study_req)
            events_frame, _ = resolve_events_for_request(study_req)
            factors_frame = pd.DataFrame(study_req.factors) if study_req.factors else None
            with tempfile.TemporaryDirectory() as tmp:
                res = run_study(
                    cfg,
                    industries=study_req.industries,
                    event_types=study_req.event_types,
                    regression_window=cfg.regression_window,
                    run_placebo=bool(study_req.run_placebo and study_req.placebo_draws > 0),
                    export=True,
                    events_frame=events_frame,
                    factors_frame=factors_frame,
                    output_dir=Path(tmp),
                )
                data = build_zip(res)
        return Response(
            content=data,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}_academic_bundle.zip"'},
        )

    if kind == "xlsx":
        data = build_excel_bytes(payload, rep.get("robustness"))
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}_report.xlsx"'},
        )

    if kind == "csv":
        rows = []
        for item in payload.get("event_panel", []):
            flat = {k: v for k, v in item.items() if k not in {"daily_ar", "cars_by_window", "covariates"}}
            for wk, wv in (item.get("cars_by_window") or {}).items():
                flat[f"car_{wk}"] = wv
            for ck, cv in (item.get("covariates") or {}).items():
                flat[ck] = cv
            rows.append(flat)
        csv_bytes = pd.DataFrame(rows).to_csv(index=False).encode("utf-8-sig")
        return Response(
            content=csv_bytes,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}_event_car.csv"'},
        )

    if kind == "manifest":
        manifest = payload.get("audit", {}).get("manifest") or {}
        return JSONResponse(
            content=manifest,
            headers={"Content-Disposition": f'attachment; filename="{safe_name}_manifest.json"'},
        )

    if kind == "latex":
        tables = payload.get("latex_tables") or {}
        combined = "\n\n".join(f"% === {name} ===\n{body}" for name, body in tables.items())
        return Response(
            content=combined.encode("utf-8"),
            media_type="application/x-tex; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}_tables.tex"'},
        )

    if kind == "factor_template":
        csv_text = (
            "date,mkt,smb,hml,rmw,cma,umd,rf\n"
            "2023-07-12,0.0042,-0.0015,0.0021,0.0008,0.0004,-0.0011,0.00007\n"
            "2023-07-13,0.0118,0.0034,-0.0019,0.0012,-0.0006,0.0025,0.00007\n"
        )
        return Response(
            content=csv_text.encode("utf-8-sig"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote('ashare_factors_template.csv')}"},
        )

    if kind == "template":
        csv_text = (
            "code,event_date,event_type,industry,firm_name,after_close,signal_cost,size_log,legitimacy_gap\n"
            "002230,2023-07-13,ai_policy,软件,科大讯飞,0,0.72,16.4,0.25\n"
            "688111,2023-07-13,ai_policy,软件,金山办公,0,0.85,15.9,0.18\n"
        )
        return Response(
            content=csv_text.encode("utf-8-sig"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote('ashare_events_template.csv')}"},
        )

    raise HTTPException(status_code=404, detail=f"不支持的导出类型：{kind}")
