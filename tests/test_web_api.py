"""API and end-to-end persistence tests for EF Lab V3.0 FastAPI backend."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from ashare_event.web.app import create_app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ASHARE_STORAGE_DIR", str(tmp_path / "storage"))
    app = create_app()
    with TestClient(app) as tc:
        yield tc


def test_health_and_presets_no_local_path_leak(client: TestClient):
    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    p = client.get("/api/presets")
    assert p.status_code == 200
    body = p.json()
    assert body["default_slug"] == "showcase-demo-v3"
    assert len(body["presets"]) == 4
    assert "F:\\" not in p.text and "F:/" not in p.text

    ft = client.get("/api/presets/filing_text_sample/events")
    assert ft.status_code == 200
    ft_data = ft.json()
    assert ft_data["count"] == 12
    assert "F:\\" not in ft.text


def test_event_audit_validation(client: TestClient):
    good = client.post(
        "/api/events/audit",
        json={
            "events": [
                {"code": "002230", "event_date": "2023-07-13", "firm_name": "科大讯飞", "industry": "软件"},
                {"code": "688111", "event_date": "2023-07-13", "firm_name": "金山办公", "industry": "软件"},
            ]
        },
    )
    assert good.status_code == 200
    assert good.json()["can_run"] is True
    assert good.json()["errors"] == 0

    bad = client.post(
        "/api/events/audit",
        json={
            "events": [
                {"code": "ABC", "event_date": "2023-07-13", "firm_name": "测试"},
                {"code": "002230", "event_date": "2023-07-13", "firm_name": "科大讯飞"},
                {"code": "002230", "event_date": "2023-07-13", "firm_name": "科大讯飞"},
            ]
        },
    )
    assert bad.status_code == 200
    assert bad.json()["can_run"] is False
    assert bad.json()["errors"] >= 2


def test_study_run_placebo_robustness_and_downloads(client: TestClient):
    run_res = client.post(
        "/api/studies/run",
        json={
            "source": "demo_showcase",
            "market_mode": "demo",
            "model": "market",
            "run_placebo": False,
            "placebo_draws": 0,
        },
    )
    assert run_res.status_code == 200
    assert "NaN" not in run_res.text
    data = run_res.json()
    assert data["status"] == "complete"
    slug = data["slug"]
    payload = data["payload"]
    assert payload["kpis"]["n_events"] == 48
    assert len(payload["event_panel"]) == 48
    assert len(payload["event_panel"][0]["daily_ar"]) > 0
    assert payload["placebos"] == {}

    # On-demand placebo backfill
    pl_res = client.post(f"/api/studies/{slug}/placebo", json={"draws": 20})
    assert pl_res.status_code == 200
    pl_data = pl_res.json()
    assert "in_time" in pl_data["placebos"]
    assert "in_space" in pl_data["placebos"]
    assert len(pl_data["placebos"]["in_time"]["density"]) > 10

    # Specification curve robustness
    rob_res = client.post(f"/api/studies/{slug}/robustness")
    assert rob_res.status_code == 200
    rob = rob_res.json()
    assert len(rob["specs"]) >= 3
    assert len(rob["model_paths"]) >= 2

    # Saved report retrieval
    rep_res = client.get(f"/api/reports/{slug}")
    assert rep_res.status_code == 200
    rep = rep_res.json()
    assert rep["payload"]["placebos"] != {}
    assert rep["robustness"] is not None

    # Downloads: Excel & ZIP
    xlsx_res = client.get(f"/api/reports/{slug}/download/xlsx")
    assert xlsx_res.status_code == 200
    assert xlsx_res.content[:2] == b"PK"

    zip_res = client.get(f"/api/reports/{slug}/download/zip")
    assert zip_res.status_code == 200
    assert zip_res.content[:2] == b"PK"

    # Showcase endpoint
    sc = client.get("/api/reports/showcase-demo-v3")
    assert sc.status_code == 200
    assert json.loads(sc.text)["slug"] == "showcase-demo-v3"


def test_akshare_study_run_invokes_four_arg_on_download(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    import numpy as np
    import pandas as pd

    from ashare_event import market as market_mod

    dates = pd.bdate_range("2021-01-04", periods=700)
    rng = np.random.default_rng(42)
    mkt_ret = rng.normal(0.0002, 0.01, size=len(dates))
    mkt_ret[0] = 0.0
    market_df = pd.DataFrame({"date": dates, "close": 4000.0 * np.cumprod(1.0 + mkt_ret)})

    def fake_fetch_stock(code: str, start: str, end: str, adjust: str) -> pd.DataFrame:
        eps = rng.normal(0.0, 0.01, size=len(dates))
        ret = mkt_ret + eps
        ret[0] = 0.0
        return pd.DataFrame({"code": code, "date": dates, "close": 10.0 * np.cumprod(1.0 + ret)})

    def fake_fetch_index(symbol: str, start: str, end: str) -> pd.DataFrame:
        return market_df.copy()

    monkeypatch.setenv("ASHARE_RAW_DIR", str(tmp_path / "raw"))
    monkeypatch.setattr(market_mod, "fetch_stock", fake_fetch_stock)
    monkeypatch.setattr(market_mod, "fetch_index", fake_fetch_index)

    res = client.post(
        "/api/studies/run",
        json={
            "source": "custom",
            "market_mode": "akshare",
            "model": "market",
            "drop_event_day_limit": False,
            "run_placebo": False,
            "placebo_draws": 0,
            "events": [
                {"code": "002230", "event_date": "2023-07-13", "firm_name": "科大讯飞", "industry": "软件"},
                {"code": "688111", "event_date": "2023-07-13", "firm_name": "金山办公", "industry": "软件"},
            ],
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "complete"
    assert body["payload"]["kpis"]["n_events"] == 2


def test_small_sample_placebo_all_demo_models_and_factor_upload(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    import numpy as np
    import pandas as pd

    from ashare_event import market as market_mod

    # 1. All 6 models work in demo mode
    for model_id in ("market", "market_adjusted", "industry", "ff3", "ff5", "carhart"):
        r = client.post(
            "/api/studies/run",
            json={
                "source": "demo_showcase",
                "market_mode": "demo",
                "model": model_id,
                "run_placebo": False,
                "placebo_draws": 0,
            },
        )
        assert r.status_code == 200, f"{model_id} failed: {r.text}"
        assert r.json()["payload"]["kpis"]["n_events"] == 48

    # 2. Small-sample (N=4) common-day AKShare run + placebo + factor upload
    dates = pd.bdate_range("2021-01-04", periods=750)
    rng = np.random.default_rng(7)
    mkt_ret = rng.normal(0.0002, 0.01, size=len(dates))
    mkt_ret[0] = 0.0
    market_df = pd.DataFrame({"date": dates, "close": 4000.0 * np.cumprod(1.0 + mkt_ret)})

    def fake_fetch_stock(code: str, start: str, end: str, adjust: str) -> pd.DataFrame:
        local_rng = np.random.default_rng(int(code))
        ret = mkt_ret + local_rng.normal(0.0, 0.012, size=len(dates))
        ret[0] = 0.0
        return pd.DataFrame({"code": code, "date": dates, "close": 15.0 * np.cumprod(1.0 + ret)})

    monkeypatch.setenv("ASHARE_RAW_DIR", str(tmp_path / "raw_small"))
    monkeypatch.setattr(market_mod, "fetch_stock", fake_fetch_stock)
    monkeypatch.setattr(market_mod, "fetch_index", lambda *_a, **_kw: market_df.copy())

    four_res = client.post(
        "/api/studies/run",
        json={
            "source": "esg_guide_20240412",
            "market_mode": "akshare",
            "model": "market",
            "run_placebo": True,
            "placebo_draws": 40,
            "events": [
                {"code": "600519", "event_date": "2023-07-13", "firm_name": "贵州茅台", "industry": "食品饮料"},
                {"code": "601318", "event_date": "2023-07-13", "firm_name": "中国平安", "industry": "非银金融"},
                {"code": "600900", "event_date": "2023-07-13", "firm_name": "长江电力", "industry": "公用事业"},
                {"code": "601012", "event_date": "2023-07-13", "firm_name": "隆基绿能", "industry": "电力设备"},
            ],
        },
    )
    assert four_res.status_code == 200, four_res.text
    four_body = four_res.json()
    placebos = four_body["payload"]["placebos"]
    assert placebos["in_time"]["draws"] > 0
    assert placebos["in_time"]["p_value"] is not None
    assert placebos["in_space"]["p_value"] == 1.0
    assert len(placebos["in_time"]["density"]) > 10
    assert len(placebos["in_space"]["density"]) > 10
    assert four_body["payload"]["kpis"]["placebo_p_min"] == placebos["in_time"]["p_value"]

    from ashare_event.figures import save_placebo

    ulp_nulls = np.array([-0.0224] * 39 + [np.nextafter(-0.0224, 0.0)])
    save_placebo(
        {"mode": "in_space", "actual": -0.0224, "nulls": ulp_nulls},
        tmp_path / "ulp_placebo.png",
        language="zh",
        scale=100.0,
        size=(6.5, 4.0),
    )
    assert (tmp_path / "ulp_placebo.png").exists()

    # Saved report includes request metadata
    saved = client.get(f"/api/reports/{four_body['slug']}")
    assert saved.status_code == 200
    assert saved.json()["request"]["source"] == "esg_guide_20240412"

    # Factor template download & factor CSV upload -> ff5 run in akshare mode
    tpl = client.get(f"/api/reports/{four_body['slug']}/download/factor_template")
    assert tpl.status_code == 200
    assert "mkt,smb,hml" in tpl.text

    factor_csv = pd.DataFrame(
        {
            "date": dates.strftime("%Y-%m-%d"),
            "mkt": mkt_ret,
            "smb": rng.normal(0.0, 0.005, size=len(dates)),
            "hml": rng.normal(0.0, 0.005, size=len(dates)),
            "rmw": rng.normal(0.0, 0.004, size=len(dates)),
            "cma": rng.normal(0.0, 0.004, size=len(dates)),
            "umd": rng.normal(0.0, 0.005, size=len(dates)),
            "rf": np.full(len(dates), 0.00008),
        }
    ).to_csv(index=False)

    up = client.post(
        "/api/factors/upload",
        files={"file": ("factors.csv", factor_csv.encode("utf-8"), "text/csv")},
    )
    assert up.status_code == 200, up.text
    up_data = up.json()
    assert set(up_data["supported_models"]) == {"ff3", "ff5", "carhart"}

    ff5_res = client.post(
        "/api/studies/run",
        json={
            "source": "custom",
            "market_mode": "akshare",
            "model": "ff5",
            "factors": up_data["factors"],
            "run_placebo": False,
            "placebo_draws": 0,
            "events": [
                {"code": "600519", "event_date": "2023-07-13", "firm_name": "贵州茅台", "industry": "食品饮料"},
                {"code": "601318", "event_date": "2023-07-13", "firm_name": "中国平安", "industry": "非银金融"},
            ],
        },
    )
    assert ff5_res.status_code == 200, ff5_res.text
    assert ff5_res.json()["payload"]["kpis"]["n_events"] == 2
