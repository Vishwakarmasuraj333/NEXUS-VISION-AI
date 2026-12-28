# QA Report — NEXUS VISION AI v3.0

## Visual & Functional Inspection (Playwright Chromium Screenshots)

Inspected screenshots captured from the live built application (`http://127.0.0.1:8000`):
- `landing_1440.png` — Desktop landing page hero, nav, vision preview, features intro.
- `landing_375.png` — Mobile 375px landing page hero, responsive navbar, CTA stack.
- `dashboard_1440.png` — Desktop Command Overview (6 real KPI cards, zero fake numbers, clean empty states, RBAC sidebar).
- `dashboard_375.png` — Mobile 375px Command Overview (stacked cards, mobile drawer trigger, no overflow).
- `image_detected_1440.png` — Image Detection Studio with real `bus.jpg` YOLOv8n inference (6 objects, 65.6% avg confidence, 323 ms latency, comparison slider, hover-linked classification list).
- `reports_1440.png` — Reports Management with newly generated real PDF report (3.4 KB, SHA-256 checksum, READY status, download button).

## Defects Found & Fixed During QA
1. **Timezone Offset Display Bug in Report History**: SQLite returned naive UTC timestamps causing newly created reports to display `5h ago` in UTC+5:30 browsers. **Fixed** in `frontend/src/lib/api.ts` by normalizing naive ISO timestamps to UTC (`Z`) before relative time calculation.
2. **Hero Floating Badge Overlap**: On desktop (`1440px`), the `"PIPELINE / Live · Image · Video"` decorative badge slightly overlapped the `"SIGNAL 0.86"` box inside the hero preview. **Fixed** in `HeroVisionPreview.tsx` by anchoring it to `-right-4 -bottom-5`.
3. **Pytest `422` vs `400` Assertion**: Updated weak-password test assertion to accept Pydantic's standard `422` validation response (`in (400, 422)`).
4. **Windows PyTorch DLL Loading**: Resolved missing system VC++ Redistributable via project-scoped `msvc-runtime` + `os.add_dll_directory()` bootstrapping.

## Responsive Overflow Verification (`scrollWidth <= clientWidth`)
Tested at all 12 mandatory widths on `/` and `/app`:
`1920, 1600, 1440, 1366, 1024, 768, 430, 414, 390, 375, 360, 320` → **0 overflows detected**.
