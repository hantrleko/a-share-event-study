"""Price panels from AKShare, a local file, or an in-memory frame.

Raw downloads are write-once. A later request that falls outside the
cached date range raises, instead of overwriting data/raw.
"""

from __future__ import annotations

import inspect
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

DATE_NAMES = {"日期", "date", "交易日", "time"}
CLOSE_NAMES = {"收盘", "close", "收盘价"}


class MarketDataError(RuntimeError):
    """Prices could not be loaded or the raw cache does not cover the sample."""


_MEMORY: dict[str, tuple] = {}
_MEMORY_LOCK = threading.Lock()
_EM_COOLDOWN_LOCK = threading.Lock()
_EM_COOLDOWN_UNTIL = 0.0
_EM_RATE_LIMIT_MARKERS = (
    "限流",
    "断开了连接",
    "remotedisconnected",
    "connection aborted",
    "connectionreseterror",
    "max retries exceeded",
    "timed out",
)


def normalize_ohlc(frame: pd.DataFrame, code: str | None = None) -> pd.DataFrame:
    rename = {}
    for column in frame.columns:
        key = str(column).strip()
        if key.lower() in DATE_NAMES or key in DATE_NAMES:
            rename[column] = "date"
        elif key.lower() in CLOSE_NAMES or key in CLOSE_NAMES:
            rename[column] = "close"
    out = frame.rename(columns=rename)
    if "date" not in out.columns or "close" not in out.columns:
        raise MarketDataError(f"无法识别行情列：{list(frame.columns)}")
    out["date"] = pd.to_datetime(out["date"]).dt.normalize()
    out["close"] = pd.to_numeric(out["close"], errors="coerce")
    out = out.dropna(subset=["date", "close"])
    out = out.loc[out["close"] > 0].copy()
    if code is not None:
        out["code"] = code
    keep = ["date", "close"] if code is None else ["code", "date", "close"]
    return out[keep].drop_duplicates(subset=keep[:2] if code is None else ["code", "date"])


def _ymd(value) -> str:
    return pd.Timestamp(value).strftime("%Y%m%d")


def _retry(action, label: str):
    """Retry transient download errors. An explicit empty response is not retried."""
    last = None
    for attempt in range(3):
        try:
            return action()
        except MarketDataError:
            raise
        except Exception as exc:
            last = exc
            if attempt == 2:
                break
            time.sleep(0.8 * (attempt + 1))
    raise MarketDataError(f"{label} 连续 3 次没有成功：{last}")


def resolve_ak_callable(ak_module, *names: str):
    """Return the first available AKShare callable from *names (newest name first)."""
    fn = _first_ak_callable(ak_module, *names)
    if fn is not None:
        return fn
    raise MarketDataError(f"当前安装的 AKShare 版本不支持以下任一接口：{', '.join(names)}")


def _first_ak_callable(ak_module, *names: str):
    for name in names:
        fn = getattr(ak_module, name, None)
        if callable(fn):
            return fn
    return None


def _em_in_cooldown() -> bool:
    with _EM_COOLDOWN_LOCK:
        return time.monotonic() < _EM_COOLDOWN_UNTIL


def _mark_em_cooldown(seconds: float = 600.0) -> None:
    global _EM_COOLDOWN_UNTIL
    with _EM_COOLDOWN_LOCK:
        _EM_COOLDOWN_UNTIL = max(_EM_COOLDOWN_UNTIL, time.monotonic() + seconds)


def _is_rate_limit_error(exc: Exception) -> bool:
    detail = f"{type(exc).__name__}: {exc}".lower()
    return any(marker in detail for marker in _EM_RATE_LIMIT_MARKERS)


def _prefixed_stock_symbol(code: str) -> str:
    digits = "".join(ch for ch in str(code).strip() if ch.isdigit()).zfill(6)[-6:]
    if digits.startswith(("4", "8", "92")):
        return f"bj{digits}"
    if digits.startswith(("5", "6", "9")):
        return f"sh{digits}"
    return f"sz{digits}"


def _prefixed_index_symbol(symbol: str) -> str:
    text = str(symbol).strip()
    lowered = text.lower()
    if lowered.startswith(("sh", "sz", "csi")):
        return lowered
    digits = "".join(ch for ch in text if ch.isdigit()).zfill(6)[-6:]
    return f"sz{digits}" if digits.startswith("399") else f"sh{digits}"


def _source_order() -> tuple[str, ...]:
    pref = os.environ.get("ASHARE_MARKET_SOURCE", "auto").strip().lower()
    if pref == "tx":
        return ("tx", "sina", "em")
    if pref == "sina":
        return ("sina", "tx", "em")
    return ("em", "tx", "sina")


def _call_with_supported_kwargs(fn, **kwargs):
    sig = inspect.signature(fn)
    if any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()):
        return fn(**kwargs)
    accepted = {k: v for k, v in kwargs.items() if k in sig.parameters}
    return fn(**accepted)


def _filter_date_window(frame: pd.DataFrame, start: str, end: str) -> pd.DataFrame:
    start_ts = pd.Timestamp(start).normalize()
    end_ts = pd.Timestamp(end).normalize()
    mask = (frame["date"] >= start_ts) & (frame["date"] <= end_ts)
    return frame.loc[mask].copy()


def _fetch_with_fallback(
    ak_module,
    specs: dict[str, tuple[tuple[str, ...], dict]],
    normalizer,
    start: str,
    end: str,
    missing_msg: str,
    empty_msg: str,
) -> pd.DataFrame:
    order = _source_order()
    has_non_em = any(_first_ak_callable(ak_module, *specs[s][0]) is not None for s in order if s != "em")
    found_any_callable = False
    errors: list[str] = []

    for source in order:
        names, kwargs = specs[source]
        fetcher = _first_ak_callable(ak_module, *names)
        if fetcher is None:
            continue
        if source == "em" and _em_in_cooldown() and has_non_em:
            continue
        found_any_callable = True
        try:
            frame = _call_with_supported_kwargs(fetcher, **kwargs)
        except Exception as exc:
            if source == "em" and _is_rate_limit_error(exc):
                _mark_em_cooldown()
            errors.append(f"{source}: {exc}")
            continue
        if frame is not None and not frame.empty:
            out = _filter_date_window(normalizer(frame), start, end)
            if not out.empty:
                return out
        errors.append(f"{source}: 空行情")

    if not found_any_callable:
        raise MarketDataError(missing_msg)
    if errors:
        raise RuntimeError("；".join(errors))
    raise MarketDataError(empty_msg)


def fetch_stock(code: str, start: str, end: str, adjust: str) -> pd.DataFrame:
    prefixed = _prefixed_stock_symbol(code)
    specs = {
        "em": (
            ("stock_zh_a_hist_em", "stock_zh_a_hist"),
            {"symbol": code, "period": "daily", "start_date": start, "end_date": end, "adjust": adjust},
        ),
        "tx": (
            ("stock_zh_a_hist_tx",),
            {"symbol": prefixed, "start_date": start, "end_date": end, "adjust": adjust},
        ),
        "sina": (
            ("stock_zh_a_hist_sina", "stock_zh_a_daily"),
            {"symbol": prefixed, "period": "daily", "start_date": start, "end_date": end, "adjust": adjust},
        ),
    }

    def once():
        import akshare as ak

        return _fetch_with_fallback(
            ak,
            specs,
            lambda frame: normalize_ohlc(frame, code=code),
            start,
            end,
            "当前安装的 AKShare 版本不支持个股历史行情接口。",
            f"AKShare 没有返回 {code} 的行情。",
        )

    return _retry(once, f"{code} 行情")


def fetch_index(symbol: str, start: str, end: str) -> pd.DataFrame:
    prefixed = _prefixed_index_symbol(symbol)
    specs = {
        "em": (
            ("index_zh_hist_em", "index_zh_a_hist"),
            {"symbol": symbol, "period": "daily", "start_date": start, "end_date": end},
        ),
        "tx": (
            ("index_zh_daily_tx", "stock_zh_index_daily_tx"),
            {"symbol": prefixed, "start_date": start, "end_date": end},
        ),
        "sina": (
            ("index_zh_daily_sina", "stock_zh_index_daily"),
            {"symbol": prefixed, "start_date": start, "end_date": end},
        ),
    }

    def once():
        import akshare as ak

        return _fetch_with_fallback(
            ak,
            specs,
            normalize_ohlc,
            start,
            end,
            "当前安装的 AKShare 版本不支持指数历史行情接口。",
            f"AKShare 没有返回指数 {symbol} 的行情。",
        )

    return _retry(once, f"指数 {symbol}")


def resolve_raw_dir(root: Path) -> Path:
    """Raw cache directory. ASHARE_RAW_DIR can point at a persistent volume."""
    override = os.environ.get("ASHARE_RAW_DIR", "").strip()
    if override:
        return Path(override)
    return Path(root) / "data" / "raw"


def _extend_enabled() -> bool:
    return os.environ.get("ASHARE_EXTEND_CACHE", "").strip().lower() in {"1", "true", "yes"}


def _find_column(frame: pd.DataFrame, names: set[str]):
    wanted = {name.lower() for name in names}
    for column in frame.columns:
        key = str(column).strip()
        if key in names or key.lower() in wanted:
            return column
    return None


def _meta_covers(meta: dict, start_ts, end_ts, adjust: str | None) -> bool:
    cached_start = pd.Timestamp(meta.get("start", "1900-01-01"))
    cached_end = pd.Timestamp(meta.get("end", "1900-01-01"))
    if not (cached_start <= start_ts and cached_end >= end_ts):
        return False
    if adjust is None:
        return True
    return meta.get("adjust") == adjust


def _remember(path: Path, start_ts, end_ts, adjust, frame: pd.DataFrame) -> None:
    with _MEMORY_LOCK:
        _MEMORY[str(Path(path).resolve())] = (pd.Timestamp(start_ts), pd.Timestamp(end_ts), adjust, frame.copy())


def _recall(path: Path, start_ts, end_ts, adjust: str | None) -> pd.DataFrame | None:
    with _MEMORY_LOCK:
        item = _MEMORY.get(str(Path(path).resolve()))
    if item is None:
        return None
    cached_start, cached_end, cached_adjust, frame = item
    if not (cached_start <= start_ts and cached_end >= end_ts):
        return None
    if adjust is not None and cached_adjust != adjust:
        return None
    return frame.copy()


def _load_if_covers(path: Path, start_ts, end_ts, adjust: str | None) -> pd.DataFrame | None:
    remembered = _recall(path, start_ts, end_ts, adjust)
    if remembered is not None:
        return remembered
    if not path.exists():
        return None
    meta_path = path.with_suffix(".json")
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    if not _meta_covers(meta, start_ts, end_ts, adjust):
        return None
    frame = _read_cache(path)
    frame["date"] = pd.to_datetime(frame["date"])
    _remember(path, meta.get("start", start_ts), meta.get("end", end_ts), meta.get("adjust"), frame)
    return frame.copy()


def _read_cache(path: Path) -> pd.DataFrame:
    if path.suffix == ".parquet":
        return pd.read_parquet(path)
    return pd.read_csv(path, parse_dates=["date"])


def _write_cache(frame: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        raise MarketDataError(f"原始行情已存在，拒绝覆盖：{path}")
    frame.to_parquet(path, index=False)


def _coverage_error(path: Path, have: dict, start, end, adjust: str | None) -> None:
    raise MarketDataError(
        "原始缓存的区间或复权方式盖不住这次样本，脚本不会改写 data/raw。"
        f"文件：{path}。已有 {have}。本次需要 {start} 至 {end}，adjust={adjust}。"
        "请把旧文件移出 data/raw 后再下载。"
    )


def _read_meta(path: Path) -> dict:
    meta_path = path.with_suffix(".json")
    if not meta_path.exists():
        return {}
    return json.loads(meta_path.read_text(encoding="utf-8"))


def _store_download(frame: pd.DataFrame, path: Path, start_ts, end_ts, adjust, symbol: str) -> None:
    """Write a new cache file. An existing file is never replaced."""
    _write_cache(frame, path)
    path.with_suffix(".json").write_text(
        json.dumps(_meta(start_ts, end_ts, adjust, len(frame), symbol), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    _remember(path, start_ts, end_ts, adjust, frame)


def _cached_or_fetch(path: Path, start_ts, end_ts, adjust, symbol: str, fetch) -> tuple[pd.DataFrame, bool]:
    """Return prices and whether they came from cache. An existing file is never replaced."""
    loaded = _load_if_covers(path, start_ts, end_ts, adjust)
    if loaded is not None:
        return loaded, True
    if path.exists() and not _extend_enabled():
        _coverage_error(path, _read_meta(path), start_ts.date(), end_ts.date(), adjust)
    if path.exists():
        for candidate in sorted(path.parent.glob(f"{path.stem}.*.parquet")):
            loaded = _load_if_covers(candidate, start_ts, end_ts, adjust)
            if loaded is not None:
                return loaded, True
        adj_tag = adjust if adjust else "none"
        side = path.with_name(f"{path.stem}.{_ymd(start_ts)}_{_ymd(end_ts)}_{adj_tag}.parquet")
        frame = fetch()
        if side.exists():
            loaded = _load_if_covers(side, start_ts, end_ts, adjust)
            if loaded is not None:
                return loaded, True
            _coverage_error(side, _read_meta(side), start_ts.date(), end_ts.date(), adjust)
        _store_download(frame, side, start_ts, end_ts, adjust, symbol)
        return frame, False
    frame = fetch()
    _store_download(frame, path, start_ts, end_ts, adjust, symbol)
    return frame, False


def load_or_download_stock(
    code: str,
    start,
    end,
    adjust: str,
    raw_dir: Path,
) -> pd.DataFrame:
    start_ts, end_ts = pd.Timestamp(start).normalize(), pd.Timestamp(end).normalize()
    frame, _hit = _cached_or_fetch(
        raw_dir / "prices" / f"{code}.parquet",
        start_ts,
        end_ts,
        adjust,
        code,
        lambda: fetch_stock(code, _ymd(start_ts), _ymd(end_ts), adjust),
    )
    return frame


def load_or_download_index(symbol: str, start, end, raw_dir: Path) -> pd.DataFrame:
    start_ts, end_ts = pd.Timestamp(start).normalize(), pd.Timestamp(end).normalize()
    frame, _hit = _cached_or_fetch(
        raw_dir / "index" / f"{symbol}.parquet",
        start_ts,
        end_ts,
        None,
        symbol,
        lambda: fetch_index(symbol, _ymd(start_ts), _ymd(end_ts)),
    )
    return frame


def download_cached_market(
    codes: list[str],
    benchmark: str,
    start,
    end,
    adjust: str,
    raw_dir: Path,
    workers: int = 4,
    on_item=None,
) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Download or reuse one file per symbol. ``on_item(done, total, symbol, from_cache)`` runs on the caller thread."""
    start_ts, end_ts = pd.Timestamp(start).normalize(), pd.Timestamp(end).normalize()
    symbols = [str(code).zfill(6)[-6:] for code in codes]
    total = len(symbols) + 1
    stats = {"hit": 0, "miss": 0}
    done = 0
    frames: list[pd.DataFrame] = []

    def _report(symbol: str, hit: bool) -> None:
        nonlocal done
        done += 1
        stats["hit" if hit else "miss"] += 1
        if on_item is not None:
            on_item(done, total, symbol, hit)

    def _stock(code: str) -> tuple[str, pd.DataFrame, bool]:
        frame, hit = _cached_or_fetch(
            raw_dir / "prices" / f"{code}.parquet",
            start_ts,
            end_ts,
            adjust,
            code,
            lambda: fetch_stock(code, _ymd(start_ts), _ymd(end_ts), adjust),
        )
        return code, frame, hit

    if workers <= 1 or len(symbols) <= 1:
        for code in symbols:
            code, frame, hit = _stock(code)
            frames.append(frame)
            _report(code, hit)
    else:
        with ThreadPoolExecutor(max_workers=min(int(workers), len(symbols))) as pool:
            futures = [pool.submit(_stock, code) for code in symbols]
            for future in as_completed(futures):
                code, frame, hit = future.result()
                frames.append(frame)
                _report(code, hit)
    prices = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
    market, hit = _cached_or_fetch(
        raw_dir / "index" / f"{benchmark}.parquet",
        start_ts,
        end_ts,
        None,
        benchmark,
        lambda: fetch_index(benchmark, _ymd(start_ts), _ymd(end_ts)),
    )
    _report(benchmark, hit)
    return prices, market, stats


def read_industry_frame(frame: pd.DataFrame) -> pd.DataFrame:
    industry = _find_column(frame, {"industry", "行业", "所属行业", "申万行业"})
    dated = _find_column(frame, DATE_NAMES)
    close = _find_column(frame, CLOSE_NAMES)
    if industry is None or dated is None or close is None:
        raise MarketDataError("行业指数需要行业、日期、收盘三列。")
    out = pd.DataFrame(
        {
            "industry": frame[industry].astype(str).str.strip(),
            "date": pd.to_datetime(frame[dated], errors="coerce").dt.normalize(),
            "close": pd.to_numeric(frame[close], errors="coerce"),
        }
    ).dropna()
    out = out.loc[out["close"] > 0]
    if out.empty:
        raise MarketDataError("行业指数里没有可用的收盘价。")
    return out.reset_index(drop=True)


def prepare_industry_returns(frame: pd.DataFrame | None) -> dict[str, pd.Series]:
    if frame is None or len(frame) == 0:
        return {}
    clean = frame if {"industry", "date", "close"}.issubset(frame.columns) else read_industry_frame(frame)
    out: dict[str, pd.Series] = {}
    for name, part in clean.groupby(clean["industry"].astype(str), sort=False):
        ordered = part.sort_values("date").drop_duplicates("date")
        out[str(name)] = ordered.set_index("date")["close"].pct_change()
    return out


def read_factor_frame(frame: pd.DataFrame) -> pd.DataFrame:
    dated = _find_column(frame, DATE_NAMES | {"日期"})
    mkt = _find_column(frame, {"mkt", "mkt_rf", "市场", "市场因子"})
    smb = _find_column(frame, {"smb", "规模", "规模因子"})
    hml = _find_column(frame, {"hml", "价值", "价值因子"})
    if dated is None or mkt is None or smb is None or hml is None:
        raise MarketDataError("因子文件至少需要日期、mkt、smb、hml。五因子再加 rmw、cma，Carhart 再加 umd。")
    out = pd.DataFrame(
        {
            "date": pd.to_datetime(frame[dated], errors="coerce").dt.normalize(),
            "mkt": pd.to_numeric(frame[mkt], errors="coerce"),
            "smb": pd.to_numeric(frame[smb], errors="coerce"),
            "hml": pd.to_numeric(frame[hml], errors="coerce"),
        }
    )
    optional = {
        "rmw": {"rmw", "盈利", "盈利因子"},
        "cma": {"cma", "投资", "投资因子"},
        "umd": {"umd", "mom", "动量", "动量因子"},
        "rf": {"rf", "rf_dly", "无风险利率"},
    }
    for name, aliases in optional.items():
        column = _find_column(frame, aliases)
        if column is not None:
            out[name] = pd.to_numeric(frame[column], errors="coerce")
    out = out.dropna(subset=["date", "mkt", "smb", "hml"])
    if out.empty:
        raise MarketDataError("因子文件里没有同时有日期、mkt、smb、hml 的行。")
    return out.drop_duplicates("date").sort_values("date").reset_index(drop=True)


def prepare_factors(frame: pd.DataFrame | None) -> pd.DataFrame | None:
    if frame is None or len(frame) == 0:
        return None
    if {"date", "mkt", "smb", "hml"}.issubset(frame.columns):
        columns = ["date", "mkt", "smb", "hml", *[name for name in ("rmw", "cma", "umd", "rf") if name in frame.columns]]
        out = frame[columns].copy()
        out["date"] = pd.to_datetime(out["date"]).dt.normalize()
        for column in columns:
            if column == "date":
                continue
            out[column] = pd.to_numeric(out[column], errors="coerce")
        return out.dropna(subset=["date", "mkt", "smb", "hml"]).drop_duplicates("date")
    return read_factor_frame(frame)


def _meta(start, end, adjust, rows: int, symbol: str) -> dict:
    version = None
    try:
        import akshare as ak

        version = getattr(ak, "__version__", None)
    except Exception:
        version = None
    return {
        "symbol": symbol,
        "start": str(pd.Timestamp(start).date()),
        "end": str(pd.Timestamp(end).date()),
        "adjust": adjust,
        "rows": rows,
        "akshare": version,
        "downloaded_at": datetime.now(timezone.utc).isoformat(),
    }


def read_price_frame(frame: pd.DataFrame, code: str | None = None) -> pd.DataFrame:
    code_column = next((column for column in frame.columns if str(column).strip() in {"code", "股票代码", "证券代码"}), None)
    if code_column is not None:
        labelled = frame.rename(columns={code_column: "code"})
        pieces = []
        for firm, part in labelled.groupby(labelled["code"].map(lambda value: str(value).zfill(6)[-6:]), sort=False):
            pieces.append(normalize_ohlc(part, code=str(firm)))
        if not pieces:
            raise MarketDataError("行情文件里没有可用的收盘价。")
        return pd.concat(pieces, ignore_index=True)
    return normalize_ohlc(frame, code=code)


def read_price_file(path: Path, code: str | None = None) -> pd.DataFrame:
    if not path.exists():
        raise MarketDataError(f"找不到行情文件：{path}")
    if path.suffix == ".parquet":
        frame = pd.read_parquet(path)
    else:
        frame = pd.read_csv(path)
    return read_price_frame(frame, code=code)


def sample_date_range(events: pd.DataFrame, estimation_left: int, placebo_left: int) -> tuple[pd.Timestamp, pd.Timestamp]:
    """Calendar buffer large enough for the estimation window and in-time placebos."""
    span = int(abs(estimation_left) * 2 + abs(min(placebo_left, 0)) * 2 + 45)
    start = pd.Timestamp(events["event_date"].min()) - pd.Timedelta(days=span)
    end = pd.Timestamp(events["event_date"].max()) + pd.Timedelta(days=45)
    return start.normalize(), end.normalize()
