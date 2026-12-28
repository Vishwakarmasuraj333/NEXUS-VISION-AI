"""Reports management API: 12 report types in PDF, CSV, and JSON backed by real DB queries."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.core.deps import client_ip, is_admin_user, require_permissions
from backend.db.base import SessionLocal, get_db
from backend.db.models import GeneratedReport, User, new_id
from backend.services.audit import log_audit
from backend.services.reports import REPORT_TYPE_MAP, REPORT_TYPES, generate_report_file

router = APIRouter(prefix="/api/v1/reports", tags=["Reports"])


class GenerateReportRequest(BaseModel):
    report_type: str = Field(..., min_length=2, max_length=64)
    format: str = Field(..., pattern="^(pdf|csv|json)$")
    title: Optional[str] = Field(default=None, max_length=200)
    date_from: Optional[str] = None
    date_to: Optional[str] = None


def _parse_opt_dt(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    try:
        dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid date format: {val}")


def _serialize_report(r: GeneratedReport) -> dict:
    return {
        "id": r.id,
        "user_id": r.user_id,
        "report_type": r.report_type,
        "title": r.title,
        "format": r.format,
        "status": r.status,
        "date_from": r.date_from.isoformat() if r.date_from else None,
        "date_to": r.date_to.isoformat() if r.date_to else None,
        "record_count": r.record_count,
        "summary": r.summary_json or {},
        "file_size_bytes": r.file_size_bytes,
        "checksum_sha256": r.checksum_sha256,
        "has_file": bool(r.file_path and Path(r.file_path).exists()),
        "error_message": r.error_message,
        "created_at": r.created_at.isoformat(),
        "completed_at": r.completed_at.isoformat() if r.completed_at else None,
    }


def _bg_generate(report_id: str, actor_email: str, admin: bool) -> None:
    with SessionLocal() as db:
        try:
            generate_report_file(db, report_id, actor_email=actor_email, is_admin=admin)
        except Exception:
            pass


@router.get("/types")
def list_report_types(_user: User = Depends(require_permissions("reports:read"))):
    return {"items": REPORT_TYPES, "formats": ["pdf", "csv", "json"]}


@router.post("/generate", status_code=202)
def generate_report(
    payload: GenerateReportRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    sync: bool = Query(True, description="Generate synchronously for immediate download or asynchronously in background."),
    user: User = Depends(require_permissions("reports:generate")),
    db: Session = Depends(get_db),
):
    meta = REPORT_TYPE_MAP.get(payload.report_type)
    if not meta:
        raise HTTPException(status_code=400, detail=f"Unknown report_type '{payload.report_type}'.")

    d_from = _parse_opt_dt(payload.date_from)
    d_to = _parse_opt_dt(payload.date_to)
    title = (payload.title or meta["name"]).strip()

    report = GeneratedReport(
        id=new_id("rpt"),
        user_id=user.id,
        report_type=payload.report_type,
        title=title,
        format=payload.format,
        status="pending",
        date_from=d_from,
        date_to=d_to,
        filters_json={"report_type": payload.report_type, "date_from": payload.date_from, "date_to": payload.date_to},
    )
    db.add(report)
    db.commit()
    db.refresh(report)

    admin = is_admin_user(user)
    if sync:
        report = generate_report_file(db, report.id, actor_email=user.email, is_admin=admin)
    else:
        background_tasks.add_task(_bg_generate, report.id, user.email, admin)

    log_audit(
        db,
        action="report.generated",
        user_id=user.id,
        actor_email=user.email,
        resource_type="report",
        resource_id=report.id,
        ip_address=client_ip(request),
        details={"report_type": payload.report_type, "format": payload.format, "records": report.record_count},
    )
    return _serialize_report(report)


@router.get("")
def list_reports(
    report_type: Optional[str] = Query(None),
    fmt: Optional[str] = Query(None, alias="format"),
    search: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    user: User = Depends(require_permissions("reports:read")),
    db: Session = Depends(get_db),
):
    q = db.query(GeneratedReport)
    if not is_admin_user(user):
        q = q.filter(GeneratedReport.user_id == user.id)
    if report_type and report_type != "all":
        q = q.filter(GeneratedReport.report_type == report_type)
    if fmt and fmt != "all":
        q = q.filter(GeneratedReport.format == fmt)
    if search and search.strip():
        like = f"%{search.strip()}%"
        q = q.filter(GeneratedReport.title.ilike(like))
    df = _parse_opt_dt(date_from)
    dt = _parse_opt_dt(date_to)
    if df:
        q = q.filter(GeneratedReport.created_at >= df)
    if dt:
        q = q.filter(GeneratedReport.created_at <= dt)
    rows = q.order_by(GeneratedReport.created_at.desc()).limit(limit).all()
    return {"items": [_serialize_report(r) for r in rows]}


@router.get("/{report_id}/preview")
def preview_report(
    report_id: str,
    user: User = Depends(require_permissions("reports:read")),
    db: Session = Depends(get_db),
):
    """Return structured preview data for any generated report without forcing download."""
    import csv as _csv
    import json as _json

    r = db.query(GeneratedReport).filter(GeneratedReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found.")
    if not is_admin_user(user) and r.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied to another user's report.")
    base = _serialize_report(r)
    if r.status != "completed" or not r.file_path or not Path(r.file_path).exists():
        return {**base, "preview_type": "metadata", "columns": [], "rows": []}

    path = Path(r.file_path)
    if r.format == "csv":
        with path.open("r", encoding="utf-8-sig") as f:
            parsed = list(_csv.reader(f))
        return {
            **base,
            "preview_type": "table",
            "columns": parsed[0] if parsed else [],
            "rows": parsed[1:51] if len(parsed) > 1 else [],
        }
    if r.format == "json":
        payload = _json.loads(path.read_text(encoding="utf-8"))
        return {
            **base,
            "preview_type": "json",
            "json_preview": {**payload, "records": (payload.get("records") or [])[:25]},
        }
    return {**base, "preview_type": "pdf"}


@router.get("/{report_id}")
def get_report(
    report_id: str,
    user: User = Depends(require_permissions("reports:read")),
    db: Session = Depends(get_db),
):
    r = db.query(GeneratedReport).filter(GeneratedReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found.")
    if not is_admin_user(user) and r.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied to another user's report.")
    return _serialize_report(r)


@router.get("/{report_id}/download")
def download_report(
    report_id: str,
    user: User = Depends(require_permissions("reports:read")),
    db: Session = Depends(get_db),
):
    r = db.query(GeneratedReport).filter(GeneratedReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found.")
    if not is_admin_user(user) and r.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied to another user's report.")
    if r.status != "completed" or not r.file_path:
        raise HTTPException(status_code=409, detail="Report is not ready for download.")
    path = Path(r.file_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Report file missing on disk.")

    media_map = {
        "pdf": "application/pdf",
        "csv": "text/csv; charset=utf-8",
        "json": "application/json",
    }
    filename = f"nexus_{r.report_type}_{r.id}.{r.format}"
    return FileResponse(path, media_type=media_map.get(r.format, "application/octet-stream"), filename=filename)


@router.delete("/{report_id}")
def delete_report(
    report_id: str,
    request: Request,
    user: User = Depends(require_permissions("reports:generate")),
    db: Session = Depends(get_db),
):
    r = db.query(GeneratedReport).filter(GeneratedReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found.")
    if not is_admin_user(user) and r.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    if r.file_path:
        try:
            Path(r.file_path).unlink(missing_ok=True)
        except OSError:
            pass
    db.delete(r)
    db.commit()
    log_audit(
        db,
        action="report.deleted",
        user_id=user.id,
        actor_email=user.email,
        resource_type="report",
        resource_id=report_id,
        ip_address=client_ip(request),
    )
    return {"deleted": True, "id": report_id}
