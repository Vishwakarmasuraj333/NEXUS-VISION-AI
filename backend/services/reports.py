"""Real report generation engine (12 report types × PDF / CSV / JSON) using actual DB records."""

from __future__ import annotations

import csv
import json
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image as RLImage, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.security import csv_safe_cell, sha256_file
from backend.db.models import (
    AuditLog,
    DetectedObject,
    DetectionSession,
    GeneratedReport,
    ProcessingJob,
    UploadedFile,
    User,
    utcnow,
)

logger = logging.getLogger("nexus.reports")

REPORT_TYPES: List[Dict[str, str]] = [
    {"id": "detection_session", "name": "Detection Session Report", "description": "Detailed summary of all detection sessions."},
    {"id": "image_detection", "name": "Image Detection Report", "description": "Uploaded image inference sessions and class counts."},
    {"id": "video_processing", "name": "Video Processing Report", "description": "Background video jobs, duration, FPS, and outputs."},
    {"id": "live_camera", "name": "Live Camera Session Report", "description": "Live webcam and RTSP streaming sessions."},
    {"id": "object_classification", "name": "Object Classification Report", "description": "Aggregated counts and mean confidence per class."},
    {"id": "user_activity", "name": "User Activity Report", "description": "Per-user session counts, objects detected, and login activity."},
    {"id": "system_performance", "name": "System Performance Report", "description": "Observed inference latency, FPS, and device usage."},
    {"id": "error_failure", "name": "Error & Processing Failure Report", "description": "Failed detection jobs and authentication/system errors."},
    {"id": "daily_summary", "name": "Daily Summary Report", "description": "Last 24 hours of real platform detection activity."},
    {"id": "weekly_summary", "name": "Weekly Summary Report", "description": "Last 7 days of real platform detection activity."},
    {"id": "monthly_summary", "name": "Monthly Summary Report", "description": "Last 30 days of real platform detection activity."},
    {"id": "custom_analytics", "name": "Custom Analytics Report", "description": "Flexible date-range analytics across all modules."},
]

REPORT_TYPE_MAP = {r["id"]: r for r in REPORT_TYPES}


def _resolve_date_range(
    report_type: str, date_from: Optional[datetime], date_to: Optional[datetime]
) -> Tuple[Optional[datetime], Optional[datetime]]:
    now = datetime.now(timezone.utc)
    if report_type == "daily_summary" and not date_from:
        return now - timedelta(days=1), date_to or now
    if report_type == "weekly_summary" and not date_from:
        return now - timedelta(days=7), date_to or now
    if report_type == "monthly_summary" and not date_from:
        return now - timedelta(days=30), date_to or now
    return date_from, date_to


def collect_report_data(
    db: Session,
    *,
    report_type: str,
    date_from: Optional[datetime],
    date_to: Optional[datetime],
    owner_user_id: Optional[str],
    is_admin: bool,
) -> Tuple[Dict[str, Any], List[str], List[List[Any]], List[Dict[str, Any]], List[Tuple[str, float]]]:
    """Query genuine database records and return (summary, columns, rows, json_records, chart_pairs)."""
    d_from, d_to = _resolve_date_range(report_type, date_from, date_to)

    def _apply_session_filters(q):
        if not is_admin and owner_user_id:
            q = q.filter(DetectionSession.user_id == owner_user_id)
        if d_from:
            q = q.filter(DetectionSession.created_at >= d_from)
        if d_to:
            q = q.filter(DetectionSession.created_at <= d_to)
        return q

    def _session_rows(sessions: List[DetectionSession]):
        cols = ["Session ID", "Type", "Input", "Objects", "Avg Conf (%)", "Latency (ms)", "FPS", "Status", "Created At"]
        rows = []
        json_recs = []
        class_totals: Dict[str, int] = {}
        conf_vals: List[float] = []
        lat_vals: List[float] = []
        for s in sessions:
            for k, v in (s.object_counts or {}).items():
                class_totals[k] = class_totals.get(k, 0) + int(v)
            if s.average_confidence > 0:
                conf_vals.append(float(s.average_confidence) * 100.0)
            if s.latency_ms > 0:
                lat_vals.append(float(s.latency_ms))
            rows.append([
                s.id, s.source_type, s.filename, s.total_objects,
                f"{s.average_confidence * 100:.1f}", f"{s.latency_ms:.1f}",
                f"{s.fps:.1f}", s.status, s.created_at.strftime("%Y-%m-%d %H:%M"),
            ])
            json_recs.append({
                "session_id": s.id,
                "source_type": s.source_type,
                "filename": s.filename,
                "total_objects": s.total_objects,
                "object_counts": s.object_counts,
                "average_confidence_pct": round(s.average_confidence * 100, 2),
                "latency_ms": round(s.latency_ms, 2),
                "fps": round(s.fps, 2),
                "duration_seconds": round(s.duration_seconds, 2),
                "status": s.status,
                "error_message": s.error_message,
                "created_at": s.created_at.isoformat(),
            })
        summary = {
            "total_sessions": len(sessions),
            "total_objects": sum(s.total_objects for s in sessions),
            "mean_confidence_pct": round(sum(conf_vals) / len(conf_vals), 2) if conf_vals else 0.0,
            "mean_latency_ms": round(sum(lat_vals) / len(lat_vals), 2) if lat_vals else 0.0,
            "unique_classes": len(class_totals),
        }
        chart = sorted([(k, float(v)) for k, v in class_totals.items()], key=lambda x: x[1], reverse=True)[:8]
        return summary, cols, rows, json_recs, chart

    if report_type in {"detection_session", "daily_summary", "weekly_summary", "monthly_summary", "custom_analytics"}:
        sessions = _apply_session_filters(db.query(DetectionSession)).order_by(DetectionSession.created_at.desc()).limit(500).all()
        return _session_rows(sessions)

    if report_type == "image_detection":
        sessions = _apply_session_filters(
            db.query(DetectionSession).filter(DetectionSession.source_type == "image")
        ).order_by(DetectionSession.created_at.desc()).limit(500).all()
        return _session_rows(sessions)

    if report_type == "live_camera":
        sessions = _apply_session_filters(
            db.query(DetectionSession).filter(DetectionSession.source_type.in_(["live", "snapshot"]))
        ).order_by(DetectionSession.created_at.desc()).limit(500).all()
        return _session_rows(sessions)

    if report_type == "video_processing":
        q = db.query(ProcessingJob)
        if not is_admin and owner_user_id:
            q = q.filter(ProcessingJob.user_id == owner_user_id)
        if d_from:
            q = q.filter(ProcessingJob.created_at >= d_from)
        if d_to:
            q = q.filter(ProcessingJob.created_at <= d_to)
        jobs = q.order_by(ProcessingJob.created_at.desc()).limit(500).all()
        cols = ["Job ID", "Filename", "Status", "Frames", "Detections", "Proc FPS", "Duration (s)", "Encoder", "Created At"]
        rows = [
            [
                j.id, j.filename, j.status, f"{j.processed_frames}/{j.total_frames}",
                j.total_detections, f"{j.processing_fps:.1f}", f"{j.duration_seconds:.1f}",
                j.encoder or "-", j.created_at.strftime("%Y-%m-%d %H:%M"),
            ]
            for j in jobs
        ]
        json_recs = [
            {
                "job_id": j.id,
                "filename": j.filename,
                "status": j.status,
                "processed_frames": j.processed_frames,
                "total_frames": j.total_frames,
                "total_detections": j.total_detections,
                "processing_fps": round(j.processing_fps, 2),
                "duration_seconds": round(j.duration_seconds, 2),
                "encoder": j.encoder,
                "error_message": j.error_message,
                "created_at": j.created_at.isoformat(),
            }
            for j in jobs
        ]
        status_counts: Dict[str, int] = {}
        for j in jobs:
            status_counts[j.status] = status_counts.get(j.status, 0) + 1
        summary = {
            "total_jobs": len(jobs),
            "completed_jobs": status_counts.get("completed", 0),
            "failed_jobs": status_counts.get("failed", 0),
            "total_detections": sum(j.total_detections for j in jobs),
        }
        chart = [(k, float(v)) for k, v in status_counts.items()]
        return summary, cols, rows, json_recs, chart

    if report_type == "object_classification":
        q = db.query(DetectedObject).join(DetectionSession, DetectedObject.session_id == DetectionSession.id)
        if not is_admin and owner_user_id:
            q = q.filter(DetectionSession.user_id == owner_user_id)
        if d_from:
            q = q.filter(DetectedObject.created_at >= d_from)
        if d_to:
            q = q.filter(DetectedObject.created_at <= d_to)
        objs = q.all()
        agg: Dict[str, Dict[str, float]] = {}
        for o in objs:
            bucket = agg.setdefault(o.class_name, {"count": 0, "conf_sum": 0.0, "min_c": 1.0, "max_c": 0.0})
            bucket["count"] += 1
            bucket["conf_sum"] += float(o.confidence)
            bucket["min_c"] = min(bucket["min_c"], float(o.confidence))
            bucket["max_c"] = max(bucket["max_c"], float(o.confidence))
        sorted_items = sorted(agg.items(), key=lambda x: x[1]["count"], reverse=True)
        cols = ["Object Class", "Total Count", "Mean Conf (%)", "Min Conf (%)", "Max Conf (%)"]
        rows = [
            [
                cname,
                int(v["count"]),
                f"{(v['conf_sum'] / v['count']) * 100:.1f}",
                f"{v['min_c'] * 100:.1f}",
                f"{v['max_c'] * 100:.1f}",
            ]
            for cname, v in sorted_items
        ]
        json_recs = [
            {
                "class_name": cname,
                "count": int(v["count"]),
                "mean_confidence_pct": round((v["conf_sum"] / v["count"]) * 100, 2),
                "min_confidence_pct": round(v["min_c"] * 100, 2),
                "max_confidence_pct": round(v["max_c"] * 100, 2),
            }
            for cname, v in sorted_items
        ]
        summary = {"total_events": len(objs), "unique_classes": len(sorted_items)}
        chart = [(c, float(v["count"])) for c, v in sorted_items[:8]]
        return summary, cols, rows, json_recs, chart

    if report_type == "user_activity":
        users_q = db.query(User)
        if not is_admin and owner_user_id:
            users_q = users_q.filter(User.id == owner_user_id)
        users = users_q.all()
        cols = ["User Email", "Name", "Roles", "Sessions", "Objects Detected", "Last Login"]
        rows = []
        json_recs = []
        chart = []
        for u in users:
            sq = db.query(DetectionSession).filter(DetectionSession.user_id == u.id)
            if d_from:
                sq = sq.filter(DetectionSession.created_at >= d_from)
            if d_to:
                sq = sq.filter(DetectionSession.created_at <= d_to)
            us = sq.all()
            total_obj = sum(x.total_objects for x in us)
            rows.append([
                u.email, u.full_name, ", ".join(u.role_names()), len(us), total_obj,
                u.last_login_at.strftime("%Y-%m-%d %H:%M") if u.last_login_at else "Never",
            ])
            json_recs.append({
                "user_id": u.id,
                "email": u.email,
                "full_name": u.full_name,
                "roles": u.role_names(),
                "sessions": len(us),
                "objects_detected": total_obj,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
            })
            if len(us) > 0:
                chart.append((u.full_name[:12], float(len(us))))
        summary = {"total_users": len(users), "total_sessions": sum(r["sessions"] for r in json_recs)}
        return summary, cols, rows, json_recs, chart[:8]

    if report_type == "system_performance":
        sessions = _apply_session_filters(db.query(DetectionSession)).order_by(DetectionSession.created_at.desc()).limit(500).all()
        cols = ["Session ID", "Device", "Model", "Source", "Latency (ms)", "FPS", "Resolution", "Created At"]
        rows = [
            [
                s.id, s.device, s.model_name, s.source_type, f"{s.latency_ms:.1f}",
                f"{s.fps:.1f}", f"{s.width}x{s.height}", s.created_at.strftime("%Y-%m-%d %H:%M"),
            ]
            for s in sessions
        ]
        lats = [s.latency_ms for s in sessions if s.latency_ms > 0]
        fps_list = [s.fps for s in sessions if s.fps > 0]
        json_recs = [
            {
                "session_id": s.id,
                "device": s.device,
                "model_name": s.model_name,
                "source_type": s.source_type,
                "latency_ms": round(s.latency_ms, 2),
                "fps": round(s.fps, 2),
                "width": s.width,
                "height": s.height,
                "created_at": s.created_at.isoformat(),
            }
            for s in sessions
        ]
        summary = {
            "samples": len(sessions),
            "avg_latency_ms": round(sum(lats) / len(lats), 2) if lats else 0.0,
            "min_latency_ms": round(min(lats), 2) if lats else 0.0,
            "max_latency_ms": round(max(lats), 2) if lats else 0.0,
            "avg_fps": round(sum(fps_list) / len(fps_list), 2) if fps_list else 0.0,
        }
        chart = [(s.source_type, float(s.latency_ms)) for s in sessions[:8]]
        return summary, cols, rows, json_recs, chart

    # error_failure
    failed_jobs = db.query(ProcessingJob).filter(ProcessingJob.status == "failed")
    if not is_admin and owner_user_id:
        failed_jobs = failed_jobs.filter(ProcessingJob.user_id == owner_user_id)
    failed_jobs_list = failed_jobs.order_by(ProcessingJob.created_at.desc()).limit(250).all()

    audit_err_list = []
    if is_admin:
        aq = db.query(AuditLog).filter(AuditLog.status.in_(["failed", "error", "denied"]))
        if d_from:
            aq = aq.filter(AuditLog.created_at >= d_from)
        if d_to:
            aq = aq.filter(AuditLog.created_at <= d_to)
        audit_err_list = aq.order_by(AuditLog.created_at.desc()).limit(250).all()

    cols = ["Source", "Event / File", "Actor", "Status", "Message", "Timestamp"]
    rows = []
    json_recs = []
    for j in failed_jobs_list:
        msg = (j.error_message or "Unknown error")[:120]
        rows.append(["video_job", j.filename, j.user_id or "-", j.status, msg, j.created_at.strftime("%Y-%m-%d %H:%M")])
        json_recs.append({
            "source": "video_job", "id": j.id, "target": j.filename, "status": j.status,
            "error_message": j.error_message, "created_at": j.created_at.isoformat(),
        })
    for a in audit_err_list:
        rows.append(["audit", a.action, a.actor_email or "-", a.status, json.dumps(a.details)[:100], a.created_at.strftime("%Y-%m-%d %H:%M")])
        json_recs.append({
            "source": "audit", "id": a.id, "action": a.action, "actor": a.actor_email,
            "status": a.status, "details": a.details, "created_at": a.created_at.isoformat(),
        })
    summary = {"failed_jobs": len(failed_jobs_list), "security_or_audit_errors": len(audit_err_list)}
    chart = [("Failed Jobs", float(len(failed_jobs_list))), ("Audit Errors", float(len(audit_err_list)))]
    return summary, cols, rows, json_recs, chart


def _write_csv(path: Path, columns: List[str], rows: List[List[Any]]) -> None:
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow([csv_safe_cell(c) for c in columns])
        for row in rows:
            writer.writerow([csv_safe_cell(c) for c in row])


def _write_json(path: Path, report: GeneratedReport, summary: Dict[str, Any], records: List[Dict[str, Any]], actor_email: str) -> None:
    payload = {
        "schema_version": "1.0",
        "platform": settings.APP_NAME,
        "report_id": report.id,
        "report_type": report.report_type,
        "title": report.title,
        "generated_at": utcnow().isoformat(),
        "generated_by": actor_email,
        "date_from": report.date_from.isoformat() if report.date_from else None,
        "date_to": report.date_to.isoformat() if report.date_to else None,
        "record_count": len(records),
        "summary": summary,
        "records": records,
    }
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _draw_pdf_footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(colors.HexColor("#263851"))
    canvas.setLineWidth(0.6)
    canvas.line(18 * mm, 14 * mm, A4[0] - 18 * mm, 14 * mm)
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#6F839E"))
    canvas.drawString(18 * mm, 9.5 * mm, f"{settings.APP_NAME}  |  Confidential Computer Vision Analytics Report")
    canvas.drawRightString(A4[0] - 18 * mm, 9.5 * mm, f"Page {doc.page}")
    canvas.restoreState()


def _write_pdf(
    path: Path,
    report: GeneratedReport,
    summary: Dict[str, Any],
    columns: List[str],
    rows: List[List[Any]],
    chart_pairs: List[Tuple[str, float]],
    actor_email: str,
    screenshot_paths: Optional[List[str]] = None,
) -> None:
    doc = SimpleDocTemplate(
        str(path),
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=20 * mm,
        title=report.title,
        author=settings.APP_NAME,
    )
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#07111F")
    navy_card = colors.HexColor("#111F33")
    cyan = colors.HexColor("#00D9FF")
    violet = colors.HexColor("#806BFF")
    slate = colors.HexColor("#475569")

    elements: List[Any] = []

    # Branded header banner
    banner_data = [[
        Paragraph(
            f"<font color='#00D9FF' size='9'><b>NEXUS VISION AI</b></font><br/>"
            f"<font color='#F5F8FF' size='16'><b>{report.title}</b></font><br/>"
            f"<font color='#A4B3C8' size='8'>Report ID: {report.id}  •  Generated: {utcnow().strftime('%Y-%m-%d %H:%M UTC')}  •  By: {actor_email}</font>",
            styles["Normal"],
        )
    ]]
    banner = Table(banner_data, colWidths=[174 * mm])
    banner.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), navy),
        ("LEFTPADDING", (0, 0), (-1, -1), 14),
        ("RIGHTPADDING", (0, 0), (-1, -1), 14),
        ("TOPPADDING", (0, 0), (-1, -1), 14),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 14),
        ("LINEBELOW", (0, 0), (-1, -1), 2.5, cyan),
    ]))
    elements.append(banner)
    elements.append(Spacer(1, 6 * mm))

    # Date range line
    range_txt = (
        f"Date Range: {report.date_from.strftime('%Y-%m-%d') if report.date_from else 'All Time'} "
        f"to {report.date_to.strftime('%Y-%m-%d') if report.date_to else 'Present'}  |  "
        f"Records Included: {len(rows)}"
    )
    elements.append(Paragraph(range_txt, ParagraphStyle("Range", parent=styles["Normal"], fontSize=8.5, textColor=slate)))
    elements.append(Spacer(1, 4 * mm))

    # KPI Summary grid
    if summary:
        items = list(summary.items())[:5]
        kpi_headers = [k.replace("_", " ").title() for k, _ in items]
        kpi_vals = [str(v) for _, v in items]
        kpi_table = Table([kpi_headers, kpi_vals], colWidths=[174 * mm / len(items)] * len(items))
        kpi_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), navy_card),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#A4B3C8")),
            ("BACKGROUND", (0, 1), (-1, 1), colors.HexColor("#F1F5F9")),
            ("TEXTCOLOR", (0, 1), (-1, 1), navy),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 7.5),
            ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
            ("FONTSIZE", (0, 1), (-1, 1), 12),
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("TOPPADDING", (0, 0), (-1, -1), 7),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
        ]))
        elements.append(kpi_table)
        elements.append(Spacer(1, 6 * mm))

    # Optional Bar Chart if data present
    if chart_pairs and any(val > 0 for _, val in chart_pairs):
        drawing = Drawing(490, 145)
        drawing.add(String(0, 132, "Distribution Summary", fontName="Helvetica-Bold", fontSize=9.5, fillColor=navy))
        chart = VerticalBarChart()
        chart.x = 32
        chart.y = 22
        chart.height = 95
        chart.width = 440
        chart.data = [[v for _, v in chart_pairs]]
        chart.categoryAxis.categoryNames = [lbl[:12] for lbl, _ in chart_pairs]
        chart.categoryAxis.labels.fontSize = 7
        chart.valueAxis.valueMin = 0
        chart.bars[0].fillColor = colors.HexColor("#287BFF")
        chart.bars[0].strokeColor = violet
        drawing.add(chart)
        elements.append(drawing)
        elements.append(Spacer(1, 4 * mm))

    # Data table
    if rows:
        cell_style = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=7, leading=8.5)
        header_style = ParagraphStyle("Hdr", parent=styles["Normal"], fontSize=7.2, textColor=colors.white, fontName="Helvetica-Bold")
        table_data = [[Paragraph(c, header_style) for c in columns]]
        for row in rows[:200]:
            table_data.append([Paragraph(str(val)[:60], cell_style) for val in row])
        col_w = 174 * mm / len(columns)
        tbl = Table(table_data, colWidths=[col_w] * len(columns), repeatRows=1)
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), navy_card),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
            ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#CBD5E1")),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ]))
        elements.append(tbl)
    else:
        elements.append(
            Paragraph(
                "No real database records matched the selected report type and date range.",
                ParagraphStyle("Empty", parent=styles["Normal"], fontSize=9.5, textColor=slate, spaceBefore=12),
            )
        )

    # Embed up to 2 real annotated detection screenshots when available on disk
    if screenshot_paths:
        valid_imgs = [p for p in screenshot_paths if p and Path(p).exists()][:2]
        if valid_imgs:
            elements.append(Spacer(1, 5 * mm))
            elements.append(Paragraph("Detection Visual Evidence", ParagraphStyle("SecHdr", parent=styles["Normal"], fontSize=10, fontName="Helvetica-Bold", textColor=navy)))
            elements.append(Spacer(1, 2 * mm))
            for spath in valid_imgs:
                try:
                    rl_img = RLImage(str(spath), width=82 * mm, height=58 * mm, kind="proportional")
                    elements.append(rl_img)
                    elements.append(Spacer(1, 3 * mm))
                except Exception:
                    pass

    doc.build(elements, onFirstPage=_draw_pdf_footer, onLaterPages=_draw_pdf_footer)


def generate_report_file(
    db: Session,
    report_id: str,
    *,
    actor_email: str,
    is_admin: bool,
) -> GeneratedReport:
    """Execute report generation from live DB rows, write file, verify SHA-256, and update status."""
    report = db.query(GeneratedReport).filter(GeneratedReport.id == report_id).first()
    if not report:
        raise ValueError("Report record not found.")

    try:
        report.status = "generating"
        db.commit()

        summary, columns, rows, json_records, chart_pairs = collect_report_data(
            db,
            report_type=report.report_type,
            date_from=report.date_from,
            date_to=report.date_to,
            owner_user_id=report.user_id,
            is_admin=is_admin,
        )

        ext = report.format.lower()
        out_path = settings.REPORTS_DIR / f"{report.id}.{ext}"

        if ext == "csv":
            _write_csv(out_path, columns, rows)
        elif ext == "json":
            _write_json(out_path, report, summary, json_records, actor_email)
        elif ext == "pdf":
            shot_paths: List[str] = []
            if report.report_type in {"detection_session", "image_detection", "live_camera", "daily_summary", "weekly_summary", "monthly_summary", "custom_analytics"}:
                sq = db.query(DetectionSession).filter(DetectionSession.annotated_file_id.isnot(None))
                if not is_admin and report.user_id:
                    sq = sq.filter(DetectionSession.user_id == report.user_id)
                for srec in sq.order_by(DetectionSession.created_at.desc()).limit(2).all():
                    frec = db.query(UploadedFile).filter(UploadedFile.id == srec.annotated_file_id).first()
                    if frec and frec.storage_path and Path(frec.storage_path).exists():
                        shot_paths.append(frec.storage_path)
            _write_pdf(out_path, report, summary, columns, rows, chart_pairs, actor_email, screenshot_paths=shot_paths)
        else:
            raise ValueError(f"Unsupported report format: {ext}")

        if not out_path.exists() or out_path.stat().st_size == 0:
            raise RuntimeError("Generated report file is missing or empty.")

        report.file_path = str(out_path)
        report.file_size_bytes = out_path.stat().st_size
        report.checksum_sha256 = sha256_file(out_path)
        report.record_count = len(rows)
        report.summary_json = summary
        report.status = "completed"
        report.completed_at = utcnow()
        report.error_message = None
        db.commit()
        db.refresh(report)
        return report
    except Exception as exc:
        logger.exception("Report generation failed for %s: %s", report_id, exc)
        report.status = "failed"
        report.error_message = str(exc)[:500]
        db.commit()
        db.refresh(report)
        raise
