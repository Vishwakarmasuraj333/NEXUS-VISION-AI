"""Administration API: RBAC-protected user management, audit logs, system health, and settings."""

from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.core.deps import client_ip, require_permissions, require_roles
from backend.core.security import hash_password, validate_password_strength
from backend.db.base import get_db
from backend.db.models import AuditLog, Role, SystemSetting, User, UserSession
from backend.detector import camera_manager, engine
from backend.routers.auth import _serialize_user
from backend.routers.detection import video_worker
from backend.services.audit import log_audit
from backend.services.monitoring import get_system_health
from backend.services.video_worker import get_ffmpeg_exe

router = APIRouter(prefix="/api/v1/admin", tags=["Administration"])


class CreateUserRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=160)
    password: str = Field(..., min_length=8, max_length=128)
    roles: List[str] = Field(default_factory=lambda: ["OPERATOR"])


class UpdateUserRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    is_active: Optional[bool] = None
    roles: Optional[List[str]] = None


class SystemSettingsPayload(BaseModel):
    default_confidence: float = Field(default=0.25, ge=0.05, le=0.99)
    default_iou: float = Field(default=0.45, ge=0.1, le=0.95)
    default_imgsz: int = Field(default=640, ge=160, le=1280)
    default_allowed_classes: List[str] = []
    frame_width: int = Field(default=640, ge=320, le=1920)
    frame_height: int = Field(default=480, ge=240, le=1080)
    cam_index: int = Field(default=0, ge=0, le=10)
    max_history_records: int = Field(default=1000, ge=50, le=10000)
    temp_file_ttl_hours: int = Field(default=24, ge=1, le=720)
    theme: str = Field(default="dark", pattern="^(dark|light)$")


@router.get("/roles")
def list_roles(_admin: User = Depends(require_permissions("users:manage")), db: Session = Depends(get_db)):
    roles = db.query(Role).order_by(Role.id.asc()).all()
    return {
        "items": [
            {
                "id": r.id,
                "name": r.name,
                "description": r.description,
                "permissions": sorted([p.name for p in r.permissions]),
            }
            for r in roles
        ]
    }


@router.get("/users")
def list_users(
    _admin: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    users = db.query(User).order_by(User.created_at.desc()).all()
    return {"items": [_serialize_user(u) for u in users]}


@router.post("/users", status_code=status.HTTP_201_CREATED)
def create_user(
    payload: CreateUserRequest,
    request: Request,
    admin: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Email is already registered.")
    ok, msg = validate_password_strength(payload.password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)

    # Prevent non-SUPER_ADMIN from assigning SUPER_ADMIN role
    requested_roles = list(dict.fromkeys([r.upper() for r in payload.roles]))
    if "SUPER_ADMIN" in requested_roles and "SUPER_ADMIN" not in admin.role_names():
        raise HTTPException(status_code=403, detail="Only SUPER_ADMIN may assign the SUPER_ADMIN role.")

    role_objs = db.query(Role).filter(Role.name.in_(requested_roles)).all()
    if not role_objs:
        raise HTTPException(status_code=400, detail="No valid roles provided.")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
        is_verified=True,
        roles=role_objs,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    log_audit(
        db,
        action="admin.user_created",
        user_id=admin.id,
        actor_email=admin.email,
        resource_type="user",
        resource_id=user.id,
        ip_address=client_ip(request),
        details={"created_email": user.email, "roles": requested_roles},
    )
    return _serialize_user(user)


@router.patch("/users/{user_id}")
def update_user(
    user_id: str,
    payload: UpdateUserRequest,
    request: Request,
    admin: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    if "SUPER_ADMIN" in target.role_names() and "SUPER_ADMIN" not in admin.role_names():
        raise HTTPException(status_code=403, detail="Only SUPER_ADMIN may modify a SUPER_ADMIN account.")

    changes = {}
    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()
        changes["full_name"] = target.full_name
    if payload.is_active is not None:
        if target.id == admin.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own account.")
        target.is_active = payload.is_active
        changes["is_active"] = payload.is_active
        if not payload.is_active:
            db.query(UserSession).filter(UserSession.user_id == target.id).update({"revoked": True})
    if payload.roles is not None:
        if "SUPER_ADMIN" not in admin.role_names():
            raise HTTPException(status_code=403, detail="Only SUPER_ADMIN may change user roles.")
        role_objs = db.query(Role).filter(Role.name.in_([r.upper() for r in payload.roles])).all()
        if not role_objs:
            raise HTTPException(status_code=400, detail="No valid roles provided.")
        target.roles = role_objs
        changes["roles"] = [r.name for r in role_objs]

    db.commit()
    db.refresh(target)

    log_audit(
        db,
        action="admin.user_updated",
        user_id=admin.id,
        actor_email=admin.email,
        resource_type="user",
        resource_id=target.id,
        ip_address=client_ip(request),
        details=changes,
    )
    return _serialize_user(target)


@router.get("/audit-logs")
def list_audit_logs(
    action: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = Query(100, ge=1, le=500),
    _admin: User = Depends(require_permissions("audit:read")),
    db: Session = Depends(get_db),
):
    q = db.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action.ilike(f"%{action.strip()}%"))
    if status_filter and status_filter != "all":
        q = q.filter(AuditLog.status == status_filter)
    rows = q.order_by(AuditLog.created_at.desc()).limit(limit).all()
    return {
        "items": [
            {
                "id": r.id,
                "user_id": r.user_id,
                "actor_email": r.actor_email,
                "action": r.action,
                "resource_type": r.resource_type,
                "resource_id": r.resource_id,
                "status": r.status,
                "ip_address": r.ip_address,
                "details": r.details,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/system-health")
def system_health(_admin: User = Depends(require_roles("SUPER_ADMIN", "ADMIN"))):
    return get_system_health(
        model_loaded=engine.is_loaded,
        model_loading=engine.model_loading,
        model_error=engine.model_error,
        model_name=engine.model_name,
        device=engine.device,
        active_jobs=video_worker.active_job_count,
        camera_active=camera_manager.active,
        ffmpeg_available=get_ffmpeg_exe() is not None,
    )


@router.get("/settings")
def get_admin_settings(
    _admin: User = Depends(require_roles("SUPER_ADMIN", "ADMIN")),
    db: Session = Depends(get_db),
):
    row = db.query(SystemSetting).filter(SystemSetting.key == "app_settings").first()
    return row.value_json if row else {}


@router.put("/settings")
def update_admin_settings(
    payload: SystemSettingsPayload,
    request: Request,
    admin: User = Depends(require_permissions("system:manage")),
    db: Session = Depends(get_db),
):
    data = payload.model_dump()
    row = db.query(SystemSetting).filter(SystemSetting.key == "app_settings").first()
    if row:
        row.value_json = data
        row.updated_by = admin.id
    else:
        db.add(SystemSetting(key="app_settings", value_json=data, updated_by=admin.id))
    db.commit()
    log_audit(
        db,
        action="admin.settings_updated",
        user_id=admin.id,
        actor_email=admin.email,
        resource_type="system_settings",
        resource_id="app_settings",
        ip_address=client_ip(request),
        details=data,
    )
    return data
