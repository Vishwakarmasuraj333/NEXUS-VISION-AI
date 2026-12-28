# Deployment Guide — NEXUS VISION AI v3.0

## Option 1: Docker Compose (Recommended Production Stack — PostgreSQL 16 + Redis 7 + Nginx)

1. Copy the Docker env template and set strong secrets:
   ```bash
   cp .env.docker.example .env
   # Edit .env with strong POSTGRES_PASSWORD & BOOTSTRAP_ADMIN_PASSWORD
   ```
2. Build and launch all services:
   ```bash
   docker compose up --build -d
   ```
   The backend container automatically runs `alembic -c backend/alembic.ini upgrade head` and `python -m backend.db.seed` before launching Uvicorn.
3. Access the platform at `http://localhost` (or your configured `APP_PORT`).

### Database Backup & Restore (PostgreSQL)
```bash
# Backup
docker compose exec postgres pg_dump -U nexus nexus_vision > backup_$(date +%Y%m%d).sql

# Restore
cat backup_YYYYMMDD.sql | docker compose exec -T postgres psql -U nexus nexus_vision
```

## Option 2: Local / Bare-Metal Windows Deployment (SQLite Default)

```powershell
# 1. Create virtualenv & install deps
python -m venv .venv
.\.venv\Scripts\pip.exe install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\pip.exe install -r requirements.txt

# 2. Migrate & seed database
.\.venv\Scripts\alembic.exe -c backend/alembic.ini upgrade head
.\.venv\Scripts\python.exe -m backend.db.seed

# 3. Build frontend
cd frontend
npm.cmd install
npm.cmd run build
cd ..

# 4. Run production server (serves API + built frontend)
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Or run the included one-command launcher:
```powershell
.\start.ps1
```

## File Retention Strategy
- Uploaded files, processed videos, and generated reports reside under `backend/uploads`, `backend/outputs`, and `backend/reports` (Docker persistent volumes in production).
- Configure `TEMP_FILE_TTL_HOURS` and `MAX_HISTORY_RECORDS` via environment variables or Admin System Settings.
- Periodically prune old orphaned `*_raw.mp4` temp files via cron/Task Scheduler.

## Logging Strategy
- Structured Python logging (`%(asctime)s [%(levelname)s] %(name)s: %(message)s`).
- Security & operational events stored persistently in the `audit_logs` table with automatic sensitive-key redaction.
