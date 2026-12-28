# NEXUS VISION AI v3.0

**Enterprise AI Object Detection & Computer Vision SaaS Platform**

Built and maintained by **Vishwakarmasuraj333** as a full-stack Computer Vision platform powered by **Ultralytics YOLOv8n** (weights automatically downloaded from official Ultralytics releases on first run), OpenCV, FastAPI, SQLAlchemy 2.0, and React 19.

## Highlights

- **Real AI Detection**: Ultralytics YOLOv8n (80 COCO classes + Core 4 preset: Person, Dog, Cat, Car), live authenticated WebSocket streaming (`/api/v1/ws/detection`), OpenCV/RTSP server capture, Image Studio with comparison slider, and background Video Intelligence with H.264 MP4 output.
- **Enterprise Backend**: FastAPI (`/api/v1/*`), SQLAlchemy 2.0 (**15 normalized tables**), Alembic migrations (PostgreSQL 16 ready + SQLite zero-dependency local mode), Argon2id password hashing, HttpOnly cookie sessions, refresh rotation, RBAC (`SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER`), object ownership isolation, rate limiting, and immutable audit logs.
- **Reports Management**: **12 report templates** generated from real DB records in **PDF (ReportLab)**, **CSV (formula-injection safe)**, and **JSON (schema v1.0 + SHA-256)**.
- **Premium Frontend**: React 19, TypeScript, Vite (code-split), Tailwind CSS v4, Framer Motion (`prefers-reduced-motion` aware), Recharts, Dark/Light themes, and verified responsive layouts across 12 viewport widths (`1920px` down to `320px`).
- **Deployment & QA**: Docker Compose (`postgres:16-alpine`, `redis:7-alpine`, `backend`, `frontend/nginx`), Pytest, Vitest + React Testing Library, and Playwright E2E/responsive audit.

## Quick Start

### Local Development (Windows PowerShell)
```powershell
# Migrate & seed database
.\.venv\Scripts\alembic.exe -c backend/alembic.ini upgrade head
.\.venv\Scripts\python.exe -m backend.db.seed

# Start server (API + built frontend on http://127.0.0.1:8000)
.\start.ps1
```

### Docker Compose (Production Stack with PostgreSQL 16 + Redis 7 + Nginx)
```bash
cp .env.docker.example .env   # set strong secrets
docker compose up --build -d
```

### Tests
```powershell
# Backend (Pytest: Auth, RBAC, Security, Real YOLOv8 Image/Video, Reports)
.\.venv\Scripts\python.exe -m pytest backend/tests/test_enterprise.py -v

# Frontend (Vitest + React Testing Library)
cd frontend && npm.cmd test
```

### Standalone CLI
```powershell
# Download/verify official YOLOv8n weights
.\.venv\Scripts\python.exe main.py --download-model

# Live webcam or image/video detection
.\.venv\Scripts\python.exe main.py --source webcam --core4
.\.venv\Scripts\python.exe main.py --source image --input path\to\image.jpg --output annotated.jpg
```

## Third-Party Attribution & Licensing
This project uses official third-party open-source packages and pre-trained weights (model weights `*.pt` are not committed to this repository and are fetched automatically from official releases when `MODEL_AUTO_DOWNLOAD=true`):
- **[Ultralytics YOLOv8](https://github.com/ultralytics/ultralytics)** (`ultralytics`, `yolov8n.pt`): **AGPL-3.0** license (or commercial license from Ultralytics). If distributing a modified or network-hosted service using AGPL-3.0 components, review your obligations under AGPL-3.0.
- **OpenCV (`opencv-python`)**: Apache-2.0
- **PyTorch (`torch`, `torchvision`)**: BSD-3-Clause
- **FastAPI / Uvicorn / Pydantic / SQLAlchemy / Alembic / ReportLab / React / TypeScript / Tailwind CSS / Framer Motion / Recharts**: Respective open-source licenses (MIT / BSD / Apache-2.0).

## Documentation Suite
- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md)
- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md)
- [SECURITY.md](./SECURITY.md)
- [TESTING_REPORT.md](./TESTING_REPORT.md)
- [QA_REPORT.md](./QA_REPORT.md)
- [PERFORMANCE_REPORT.md](./PERFORMANCE_REPORT.md)
- [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md)
- [ENVIRONMENT_VARIABLES.md](./ENVIRONMENT_VARIABLES.md)
- [USER_GUIDE.md](./USER_GUIDE.md)
- [ADMIN_GUIDE.md](./ADMIN_GUIDE.md)
- [CHANGELOG.md](./CHANGELOG.md)
- [RELEASE_REPORT.md](./RELEASE_REPORT.md)
