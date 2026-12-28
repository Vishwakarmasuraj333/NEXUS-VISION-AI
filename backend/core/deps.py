"""Authentication, session verification, and RBAC dependencies for FastAPI routes & WebSockets."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Callable, Optional

from fastapi import Depends, HTTPException, Request, WebSocket, status
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.security import hash_token
from backend.db.base import get_db
from backend.db.models import User, UserSession, utcnow


def extract_token_from_request(request: Request) -> Optional[str]:
    cookie_token = request.cookies.get(settings.ACCESS_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return None


def resolve_user_by_token(db: Session, token: Optional[str]) -> Optional[tuple[User, UserSession]]:
    if not token:
        return None
    digest = hash_token(token)
    sess = (
        db.query(UserSession)
        .filter(UserSession.access_token_hash == digest, UserSession.revoked == False)  # noqa: E712
        .first()
    )
    if not sess:
        return None
    now = datetime.now(timezone.utc)
    expires = sess.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= now:
        return None
    user = db.query(User).filter(User.id == sess.user_id, User.is_active == True).first()  # noqa: E712
    if not user:
        return None
    sess.last_seen_at = utcnow()
    db.commit()
    return user, sess


def get_optional_user(
    request: Request, db: Session = Depends(get_db)
) -> Optional[User]:
    resolved = resolve_user_by_token(db, extract_token_from_request(request))
    return resolved[0] if resolved else None


def get_current_user(
    request: Request, db: Session = Depends(get_db)
) -> User:
    resolved = resolve_user_by_token(db, extract_token_from_request(request))
    if not resolved:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )
    return resolved[0]


def require_roles(*allowed_roles: str) -> Callable:
    def _dep(user: User = Depends(get_current_user)) -> User:
        user_roles = set(user.role_names())
        if not user_roles.intersection(allowed_roles):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient role privileges for this action.",
            )
        return user
    return _dep


def require_permissions(*required: str) -> Callable:
    def _dep(user: User = Depends(get_current_user)) -> User:
        perms = set(user.permission_names())
        missing = [p for p in required if p not in perms]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {', '.join(missing)}",
            )
        return user
    return _dep


def authenticate_websocket(ws: WebSocket, db: Session) -> Optional[User]:
    token = ws.cookies.get(settings.ACCESS_COOKIE_NAME) or ws.query_params.get("token")
    if not token:
        auth = ws.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            token = auth[7:].strip()
    resolved = resolve_user_by_token(db, token)
    return resolved[0] if resolved else None


def is_admin_user(user: User) -> bool:
    roles = set(user.role_names())
    return bool(roles.intersection({"SUPER_ADMIN", "ADMIN"}))


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return request.client.host if request.client else "unknown"
