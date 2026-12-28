"""Authentication API: register, login, logout, refresh, me, forgot/reset password, login history."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.deps import client_ip, get_current_user
from backend.core.rate_limit import rate_limiter
from backend.core.security import (
    generate_token,
    hash_password,
    hash_token,
    validate_password_strength,
    verify_password,
)
from backend.db.base import get_db
from backend.db.models import AuditLog, PasswordResetToken, Role, User, UserSession, utcnow
from backend.services.audit import log_audit

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=160)
    password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=255)
    new_password: str = Field(..., min_length=8, max_length=128)


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "is_active": user.is_active,
        "is_verified": user.is_verified,
        "roles": user.role_names(),
        "permissions": user.permission_names(),
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
        "created_at": user.created_at.isoformat(),
    }


def _set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    response.set_cookie(
        key=settings.ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    response.set_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/v1/auth",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=settings.ACCESS_COOKIE_NAME, path="/")
    response.delete_cookie(key=settings.REFRESH_COOKIE_NAME, path="/api/v1/auth")


def _issue_session(db: Session, user: User, request: Request, response: Response) -> UserSession:
    access_token = generate_token(32)
    refresh_token = generate_token(40)
    now = utcnow()
    sess = UserSession(
        user_id=user.id,
        access_token_hash=hash_token(access_token),
        refresh_token_hash=hash_token(refresh_token),
        ip_address=client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:500],
        expires_at=now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        refresh_expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(sess)
    user.last_login_at = now
    db.commit()
    db.refresh(sess)
    _set_auth_cookies(response, access_token, refresh_token)
    return sess


def _check_rate(request: Request, bucket: str) -> None:
    ip = client_ip(request)
    ok, retry = rate_limiter.check(f"{bucket}:{ip}", settings.RATE_LIMIT_AUTH_PER_MIN, 60)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many attempts. Please try again in {retry} seconds.",
            headers={"Retry-After": str(retry)},
        )


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    _check_rate(request, "register")
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    valid, msg = validate_password_strength(payload.password)
    if not valid:
        raise HTTPException(status_code=400, detail=msg)

    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    # Self-registered users receive OPERATOR role by default (first user stays OPERATOR unless bootstrapped via env)
    default_role = db.query(Role).filter(Role.name == "OPERATOR").first()
    if not default_role:
        raise HTTPException(status_code=500, detail="Default role configuration is missing.")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
        is_verified=False,
        roles=[default_role],
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    _issue_session(db, user, request, response)
    log_audit(
        db,
        action="auth.register",
        user_id=user.id,
        actor_email=user.email,
        resource_type="user",
        resource_id=user.id,
        ip_address=client_ip(request),
        details={"role": "OPERATOR"},
    )
    return {"user": _serialize_user(user), "message": "Account created successfully."}


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    _check_rate(request, "login")
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()

    if not user or not verify_password(payload.password, user.password_hash):
        log_audit(
            db,
            action="auth.login_failed",
            actor_email=email,
            status="denied",
            ip_address=client_ip(request),
            details={"reason": "invalid_credentials"},
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    if not user.is_active:
        log_audit(
            db,
            action="auth.login_failed",
            user_id=user.id,
            actor_email=email,
            status="denied",
            ip_address=client_ip(request),
            details={"reason": "account_disabled"},
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been disabled.")

    _issue_session(db, user, request, response)
    log_audit(
        db,
        action="auth.login",
        user_id=user.id,
        actor_email=user.email,
        ip_address=client_ip(request),
    )
    return {"user": _serialize_user(user)}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get(settings.ACCESS_COOKIE_NAME)
    if token:
        digest = hash_token(token)
        sess = db.query(UserSession).filter(UserSession.access_token_hash == digest).first()
        if sess:
            sess.revoked = True
            db.commit()
            user = db.query(User).filter(User.id == sess.user_id).first()
            log_audit(
                db,
                action="auth.logout",
                user_id=sess.user_id,
                actor_email=user.email if user else None,
                ip_address=client_ip(request),
            )
    _clear_auth_cookies(response)
    return {"message": "Signed out successfully."}


@router.post("/refresh")
def refresh_session(request: Request, response: Response, db: Session = Depends(get_db)):
    raw_refresh = request.cookies.get(settings.REFRESH_COOKIE_NAME)
    if not raw_refresh:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token missing.")

    digest = hash_token(raw_refresh)
    sess = (
        db.query(UserSession)
        .filter(UserSession.refresh_token_hash == digest, UserSession.revoked == False)  # noqa: E712
        .first()
    )
    now = datetime.now(timezone.utc)
    if not sess:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    exp = sess.refresh_expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        sess.revoked = True
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired.")

    user = db.query(User).filter(User.id == sess.user_id, User.is_active == True).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account unavailable.")

    # Rotate tokens
    new_access = generate_token(32)
    new_refresh = generate_token(40)
    sess.access_token_hash = hash_token(new_access)
    sess.refresh_token_hash = hash_token(new_refresh)
    sess.expires_at = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    sess.refresh_expires_at = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    sess.last_seen_at = now
    db.commit()

    _set_auth_cookies(response, new_access, new_refresh)
    return {"user": _serialize_user(user)}


@router.get("/me")
def get_me(user: User = Depends(get_current_user)):
    return {"user": _serialize_user(user)}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    _check_rate(request, "forgot")
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    dev_token: Optional[str] = None

    if user and user.is_active:
        raw_token = generate_token(32)
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(raw_token),
                expires_at=utcnow() + timedelta(minutes=settings.PASSWORD_RESET_EXPIRE_MINUTES),
            )
        )
        db.commit()
        log_audit(
            db,
            action="auth.password_reset_requested",
            user_id=user.id,
            actor_email=user.email,
            ip_address=client_ip(request),
        )
        if settings.DEV_EXPOSE_RESET_TOKEN and settings.APP_ENV != "production":
            dev_token = raw_token

    resp = {
        "message": "If an account exists for that email, a password reset link has been generated.",
        "email_configured": False,
    }
    if dev_token:
        resp["dev_reset_token"] = dev_token
    return resp


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    _check_rate(request, "reset")
    valid, msg = validate_password_strength(payload.new_password)
    if not valid:
        raise HTTPException(status_code=400, detail=msg)

    digest = hash_token(payload.token.strip())
    rec = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == digest).first()
    now = datetime.now(timezone.utc)
    if not rec or rec.used_at is not None:
        raise HTTPException(status_code=400, detail="Invalid or already used reset token.")
    exp = rec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise HTTPException(status_code=400, detail="Reset token has expired.")

    user = db.query(User).filter(User.id == rec.user_id).first()
    if not user:
        raise HTTPException(status_code=400, detail="User account no longer exists.")

    user.password_hash = hash_password(payload.new_password)
    rec.used_at = now
    # Revoke all active sessions on password reset
    db.query(UserSession).filter(UserSession.user_id == user.id).update({"revoked": True})
    db.commit()

    log_audit(
        db,
        action="auth.password_reset_completed",
        user_id=user.id,
        actor_email=user.email,
        ip_address=client_ip(request),
    )
    return {"message": "Password reset successfully. Please sign in with your new password."}


@router.get("/login-history")
def login_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    logs = (
        db.query(AuditLog)
        .filter(
            AuditLog.user_id == user.id,
            AuditLog.action.in_(["auth.login", "auth.logout", "auth.login_failed", "auth.password_reset_completed"]),
        )
        .order_by(AuditLog.created_at.desc())
        .limit(30)
        .all()
    )
    return {
        "items": [
            {
                "id": l.id,
                "action": l.action,
                "status": l.status,
                "ip_address": l.ip_address,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ]
    }
