# NEXUS VISION AI v3.0 — System Architecture

## Overview

NEXUS VISION AI v3.0 is a modular, enterprise-grade Computer Vision SaaS platform with strict separation of concerns, powered by Ultralytics YOLOv8n, OpenCV, FastAPI, SQLAlchemy 2.0, and React 19.

## Architecture Flow

```mermaid
flowchart LR
    Browser["React 19 + TS + Tailwind Frontend"]
    Nginx["Nginx Reverse Proxy"]
    API["FastAPI v1 Gateway"]
    Auth["Argon2id Auth + RBAC + Rate Limit"]
    AI["YOLOv8n + OpenCV Engine"]
    Worker["Background Video Worker + FFmpeg H.264"]
    Reports["Reports Engine (PDF / CSV / JSON)"]
    DB["PostgreSQL / SQLite (SQLAlchemy 2.0 + Alembic)"]
    Redis["Redis (Optional Production Cache/Health)"]

    Browser --> Nginx --> API
    API --> Auth
    Auth --> DB
    API --> AI
    API --> Worker
    Worker --> AI
    Worker --> DB
    API --> Reports
    Reports --> DB
    API -.-> Redis
```

## Live Detection Pipeline (WebSocket)

```mermaid
sequenceDiagram
    participant UI as Browser Webcam
    participant WS as /api/v1/ws/detection
    participant Auth as Cookie/Token RBAC
    participant YOLO as YOLOv8n Engine
    participant DB as SQLAlchemy DB

    UI->>WS: Connect (HttpOnly cookie)
    WS->>Auth: Validate session & detection:run
    Auth-->>WS: Authorized
    UI->>WS: Binary JPEG frame
    WS->>YOLO: predict(conf, iou, imgsz, classes)
    YOLO-->>WS: Bounding boxes + confidence + latency
    WS->>DB: Periodic session & object persistence
    WS-->>UI: JSON detections + live telemetry
```

## Module Separation

| Layer | Path | Responsibility |
|---|---|---|
| Core | `backend/core/` | Env config, Argon2id security, CSRF/magic-byte checks, RBAC dependencies, sliding-window rate limiter |
| Database | `backend/db/` | SQLAlchemy 2.0 ORM (15 normalized tables), pooling, idempotent RBAC seeder |
| Migrations | `backend/alembic/` | Alembic schema migrations (PostgreSQL & SQLite batch mode) |
| AI Engine | `backend/detector.py` | Thread-safe YOLOv8n lifecycle, corner-bracket renderer, multi-threaded OpenCV `ThreadedCameraManager` |
| Services | `backend/services/` | Audit logging, `psutil` monitoring, 12-template ReportLab PDF/CSV/JSON engine, background video worker |
| Routers | `backend/routers/` | Versioned `/api/v1/*` endpoints: `auth`, `detection`, `jobs`, `analytics`, `reports`, `admin` |
| Frontend | `frontend/src/` | React 19 + TypeScript SPA, Auth/RBAC guards, Recharts analytics, Framer Motion |
| Deployment | `docker-compose.yml`, `nginx/`, `*/Dockerfile` | Containerized PostgreSQL 16 + Redis 7 + FastAPI + Nginx production stack |
| Standalone CLI | `main.py` | Independently implemented CLI for webcam, RTSP, image, and video detection powered by `backend/detector.py` |
