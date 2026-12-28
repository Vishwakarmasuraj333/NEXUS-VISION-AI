# Changelog — NEXUS VISION AI

## [3.0.0] — Enterprise Platform Release (2026-12-26)
### Added
- SQLAlchemy 2.0 + Alembic migrations with **15 normalized tables** (PostgreSQL 16 ready, SQLite local default).
- Argon2id authentication (`register`, `login`, `logout`, `refresh`, `me`, `forgot-password`, `reset-password`, `login-history`) using HttpOnly cookies and SHA-256 hashed server-side sessions.
- Full backend RBAC (`SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER`) with granular permissions and object ownership isolation.
- Magic-byte file signature validation, path-traversal protection, CSV formula-injection neutralization, sliding-window rate limiter, and security headers.
- Complete Reports Management System with **12 report templates** exporting real **PDF (ReportLab)**, **CSV**, and **JSON** with SHA-256 checksums.
- Admin & Security Console (Users, Audit Logs, live `psutil` System Health monitoring).
- Versioned `/api/v1/*` REST API + authenticated WebSocket `/api/v1/ws/detection`.
- Code-split Vite production bundle (`vendor`, `motion`, `charts`, `index`).
- Docker Compose production stack (`postgres:16-alpine`, `redis:7-alpine`, `backend`, `frontend/nginx`).
- Automated test suites: Pytest (backend/AI/RBAC/security/reports) and Vitest + React Testing Library (frontend).
- Complete 14-document enterprise documentation set.

### Changed / Security
- Rebuilt `main.py` as an independent CLI powered directly by `backend/detector.py` with no hardcoded RTSP credentials.
- Untracked `yolov8n.pt` from Git and added deterministic auto-download from official Ultralytics releases (`MODEL_AUTO_DOWNLOAD=true`).
- Replaced unsafe `results.boxes = filtered_boxes` list mutation with native Ultralytics `classes=` filtering.
- Added Windows `.venv` `os.add_dll_directory()` bootstrapping for `msvc-runtime` so PyTorch loads cleanly without admin VC++ Redistributable install.

## [2.0.0] — Redesigned Web Platform (2026-12-26)
- Initial FastAPI backend + React/TypeScript/Tailwind/Framer Motion dashboard & landing page.
