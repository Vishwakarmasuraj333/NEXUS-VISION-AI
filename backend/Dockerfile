FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# OpenCV & FFmpeg system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libglib2.0-0 ffmpeg curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create non-root app user
RUN useradd -m -u 1001 nexus

COPY requirements.txt .
RUN pip install --upgrade pip \
    && pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu \
    && pip install -r requirements.txt

COPY main.py ./
COPY backend ./backend

RUN mkdir -p backend/data backend/uploads backend/outputs backend/reports \
    && chown -R nexus:nexus /app

USER nexus
RUN python -c "from ultralytics import YOLO; YOLO('/app/yolov8n.pt')"
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8000/api/v1/dashboard/health || exit 1

CMD ["sh", "-c", "alembic -c backend/alembic.ini upgrade head && python -m backend.db.seed && uvicorn backend.main:app --host 0.0.0.0 --port 8000"]
