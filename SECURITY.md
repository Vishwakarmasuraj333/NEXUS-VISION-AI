# Security Policy & Engineering Controls — NEXUS VISION AI v3.0

## Implemented Controls

1. **Password Security**: Argon2id hashing (`argon2-cffi`, time_cost=2, memory_cost=65536, parallelism=2). Plaintext passwords are never stored or logged.
2. **No Hardcoded Credentials**: RTSP stream URLs and credentials are never hardcoded in `main.py` or backend code; they are configured exclusively via the `RTSP_URL` environment variable. Initial `SUPER_ADMIN` accounts are created solely from `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` env vars.
3. **Session Management**: Opaque cryptographically random tokens (`secrets.token_urlsafe`) stored exclusively as **SHA-256 digests** in `user_sessions`. Delivered via **HttpOnly**, `SameSite=Lax` (configurable `Secure=true` for HTTPS) cookies with refresh-token rotation and instant server-side revocation on logout, deactivation, or password reset.
4. **Password Reset**: Single-use expiring tokens stored as SHA-256 digests. Generic response prevents account enumeration.
5. **Backend RBAC Enforcement**: Every protected API and WebSocket route verifies session validity AND role/permission grants (`SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER`). Frontend UI hiding is never relied upon as security.
6. **Object Ownership Isolation**: Users without `ADMIN`/`SUPER_ADMIN` roles receive HTTP `403` when accessing or deleting another user's detection sessions, images, video jobs, or reports.
7. **Upload Security**:
   - Extension allowlist (`.jpg`, `.jpeg`, `.png`, `.webp` for images; `.mp4`, `.mov`, `.avi`, `.mkv`, `.webm` for videos).
   - **Magic-byte file signature checks** reject spoofed/renamed non-media files.
   - Configurable size and video duration limits.
   - Filename sanitization + UUID storage naming + `safe_resolve_within()` path-traversal protection.
8. **Injection Protection**:
   - Parameterized SQLAlchemy ORM queries prevent SQL injection.
   - React auto-escaping prevents XSS.
   - CSV formula-injection neutralization (`csv_safe_cell`) prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, `\r`.
9. **Rate Limiting**: Thread-safe sliding-window rate limiter protecting `/login`, `/register`, `/forgot-password`, `/reset-password`, and media upload endpoints.
10. **Security Headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=()`.
11. **Safe Errors & Audit Logging**: Unhandled exceptions return generic JSON without stack traces. Audit logs redact sensitive keys (`password`, `token`, `secret`, `cookie`).

## Production Checklist
- Set `COOKIE_SECURE=true` behind TLS/HTTPS.
- Set `DEV_EXPOSE_RESET_TOKEN=false` and `APP_ENV=production`.
- Restrict `ALLOWED_ORIGINS` to your exact HTTPS domain.
- Use strong random `POSTGRES_PASSWORD` and `BOOTSTRAP_ADMIN_PASSWORD`.
- Never commit `.env` files.
