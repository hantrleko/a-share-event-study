"""Railway and local production entrypoint for EF Lab V3.0."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


def main() -> int:
    root = Path(__file__).resolve().parent
    env = os.environ.copy()
    env["PYTHONPATH"] = str(root / "src")
    env.setdefault("ASHARE_EXTEND_CACHE", "1")
    port = env.get("PORT", "8080")

    if env.get("ASHARE_UI", "").strip().lower() == "streamlit":
        command = [
            sys.executable,
            "-m",
            "streamlit",
            "run",
            str(root / "app" / "streamlit_app.py"),
            "--server.port",
            port,
            "--server.address",
            "0.0.0.0",
            "--server.headless",
            "true",
        ]
    else:
        command = [
            sys.executable,
            "-m",
            "uvicorn",
            "ashare_event.web.app:app",
            "--host",
            "0.0.0.0",
            "--port",
            port,
        ]
    return subprocess.call(command, cwd=root, env=env)


if __name__ == "__main__":
    raise SystemExit(main())
