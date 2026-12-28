"""Comprehensive Backend, Security, RBAC, AI, Video, and Reports Test Suite (Pytest)."""

from __future__ import annotations

import csv
import io
import json
import os
import pathlib
import time

# Force isolated test environment BEFORE importing app modules
os.environ["APP_ENV"] = "testing"
os.environ["DEV_EXPOSE_RESET_TOKEN"] = "true"
os.environ["RATE_LIMIT_AUTH_PER_MIN"] = "100"
os.environ["BOOTSTRAP_ADMIN_EMAIL"] = "superadmin@test.nexus"
os.environ["BOOTSTRAP_ADMIN_PASSWORD"] = "SuperAdmin123!"
os.environ["BOOTSTRAP_ADMIN_NAME"] = "Test Super Admin"

import cv2
import numpy as np
import pytest
import ultralytics
from fastapi.testclient import TestClient

from backend.core.rate_limit import rate_limiter
from backend.core.security import (
    csv_safe_cell,
    hash_password,
    safe_resolve_within,
    sanitize_filename,
    validate_image_signature,
    verify_password,
)
from backend.db.base import Base, SessionLocal, engine as db_engine
from backend.db.seed import seed_database
from backend.main import app


@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(bind=db_engine)
    Base.metadata.create_all(bind=db_engine)
    with SessionLocal() as db:
        seed_database(db)
    rate_limiter.reset()
    with TestClient(app) as c:
        yield c


def _bus_image_bytes() -> bytes:
    bus = pathlib.Path(ultralytics.__file__).parent / "assets" / "bus.jpg"
    assert bus.exists()
    return bus.read_bytes()


def test_security_helpers(tmp_path):
    h = hash_password("StrongPass123")
    assert h != "StrongPass123"
    assert verify_password("StrongPass123", h) is True
    assert verify_password("WrongPass123", h) is False

    assert sanitize_filename("../../etc/passwd") == "passwd"
    assert csv_safe_cell("=CMD|' /C calc'!A0").startswith("'")
    assert csv_safe_cell("+12345").startswith("'")
    assert csv_safe_cell("person") == "person"

    with pytest.raises(ValueError):
        safe_resolve_within(tmp_path, tmp_path / ".." / "escape.txt")

    ok, _ = validate_image_signature(b"not an image at all")
    assert ok is False
    ok_jpg, mime = validate_image_signature(_bus_image_bytes())
    assert ok_jpg is True and mime == "image/jpeg"


def test_unauthenticated_blocked(client: TestClient):
    assert client.get("/api/v1/dashboard/health").status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/dashboard/summary").status_code == 401
    assert client.get("/api/v1/detection/sessions").status_code == 401
    assert client.get("/api/v1/reports").status_code == 401
    assert client.get("/api/v1/admin/users").status_code == 401


def test_auth_lifecycle_and_rbac(client: TestClient):
    # Weak password rejected
    r = client.post("/api/v1/auth/register", json={"email": "weak@test.io", "full_name": "Weak", "password": "123"})
    assert r.status_code in (400, 422)

    # Register Operator A
    r = client.post("/api/v1/auth/register", json={"email": "op1@test.io", "full_name": "Operator One", "password": "Password123!"})
    assert r.status_code == 201, r.text
    assert "nexus_access" in r.cookies
    assert r.json()["user"]["roles"] == ["OPERATOR"]

    # Duplicate email rejected
    r_dup = client.post("/api/v1/auth/register", json={"email": "op1@test.io", "full_name": "Dup", "password": "Password123!"})
    assert r_dup.status_code == 409

    # RBAC: Operator blocked from Admin routes (403)
    assert client.get("/api/v1/admin/users").status_code == 403
    assert client.get("/api/v1/admin/audit-logs").status_code == 403
    assert client.get("/api/v1/admin/system-health").status_code == 403

    # Me works with HttpOnly cookie
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200 and me.json()["user"]["email"] == "op1@test.io"

    # Refresh rotates tokens
    assert client.post("/api/v1/auth/refresh").status_code == 200

    # Forgot + Reset password flow
    fp = client.post("/api/v1/auth/forgot-password", json={"email": "op1@test.io"})
    assert fp.status_code == 200
    reset_token = fp.json().get("dev_reset_token")
    assert reset_token
    rp = client.post("/api/v1/auth/reset-password", json={"token": reset_token, "new_password": "NewPassword456!"})
    assert rp.status_code == 200

    # Old session revoked after password reset
    assert client.get("/api/v1/auth/me").status_code == 401

    # Invalid login rejected
    bad = client.post("/api/v1/auth/login", json={"email": "op1@test.io", "password": "Password123!"})
    assert bad.status_code == 401

    # Login with new password succeeds
    good = client.post("/api/v1/auth/login", json={"email": "op1@test.io", "password": "NewPassword456!"})
    assert good.status_code == 200


def test_real_yolo_image_detection_and_security(client: TestClient):
    # Ensure logged in as Operator One
    client.post("/api/v1/auth/login", json={"email": "op1@test.io", "password": "NewPassword456!"})

    # Renamed fake file rejected by magic-byte signature validation
    fake = client.post(
        "/api/v1/detection/image",
        files={"file": ("evil.jpg", b"not-a-real-jpeg-file-data", "image/jpeg")},
    )
    assert fake.status_code == 400

    # Real image inference
    r = client.post(
        "/api/v1/detection/image",
        files={"file": ("bus.jpg", _bus_image_bytes(), "image/jpeg")},
        data={"confidence": "0.25", "iou": "0.45"},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["total_objects"] >= 3
    assert "bus" in data["object_counts"] or "person" in data["object_counts"]
    assert data["annotated_image"].startswith("data:image/jpeg;base64,")
    sid = data["session_id"]

    # Class filter test
    rf = client.post(
        "/api/v1/detection/image",
        files={"file": ("bus.jpg", _bus_image_bytes(), "image/jpeg")},
        data={"confidence": "0.25", "allowed_classes": '["person"]', "save_history": "false"},
    )
    assert rf.status_code == 200
    assert set(rf.json()["object_counts"].keys()).issubset({"person"})

    # SQL injection payload safely handled in search filter
    sqli = client.get("/api/v1/detection/sessions", params={"search": "' OR 1=1 --"})
    assert sqli.status_code == 200
    assert sqli.json()["total"] == 0

    # Session detail accessible by owner
    assert client.get(f"/api/v1/detection/sessions/{sid}").status_code == 200

    # Cross-user ownership enforcement: register Operator Two and confirm 403 on Operator One's session
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/register", json={"email": "op2@test.io", "full_name": "Operator Two", "password": "Password123!"})
    assert client.get(f"/api/v1/detection/sessions/{sid}").status_code == 403
    assert client.delete(f"/api/v1/detection/sessions/{sid}").status_code == 403


def test_real_video_processing_and_reports(client: TestClient, tmp_path):
    # Log back in as Operator One
    client.post("/api/v1/auth/login", json={"email": "op1@test.io", "password": "NewPassword456!"})

    # Generate small valid MP4 from real bus image
    vid_path = tmp_path / "sample.mp4"
    arr = np.frombuffer(_bus_image_bytes(), dtype=np.uint8)
    img = cv2.resize(cv2.imdecode(arr, cv2.IMREAD_COLOR), (640, 480))
    writer = cv2.VideoWriter(str(vid_path), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (640, 480))
    for i in range(8):
        writer.write(np.roll(img, i * 4, axis=1))
    writer.release()

    with vid_path.open("rb") as f:
        r = client.post(
            "/api/v1/detection/video",
            files={"file": ("sample.mp4", f, "video/mp4")},
            data={"confidence": "0.3", "frame_skip": "2"},
        )
    assert r.status_code == 202, r.text
    job_id = r.json()["job_id"]

    status_obj = {}
    for _ in range(60):
        status_obj = client.get(f"/api/v1/jobs/{job_id}").json()
        if status_obj["status"] in ("completed", "failed", "cancelled"):
            break
        time.sleep(0.5)
    assert status_obj["status"] == "completed", status_obj
    out = client.get(f"/api/v1/jobs/{job_id}/output")
    assert out.status_code == 200 and len(out.content) > 2000

    # Generate PDF, CSV, JSON reports from real DB data
    for fmt in ("pdf", "csv", "json"):
        rr = client.post(
            "/api/v1/reports/generate?sync=true",
            json={"report_type": "detection_session", "format": fmt},
        )
        assert rr.status_code == 202, rr.text
        rep = rr.json()
        assert rep["status"] == "completed"
        assert rep["record_count"] >= 1
        assert rep["checksum_sha256"]

        dl = client.get(f"/api/v1/reports/{rep['id']}/download")
        assert dl.status_code == 200
        if fmt == "pdf":
            assert dl.content.startswith(b"%PDF-")
        elif fmt == "csv":
            rows = list(csv.reader(io.StringIO(dl.content.decode("utf-8-sig"))))
            assert len(rows) >= 2
        else:
            parsed = json.loads(dl.content.decode("utf-8"))
            assert parsed["schema_version"] == "1.0"
            assert parsed["record_count"] >= 1


def test_admin_console_and_analytics(client: TestClient):
    client.post("/api/v1/auth/logout")
    r = client.post("/api/v1/auth/login", json={"email": "superadmin@test.nexus", "password": "SuperAdmin123!"})
    assert r.status_code == 200
    assert "SUPER_ADMIN" in r.json()["user"]["roles"]

    assert client.get("/api/v1/admin/users").status_code == 200
    logs = client.get("/api/v1/admin/audit-logs")
    assert logs.status_code == 200 and len(logs.json()["items"]) >= 3

    health = client.get("/api/v1/admin/system-health")
    assert health.status_code == 200
    hj = health.json()
    assert hj["database"]["connected"] is True
    assert hj["model"]["loaded"] is True
    assert hj["compute"]["memory_total_gb"] > 0

    an = client.get("/api/v1/analytics?granularity=monthly")
    assert an.status_code == 200
    assert an.json()["summary"]["total_sessions"] >= 1

    # Admin updates settings
    s = client.put("/api/v1/admin/settings", json={"default_confidence": 0.35, "default_iou": 0.5, "default_imgsz": 640, "default_allowed_classes": [], "frame_width": 640, "frame_height": 480, "cam_index": 0, "max_history_records": 500, "temp_file_ttl_hours": 24, "theme": "dark"})
    assert s.status_code == 200 and abs(s.json()["default_confidence"] - 0.35) < 0.001
