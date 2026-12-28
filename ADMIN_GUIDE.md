# Administrator Guide — NEXUS VISION AI v3.0

## Bootstrapping the First `SUPER_ADMIN`
No administrator password is ever hardcoded. Set these environment variables before seeding:

```powershell
$env:BOOTSTRAP_ADMIN_EMAIL = "admin@company.com"
$env:BOOTSTRAP_ADMIN_PASSWORD = "UseAStrongUniquePassword123!"
$env:BOOTSTRAP_ADMIN_NAME = "Platform Administrator"
python -m backend.db.seed
```

## Role-Based Access Control (RBAC)

| Role | Capabilities |
|---|---|
| `SUPER_ADMIN` | Full access: users, role changes, system settings, audit logs, all sessions/reports |
| `ADMIN` | Provision users (non-SUPER_ADMIN), deactivate accounts, view audit logs, view all sessions/reports & system health |
| `OPERATOR` | Run Live/Image/Video detection, manage own sessions, generate/download own reports |
| `VIEWER` | Read-only access to permitted dashboards, history, analytics, and reports |

## Admin Console (`/app/admin`)
- **Users Tab**: Provision new accounts, toggle active/disabled status (immediately revoking active sessions on disable), and assign roles (`SUPER_ADMIN` only).
- **Audit Logs Tab**: Filter immutable security and operational events (`auth.login`, `auth.login_failed`, `admin.user_created`, `report.generated`, `detection.image`, etc.).
- **System Health Tab**: Monitor live CPU utilization, RAM, free disk, DB dialect/connectivity, optional Redis status, YOLOv8n device/model load state, active WebSockets, video jobs, and API error counters.

## Maintenance
- Review `backend/reports`, `backend/uploads`, and `backend/outputs` storage periodically.
- For production PostgreSQL backups, follow `DEPLOYMENT_GUIDE.md`.
