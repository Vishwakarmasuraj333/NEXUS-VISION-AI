# Environment Variables Reference

Copy `.env.example` to `.env` for local runs or `.env.docker.example` to `.env` for Docker Compose.

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | `development`, `testing`, or `production` |
| `HOST` | `127.0.0.1` | Uvicorn bind address |
| `PORT` | `8000` | Backend port |
| `DEBUG` | `false` | Verbose backend logging |
| `ALLOWED_ORIGINS` | `localhost:5173,8000` | Comma-separated CORS allowlist |
| `DATABASE_URL` | `sqlite:///backend/data/nexus_vision.db` | SQLAlchemy DB URL (PostgreSQL in prod) |
| `REDIS_URL` | *(empty)* | Optional Redis URL for health monitoring |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `COOKIE_SAMESITE` | `lax` | Cookie SameSite policy |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `60` | Access session lifetime |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `7` | Refresh session lifetime |
| `PASSWORD_RESET_EXPIRE_MINUTES` | `30` | Reset token lifetime |
| `DEV_EXPOSE_RESET_TOKEN` | `false` | Return reset token in API ONLY in non-prod dev |
| `BOOTSTRAP_ADMIN_EMAIL` | *(empty)* | Initial `SUPER_ADMIN` email on seed |
| `BOOTSTRAP_ADMIN_PASSWORD` | *(empty)* | Initial `SUPER_ADMIN` password on seed |
| `BOOTSTRAP_ADMIN_NAME` | `Platform Administrator` | Initial admin display name |
| `RATE_LIMIT_AUTH_PER_MIN` | `15` | Auth requests per IP per minute |
| `RATE_LIMIT_UPLOAD_PER_MIN` | `30` | Upload requests per user per minute |
| `MODEL_PATH` | `yolov8n.pt` | Path to YOLO weights |
| `MODEL_AUTO_DOWNLOAD` | `true` | Auto-download official Ultralytics weights if missing |
| `USE_OPENVINO` | `false` | Enable OpenVINO model path |
| `DEFAULT_CONFIDENCE` | `0.25` | Default detection confidence |
| `DEFAULT_IOU` | `0.45` | Default NMS IoU threshold |
| `DEFAULT_IMGSZ` | `640` | Default inference image size |
| `CAM_INDEX` | `0` | Default OpenCV webcam index |
| `RTSP_URL` | *(empty)* | IP/RTSP stream URL (never commit credentials) |
| `MAX_IMAGE_SIZE_MB` | `20` | Max image upload size |
| `MAX_VIDEO_SIZE_MB` | `150` | Max video upload size |
| `MAX_VIDEO_DURATION_SECONDS` | `600` | Max video duration |
| `MAX_HISTORY_RECORDS` | `1000` | History retention cap |
| `TEMP_FILE_TTL_HOURS` | `24` | Temp file retention window |
