# Testing Report — NEXUS VISION AI v3.0

## Summary of Executed Automated Tests

| Suite | Command | Result | Details |
|---|---|---|---|
| **Backend Enterprise Suite (Pytest)** | `python -m pytest backend/tests/test_enterprise.py -v` | **PASS** (6/6 in 13.29s) | Security helpers, auth lifecycle, Argon2id, HttpOnly cookies, refresh rotation, password reset & session revocation, RBAC 403 checks, cross-user 403 ownership isolation, magic-byte upload rejection, SQLi safety, REAL YOLOv8n image inference, class filtering, REAL async video processing (H.264 MP4), REAL PDF/CSV/JSON reports w/ SHA-256, Admin console, audit logs, psutil health, analytics |
| **Frontend Unit Tests (Vitest + RTL)** | `npm test` | **PASS** (4/4 in 238ms) | `NexusLogo`, `EmptyState`, `ClassFilterPicker`, `LoginPage` validation |
| **Frontend TypeScript & Build** | `npm run typecheck && npm run build` | **PASS** (0 errors, 7.66s) | Strict TS check + code-split Vite bundle (`vendor`, `motion`, `charts`, `index`) |
| **Alembic Migrations & Seeding** | `alembic -c backend/alembic.ini upgrade head && python -m backend.db.seed` | **PASS** | Created all 15 normalized tables + `alembic_version`, seeded 4 roles & 10 permissions |
| **WebSocket Live Inference** | `WS /ws/live` (v2 verification) | **PASS** | Real YOLOv8n frame inference at `90.5ms` (~11 FPS CPU) |
| **Playwright E2E + 12-Viewport Audit** | Headless Chromium (`chromium-1260`) | **PASS** | Zero page errors, zero console errors, zero horizontal overflows across `1920, 1600, 1440, 1366, 1024, 768, 430, 414, 390, 375, 360, 320px`; full Register → Dashboard → Real Image Detection → PDF Report → Logout verified |

## Pending / Environment-Blocked Tests
- **Live PostgreSQL 16 & Redis 7 Daemon Tests**: `BLOCKED` — Docker, PostgreSQL, and Redis services are not installed on this Windows host. Schema/migrations are PostgreSQL-compatible (`psycopg[binary]` + Alembic); runtime execution tested on SQLite.
- **Physical Webcam Capture (`getUserMedia` / OpenCV index 0)**: `NOT TESTED` — No physical webcam permission/stream tested inside headless automation. WebSocket inference pipeline itself verified with real image frames.
- **CUDA GPU Inference**: `NOT TESTED` — Host has integrated Intel UHD Graphics (CPU-only).
