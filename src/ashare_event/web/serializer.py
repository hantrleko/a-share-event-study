"""NaN-safe serializer turning StudyResult into the V3.0 interactive JSON payload."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from ashare_event import __version__
from ashare_event.config import window_label, window_suffix
from ashare_event.labels import coef_label, event_type_label
from ashare_event.tables import stars
from ashare_event.theory import LENSES, PRIMARY


MODEL_NAMES_ZH = {
    "market": "市场模型 (OLS)",
    "market_adjusted": "市场调整模型",
    "industry": "申万行业基准",
    "ff3": "CH3 三因子",
    "ff5": "五因子",
    "carhart": "Carhart 四因子",
}

PREFERRED_LABELS = {
    "portfolio": ("组合时间序列 t", "Portfolio time-series t"),
    "kp": ("KP 调整 BMP t", "Kolari-Pynnonen adjusted BMP t"),
    "bmp": ("BMP 标准化横截面 t", "BMP standardized cross-sectional t"),
}


def sanitize_json(obj: Any) -> Any:
    """Recursively convert numpy/pandas values and non-finite floats into strict JSON types."""
    if obj is None:
        return None
    if isinstance(obj, bool):
        return obj
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, (int, np.integer)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        val = float(obj)
        return val if math.isfinite(val) else None
    if isinstance(obj, (pd.Timestamp, datetime)):
        if pd.isna(obj):
            return None
        return pd.Timestamp(obj).strftime("%Y-%m-%d")
    if isinstance(obj, dict):
        return {str(k): sanitize_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_json(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return [sanitize_json(v) for v in obj.tolist()]
    if isinstance(obj, pd.Series):
        return [sanitize_json(v) for v in obj.tolist()]
    if isinstance(obj, pd.DataFrame):
        return [sanitize_json(row) for row in obj.to_dict(orient="records")]
    try:
        if pd.isna(obj):
            return None
    except (TypeError, ValueError):
        pass
    return obj


def _f(value: Any, scale: float = 1.0, digits: int | None = 4) -> float | None:
    if value is None:
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    num *= scale
    return round(num, digits) if digits is not None else num


def _preferred_reason(preferred: str, r_bar: float, modal_share: float, min_share: float) -> tuple[str, str]:
    if preferred == "portfolio":
        return (
            f"事件日高度集中（同一天占比 {modal_share * 100:.1f}% ≥ {min_share * 100:.0f}%），横截面独立性不成立，自动采用组合时间序列检验。",
            f"Event dates cluster heavily ({modal_share * 100:.1f}% on one day ≥ {min_share * 100:.0f}%), so the portfolio time-series test is preferred.",
        )
    if preferred == "kp":
        return (
            f"估计期平均残差相关 r̄ = {r_bar:.3f} > 0.05，存在显著截面相关性，自动启用 Kolari–Pynnönen (2010) 方差校正。",
            f"Mean residual correlation r̄ = {r_bar:.3f} > 0.05 indicates cross-sectional dependence; Kolari–Pynnönen (2010) adjustment is applied.",
        )
    return (
        f"事件日分散且平均残差相关较低（r̄ = {r_bar:.3f} ≤ 0.05），采用允许事件窗波动率变化的 BMP 标准化横截面检验。",
        f"Event dates are dispersed with low residual correlation (r̄ = {r_bar:.3f} ≤ 0.05); BMP standardized cross-sectional test is preferred.",
    )


def _serialize_path(path_df: pd.DataFrame, scale: float) -> list[dict[str, Any]]:
    if path_df is None or path_df.empty:
        return []
    out = []
    for row in path_df.sort_values("rel_day").itertuples(index=False):
        mean_v = _f(row.mean, scale, 4)
        se_v = _f(row.se, scale, 4)
        ci_low = round(mean_v - 1.96 * se_v, 4) if mean_v is not None and se_v is not None else None
        ci_high = round(mean_v + 1.96 * se_v, 4) if mean_v is not None and se_v is not None else None
        out.append(
            {
                "rel_day": int(row.rel_day),
                "mean_car": mean_v,
                "se": se_v,
                "ci_low": ci_low,
                "ci_high": ci_high,
                "n": int(row.n),
            }
        )
    return out


def _serialize_grouped_paths(frame: pd.DataFrame | None) -> dict[str, list[dict[str, Any]]]:
    if frame is None or frame.empty:
        return {}
    out: dict[str, list[dict[str, Any]]] = {}
    for group_name, part in frame.groupby("group", sort=False):
        items = []
        for row in part.sort_values("rel_day").itertuples(index=False):
            mean_v = _f(row.mean, 1.0, 4)
            se_v = _f(row.se, 1.0, 4)
            items.append(
                {
                    "rel_day": int(row.rel_day),
                    "mean_car": mean_v,
                    "se": se_v,
                    "ci_low": round(mean_v - 1.96 * se_v, 4) if mean_v is not None and se_v is not None else None,
                    "ci_high": round(mean_v + 1.96 * se_v, 4) if mean_v is not None and se_v is not None else None,
                }
            )
        out[str(group_name)] = items
    return out


def _serialize_group_bars(
    frame: pd.DataFrame | None,
    events_df: pd.DataFrame,
    group_col: str,
    car_col: str,
    language: str,
) -> list[dict[str, Any]]:
    if frame is None or frame.empty:
        return []
    win_rates: dict[str, float] = {}
    if not events_df.empty and group_col in events_df.columns and car_col in events_df.columns:
        for raw_name, part in events_df.groupby(group_col, sort=False):
            label = event_type_label(language, str(raw_name)) if group_col == "event_type" else str(raw_name)
            vals = pd.to_numeric(part[car_col], errors="coerce").dropna().to_numpy(dtype=float)
            if vals.size:
                win_rates[label] = round(float((vals > 0).mean()) * 100.0, 1)

    rows = []
    for row in frame.itertuples(index=False):
        mean_v = _f(row.mean, 1.0, 4)
        se_v = _f(row.se, 1.0, 4)
        rows.append(
            {
                "name": str(row.label),
                "n": int(row.n),
                "mean_car": mean_v,
                "se": se_v,
                "ci_low": round(mean_v - 1.96 * se_v, 4) if mean_v is not None and se_v is not None else None,
                "ci_high": round(mean_v + 1.96 * se_v, 4) if mean_v is not None and se_v is not None else None,
                "stars": str(row.stars or ""),
                "win_rate_pct": win_rates.get(str(row.label)),
            }
        )
    rows.sort(key=lambda r: r["mean_car"] if r["mean_car"] is not None else -9999.0, reverse=True)
    return rows


def _serialize_event_panel(result, scale: float) -> list[dict[str, Any]]:
    events = result.events
    if events is None or events.empty:
        return []
    cfg = result.config
    reg_suffix = window_suffix(*cfg.regression_window)
    main_car_col = f"car_{reg_suffix}"
    main_bhar_col = f"bhar_{reg_suffix}"
    panel = result.panel

    path_left, path_right = cfg.path_window
    daily_by_event: dict[str, list[dict[str, Any]]] = {}
    if panel is not None and not panel.empty and "event_id" in panel.columns:
        sub = panel[(panel["rel_day"] >= path_left) & (panel["rel_day"] <= path_right)].copy()
        sub = sub.sort_values(["event_id", "rel_day"])
        for eid, part in sub.groupby("event_id", sort=False):
            cum = 0.0
            series = []
            for row in part.itertuples(index=False):
                ar_raw = float(row.ar) if row.ar is not None and np.isfinite(row.ar) else 0.0
                cum += ar_raw
                car_val = float(row.car_path) if hasattr(row, "car_path") and row.car_path is not None and np.isfinite(row.car_path) else cum
                series.append(
                    {
                        "rel_day": int(row.rel_day),
                        "ar": round(ar_raw * scale, 4),
                        "car": round(car_val * scale, 4),
                    }
                )
            daily_by_event[str(eid)] = series

    car_cols = [(window_label(w[0], w[1]), f"car_{window_suffix(*w)}") for w in cfg.event_windows]
    skip_cov = {
        "event_id",
        "firm_id",
        "code",
        "event_date",
        "event_date_aligned",
        "event_type",
        "industry",
        "firm_name",
        "after_close",
        "alpha",
        "beta",
        "sigma2",
        "n_est",
        "rolled_forward",
        "path_complete",
        "limit_band",
        "limit_hit",
        "limit_hit_days",
        "limit_capped_end",
        "year",
        "sw_l1",
        "sw_l1_code",
        "suspended",
        "limit_exchange",
        "beta_true",
        "shock_true",
    }
    cov_cols = [
        c
        for c in events.columns
        if c not in skip_cov and not str(c).startswith(("car_", "var_", "scar_", "bhar_", "beta_"))
    ]

    records = []
    for row in events.to_dict(orient="records"):
        eid = str(row.get("event_id", ""))
        cars_by_window = {
            wlabel: _f(row.get(ccol), scale, 4)
            for wlabel, ccol in car_cols
            if ccol in row
        }
        covs = {}
        for col in cov_cols:
            val = row.get(col)
            if isinstance(val, (int, float, np.number)) and not isinstance(val, bool):
                covs[col] = _f(val, 1.0, 4)
            elif val is not None:
                covs[col] = sanitize_json(val)
        records.append(
            {
                "event_id": eid,
                "code": str(row.get("code", "")).zfill(6)[-6:],
                "firm_name": str(row.get("firm_name") or ""),
                "event_date": sanitize_json(row.get("event_date")),
                "event_date_aligned": sanitize_json(row.get("event_date_aligned")),
                "industry": str(row.get("industry") or "unspecified"),
                "event_type": str(row.get("event_type") or "unspecified"),
                "event_type_label": event_type_label(cfg.language, str(row.get("event_type") or "unspecified")),
                "car_main": _f(row.get(main_car_col), scale, 4),
                "bhar_main": _f(row.get(main_bhar_col), scale, 4),
                "cars_by_window": cars_by_window,
                "alpha": _f(row.get("alpha"), scale, 4),
                "beta": _f(row.get("beta"), 1.0, 3),
                "n_est": int(row["n_est"]) if row.get("n_est") is not None else None,
                "limit_hit": bool(row.get("limit_hit", False)),
                "limit_hit_days": int(row.get("limit_hit_days") or 0),
                "after_close": bool(row.get("after_close", False)),
                "rolled_forward": bool(row.get("rolled_forward", False)),
                "suspended": bool(row.get("suspended", False)),
                "covariates": covs,
                "daily_ar": daily_by_event.get(eid, []),
            }
        )
    return records


def _serialize_window_tests(tests_df: pd.DataFrame, anticipation: dict | None, scale: float) -> list[dict[str, Any]]:
    rows = []
    sources = []
    if tests_df is not None and not tests_df.empty:
        sources.extend((row, False) for row in tests_df.to_dict(orient="records"))
    if anticipation:
        sources.append((anticipation, True))
    for row, is_ant in sources:
        pref = str(row.get("preferred") or "bmp")
        p_pref = row.get("p_preferred")
        rows.append(
            {
                "window": f"[{int(row['t1'])}, {int(row['t2'])}]",
                "t1": int(row["t1"]),
                "t2": int(row["t2"]),
                "is_anticipation": is_ant,
                "n": int(row["n"]),
                "mean_car_pp": _f(row.get("mean"), scale, 3),
                "median_car_pp": _f(row.get("median"), scale, 3),
                "mean_bhar_pp": _f(row.get("mean_bhar"), scale, 3),
                "preferred": pref,
                "preferred_label": PREFERRED_LABELS.get(pref, (pref, pref))[0],
                "stars": stars(float(p_pref)) if p_pref is not None and np.isfinite(p_pref) else "",
                "t_preferred": _f(row.get(f"t_{pref}"), 1.0, 3),
                "p_preferred": _f(p_pref, 1.0, 4),
                "p_bh": _f(row.get("p_bh"), 1.0, 4),
                "t_cs": _f(row.get("t_cs"), 1.0, 3),
                "p_cs": _f(row.get("p_cs"), 1.0, 4),
                "t_bmp": _f(row.get("t_bmp"), 1.0, 3),
                "p_bmp": _f(row.get("p_bmp"), 1.0, 4),
                "t_kp": _f(row.get("t_kp"), 1.0, 3),
                "p_kp": _f(row.get("p_kp"), 1.0, 4),
                "t_portfolio": _f(row.get("t_portfolio"), 1.0, 3),
                "p_portfolio": _f(row.get("p_portfolio"), 1.0, 4),
                "t_corrado": _f(row.get("t_corrado"), 1.0, 3),
                "p_corrado": _f(row.get("p_corrado"), 1.0, 4),
                "t_corrado_kp": _f(row.get("t_corrado_kp"), 1.0, 3),
                "p_corrado_kp": _f(row.get("p_corrado_kp"), 1.0, 4),
                "t_calendar": _f(row.get("t_calendar"), 1.0, 3),
                "p_calendar": _f(row.get("p_calendar"), 1.0, 4),
                "t_sign": _f(row.get("t_sign"), 1.0, 3),
                "p_sign": _f(row.get("p_sign"), 1.0, 4),
                "r_bar": _f(row.get("r_bar"), 1.0, 4),
                "modal_share": _f(row.get("modal_share"), 1.0, 4),
            }
        )
    return rows


def _serialize_regressions(result) -> dict[str, Any]:
    models = result.models or []
    lang = result.config.language
    all_terms: list[str] = []
    for m in models:
        for t in m.get("terms", []):
            if t not in all_terms:
                all_terms.append(t)
    # Put Intercept at end for standard academic table order
    ordered_terms = [t for t in all_terms if t != "Intercept"]
    if "Intercept" in all_terms:
        ordered_terms.append("Intercept")

    formatted_models = []
    for m in models:
        entries = {}
        for t in ordered_terms:
            if t not in m.get("b", {}):
                continue
            b_val = _f(m["b"].get(t), 1.0, 3)
            se_val = _f(m["se"].get(t), 1.0, 3)
            p_val = m["p"].get(t)
            st = stars(float(p_val)) if p_val is not None and np.isfinite(p_val) else ""
            wp = m.get("wild_p", {}).get(t)
            entries[t] = {
                "b": b_val,
                "se": se_val,
                "p": _f(p_val, 1.0, 4),
                "stars": st,
                "wild_p": _f(wp, 1.0, 4) if wp is not None else None,
            }
        formatted_models.append(
            {
                "title": m.get("title", ""),
                "n": m.get("n"),
                "g": m.get("g"),
                "r2": _f(m.get("r2"), 1.0, 3),
                "r2_within": _f(m.get("r2_within"), 1.0, 3),
                "fe_industry": bool(m.get("fe_industry", False)),
                "fe_year": bool(m.get("fe_year", False)),
                "two_way": bool(m.get("two_way", False)),
                "cluster": m.get("cluster", ""),
                "engine": m.get("engine", ""),
                "entries": entries,
            }
        )

    term_labels = {t: coef_label(lang, t) for t in ordered_terms}
    return {
        "terms": ordered_terms,
        "term_labels": term_labels,
        "models": formatted_models,
        "vif": sanitize_json(result.vif) if result.vif is not None else [],
        "dictionary": sanitize_json(result.dictionary) if result.dictionary is not None else [],
        "notes": result.regression_notes or "",
    }


def _placebo_density(nulls: np.ndarray, actual_pp: float, scale: float) -> dict[str, Any]:
    scaled = nulls[np.isfinite(nulls)] * scale
    if scaled.size < 4:
        return {"density": [], "histogram": []}
    spread = float(np.std(scaled))
    if spread < 1e-8 or float(np.ptp(scaled)) < 1e-7:
        center = float(scaled[0])
        sigma = max(abs(center) * 0.04, 0.05)
        lo = float(min(center - 4.0 * sigma, actual_pp - 2.0 * sigma))
        hi = float(max(center + 4.0 * sigma, actual_pp + 2.0 * sigma))
        grid = np.linspace(lo, hi, 90)
        ys = stats.norm.pdf(grid, loc=center, scale=sigma)
        hist = [
            {
                "x0": round(center - sigma, 4),
                "x1": round(center + sigma, 4),
                "mid": round(center, 4),
                "density": round(float(ys.max()), 5),
            }
        ]
        density = [{"x": round(float(x), 4), "y": round(float(y), 5)} for x, y in zip(grid, ys, strict=True)]
        return {"density": density, "histogram": hist}
    lo = float(min(scaled.min(), actual_pp))
    hi = float(max(scaled.max(), actual_pp))
    pad = max((hi - lo) * 0.15, 0.25)
    grid = np.linspace(lo - pad, hi + pad, 90)
    try:
        kde = stats.gaussian_kde(scaled)
        ys = kde(grid)
    except Exception:
        ys = np.zeros_like(grid)
    counts, edges = np.histogram(scaled, bins=min(24, max(8, int(np.sqrt(scaled.size) * 1.5))), density=True)
    hist = [
        {
            "x0": round(float(edges[i]), 4),
            "x1": round(float(edges[i + 1]), 4),
            "mid": round(float((edges[i] + edges[i + 1]) / 2.0), 4),
            "density": round(float(counts[i]), 5),
        }
        for i in range(len(counts))
    ]
    density = [{"x": round(float(x), 4), "y": round(float(y), 5)} for x, y in zip(grid, ys, strict=True)]
    return {"density": density, "histogram": hist}


def serialize_placebos(placebos: dict | None, scale: float) -> dict[str, Any]:
    if not placebos:
        return {}
    out: dict[str, Any] = {}
    for mode, pack in placebos.items():
        nulls = np.asarray(pack.get("nulls", []), dtype=float)
        actual_pp = _f(pack.get("actual"), scale, 4) or 0.0
        curves = _placebo_density(nulls, actual_pp, scale)
        out[str(mode)] = {
            "mode": str(mode),
            "label": "时间安慰剂 (In-Time)" if mode == "in_time" else "截面安慰剂 (In-Space)",
            "draws": int(pack.get("draws", len(nulls))),
            "actual_pp": actual_pp,
            "null_mean_pp": _f(pack.get("null_mean"), scale, 4),
            "p05_pp": _f(pack.get("p05"), scale, 4),
            "p95_pp": _f(pack.get("p95"), scale, 4),
            "percentile": _f(pack.get("percentile"), 1.0, 2),
            "p_value": _f(pack.get("p_value"), 1.0, 4),
            "sentence": str(pack.get("sentence") or ""),
            "density": curves["density"],
            "histogram": curves["histogram"],
        }
    return out


def _serialize_theory(result) -> dict[str, Any]:
    events = result.events
    present = (
        sorted(events["event_type"].dropna().unique().tolist())
        if events is not None and not events.empty and "event_type" in events.columns
        else ["unspecified"]
    )
    order: list[str] = []
    for et in present:
        for key in PRIMARY.get(et, PRIMARY["unspecified"]):
            if key not in order:
                order.append(key)
    lenses = []
    for key in order:
        note = LENSES.get(key)
        if note is None:
            continue
        lenses.append(
            {
                "key": note.key,
                "name_zh": note.name_zh,
                "name_en": note.name_en,
                "chain_zh": note.chain_zh,
                "benchmark_zh": note.benchmark_zh,
                "predictions_zh": list(note.predictions_zh),
                "reject_zh": list(note.reject_zh),
                "boundary_zh": note.boundary_zh,
            }
        )
    return {"lenses": lenses, "markdown": result.theory_md or ""}


def build_insights(
    *,
    meta: dict[str, Any],
    kpis: dict[str, Any],
    window_tests: list[dict[str, Any]],
    group_bars: dict[str, list[dict[str, Any]]],
    event_panel: list[dict[str, Any]],
    placebos: dict[str, Any],
    anticipation: dict | None,
    scale: float,
) -> dict[str, Any]:
    """Build deterministic, zero-hallucination executive takeaways and Red-Team checks."""
    n_events = kpis.get("n_events") or 0
    mean_car = kpis.get("mean_car_pp")
    win_rate = kpis.get("win_rate_pct")
    pref_label = meta.get("preferred_label_zh", "首选检验")
    pref_t = kpis.get("preferred_t")
    pref_p = kpis.get("preferred_p")
    stars_str = kpis.get("stars") or ""
    reg_win = meta.get("regression_window_label", "[-1, 1]")

    summary_zh: list[str] = []
    if mean_car is not None:
        direction = "正向超额反应" if mean_car > 0 else ("负向折价反应" if mean_car < 0 else "接近零反应")
        sig_text = (
            f"在 {pref_label} 下统计显著（t = {pref_t:.2f}{stars_str}, p = {pref_p:.4f}）"
            if pref_p is not None and pref_p < 0.10 and pref_t is not None
            else (
                f"在 {pref_label} 下未达到 10% 显著性水平（t = {pref_t:.2f}, p = {pref_p:.4f}）"
                if pref_t is not None and pref_p is not None
                else "统计检验结果见下方详情"
            )
        )
        wr_text = f"，正收益胜率为 {win_rate:.1f}%" if win_rate is not None else ""
        summary_zh.append(
            f"主窗口 {reg_win} 共纳入 {n_events} 条有效事件，平均累计异常收益（CAR）为 {mean_car:+.2f} 个百分点{wr_text}，整体呈现{direction}，{sig_text}。"
        )

    ind_bars = group_bars.get("industry") or []
    if len(ind_bars) >= 2:
        top_ind = ind_bars[0]
        bot_ind = ind_bars[-1]
        summary_zh.append(
            f"行业分化明显：「{top_ind['name']}」表现最强（平均 CAR {top_ind['mean_car']:+.2f} pp，n={top_ind['n']}），"
            f"「{bot_ind['name']}」承压最重（{bot_ind['mean_car']:+.2f} pp，n={bot_ind['n']}）。"
        )

    if placebos:
        p_texts = []
        for mode, pdata in placebos.items():
            pv = pdata.get("p_value")
            if pv is not None:
                lbl = "时间安慰剂" if mode == "in_time" else "截面安慰剂"
                p_texts.append(f"{lbl} p = {pv:.3f}")
        if p_texts:
            min_p = kpis.get("placebo_p_min")
            verdict = "通过随机安慰剂排除了常规伪信号" if (min_p is not None and min_p < 0.10) else "部分结果与随机波动区间重叠，需结合稳健性谨慎解读"
            summary_zh.append(f"安慰剂校准（{'，'.join(p_texts)}）：{verdict}。")

    # Red-Team Reviewer / Client Q&A Diagnostics
    checks: list[dict[str, str]] = []
    modal_share = meta.get("modal_share") or 0.0
    r_bar = meta.get("r_bar") or 0.0
    if modal_share >= 0.5:
        checks.append(
            {
                "severity": "warn",
                "title": "事件日高度重合（Common-Day Clustering）",
                "detail": f"同日事件占比达 {modal_share * 100:.1f}%，传统横截面 t 会严重高估显著性。",
                "response_tip": f"系统已自动切换为「组合时间序列检验」（首选 t = {pref_t:.2f}），可直面审稿人/投委关于截面相关性的质疑。"
                if pref_t is not None
                else "系统已自动切换为组合时间序列检验。",
            }
        )
    elif r_bar > 0.05:
        checks.append(
            {
                "severity": "warn",
                "title": f"估计期残差存在截面相关（r̄ = {r_bar:.3f}）",
                "detail": "同一行业或宏观周期下，残差相关系数均值超过 0.05 阈值。",
                "response_tip": "系统已自动启用 Kolari–Pynnönen (KP) 调整统计量收敛显著性，避免假阳性。",
            }
        )
    else:
        checks.append(
            {
                "severity": "pass",
                "title": "事件日分布与残差独立性良好",
                "detail": f"最高同日占比 {modal_share * 100:.1f}%，残差均值相关 r̄ = {r_bar:.3f} ≤ 0.05。",
                "response_tip": "满足 BMP 标准化横截面检验前提，无需额外惩罚截面相关性。",
            }
        )

    limit_hits = sum(1 for item in event_panel if item.get("limit_hit"))
    if limit_hits > 0:
        share = limit_hits / max(len(event_panel), 1) * 100.0
        checks.append(
            {
                "severity": "warn",
                "title": f"检测到 {limit_hits} 条事件日触及涨跌停带宽（占比 {share:.1f}%）",
                "detail": "A 股涨跌停制度可能截断事件日即时定价，使收益向 T+1/T+2 溢出。",
                "response_tip": "建议切换至「个股下钻与敏感性」标签取消勾选涨跌停标的进行 0ms What-If 对比，或在高级设置中剔除涨跌停。",
            }
        )

    if anticipation is not None:
        ant_mean = _f(anticipation.get("mean"), scale, 2)
        ant_p = _f(anticipation.get("p_preferred"), 1.0, 4)
        if ant_mean is not None and ant_p is not None and ant_p < 0.10:
            checks.append(
                {
                    "severity": "warn",
                    "title": f"预事件窗口 [-10, -6] 存在显著提前漂移（{ant_mean:+.2f} pp, p={ant_p:.3f}）",
                    "detail": "事件正式公告前价格已发生显著异动，提示可能存在消息提前泄露或内幕预期。",
                    "response_tip": "汇报时应同时展示 [-10, -6] 预反应与 [-5, +5] 含泄密窗口，避免只报 [-1, +1] 低估全周期冲击。",
                }
            )
        elif ant_mean is not None:
            checks.append(
                {
                    "severity": "pass",
                    "title": "事前往常趋势检验平稳",
                    "detail": f"预事件窗 [{int(anticipation['t1'])}, {int(anticipation['t2'])}] 平均 CAR 为 {ant_mean:+.2f} pp（p = {ant_p if ant_p is not None else '—'}），未见显著提前泄露。",
                    "response_tip": "平行趋势与事件外生性口头解释更有底气。",
                }
            )

    if n_events < 20:
        checks.append(
            {
                "severity": "info",
                "title": f"小样本提示（当前 N = {n_events}）",
                "detail": "有效样本量低于 20 条，单只个股权重较高，分布正态近似能力较弱。",
                "response_tip": "建议同时展示非参数广义符号检验（Generalized Sign z）及个股明细下钻。",
            }
        )

    if meta.get("simulated"):
        checks.append(
            {
                "severity": "info",
                "title": "当前基于离线模拟 DGP 样本",
                "detail": "用于全流程功能演练与方法学验证，不代表真实 A 股交易结论。",
                "response_tip": "点击顶部「生成式 AI 暂行办法」或导入您自己的事件表即可切换真实 AKShare 行情。",
            }
        )

    return {
        "executive_summary_zh": summary_zh,
        "red_team_checks": checks,
    }


def _read_latex_tables(outputs: dict[str, str] | None) -> dict[str, str]:
    if not outputs or not outputs.get("tables"):
        return {}
    tdir = Path(outputs["tables"])
    if not tdir.exists():
        return {}
    result = {}
    for p in sorted(tdir.glob("*.tex")):
        try:
            content = p.read_text(encoding="utf-8").strip()
            if content:
                result[p.name] = content
        except Exception:
            continue
    return result


def serialize_study_result(
    result,
    *,
    slug: str,
    source: str,
    title: str,
) -> dict[str, Any]:
    cfg = result.config
    scale = float(cfg.return_scale or 100.0)
    reg_win = (int(cfg.regression_window[0]), int(cfg.regression_window[1]))
    reg_label = window_label(*reg_win)
    reg_suffix = window_suffix(*reg_win)
    main_car_col = f"car_{reg_suffix}"

    window_tests = _serialize_window_tests(result.tests, getattr(result, "anticipation", None), scale)
    primary_test = next((w for w in window_tests if not w["is_anticipation"] and w["window"] == reg_label), None)
    if primary_test is None and window_tests:
        primary_test = window_tests[0]

    preferred = (primary_test or {}).get("preferred", "bmp")
    r_bar = float(getattr(result, "r_bar", 0.0) or 0.0)
    modal_share = float((primary_test or {}).get("modal_share") or 0.0)
    pref_reason_zh, pref_reason_en = _preferred_reason(preferred, r_bar, modal_share, float(cfg.portfolio_min_share or 0.5))

    event_panel = _serialize_event_panel(result, scale)
    valid_cars = [item["car_main"] for item in event_panel if item.get("car_main") is not None]
    win_rate = round(sum(1 for x in valid_cars if x > 0) / len(valid_cars) * 100.0, 1) if valid_cars else None
    median_car = round(float(np.median(valid_cars)), 3) if valid_cars else None

    bhar_col = f"bhar_{reg_suffix}"
    mean_bhar = None
    if result.events is not None and bhar_col in result.events.columns:
        mean_bhar = _f(result.events[bhar_col].mean(), scale, 3)

    placebos = serialize_placebos(result.placebos, scale)
    p_vals = [p["p_value"] for p in placebos.values() if p.get("p_value") is not None]
    placebo_p_min = min(p_vals) if p_vals else None

    groups = result.groups or {}
    group_bars = {
        "industry": _serialize_group_bars(groups.get("industry_bars"), result.events, "industry", main_car_col, cfg.language),
        "event_type": _serialize_group_bars(groups.get("type_bars"), result.events, "event_type", main_car_col, cfg.language),
    }
    grouped_paths = {
        "industry": _serialize_grouped_paths(groups.get("industry_paths")),
        "event_type": _serialize_grouped_paths(groups.get("type_paths")),
    }

    pref_zh, pref_en = PREFERRED_LABELS.get(preferred, (preferred, preferred))
    meta = {
        "slug": slug,
        "title": title,
        "source": source,
        "app_version": f"V{__version__}",
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "simulated": bool(result.simulated),
        "mode": cfg.mode,
        "model": cfg.model,
        "model_label_zh": MODEL_NAMES_ZH.get(cfg.model, cfg.model),
        "benchmark": cfg.benchmark,
        "adjust": cfg.adjust,
        "estimation_window": list(cfg.estimation_window),
        "path_window": list(cfg.path_window),
        "regression_window": list(reg_win),
        "regression_window_label": reg_label,
        "event_windows": [list(w) for w in cfg.event_windows],
        "anticipation_window": list(cfg.anticipation_window) if cfg.anticipation_window else None,
        "winsorize": float(cfg.winsorize or 0.0),
        "market_lags": int(cfg.market_lags or 0),
        "drop_event_day_limit": bool(cfg.drop_event_day_limit),
        "include_peer_count": bool(cfg.include_peer_count),
        "two_way_cluster": bool(cfg.two_way_cluster),
        "r_bar": round(r_bar, 4),
        "modal_share": round(modal_share, 4),
        "preferred_test": preferred,
        "preferred_label_zh": pref_zh,
        "preferred_label_en": pref_en,
        "preferred_reason_zh": pref_reason_zh,
        "preferred_reason_en": pref_reason_en,
    }

    dropped_list = sanitize_json(result.dropped_events) if result.dropped_events is not None else []
    kpis = {
        "n_events": len(event_panel),
        "n_firms": int(result.events["firm_id"].nunique()) if result.events is not None and not result.events.empty else 0,
        "dropped_count": len(dropped_list),
        "mean_car_pp": (primary_test or {}).get("mean_car_pp"),
        "median_car_pp": median_car,
        "win_rate_pct": win_rate,
        "preferred_test": preferred,
        "preferred_t": (primary_test or {}).get("t_preferred"),
        "preferred_p": (primary_test or {}).get("p_preferred"),
        "stars": (primary_test or {}).get("stars", ""),
        "mean_bhar_pp": mean_bhar,
        "placebo_p_min": placebo_p_min,
    }

    insights = build_insights(
        meta=meta,
        kpis=kpis,
        window_tests=window_tests,
        group_bars=group_bars,
        event_panel=event_panel,
        placebos=placebos,
        anticipation=getattr(result, "anticipation", None),
        scale=scale,
    )

    payload = {
        "meta": meta,
        "kpis": kpis,
        "insights": insights,
        "path": _serialize_path(result.path, scale),
        "grouped_paths": grouped_paths,
        "group_bars": group_bars,
        "event_panel": event_panel,
        "window_tests": window_tests,
        "regressions": _serialize_regressions(result),
        "placebos": placebos,
        "theory": _serialize_theory(result),
        "audit": {
            "dropped_events": dropped_list,
            "attrition": sanitize_json(result.attrition) if result.attrition is not None else [],
            "sample_log": result.sample_log or "",
            "manifest": sanitize_json(result.manifest or {}),
        },
        "methods": {
            "zh": result.methods_zh or "",
            "en": result.methods_en or "",
        },
        "latex_tables": _read_latex_tables(result.outputs),
    }
    return sanitize_json(payload)
