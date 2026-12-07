"""Curated flagship presets and instant showcase bootstrapper for EF Lab V3.0."""

from __future__ import annotations

import tempfile
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ashare_event.bundle import build_zip
from ashare_event.config import StudyConfig, clone_config, load_config, validate_windows, window_suffix
from ashare_event.inference import mean_residual_correlation, summarize_window
from ashare_event.market import resolve_raw_dir
from ashare_event.pipeline import _load_inputs, run_study
from ashare_event.reference import (
    apply_builtin,
    load_case_events,
    load_case_summary,
    load_ch3_factors,
    load_sw_industry_frame,
    locate_ch3,
)
from ashare_event.returns import estimate_events, winsorize_events
from ashare_event.simulate import simulate, simulate_factors_frame, simulate_industry_frame
from ashare_event.tables import stars
from ashare_event.text_import import events_from_filing_text, read_filing_table
from ashare_event.web.schemas import StudyRunRequest
from ashare_event.web.serializer import MODEL_NAMES_ZH, sanitize_json, serialize_study_result
from ashare_event.web.store import get_report, save_report

SHOWCASE_SLUG = "showcase-demo-v3"


def repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


PRESET_DEFINITIONS: list[dict[str, Any]] = [
    {
        "id": "demo_showcase",
        "title": "A 股多行业事件研究旗舰示例",
        "subtitle": "48 家跨行业样本（含 AI 披露 / ESG / 地缘冲击），离线零延迟全功能演练",
        "badge": "离线旗舰样本 · N=48",
        "market_mode": "demo",
        "simulated": True,
        "recommended_model": "market",
    },
    {
        "id": "ai_policy_20230713",
        "title": "《生成式人工智能暂行办法》政策冲击",
        "subtitle": "2023-07-13 监管落地日：科大讯飞、金山办公、昆仑万维、浪潮信息（真实 AKShare 行情）",
        "badge": "真实政策对照 · 2023-07-13",
        "market_mode": "akshare",
        "simulated": False,
        "recommended_model": "market",
    },
    {
        "id": "esg_guide_20240412",
        "title": "沪深北交易所《可持续发展报告指引》冲击",
        "subtitle": "2024-04-12 强制 ESG 披露指引：茅台、平安、长江电力、隆基绿能（真实 AKShare 行情）",
        "badge": "真实 ESG 冲击 · 2024-04-12",
        "market_mode": "akshare",
        "simulated": False,
        "recommended_model": "market",
    },
    {
        "id": "filing_text_sample",
        "title": "年报 MD&A 文本词频因子联动样本",
        "subtitle": "云端内置 12 家龙头年报披露日 + 数智化/ESG/地缘词频强度（可直接运行或替换上传）",
        "badge": "年报词频 · N=12",
        "market_mode": "akshare",
        "simulated": False,
        "recommended_model": "market",
    },
]

ESG_GUIDE_ROWS = [
    {"code": "600519", "event_date": "2024-04-12", "event_type": "esg_guideline", "industry": "食品饮料", "firm_name": "贵州茅台", "after_close": False},
    {"code": "601318", "event_date": "2024-04-12", "event_type": "esg_guideline", "industry": "非银金融", "firm_name": "中国平安", "after_close": False},
    {"code": "600900", "event_date": "2024-04-12", "event_type": "esg_guideline", "industry": "公用事业", "firm_name": "长江电力", "after_close": False},
    {"code": "601012", "event_date": "2024-04-12", "event_type": "esg_guideline", "industry": "电力设备", "firm_name": "隆基绿能", "after_close": False},
]


def load_preset_events(preset_id: str) -> pd.DataFrame:
    root = repo_root()
    if preset_id == "demo_showcase":
        cfg = load_config(root / "config" / "study.yml")
        rng = np.random.default_rng(cfg.seed)
        events, _, _ = simulate(cfg, rng)
        return events
    if preset_id == "ai_policy_20230713":
        df = load_case_events()
        df["firm_name"] = df["firm_name"].astype(str).str.replace("（示例）", "", regex=False)
        return df
    if preset_id == "esg_guide_20240412":
        return pd.DataFrame(ESG_GUIDE_ROWS)
    if preset_id == "filing_text_sample":
        sample_path = root / "data" / "examples" / "filing_text_sample.csv"
        raw = read_filing_table(sample_path)
        return events_from_filing_text(raw)
    raise KeyError(f"Unknown preset: {preset_id}")


def preset_events_records(preset_id: str) -> list[dict[str, Any]]:
    df = load_preset_events(preset_id)
    keep = [c for c in df.columns if c not in {"beta_true", "shock_true"}]
    return sanitize_json(df[keep])


def build_config_from_request(req: StudyRunRequest) -> StudyConfig:
    root = repo_root()
    cfg = load_config(root / "config" / "study.yml")
    cfg.mode = req.market_mode
    cfg.model = req.model
    cfg.benchmark = req.benchmark
    cfg.adjust = req.adjust
    cfg.estimation_window = (int(req.estimation_window[0]), int(req.estimation_window[1]))
    cfg.path_window = (int(req.path_window[0]), int(req.path_window[1]))
    cfg.regression_window = (int(req.regression_window[0]), int(req.regression_window[1]))
    windows = [(int(w[0]), int(w[1])) for w in req.event_windows]
    if cfg.regression_window not in windows:
        windows.insert(0, cfg.regression_window)
    cfg.event_windows = windows
    cfg.anticipation_window = (
        (int(req.anticipation_window[0]), int(req.anticipation_window[1]))
        if req.anticipation_window is not None
        else None
    )
    cfg.placebo_draws = int(req.placebo_draws)
    cfg.winsorize = float(req.winsorize)
    cfg.market_lags = int(req.market_lags)
    cfg.drop_event_day_limit = bool(req.drop_event_day_limit)
    cfg.include_peer_count = bool(req.include_peer_count)
    cfg.two_way_cluster = bool(req.two_way_cluster)
    cfg.seed = int(req.seed)
    if req.covariates:
        cfg.covariates = list(req.covariates)
    validate_windows(cfg)
    return cfg


def resolve_events_for_request(req: StudyRunRequest) -> tuple[pd.DataFrame | None, str]:
    if req.source == "demo_showcase" and req.market_mode == "demo" and not req.events:
        return None, "A 股多行业事件研究旗舰示例"
    preset_meta = {p["id"]: p for p in PRESET_DEFINITIONS}
    default_title = preset_meta.get(req.source, {}).get("title", "自定义 A 股事件研究报告")
    title = (req.title or "").strip() or default_title
    if req.events:
        frame = pd.DataFrame(req.events)
        return frame, title
    if req.source != "custom":
        return load_preset_events(req.source), title
    raise ValueError("自定义研究请至少提供一条包含证券代码与事件日期的事件记录。")


def compute_extended_robustness(
    cfg: StudyConfig,
    *,
    events_frame: pd.DataFrame | None = None,
    factors_frame: pd.DataFrame | None = None,
    industries: list[str] | None = None,
    event_types: list[str] | None = None,
    include_ch3: bool = True,
    include_industry: bool = True,
) -> dict[str, Any]:
    """Build interactive Specification Curve specs + Multi-Model CAR Path overlays."""
    cfg = clone_config(cfg)
    rng = np.random.default_rng(cfg.seed)
    filtered, prices, market, simulated, _loaded, _screened = _load_inputs(
        cfg,
        rng,
        industries,
        event_types,
        events_frame=events_frame,
    )
    industry_frame = None
    if simulated:
        industry_frame = simulate_industry_frame(filtered, market, cfg.seed)
        if factors_frame is None:
            factors_frame = simulate_factors_frame(market, cfg.seed)
    filtered, industry_frame, factors_frame, _notes = apply_builtin(
        cfg, filtered, industry_frame, factors_frame
    )
    if not simulated and cfg.mode == "akshare":
        if include_industry and industry_frame is None:
            try:
                filtered, industry_frame = load_sw_industry_frame(filtered, resolve_raw_dir(cfg.root))
            except Exception:
                industry_frame = None
        if include_ch3 and factors_frame is None and locate_ch3() is not None:
            try:
                factors_frame = load_ch3_factors()
            except Exception:
                factors_frame = None

    scale = float(cfg.return_scale or 100.0)
    suffix = window_suffix(*cfg.regression_window)

    candidate_specs: list[dict[str, Any]] = [
        {"id": "baseline", "label": "基准设定", "model": cfg.model, "estimation": cfg.estimation_window, "winsor": float(cfg.winsorize or 0.0), "lags": int(cfg.market_lags or 0)},
        {"id": "mkt_adj", "label": "市场调整模型", "model": "market_adjusted" if cfg.model != "market_adjusted" else "market", "estimation": cfg.estimation_window, "winsor": 0.0, "lags": 0},
        {"id": "winsor_1", "label": "上下 1% 缩尾", "model": cfg.model, "estimation": cfg.estimation_window, "winsor": 0.01, "lags": int(cfg.market_lags or 0)},
        {"id": "winsor_2", "label": "上下 2.5% 缩尾", "model": cfg.model, "estimation": cfg.estimation_window, "winsor": 0.025, "lags": int(cfg.market_lags or 0)},
        {"id": "dimson", "label": "Dimson 领先滞后", "model": "market", "estimation": cfg.estimation_window, "winsor": 0.0, "lags": 1},
    ]

    shorter_left = -180 if cfg.estimation_window[0] < -180 else cfg.estimation_window[0] + 40
    shorter = (int(shorter_left), int(cfg.estimation_window[1]))
    probe = clone_config(cfg)
    probe.estimation_window = shorter
    probe.winsorize = 0.0
    if probe.anticipation_window is not None and probe.anticipation_window[0] <= shorter[1]:
        probe.anticipation_window = None
    try:
        validate_windows(probe)
        candidate_specs.append(
            {"id": "short_est", "label": f"较短估计窗 [{shorter[0]}, {shorter[1]}]", "model": cfg.model, "estimation": shorter, "winsor": 0.0, "lags": 0}
        )
    except Exception:
        pass

    if include_industry and industry_frame is not None and cfg.model != "industry":
        candidate_specs.append(
            {"id": "industry_bm", "label": "申万行业基准", "model": "industry", "estimation": cfg.estimation_window, "winsor": 0.0, "lags": 0}
        )
    if include_ch3 and (factors_frame is not None or locate_ch3() is not None) and cfg.model != "ff3":
        candidate_specs.append(
            {"id": "ch3", "label": "CH3 三因子", "model": "ff3", "estimation": cfg.estimation_window, "winsor": 0.0, "lags": 0}
        )

    # Deduplicate by (model, estimation, winsor, lags)
    seen: set[tuple] = set()
    specs_out: list[dict[str, Any]] = []
    model_paths: list[dict[str, Any]] = []
    seen_path_models: set[str] = set()

    for spec in candidate_specs:
        key = (spec["model"], tuple(spec["estimation"]), round(spec["winsor"], 4), spec["lags"])
        if key in seen:
            continue
        seen.add(key)
        try:
            est = estimate_events(
                filtered,
                prices,
                market,
                estimation_window=spec["estimation"],
                event_windows=list(cfg.event_windows),
                path_window=cfg.path_window,
                regression_window=cfg.regression_window,
                model=spec["model"],
                min_estimation_obs=cfg.min_estimation_obs,
                require_complete_window=cfg.require_complete_window,
                industry_frame=industry_frame if spec["model"] == "industry" else None,
                factors_frame=factors_frame if spec["model"] in {"ff3", "ff5", "carhart"} else None,
                market_lags=spec["lags"],
                drop_event_day_limit=bool(cfg.drop_event_day_limit),
            )
            ev = est.events
            if ev.empty:
                continue
            if spec["winsor"] > 0:
                ev = winsorize_events(ev, spec["winsor"])
            r_bar = mean_residual_correlation(est.panel, ev["event_id"], cfg.rbar_min_periods)
            summary = summarize_window(
                ev,
                est.panel,
                cfg.regression_window,
                suffix,
                estimation_window=spec["estimation"],
                model=spec["model"],
                r_bar=r_bar,
                min_share=cfg.portfolio_min_share,
            )
            car_vals = pd.to_numeric(ev[f"car_{suffix}"], errors="coerce").dropna().to_numpy(dtype=float) * scale
            mean_pp = float(summary["mean"]) * scale if np.isfinite(summary["mean"]) else None
            se_pp = float(car_vals.std(ddof=1) / np.sqrt(car_vals.size)) if car_vals.size > 1 else None
            pref = str(summary["preferred"])
            t_pref = summary.get(f"t_{pref}")
            p_pref = summary.get("p_preferred")
            specs_out.append(
                {
                    "id": spec["id"],
                    "label": spec["label"],
                    "model": spec["model"],
                    "model_label": MODEL_NAMES_ZH.get(spec["model"], spec["model"]),
                    "estimation": f"[{spec['estimation'][0]}, {spec['estimation'][1]}]",
                    "winsor": spec["winsor"],
                    "lags": spec["lags"],
                    "n": int(summary["n"]),
                    "mean_car_pp": round(mean_pp, 3) if mean_pp is not None else None,
                    "ci_low": round(mean_pp - 1.96 * se_pp, 3) if mean_pp is not None and se_pp is not None else None,
                    "ci_high": round(mean_pp + 1.96 * se_pp, 3) if mean_pp is not None and se_pp is not None else None,
                    "preferred": pref,
                    "t_preferred": round(float(t_pref), 3) if t_pref is not None and np.isfinite(t_pref) else None,
                    "p_preferred": round(float(p_pref), 4) if p_pref is not None and np.isfinite(p_pref) else None,
                    "stars": stars(float(p_pref)) if p_pref is not None and np.isfinite(p_pref) else "",
                }
            )
            if spec["model"] not in seen_path_models and spec["winsor"] == 0.0 and spec["lags"] == 0 and not est.panel.empty:
                seen_path_models.add(spec["model"])
                sub = est.panel.dropna(subset=["car_path"])
                if not sub.empty:
                    grouped = sub.groupby("rel_day")["car_path"].mean().reset_index()
                    model_paths.append(
                        {
                            "model": spec["model"],
                            "label": MODEL_NAMES_ZH.get(spec["model"], spec["model"]),
                            "points": [
                                {"rel_day": int(r.rel_day), "mean_car": round(float(r.car_path) * scale, 4)}
                                for r in grouped.sort_values("rel_day").itertuples(index=False)
                            ],
                        }
                    )
        except Exception:
            continue

    return sanitize_json({"specs": specs_out, "model_paths": model_paths, "simulated": simulated})


def ensure_default_showcase() -> str:
    """Guarantee instant showcase snapshot exists in SQLite (<50ms on subsequent starts)."""
    existing = get_report(SHOWCASE_SLUG)
    if existing is not None:
        return SHOWCASE_SLUG

    req = StudyRunRequest(
        source="demo_showcase",
        title="A 股多行业事件研究旗舰示例",
        market_mode="demo",
        model="market",
        run_placebo=True,
        placebo_draws=100,
        two_way_cluster=True,
    )
    cfg = build_config_from_request(req)
    with tempfile.TemporaryDirectory() as tmp:
        result = run_study(cfg, run_placebo=True, export=True, output_dir=Path(tmp))
        payload = serialize_study_result(
            result,
            slug=SHOWCASE_SLUG,
            source=req.source,
            title=req.title or "A 股多行业事件研究旗舰示例",
        )
        zip_bytes = build_zip(result)
        robustness = compute_extended_robustness(cfg)
        save_report(
            slug=SHOWCASE_SLUG,
            title=payload["meta"]["title"],
            source=req.source,
            payload=payload,
            request_data=req.model_dump(),
            zip_bytes=zip_bytes,
            robustness=robustness,
        )
    return SHOWCASE_SLUG


def get_presets_summary() -> list[dict[str, Any]]:
    case_summary = load_case_summary() or {}
    out = []
    for item in PRESET_DEFINITIONS:
        entry = dict(item)
        if item["id"] == "ai_policy_20230713" and case_summary:
            entry["preview_stat"] = (
                f"预计算参考：N={case_summary.get('n', 4)}, 平均 CAR {case_summary.get('mean_car_pp', -2.24):.2f} pp"
            )
        out.append(entry)
    return out
