from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status

from app.config import settings
from app.demo import DEMO_USERNAME, ensure_demo_user
from app.deps import get_authenticated_user
from app.schemas.auth import LoginRequest, MessageResponse, PasswordChangeRequest, UserResponse
from app.services import auth_store, prefs_service

router = APIRouter(prefix="/auth", tags=["auth"])


def _profile(username: str) -> UserResponse:
    role = auth_store.role_for(username)
    return UserResponse(username=username, role=role, is_demo=role == 'demo')


def _sign_in(
    response: Response,
    username: str,
    remember: bool,
    previous_token: str | None,
    *,
    password_hash: str | None = None,
):
    session = auth_store.start_session(username, remember, previous_token, password_hash=password_hash)
    if not session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    token, max_age = session
    response.set_cookie(
        key=settings.cookie_name,
        value=token,
        httponly=True,
        secure=settings.secure_session_cookie,
        samesite="lax",
        max_age=max_age,
        path=settings.mount_path,
    )


@router.post("/login", response_model=UserResponse)
def login(
    body: LoginRequest,
    response: Response,
    previous_token: str | None = Cookie(default=None, alias=settings.cookie_name),
):
    password_hash = auth_store.authenticated_password_hash(body.username, body.password)
    if not password_hash:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    profile = _profile(body.username)
    if profile.role == 'admin':
        prefs_service.merge_on_login(body.username)
    _sign_in(response, body.username, body.remember, previous_token, password_hash=password_hash)
    return profile


@router.post("/demo", response_model=UserResponse)
def demo_login(
    response: Response,
    previous_token: str | None = Cookie(default=None, alias=settings.cookie_name),
):
    ensure_demo_user()
    _sign_in(response, DEMO_USERNAME, False, previous_token)
    return _profile(DEMO_USERNAME)


@router.post("/logout", response_model=MessageResponse)
def logout(
    response: Response,
    token: str | None = Cookie(default=None, alias=settings.cookie_name),
):
    auth_store.end_session(token)
    response.delete_cookie(settings.cookie_name, path=settings.mount_path)
    return MessageResponse(message="Logged out")


@router.get("/me", response_model=UserResponse)
def me(user: str = Depends(get_authenticated_user)):
    return _profile(user)


@router.put("/password", response_model=MessageResponse)
def change_password(body: PasswordChangeRequest, response: Response, user: str = Depends(get_authenticated_user)):
    if user == DEMO_USERNAME:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Demo mode is read-only")
    if not auth_store.change_password(user, body.old_password, body.new_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password change failed")
    response.delete_cookie(settings.cookie_name, path=settings.mount_path)
    return MessageResponse(message="Password updated")
