# Database Schema — NEXUS VISION AI v3.0

Managed via **SQLAlchemy 2.0** (`backend/db/models.py`) and **Alembic** (`backend/alembic/versions/0001_initial_schema.py`).
Supports **PostgreSQL 16+** in production (`DATABASE_URL=postgresql+psycopg://...`) and **SQLite (WAL + Foreign Keys)** for zero-dependency local development/testing.

## Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned_to
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : included_in
    users ||--o{ user_sessions : owns
    users ||--o{ password_reset_tokens : requests
    users ||--o{ uploaded_files : uploads
    users ||--o{ detection_sessions : runs
    detection_sessions ||--o{ detection_results : produces
    detection_sessions ||--o{ detected_objects : contains
    users ||--o{ processing_jobs : submits
    detection_sessions ||--o| processing_jobs : linked_from
    users ||--o{ generated_reports : generates
    users ||--o{ audit_logs : performs
    users ||--o{ system_settings : updates
```

## Normalized Tables (15 Application Tables + `alembic_version`)

1. **`users`** — User accounts, Argon2id `password_hash`, active/verified flags, timestamps.
2. **`roles`** — `SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER`.
3. **`permissions`** — Granular permissions (`detection:run`, `detection:read`, `detection:delete`, `analytics:read`, `reports:read`, `reports:generate`, `users:manage`, `roles:manage`, `audit:read`, `system:manage`).
4. **`user_roles`** — Many-to-many join with `uq_user_role` unique constraint.
5. **`role_permissions`** — Many-to-many join with `uq_role_permission` unique constraint.
6. **`user_sessions`** — Server-side revocable sessions storing **SHA-256 digests** of access & refresh tokens (never raw tokens).
7. **`password_reset_tokens`** — Single-use expiring reset tokens stored as SHA-256 digests.
8. **`uploaded_files`** — Metadata & SHA-256 checksums for image/video/output files stored on disk/object storage (no raw BLOBs in DB).
9. **`detection_sessions`** — Master record per image/video/live/snapshot detection run with metrics, thresholds, and ownership.
10. **`detection_results`** — Per-frame latency breakdown (`preprocess_ms`, `inference_ms`, `postprocess_ms`, `total_latency_ms`).
11. **`detected_objects`** — Individual bounding boxes, class ID/name, confidence, color, and frame index (indexed on `class_name, created_at`).
12. **`processing_jobs`** — Persistent async video job state (`queued`, `processing`, `completed`, `failed`, `cancelled`), progress, ETA, encoder, counts, timeline samples.
13. **`generated_reports`** — Report metadata, format (`pdf`/`csv`/`json`), status, date range, file path, size, SHA-256 checksum.
14. **`audit_logs`** — Immutable security & activity events with redacted sensitive values.
15. **`system_settings`** — Key-value JSON configuration updated by `SUPER_ADMIN`.

## Migrations & Seeding

```powershell
# Apply latest migrations
alembic -c backend/alembic.ini upgrade head

# Seed RBAC roles, permissions, default settings & optional env-configured SUPER_ADMIN
python -m backend.db.seed
```
