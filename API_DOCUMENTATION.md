# API Documentation — NEXUS VISION AI v3.0

Interactive OpenAPI / Swagger UI is served at **`/docs`** and schema JSON at **`/openapi.json`**.

Authentication uses **HttpOnly session cookies** (`nexus_access`, `nexus_refresh`) or optional `Authorization: Bearer <token>`.

## Authentication (`/api/v1/auth`)

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public (Rate-limited) | Register user (`OPERATOR` role), sets HttpOnly cookies |
| `POST` | `/api/v1/auth/login` | Public (Rate-limited) | Verify Argon2id password, create DB session |
| `POST` | `/api/v1/auth/logout` | Cookie | Revoke server-side session & clear cookies |
| `POST` | `/api/v1/auth/refresh` | Refresh Cookie | Rotate access & refresh tokens |
| `GET` | `/api/v1/auth/me` | Required | Return current user, roles & permissions |
| `POST` | `/api/v1/auth/forgot-password` | Public (Rate-limited) | Generate SHA-256 hashed single-use reset token |
| `POST` | `/api/v1/auth/reset-password` | Public (Rate-limited) | Reset password & revoke all active sessions |
| `GET` | `/api/v1/auth/login-history` | Required | Return last 30 auth audit entries for current user |

## Dashboard & Analytics (`/api/v1`)

| Method | Endpoint | Auth / Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/dashboard/health` | Public | Lightweight app & model readiness status |
| `GET` | `/api/v1/dashboard/classes` | Public | Loaded COCO classes & upload limits |
| `GET` | `/api/v1/dashboard/summary` | `analytics:read` | Real KPIs, recent reports & sessions |
| `GET` | `/api/v1/dashboard/activity` | `analytics:read` | Recent 20-session activity series |
| `GET` | `/api/v1/analytics` | `analytics:read` | Aggregations (`daily`/`weekly`/`monthly`/`custom`) |

## Detection & Live WebSocket (`/api/v1`)

| Method | Endpoint | Auth / Permission | Description |
|---|---|---|---|
| `POST` | `/api/v1/detection/image` | `detection:run` | Multipart image detection with magic-byte validation |
| `POST` | `/api/v1/detection/frame/snapshot` | `detection:run` | Save annotated live webcam snapshot |
| `POST` | `/api/v1/detection/video` | `detection:run` | Submit async video processing job (HTTP 202) |
| `GET` | `/api/v1/detection/sessions` | `detection:read` | Search/filter/sort/paginate history (ownership enforced) |
| `GET` | `/api/v1/detection/sessions/{id}` | `detection:read` | Session detail + bounding boxes |
| `GET` | `/api/v1/detection/sessions/{id}/image` | `detection:read` | Serve annotated/original image |
| `DELETE` | `/api/v1/detection/sessions/{id}` | `detection:delete` | Delete owned session & files |
| `POST` | `/api/v1/camera/start` / `stop` / `pause` / `resume` / `config` | `detection:run` | Server OpenCV / RTSP capture controls |
| `GET` | `/api/v1/camera/stream` | `detection:run` | Live annotated MJPEG stream |
| `WS` | `/api/v1/ws/detection` | Cookie/Token + `detection:run` | Real-time binary JPEG frame inference |

## Background Jobs (`/api/v1/jobs`)

| Method | Endpoint | Auth / Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/jobs` | `detection:read` | List video processing jobs |
| `GET` | `/api/v1/jobs/{id}` | `detection:read` | Job progress, ETA, FPS & summary |
| `POST` | `/api/v1/jobs/{id}/cancel` | `detection:run` | Cancel running video job |
| `GET` | `/api/v1/jobs/{id}/output` | `detection:read` | Stream/download H.264 MP4 output |
| `DELETE` | `/api/v1/jobs/{id}` | `detection:delete` | Delete job & files |

## Reports (`/api/v1/reports`)

| Method | Endpoint | Auth / Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/reports/types` | `reports:read` | List 12 report templates & formats |
| `POST` | `/api/v1/reports/generate` | `reports:generate` | Generate PDF/CSV/JSON report from live DB data |
| `GET` | `/api/v1/reports` | `reports:read` | List generated reports |
| `GET` | `/api/v1/reports/{id}` | `reports:read` | Report metadata & SHA-256 checksum |
| `GET` | `/api/v1/reports/{id}/download` | `reports:read` | Authorized report file download |
| `DELETE` | `/api/v1/reports/{id}` | `reports:generate` | Delete report & file |

## Administration (`/api/v1/admin`)

| Method | Endpoint | Role / Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/roles` | `users:manage` | List RBAC roles & permissions |
| `GET` | `/api/v1/admin/users` | `users:manage` | List all users |
| `POST` | `/api/v1/admin/users` | `users:manage` | Create user (`SUPER_ADMIN` only for assigning `SUPER_ADMIN`) |
| `PATCH` | `/api/v1/admin/users/{id}` | `users:manage` | Activate/disable user or change role (`SUPER_ADMIN`) |
| `GET` | `/api/v1/admin/audit-logs` | `audit:read` | Filterable security & operational audit trail |
| `GET` | `/api/v1/admin/system-health` | `SUPER_ADMIN` / `ADMIN` | Live CPU, RAM, disk, DB, Redis, model, WS metrics |
| `PUT` | `/api/v1/admin/settings` | `system:manage` | Update persisted system defaults |

## Standard Error Codes
- `400` Validation / invalid file signature / bad parameters
- `401` Authentication required / expired or revoked session
- `403` Insufficient RBAC role/permission or cross-user access denied
- `404` Resource not found
- `409` Conflict (duplicate email or report not ready)
- `413` Upload exceeds configured size limit
- `429` Rate limit exceeded (`Retry-After` header returned)
- `500` Safe generic server error (no stack traces leaked)
