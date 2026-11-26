from typing import Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=256)
    password: str = Field(min_length=1, max_length=1024)
    remember: bool = False


class PasswordChangeRequest(BaseModel):
    old_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=12, max_length=1024)


class UserResponse(BaseModel):
    username: str
    role: Literal['admin', 'client', 'demo']
    is_demo: bool = False


class MessageResponse(BaseModel):
    message: str
    ok: bool = True
