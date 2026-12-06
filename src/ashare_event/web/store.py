"""SQLite snapshot persistence for saved studies and background jobs."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_LOCK = threading.Lock()


def storage_root(repo_root: Path | None = None) -> Path:
    custom = os.environ.get("ASHARE_STORAGE_DIR")
    if custom:
        path = Path(custom)
    else:
        base = repo_root or Path(__file__).resolve().parents[3]
        path = base / "data" / "storage"
    path.mkdir(parents=True, exist_ok=True)
    return path


def db_path(repo_root: Path | None = None) -> Path:
    return storage_root(repo_root) / "eflab.db"


def _connect(repo_root: Path | None = None) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path(repo_root)), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    return conn


def init_db(repo_root: Path | None = None) -> None:
    with _LOCK:
        with _connect(repo_root) as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS reports (
                    slug TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    source TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    robustness_json TEXT,
                    request_json TEXT,
                    zip_path TEXT
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS jobs (
                    job_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    progress_json TEXT NOT NULL,
                    slug TEXT,
                    error TEXT,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.commit()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_slug(prefix: str = "ef") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def save_report(
    *,
    slug: str,
    title: str,
    source: str,
    payload: dict[str, Any],
    request_data: dict[str, Any] | None = None,
    zip_bytes: bytes | None = None,
    robustness: dict[str, Any] | None = None,
    repo_root: Path | None = None,
) -> dict[str, Any]:
    init_db(repo_root)
    created_at = str(payload.get("meta", {}).get("created_at") or _utc_now())
    zip_path_str: str | None = None
    if zip_bytes is not None:
        zdir = storage_root(repo_root) / "zips"
        zdir.mkdir(parents=True, exist_ok=True)
        zfile = zdir / f"{slug}.zip"
        zfile.write_bytes(zip_bytes)
        zip_path_str = str(zfile)
    payload_json = json.dumps(payload, ensure_ascii=False)
    rob_json = json.dumps(robustness, ensure_ascii=False) if robustness is not None else None
    req_json = json.dumps(request_data, ensure_ascii=False) if request_data is not None else None
    with _LOCK:
        with _connect(repo_root) as conn:
            conn.execute(
                """
                INSERT INTO reports (slug, title, source, created_at, payload_json, robustness_json, request_json, zip_path)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(slug) DO UPDATE SET
                    title = excluded.title,
                    source = excluded.source,
                    created_at = excluded.created_at,
                    payload_json = excluded.payload_json,
                    robustness_json = COALESCE(excluded.robustness_json, reports.robustness_json),
                    request_json = COALESCE(excluded.request_json, reports.request_json),
                    zip_path = COALESCE(excluded.zip_path, reports.zip_path)
                """,
                (slug, title, source, created_at, payload_json, rob_json, req_json, zip_path_str),
            )
            conn.commit()
    return {
        "slug": slug,
        "title": title,
        "source": source,
        "created_at": created_at,
    }


def get_report(slug: str, repo_root: Path | None = None) -> dict[str, Any] | None:
    init_db(repo_root)
    with _LOCK:
        with _connect(repo_root) as conn:
            row = conn.execute("SELECT * FROM reports WHERE slug = ?", (slug,)).fetchone()
    if row is None:
        return None
    return {
        "slug": row["slug"],
        "title": row["title"],
        "source": row["source"],
        "created_at": row["created_at"],
        "payload": json.loads(row["payload_json"]),
        "robustness": json.loads(row["robustness_json"]) if row["robustness_json"] else None,
        "request": json.loads(row["request_json"]) if row["request_json"] else None,
        "zip_path": row["zip_path"],
    }


def update_report_payload(
    slug: str,
    payload: dict[str, Any],
    *,
    zip_bytes: bytes | None = None,
    repo_root: Path | None = None,
) -> None:
    init_db(repo_root)
    zip_path_str: str | None = None
    if zip_bytes is not None:
        zdir = storage_root(repo_root) / "zips"
        zdir.mkdir(parents=True, exist_ok=True)
        zfile = zdir / f"{slug}.zip"
        zfile.write_bytes(zip_bytes)
        zip_path_str = str(zfile)
    payload_json = json.dumps(payload, ensure_ascii=False)
    with _LOCK:
        with _connect(repo_root) as conn:
            if zip_path_str:
                conn.execute(
                    "UPDATE reports SET payload_json = ?, zip_path = ? WHERE slug = ?",
                    (payload_json, zip_path_str, slug),
                )
            else:
                conn.execute(
                    "UPDATE reports SET payload_json = ? WHERE slug = ?",
                    (payload_json, slug),
                )
            conn.commit()


def save_robustness(slug: str, robustness: dict[str, Any], repo_root: Path | None = None) -> None:
    init_db(repo_root)
    rob_json = json.dumps(robustness, ensure_ascii=False)
    with _LOCK:
        with _connect(repo_root) as conn:
            conn.execute(
                "UPDATE reports SET robustness_json = ? WHERE slug = ?",
                (rob_json, slug),
            )
            conn.commit()


def list_recent_reports(limit: int = 20, repo_root: Path | None = None) -> list[dict[str, Any]]:
    init_db(repo_root)
    with _LOCK:
        with _connect(repo_root) as conn:
            rows = conn.execute(
                "SELECT slug, title, source, created_at, payload_json FROM reports ORDER BY created_at DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
    items = []
    for row in rows:
        try:
            payload = json.loads(row["payload_json"])
            kpis = payload.get("kpis", {})
            meta = payload.get("meta", {})
        except Exception:
            kpis = {}
            meta = {}
        items.append(
            {
                "slug": row["slug"],
                "title": row["title"],
                "source": row["source"],
                "created_at": row["created_at"],
                "n_events": kpis.get("n_events"),
                "mean_car_pp": kpis.get("mean_car_pp"),
                "stars": kpis.get("stars", ""),
                "model": meta.get("model", "market"),
                "simulated": bool(meta.get("simulated", False)),
            }
        )
    return items


def save_job(
    job_id: str,
    status: str,
    progress: dict[str, Any],
    *,
    slug: str | None = None,
    error: str | None = None,
    repo_root: Path | None = None,
) -> None:
    init_db(repo_root)
    with _LOCK:
        with _connect(repo_root) as conn:
            conn.execute(
                """
                INSERT INTO jobs (job_id, status, progress_json, slug, error, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(job_id) DO UPDATE SET
                    status = excluded.status,
                    progress_json = excluded.progress_json,
                    slug = COALESCE(excluded.slug, jobs.slug),
                    error = excluded.error
                """,
                (job_id, status, json.dumps(progress, ensure_ascii=False), slug, error, _utc_now()),
            )
            conn.commit()


def get_job(job_id: str, repo_root: Path | None = None) -> dict[str, Any] | None:
    init_db(repo_root)
    with _LOCK:
        with _connect(repo_root) as conn:
            row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
    if row is None:
        return None
    return {
        "job_id": row["job_id"],
        "status": row["status"],
        "progress": json.loads(row["progress_json"]),
        "slug": row["slug"],
        "error": row["error"],
        "created_at": row["created_at"],
    }
