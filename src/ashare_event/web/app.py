"""FastAPI application factory serving the API, assets, and built React SPA."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from ashare_event import __version__
from ashare_event.web.presets import ensure_default_showcase, repo_root
from ashare_event.web.routes import router as api_router
from ashare_event.web.store import init_db


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    init_db()
    # Warm up instant flagship showcase in background/startup so first visitor gets <50ms load
    ensure_default_showcase()
    yield


def create_app() -> FastAPI:
    root = repo_root()
    app = FastAPI(
        title="EF Lab · A-Share Event Study Terminal",
        version=__version__,
        lifespan=_lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # 1. API routes MUST come before SPA catch-all
    app.include_router(api_router)

    # 2. Brand assets
    assets_dir = root / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="brand-assets")

    # 3. Built Vite React SPA
    dist_dir = root / "frontend" / "dist"
    static_assets = dist_dir / "app-assets"
    if static_assets.exists():
        app.mount("/app-assets", StaticFiles(directory=str(static_assets)), name="spa-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        if dist_dir.exists():
            candidate = (dist_dir / full_path).resolve()
            if (
                full_path
                and candidate.is_file()
                and dist_dir.resolve() in candidate.parents
            ):
                return FileResponse(str(candidate))
            index_file = dist_dir / "index.html"
            if index_file.exists():
                return FileResponse(
                    str(index_file),
                    headers={
                        "Cache-Control": "no-cache, no-store, must-revalidate",
                        "Pragma": "no-cache",
                        "Expires": "0",
                    },
                )
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:40px;'>"
            "<h2>EF Lab V3.0 API Server Running</h2>"
            "<p>Frontend build not found at <code>frontend/dist</code>. Run <code>npm run build</code> in <code>frontend/</code>.</p>"
            "</body></html>",
            status_code=200,
        )

    return app


app = create_app()
