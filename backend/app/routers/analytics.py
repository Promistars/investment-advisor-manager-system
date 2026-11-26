import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

import db_manager as db
from app.deps import get_authenticated_user, get_current_user, require_mutable_user
from app.services import auth_store, report_sharing
from app.services import analytics_service as svc

router = APIRouter(tags=["analytics"])
_share_bearer = HTTPBearer(auto_error=False)


@router.get("/accounts/{account_name}/dashboard")
def account_dashboard(
    account_name: str,
    view: str = Query("monthly"),
    custom_start: str | None = None,
    custom_end: str | None = None,
    user: str = Depends(get_current_user),
):
    if not db.get_account_id(user, account_name):
        raise HTTPException(status_code=404, detail="Account not found")
    cs = date.fromisoformat(custom_start) if custom_start else None
    ce = date.fromisoformat(custom_end) if custom_end else None
    vm = view if view in ("monthly", "quarterly", "yearly", "custom", "inception") else "monthly"
    try:
        return svc.compute_dashboard(
            user,
            account_name,
            view=vm,  # type: ignore[arg-type]
            client_mode=False,
            custom_start=cs,
            custom_end=ce,
            include_admin=True,
        )
    except FileNotFoundError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/client/reports")
def list_client_reports(user: str = Depends(get_authenticated_user)):
    return auth_store.client_reports(user)


@router.get("/public/client/{username}/{account_name}/dashboard", include_in_schema=False)
@router.get("/client/{username}/{account_name}/dashboard")
def client_dashboard(
    username: str,
    account_name: str,
    view: str = Query("monthly"),
    custom_start: str | None = None,
    custom_end: str | None = None,
    user: str = Depends(get_authenticated_user),
):
    role = auth_store.role_for(user)
    own_preview = role in {'admin', 'demo'} and user == username
    granted_report = {'username': username, 'account_name': account_name} in auth_store.client_reports(user)
    if not (own_preview or granted_report) or not db.get_account_id(username, account_name):
        raise HTTPException(status_code=404, detail="Account not found")
    return _client_dashboard(username, account_name, view, custom_start, custom_end)


def _shareable_account_id(account_name: str, user: str = Depends(require_mutable_user)) -> int:
    account = db.get_account_meta(user, account_name)
    if not account or account['account_kind'] != 'managed':
        raise HTTPException(status_code=404, detail="Account not found")
    return account['id']


@router.get("/accounts/{account_name}/report-link")
def report_link_status(account_id: int = Depends(_shareable_account_id)):
    return report_sharing.link_status(account_id)


@router.post("/accounts/{account_name}/report-link", status_code=201)
def generate_report_link(account_id: int = Depends(_shareable_account_id)):
    return {"token": report_sharing.issue_link(account_id)}


class RestoreReportLink(BaseModel):
    token: str = Field(min_length=22, max_length=43)


@router.put("/accounts/{account_name}/report-link")
def restore_report_link(payload: RestoreReportLink, account_id: int = Depends(_shareable_account_id)):
    if not report_sharing.restore_link(account_id, payload.token):
        raise HTTPException(status_code=404, detail="Report link does not match this account")
    return {"active": True, "token": payload.token}


@router.delete("/accounts/{account_name}/report-link", status_code=204)
def revoke_report_link(account_id: int = Depends(_shareable_account_id)):
    report_sharing.revoke_link(account_id)


@router.get("/shared-report/dashboard")
def shared_report_dashboard(
    view: str = Query("monthly"),
    custom_start: str | None = None,
    custom_end: str | None = None,
    credentials: HTTPAuthorizationCredentials | None = Depends(_share_bearer),
):
    account = report_sharing.shared_account(credentials.credentials if credentials else None)
    if not account:
        raise HTTPException(status_code=404, detail="Report link is invalid or inactive")
    result = _client_dashboard(*account, view, custom_start, custom_end)
    result.pop("username", None)
    if result.get("commentary"):
        result["commentary"]["html"] = report_sharing.shared_commentary(result["commentary"]["html"])
    return result


def _client_dashboard(username, account_name, view, custom_start, custom_end):
    vm = view if view in ("monthly", "quarterly", "yearly", "custom", "inception") else "monthly"
    try:
        cs = date.fromisoformat(custom_start) if custom_start else None
        ce = date.fromisoformat(custom_end) if custom_end else None
        return svc.compute_dashboard(
            username,
            account_name,
            view=vm,  # type: ignore[arg-type]
            client_mode=True,
            custom_start=cs,
            custom_end=ce,
            include_admin=False,
        )
    except FileNotFoundError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
