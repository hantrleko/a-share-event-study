"""Simulated A-share calendar, prices, and events.

The DGP is a market model plus a one-day shock on the event date.
Output is labeled simulated wherever it is exported. It is not evidence.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from ashare_event.config import StudyConfig
from ashare_event.schema import load_events


def simulate(cfg: StudyConfig, rng: np.random.Generator) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    est_left = cfg.estimation_window[0]
    post = max(cfg.path_window[1], max(window[1] for window in cfg.event_windows))
    pre = abs(est_left) + abs(min(cfg.placebo_offsets[0], 0)) + 40
    event_loc = pre
    n_days = event_loc + post + 40
    dates = pd.bdate_range("2018-01-02", periods=n_days)
    market_ret = rng.normal(0.0003, 0.011, size=n_days)
    market_ret[0] = 0.0
    market = pd.DataFrame(
        {"date": dates, "close": 4000 * np.cumprod(1.0 + market_ret)}
    )

    industries = ["银行", "电子", "医药", "公用事业"]
    event_types = ["ai_disclosure", "esg", "geopolitics"]
    n_firms = 48
    price_frames = []
    rows = []
    for i in range(n_firms):
        event_type = event_types[i % 3]
        signal_cost = float(rng.uniform(0.05, 0.95))
        legitimacy_gap = float(rng.uniform(0.05, 0.95))
        size_log = float(rng.normal(15.5, 0.8))
        beta = float(rng.uniform(0.8, 1.2))
        if event_type == "geopolitics":
            loc = event_loc
            shock = -0.02
        elif event_type == "ai_disclosure":
            loc = event_loc - (i % 15)
            shock = 0.008 + 0.025 * signal_cost
        else:
            loc = event_loc - (i % 12)
            shock = -0.01 - 0.02 * legitimacy_gap
        eps = rng.normal(0.0, 0.012, size=n_days)
        rets = 0.0 + beta * market_ret + eps
        rets[0] = 0.0
        rets[loc] += shock
        code = f"{i + 1:06d}"
        price_frames.append(
            pd.DataFrame({"code": code, "date": dates, "close": 20 * np.cumprod(1.0 + rets)})
        )
        rows.append(
            {
                "firm_id": f"DEMO_{code}",
                "code": code,
                "event_date": dates[loc],
                "event_type": event_type,
                "industry": industries[i % 4],
                "firm_name": f"演示公司{i + 1}",
                "signal_cost": signal_cost,
                "size_log": size_log,
                "legitimacy_gap": legitimacy_gap,
                "beta_true": beta,
                "shock_true": shock,
            }
        )
    events = load_events(pd.DataFrame(rows))
    prices = pd.concat(price_frames, ignore_index=True)
    return events, prices, market


def simulate_industry_frame(events: pd.DataFrame, market: pd.DataFrame, seed: int) -> pd.DataFrame:
    """Deterministic simulated industry index series for demo mode."""
    rng = np.random.default_rng(int(seed) + 101)
    ordered = market.sort_values("date").drop_duplicates("date").reset_index(drop=True)
    dates = pd.to_datetime(ordered["date"]).dt.normalize()
    mkt_ret = ordered["close"].pct_change().fillna(0.0).to_numpy(dtype=float)
    names = sorted(
        {str(v).strip() for v in events.get("industry", pd.Series(dtype=str)).dropna() if str(v).strip()}
    )
    if not names:
        names = ["银行", "电子", "医药", "公用事业"]
    pieces = []
    for idx, name in enumerate(names):
        beta_ind = 0.85 + 0.1 * (idx % 4)
        noise = rng.normal(0.0, 0.004, size=len(dates))
        noise[0] = 0.0
        ind_ret = beta_ind * mkt_ret + noise
        closes = 1000.0 * np.cumprod(1.0 + ind_ret)
        pieces.append(pd.DataFrame({"industry": name, "date": dates, "close": closes}))
    return pd.concat(pieces, ignore_index=True)


def simulate_factors_frame(market: pd.DataFrame, seed: int) -> pd.DataFrame:
    """Deterministic simulated daily factor returns (mkt, smb, hml, rmw, cma, umd, rf) for demo mode."""
    rng = np.random.default_rng(int(seed) + 202)
    ordered = market.sort_values("date").drop_duplicates("date").reset_index(drop=True)
    dates = pd.to_datetime(ordered["date"]).dt.normalize()
    n = len(dates)
    rf = np.full(n, 0.00008)
    mkt_raw = ordered["close"].pct_change().fillna(0.0).to_numpy(dtype=float)
    return pd.DataFrame(
        {
            "date": dates,
            "mkt": mkt_raw - rf,
            "smb": rng.normal(0.0001, 0.005, size=n),
            "hml": rng.normal(0.0001, 0.0045, size=n),
            "rmw": rng.normal(0.00005, 0.0038, size=n),
            "cma": rng.normal(0.00005, 0.0035, size=n),
            "umd": rng.normal(0.0001, 0.0055, size=n),
            "rf": rf,
        }
    )
