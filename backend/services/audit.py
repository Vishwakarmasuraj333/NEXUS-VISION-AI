"""Structured audit logging service persisting security & operational events."""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from backend.core.security import redact_sensitive
from backend.db.models import AuditLog

logger = logging.getLogger("nexus.audit")


def _sanitize_details(details: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not details:
        return {}
    clean: Dict[str, Any] = {}
    blocked_keys = {"password", "password_hash", "token", "secret", "access_token", "refresh_token", "cookie"}
    for k, v in details.items():
        if k.lower() in blocked_keys:
            clean[k] = "[REDACTED]"
        elif isinstance(v, str):
            clean[k] = redact_sensitive(v)[:500]
        else:
            clean[k] = v
    return clean


def log_audit(
    db: Session,
    *,
    action: str,
    user_id: Optional[str] = None,
    actor_email: Optional[str] = None,
    resource_type: Optional[str] = None,
    resource_id: Optional[str] = None,
    status: str = "success",
    ip_address: Optional[str] = None,
    details: Optional[Dict[str, Any]] = None,
) -> None:
    """Append an immutable audit log record without crashing caller on logging error."""
    try:
        entry = AuditLog(
            user_id=user_id,
            actor_email=actor_email,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            status=status,
            ip_address=ip_address,
            details=_sanitize_details(details),
        )
        db.add(entry)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("Failed to record audit log '%s': %s", action, exc)
