"""FastAPI web backend for EF Lab · A-Share Event Study Terminal V3.0."""

from __future__ import annotations

__all__ = ["create_app"]


def create_app():
    from ashare_event.web.app import create_app as _create_app

    return _create_app()
