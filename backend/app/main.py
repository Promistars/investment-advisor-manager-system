import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

os.chdir(ROOT)

import db_manager as db
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.routers import accounts, admin, analytics, auth, commentaries, maintenance, prefs, stocks, trades
from app.services import auth_store, prefs_service

prefs_service.migrate_stored_prefs_file()

db.init_db()
auth_store.initialize_auth()

MOUNT = settings.mount_path.rstrip("/")
API_PREFIX = f"{MOUNT}/api"

app = FastAPI(title=settings.app_name, version=settings.app_version, docs_url=None, redoc_url=None, openapi_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(accounts.router, prefix=API_PREFIX)
app.include_router(trades.router, prefix=API_PREFIX)
app.include_router(admin.router, prefix=API_PREFIX)
app.include_router(analytics.router, prefix=API_PREFIX)
app.include_router(prefs.router, prefix=API_PREFIX)
app.include_router(stocks.router, prefix=API_PREFIX)
app.include_router(commentaries.router, prefix=API_PREFIX)
app.include_router(maintenance.router, prefix=API_PREFIX)


@app.middleware("http")
async def prevent_api_caching(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith(f"{API_PREFIX}/") or path == f"{MOUNT}/shared-report":
        response.headers["Cache-Control"] = "no-store"
    if path == f"{MOUNT}/shared-report" or path == f"{API_PREFIX}/shared-report/dashboard":
        response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.get(f"{API_PREFIX}/health")
def health():
    return {"status": "ok", "version": settings.app_version}


@app.api_route(f"{MOUNT}/", methods=["GET", "HEAD"], include_in_schema=False)
def redirect_to_home(request: Request):
    query = request.url.query
    target = f"{MOUNT}?{query}" if query else MOUNT
    return RedirectResponse(url=target, status_code=302, headers={"Cache-Control": "no-store"})


@app.get("/assets/{asset_path:path}")
def redirect_assets(asset_path: str):
    return RedirectResponse(url=f"{MOUNT}/assets/{asset_path}", status_code=301)


@app.api_route("/r", methods=["GET", "HEAD"], include_in_schema=False)
def short_report(request: Request):
    query = request.url.query
    target = f"{MOUNT}/shared-report"
    return RedirectResponse(target + ("?" + query if query else ""), status_code=302,
                            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@app.get("/login")
def redirect_login():
    return RedirectResponse(url=f"{MOUNT}/login", status_code=302)


@app.get("/account/{rest:path}")
def redirect_account(rest: str):
    return RedirectResponse(url=f"{MOUNT}/account/{rest}", status_code=302)


@app.get("/client/{rest:path}")
def redirect_client(rest: str):
    return RedirectResponse(url=f"{MOUNT}/client/{rest}", status_code=302)


_dist = ROOT / "frontend" / "dist"

if _dist.is_dir():
    app.mount(f"{MOUNT}/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    _favicon = _dist / "favicon.svg"
    if _favicon.is_file():

        @app.get(f"{MOUNT}/favicon.svg")
        def favicon():
            return FileResponse(_favicon)

    @app.api_route(MOUNT, methods=["GET", "HEAD"], include_in_schema=False)
    @app.get(f"{MOUNT}/{{full_path:path}}")
    def spa(full_path: str = ""):
        if full_path.startswith("api/") or full_path.startswith("assets/"):
            raise HTTPException(status_code=404, detail="Not Found")
        index = _dist / "index.html"
        return FileResponse(index, headers={"Cache-Control": "no-store"})
