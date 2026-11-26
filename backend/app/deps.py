from fastapi import Cookie, Depends, HTTPException, status

from app.config import settings
from app.demo import is_demo_user
from app.services.auth_store import role_for, session_user


def get_authenticated_user(token: str | None = Cookie(default=None, alias=settings.cookie_name)) -> str:
    username = session_user(token)
    if not username:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    return username


def get_current_user(username: str = Depends(get_authenticated_user)) -> str:
    if role_for(username) not in {'admin', 'demo'}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Management access required")
    return username


def get_optional_user(token: str | None = Cookie(default=None, alias=settings.cookie_name)) -> str | None:
    username = session_user(token)
    return username if username and role_for(username) in {'admin', 'demo'} else None


def require_mutable_user(user: str = Depends(get_current_user)) -> str:
    if is_demo_user(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Demo mode is read-only")
    return user
