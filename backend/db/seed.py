"""Idempotent database seeder for RBAC roles, permissions, settings, and env-based SUPER_ADMIN."""

from __future__ import annotations

import logging
from typing import Dict, List

from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.security import hash_password
from backend.db.base import SessionLocal, create_all_tables
from backend.db.models import Permission, Role, SystemSetting, User

logger = logging.getLogger("nexus.seed")

PERMISSIONS: List[tuple[str, str]] = [
    ("detection:run", "Run image, video, and live object detection"),
    ("detection:read", "Read detection sessions and results"),
    ("detection:delete", "Delete detection sessions and files"),
    ("analytics:read", "View analytics dashboards"),
    ("reports:read", "View and download permitted reports"),
    ("reports:generate", "Generate new PDF, CSV, and JSON reports"),
    ("users:manage", "Create, update, and manage users"),
    ("roles:manage", "Assign and change user roles"),
    ("audit:read", "Inspect security and system audit logs"),
    ("system:manage", "Modify system settings and model configuration"),
]

ROLE_PERMISSIONS: Dict[str, List[str]] = {
    "SUPER_ADMIN": [p[0] for p in PERMISSIONS],
    "ADMIN": [
        "detection:run",
        "detection:read",
        "detection:delete",
        "analytics:read",
        "reports:read",
        "reports:generate",
        "users:manage",
        "audit:read",
    ],
    "OPERATOR": [
        "detection:run",
        "detection:read",
        "detection:delete",
        "analytics:read",
        "reports:read",
        "reports:generate",
    ],
    "VIEWER": [
        "detection:read",
        "analytics:read",
        "reports:read",
    ],
}

ROLE_DESCRIPTIONS: Dict[str, str] = {
    "SUPER_ADMIN": "Full platform control including users, roles, audit logs, and system settings.",
    "ADMIN": "User management within scope, detection oversight, analytics, and reports.",
    "OPERATOR": "Run live, image, and video detections; manage own sessions and reports.",
    "VIEWER": "Read-only access to permitted dashboards, history, analytics, and reports.",
}

DEFAULT_APP_SETTINGS = {
    "default_confidence": settings.DEFAULT_CONFIDENCE,
    "default_iou": settings.DEFAULT_IOU,
    "default_imgsz": settings.DEFAULT_IMGSZ,
    "default_allowed_classes": (
        []
        if settings.DEFAULT_ALLOWED_CLASSES.lower() == "all"
        else [c.strip() for c in settings.DEFAULT_ALLOWED_CLASSES.split(",") if c.strip()]
    ),
    "frame_width": settings.FRAME_WIDTH,
    "frame_height": settings.FRAME_HEIGHT,
    "cam_index": settings.CAM_INDEX,
    "max_history_records": settings.MAX_HISTORY_RECORDS,
    "temp_file_ttl_hours": settings.TEMP_FILE_TTL_HOURS,
    "theme": "dark",
}


def seed_database(db: Session) -> None:
    """Populate roles, permissions, role mappings, default settings, and optional bootstrap admin."""
    perm_map: Dict[str, Permission] = {}
    for pname, pdesc in PERMISSIONS:
        perm = db.query(Permission).filter(Permission.name == pname).first()
        if not perm:
            perm = Permission(name=pname, description=pdesc)
            db.add(perm)
            db.flush()
        perm_map[pname] = perm

    role_map: Dict[str, Role] = {}
    for rname, rdesc in ROLE_DESCRIPTIONS.items():
        role = db.query(Role).filter(Role.name == rname).first()
        if not role:
            role = Role(name=rname, description=rdesc)
            db.add(role)
            db.flush()
        desired_perms = [perm_map[p] for p in ROLE_PERMISSIONS[rname]]
        existing_names = {p.name for p in role.permissions}
        for p in desired_perms:
            if p.name not in existing_names:
                role.permissions.append(p)
        role_map[rname] = role

    if not db.query(SystemSetting).filter(SystemSetting.key == "app_settings").first():
        db.add(SystemSetting(key="app_settings", value_json=DEFAULT_APP_SETTINGS))

    # Bootstrap initial SUPER_ADMIN strictly from environment variables (never hardcoded)
    if settings.BOOTSTRAP_ADMIN_EMAIL and settings.BOOTSTRAP_ADMIN_PASSWORD:
        admin = db.query(User).filter(User.email == settings.BOOTSTRAP_ADMIN_EMAIL).first()
        if not admin:
            admin = User(
                email=settings.BOOTSTRAP_ADMIN_EMAIL,
                full_name=settings.BOOTSTRAP_ADMIN_NAME or "Platform Administrator",
                password_hash=hash_password(settings.BOOTSTRAP_ADMIN_PASSWORD),
                is_active=True,
                is_verified=True,
                roles=[role_map["SUPER_ADMIN"]],
            )
            db.add(admin)
            logger.info("Bootstrapped SUPER_ADMIN account for %s", settings.BOOTSTRAP_ADMIN_EMAIL)

    db.commit()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    create_all_tables()
    with SessionLocal() as session:
        seed_database(session)
    print("Database seeded successfully.")
