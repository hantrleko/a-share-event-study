"""Tests for the event-study core. No network and no paper-ready claims."""

from __future__ import annotations

import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from ashare_event.config import ConfigError, load_config
from ashare_event.inference import kp_factor
from ashare_event.market import (
    MarketDataError,
    download_cached_market,
    fetch_index,
    fetch_stock,
    load_or_download_stock,
    normalize_ohlc,
)
from ashare_event.pipeline import run_study
from ashare_event.returns import estimate_events
from ashare_event.schema import SchemaError, apply_column_roles, load_events, normalize_code
from ashare_event.tables import car_table
from ashare_event.theory import render_theory


def synthetic(
    *,
    n_days=260,
    n_firms=1,
    event_locs=None,
    shocks=None,
    betas=None,
    eps_sd=0.0,
    seed=7,
    factor_sd=0.0,
    drop_event_row=False,
    sunday_event=False,
):
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2020-01-06", periods=n_days)
    if event_locs is None:
        event_locs = [180] * n_firms
    shocks = [0.03] * n_firms if shocks is None else shocks
    betas = [1.2] * n_firms if betas is None else betas
    market_ret = rng.normal(0.0002, 0.01, size=n_days)
    market_ret[0] = 0.0
    factor = rng.normal(0.0, factor_sd, size=n_days) if factor_sd else np.zeros(n_days)
    frames = []
    rows = []
    for i in range(n_firms):
        eps = rng.normal(0.0, eps_sd, size=n_days) if eps_sd else np.zeros(n_days)
        rets = betas[i] * market_ret + factor + eps
        rets[0] = 0.0
        rets[event_locs[i]] += shocks[i]
        code = f"{i + 1:06d}"
        frame = pd.DataFrame({"code": code, "date": dates, "close": 10 * np.cumprod(1.0 + rets)})
        if drop_event_row and i == 0:
            frame = frame.loc[frame["date"] != dates[event_locs[i]]].copy()
        frames.append(frame)
        event_date = dates[event_locs[i]]
        if sunday_event and i == 0:
            event_date = event_date - pd.Timedelta(days=1)
        rows.append(
            {
                "firm_id": f"F{i+1}",
                "code": code,
                "event_date": event_date,
                "event_type": "ai_disclosure",
                "industry": "电子" if i % 2 == 0 else "银行",
                "signal_cost": shocks[i] / 0.05 if shocks[i] else 0.0,
                "size_log": 15 + i / 10,
                "legitimacy_gap": 0.2,
            }
        )
    events = load_events(pd.DataFrame(rows))
    market = pd.DataFrame({"date": dates, "close": 1000 * np.cumprod(1.0 + market_ret)})
    return events, pd.concat(frames, ignore_index=True), market, dates


def _estimate(events, prices, market, windows=((0, 0), (-1, 1)), estimation=(-100, -21)):
    return estimate_events(
        events,
        prices,
        market,
        estimation_window=estimation,
        event_windows=list(windows),
        path_window=(-10, 10),
        regression_window=(0, 0),
        model="market",
        min_estimation_obs=40,
    )


class DesignTests(unittest.TestCase):
    def test_exact_shock_and_beta(self):
        events, prices, market, dates = synthetic(betas=[1.2], shocks=[0.03], eps_sd=0.0)
        monday = dates[180]
        self.assertEqual(monday.dayofweek, monday.dayofweek)
        estimated = _estimate(events, prices, market)
        self.assertEqual(len(estimated.events), 1)
        self.assertAlmostEqual(estimated.events["beta"].iloc[0], 1.2, places=6)
        self.assertAlmostEqual(estimated.events["car_p0_p0"].iloc[0], 0.03, places=6)
        path = estimated.panel.dropna(subset=["car_path"])
        before = path.loc[path["rel_day"] == -1, "car_path"].iloc[0]
        on_day = path.loc[path["rel_day"] == 0, "car_path"].iloc[0]
        self.assertAlmostEqual(before, 0.0, places=6)
        self.assertAlmostEqual(on_day - before, 0.03, places=6)

    def test_sunday_rolls_to_monday_shock(self):
        dates = pd.bdate_range("2020-01-06", periods=260)
        mondays = np.where(dates.dayofweek == 0)[0]
        loc = int(mondays[mondays > 120][0])
        events, prices, market, _dates = synthetic(event_locs=[loc], shocks=[0.04], sunday_event=True)
        estimated = _estimate(events, prices, market)
        self.assertTrue(bool(estimated.events["rolled_forward"].iloc[0]))
        self.assertEqual(pd.Timestamp(estimated.events["event_date_aligned"].iloc[0]), dates[loc])
        self.assertAlmostEqual(estimated.events["car_p0_p0"].iloc[0], 0.04, places=6)

    def test_short_history_and_missing_day(self):
        events, prices, market, _dates = synthetic(event_locs=[8], n_days=80)
        estimated = _estimate(events, prices, market, estimation=(-60, -11))
        self.assertIn("short_history", set(estimated.dropped["reason"]))
        events, prices, market, _dates = synthetic(drop_event_row=True)
        estimated = _estimate(events, prices, market)
        self.assertIn("incomplete_window", set(estimated.dropped["reason"]))

    def test_duplicate_event_and_code(self):
        frame = pd.DataFrame({"code": ["1", "1"], "event_date": ["2020-01-06", "2020-01-06"]})
        with self.assertRaises(SchemaError):
            load_events(frame)
        self.assertEqual(normalize_code("600000.0"), "600000")
        self.assertEqual(normalize_code("SH600519"), "600519")

    def test_overlapping_window_is_rejected(self):
        cfg = load_config(ROOT / "config" / "study.yml")
        cfg.estimation_window = (-30, -5)
        cfg.event_windows = [(-5, 5)]
        from ashare_event.config import validate_windows

        with self.assertRaises(ConfigError):
            validate_windows(cfg)

    def test_kp_shrinks_and_correlation_is_detected(self):
        self.assertLess(kp_factor(0.1, 50), 1)
        self.assertAlmostEqual(kp_factor(0.0, 40), 1.0, places=6)
        events, prices, market, _dates = synthetic(n_firms=12, factor_sd=0.02, eps_sd=0.002, shocks=[0.0] * 12)
        estimated = _estimate(events, prices, market)
        from ashare_event.inference import mean_residual_correlation

        r_bar = mean_residual_correlation(estimated.panel, estimated.events["event_id"], 30)
        self.assertGreater(r_bar, 0.3)
        self.assertLess(kp_factor(r_bar, len(estimated.events)), 0.7)

    def test_placebo_and_regression_slope(self):
        signal = np.linspace(0.1, 0.9, 24)
        shocks = (0.05 * signal).tolist()
        events, prices, market, _dates = synthetic(
            n_firms=24,
            shocks=shocks,
            betas=[1.0] * 24,
            eps_sd=0.006,
            seed=11,
            event_locs=[150 + (i % 5) for i in range(24)],
        )
        events["year"] = 2021
        cfg = load_config(ROOT / "config" / "study.yml")
        cfg.estimation_window = (-80, -16)
        cfg.event_windows = [(0, 0), (-1, 1)]
        cfg.path_window = (-5, 5)
        cfg.regression_window = (0, 0)
        cfg.min_estimation_obs = 40
        cfg.placebo_draws = 25
        cfg.placebo_modes = ["in_time"]
        cfg.placebo_offsets = (-40, -20)
        cfg.verbose = False
        from ashare_event.config import validate_windows
        from ashare_event.placebo import run_placebos
        from ashare_event.regression import fit_car_regressions

        validate_windows(cfg)
        estimated = estimate_events(
            events,
            prices,
            market,
            estimation_window=cfg.estimation_window,
            event_windows=cfg.event_windows,
            path_window=cfg.path_window,
            regression_window=cfg.regression_window,
            model="market",
            min_estimation_obs=40,
        )
        kept = estimated.events
        error = (kept["car_p0_p0"] - kept["signal_cost"] * 0.05).mean()
        self.assertLess(abs(error), 0.01)
        models = fit_car_regressions(
            kept,
            regression_window=(0, 0),
            covariates=["signal_cost"],
            cluster="firm_id",
            return_scale=100,
        )
        slope = models[1]["b"]["signal_cost"]
        self.assertGreater(slope, 3.0)
        self.assertLess(slope, 7.0)
        self.assertEqual(models[0]["engine"], "pyfixest")
        self.assertEqual(models[0]["g"], 24)
        actual = float(kept["car_p0_p0"].mean())
        placebo = run_placebos(kept, prices, market, cfg, actual, np.random.default_rng(3))
        self.assertLess(placebo["in_time"]["p_value"], 0.05)
        self.assertGreater(placebo["in_time"]["draws"], 10)

    def test_table_and_theory_and_demo_export(self):
        events, prices, market, _dates = synthetic(n_firms=6, shocks=[0.02] * 6, eps_sd=0.01)
        estimated = _estimate(events, prices, market)
        from ashare_event.inference import summarize_window

        row = summarize_window(
            estimated.events,
            estimated.panel,
            (0, 0),
            "p0_p0",
            estimation_window=(-100, -21),
            model="market",
            r_bar=0.0,
            min_share=0.5,
        )
        tex = car_table(pd.DataFrame([row]), "zh", 100, True, "firm_id")
        self.assertIn("\\toprule", tex)
        self.assertIn("threeparttable", tex)
        self.assertIn("模拟数据", tex)
        self.assertNotIn("\\begin{tabular}{|", tex)
        note = render_theory(["geopolitics"], ["signal_cost"], "zh")
        self.assertIn("候选", note)
        self.assertIn("现金流", note)
        self.assertIn("不能", note)
        self.assertIn("signal_cost", note)
        cfg = load_config(ROOT / "config" / "study.yml")
        cfg.mode = "demo"
        cfg.verbose = False
        cfg.placebo_draws = 8
        cfg.placebo_modes = ["in_time"]
        with tempfile.TemporaryDirectory() as tmp:
            cfg.root = Path(tmp)
            result = run_study(cfg, event_types=["ai_disclosure"], run_placebo=True, export=True)
            self.assertTrue(result.simulated)
            self.assertTrue((Path(tmp) / "paper" / "tabs" / "table_car.tex").exists())
            self.assertTrue((Path(tmp) / "paper" / "figs" / "fig_car_path.pdf").read_bytes().startswith(b"%PDF"))
            self.assertIn("SIMULATED", (Path(tmp) / "data" / "processed" / "SIMULATED.txt").read_text(encoding="utf-8"))
            self.assertGreater(result.events["car_m1_p1"].mean(), 0)
            regression = (Path(tmp) / "paper" / "tabs" / "table_regression.tex").read_text(encoding="utf-8")
            self.assertIn("\\toprule", regression)
            self.assertIn("信号成本", regression)
            banks = run_study(cfg, industries=["银行"], run_placebo=False, export=False)
            self.assertTrue((banks.events["industry"] == "银行").all())
            self.assertLess(len(banks.events), len(result.events) + 40)

    def test_user_column_names_map_onto_event_fields(self):
        frame = pd.DataFrame(
            {
                "证券代码": ["1", "600519"],
                "公告日期": ["2024-03-18", "2024-05-09"],
                "类型": ["AI披露", "ESG"],
                "所属行业": ["银行", "食品饮料"],
                "信号成本": ["0.8", "0.2"],
            }
        )
        mapped = apply_column_roles(
            frame,
            {
                "code": "证券代码",
                "event_date": "公告日期",
                "event_type": "类型",
                "industry": "所属行业",
            },
        )
        self.assertEqual(mapped["code"].iloc[0], "000001")
        self.assertEqual(set(mapped["event_type"]), {"ai_disclosure", "esg"})
        self.assertIn("signal_cost", mapped.columns)
        self.assertAlmostEqual(float(mapped["signal_cost"].iloc[0]), 0.8)
        from ashare_event.schema import guess_roles, rename_to_standard

        roles = guess_roles(list(frame.columns))
        self.assertEqual(roles["code"], "证券代码")
        self.assertEqual(roles["event_date"], "公告日期")
        renamed = rename_to_standard(frame)
        self.assertIn("signal_cost", renamed.columns)

    def test_ohlc_normalizer_and_cache_guard(self):
        frame = pd.DataFrame({"日期": ["2024-01-02", "2024-01-03"], "收盘": [10.0, 10.5]})
        out = normalize_ohlc(frame, code="000001")
        self.assertListEqual(list(out.columns), ["code", "date", "close"])
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp)
            path = raw / "prices" / "000001.parquet"
            path.parent.mkdir(parents=True)
            cached = pd.DataFrame(
                {"code": ["000001"], "date": [pd.Timestamp("2024-01-02")], "close": [10.0]}
            )
            cached.to_parquet(path, index=False)
            path.with_suffix(".json").write_text(
                '{"start": "2024-01-02", "end": "2024-01-03", "adjust": "qfq"}',
                encoding="utf-8",
            )
            with self.assertRaises(MarketDataError):
                load_or_download_stock("000001", "2020-01-01", "2024-12-31", "qfq", raw)

    def test_cached_market_reports_hits_without_download(self):
        from ashare_event import market as market_mod

        def _boom(*_args, **_kwargs):
            raise AssertionError("不应再访问行情接口")

        calls = []

        def _on_item(done, total, symbol, hit):
            calls.append((done, total, symbol, hit))

        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp)
            for code in ("000001", "000002"):
                path = raw / "prices" / f"{code}.parquet"
                path.parent.mkdir(parents=True, exist_ok=True)
                pd.DataFrame(
                    {"code": [code], "date": [pd.Timestamp("2023-07-13")], "close": [10.0]}
                ).to_parquet(path, index=False)
                path.with_suffix(".json").write_text(
                    '{"start": "2020-01-01", "end": "2024-12-31", "adjust": "qfq"}',
                    encoding="utf-8",
                )
            index_path = raw / "index" / "000300.parquet"
            index_path.parent.mkdir(parents=True, exist_ok=True)
            pd.DataFrame({"date": [pd.Timestamp("2023-07-13")], "close": [4000.0]}).to_parquet(index_path, index=False)
            index_path.with_suffix(".json").write_text(
                '{"start": "2020-01-01", "end": "2024-12-31"}',
                encoding="utf-8",
            )
            original_stock, original_index = market_mod.fetch_stock, market_mod.fetch_index
            market_mod.fetch_stock = _boom
            market_mod.fetch_index = _boom
            try:
                prices, _market, stats = download_cached_market(
                    ["1", "2"],
                    "000300",
                    "2023-01-01",
                    "2023-12-31",
                    "qfq",
                    raw,
                    workers=2,
                    on_item=_on_item,
                )
                self.assertEqual(stats, {"hit": 3, "miss": 0})
                self.assertEqual(len(calls), 3)
                self.assertTrue(all(item[3] for item in calls))
                self.assertEqual(calls[-1][0], calls[-1][1])
                self.assertEqual(set(prices["code"]), {"000001", "000002"})
                for code in ("000001", "000002"):
                    (raw / "prices" / f"{code}.parquet").unlink()
                index_path.unlink()
                calls.clear()
                _again, _market_again, stats_again = download_cached_market(
                    ["000001", "000002"],
                    "000300",
                    "2023-01-01",
                    "2023-12-31",
                    "qfq",
                    raw,
                    workers=2,
                    on_item=_on_item,
                )
                self.assertEqual(stats_again, {"hit": 3, "miss": 0})
                self.assertEqual(len(_again), 2)
                self.assertTrue(all(item[3] for item in calls))
            finally:
                market_mod.fetch_stock = original_stock
                market_mod.fetch_index = original_index
                with market_mod._MEMORY_LOCK:
                    for code in ("000001", "000002"):
                        market_mod._MEMORY.pop(str((raw / "prices" / f"{code}.parquet").resolve()), None)
                    market_mod._MEMORY.pop(str(index_path.resolve()), None)

    def test_akshare_fetch_supports_new_and_legacy_names(self):
        from ashare_event import market as market_mod

        stock_df = pd.DataFrame({"日期": ["2024-01-02", "2024-01-03"], "收盘": [1680.0, 1695.0]})
        index_df = pd.DataFrame({"日期": ["2024-01-02", "2024-01-03"], "收盘": [3400.0, 3420.0]})

        class _FakeAkNew(types.ModuleType):
            def __getattr__(self, name: str):
                raise AttributeError(f"{name} 已在 1.20.46 更名")

        market_mod._EM_COOLDOWN_UNTIL = 0.0
        try:
            fake_new = _FakeAkNew("akshare")
            fake_new.stock_zh_a_hist_em = lambda **_kwargs: stock_df.copy()
            fake_new.index_zh_hist_em = lambda **_kwargs: index_df.copy()

            with mock.patch.dict(sys.modules, {"akshare": fake_new}):
                got_stock = fetch_stock("600519", "20240101", "20240110", "qfq")
                got_index = fetch_index("000300", "20240101", "20240110")
            self.assertEqual(list(got_stock["code"].unique()), ["600519"])
            self.assertEqual(len(got_stock), 2)
            self.assertEqual(len(got_index), 2)

            fake_legacy = types.ModuleType("akshare")
            fake_legacy.stock_zh_a_hist = lambda **_kwargs: stock_df.copy()
            fake_legacy.index_zh_a_hist = lambda **_kwargs: index_df.copy()

            with mock.patch.dict(sys.modules, {"akshare": fake_legacy}):
                got_stock_legacy = fetch_stock("600519", "20240101", "20240110", "qfq")
                got_index_legacy = fetch_index("000300", "20240101", "20240110")
            self.assertEqual(len(got_stock_legacy), 2)
            self.assertEqual(len(got_index_legacy), 2)

            fake_empty = types.ModuleType("akshare")
            with mock.patch.dict(sys.modules, {"akshare": fake_empty}):
                with self.assertRaises(MarketDataError):
                    fetch_stock("600519", "20240101", "20240110", "qfq")
                with self.assertRaises(MarketDataError):
                    fetch_index("000300", "20240101", "20240110")
        finally:
            market_mod._EM_COOLDOWN_UNTIL = 0.0

    def test_akshare_falls_back_to_tencent_and_sina_on_em_rate_limit(self):
        from ashare_event import market as market_mod

        market_mod._EM_COOLDOWN_UNTIL = 0.0
        em_calls = {"stock": 0}
        tx_symbols: list[str] = []

        def fake_em_stock(**_kwargs):
            em_calls["stock"] += 1
            raise RuntimeError("东方财富 push2 行情服务器断开了连接，当前 IP 被临时限流")

        def fake_tx_stock(symbol: str, start_date: str, end_date: str, adjust: str = ""):
            tx_symbols.append(symbol)
            return pd.DataFrame({"date": ["2024-01-02", "2024-01-03"], "close": [1680.0, 1695.0]})

        def fake_em_index(**_kwargs):
            raise RuntimeError("东方财富 push2 行情服务器断开了连接")

        def fake_tx_index(symbol: str, start_date: str, end_date: str):
            raise RuntimeError("tx index unavailable")

        def fake_sina_index(symbol: str):
            self.assertEqual(symbol, "sh000300")
            return pd.DataFrame(
                {
                    "date": ["2023-12-29", "2024-01-02", "2024-01-03", "2024-02-01"],
                    "close": [3390.0, 3400.0, 3420.0, 3500.0],
                }
            )

        fake_ak = types.ModuleType("akshare")
        fake_ak.stock_zh_a_hist_em = fake_em_stock
        fake_ak.stock_zh_a_hist_tx = fake_tx_stock
        fake_ak.index_zh_hist_em = fake_em_index
        fake_ak.index_zh_daily_tx = fake_tx_index
        fake_ak.index_zh_daily_sina = fake_sina_index

        try:
            with mock.patch.dict(sys.modules, {"akshare": fake_ak}):
                got1 = fetch_stock("600519", "20240101", "20240110", "qfq")
                got2 = fetch_stock("002230", "20240101", "20240110", "qfq")
                idx = fetch_index("000300", "20240101", "20240110")

            self.assertEqual(em_calls["stock"], 1)
            self.assertEqual(tx_symbols, ["sh600519", "sz002230"])
            self.assertEqual(len(got1), 2)
            self.assertEqual(len(got2), 2)
            self.assertEqual(len(idx), 2)
            self.assertEqual(idx["date"].dt.strftime("%Y-%m-%d").tolist(), ["2024-01-02", "2024-01-03"])
        finally:
            market_mod._EM_COOLDOWN_UNTIL = 0.0

    def test_extend_cache_supports_multiple_ranges_without_overwriting(self):
        from ashare_event import market as market_mod

        calls: list[tuple[str, str]] = []

        def fake_fetch_index(symbol: str, start: str, end: str) -> pd.DataFrame:
            calls.append((start, end))
            dates = pd.bdate_range(start, end)
            return pd.DataFrame({"date": dates, "close": 4000.0})

        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp)
            try:
                with mock.patch.dict(os.environ, {"ASHARE_EXTEND_CACHE": "1"}):
                    with mock.patch.object(market_mod, "fetch_index", side_effect=fake_fetch_index):
                        market_mod.load_or_download_index("000300", "2021-10-20", "2024-05-27", raw)
                        market_mod.load_or_download_index("000300", "2021-01-19", "2023-08-27", raw)
                        market_mod.load_or_download_index("000300", "2020-01-01", "2025-01-01", raw)
                        # Repeat 2nd range -> should hit sidecar cache without calling fetch_index again
                        market_mod.load_or_download_index("000300", "2021-01-19", "2023-08-27", raw)

                self.assertEqual(len(calls), 3)
                files = sorted(p.name for p in (raw / "index").glob("000300*.parquet"))
                self.assertEqual(len(files), 3)
                self.assertIn("000300.parquet", files)
            finally:
                with market_mod._MEMORY_LOCK:
                    for item in list(market_mod._MEMORY):
                        if str(raw.resolve()) in item:
                            market_mod._MEMORY.pop(item, None)


if __name__ == "__main__":
    unittest.main()
