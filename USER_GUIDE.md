# User Guide — NEXUS VISION AI v3.0

## Getting Started
1. Open the platform URL (default local: `http://127.0.0.1:8000`).
2. Click **Launch Detection Studio** or **Sign In**.
3. Create an account via **Register** (default role: `OPERATOR`).

## Modules

- **Overview (`/app`)**: View your real-time session count, objects detected, active jobs, FPS, mean confidence, latency, recent activity chart, and recent reports.
- **Live Detection Studio (`/app/live`)**:
  - Choose **Browser Webcam (WebSocket)**, **OpenCV Camera (Server)**, or **RTSP Network Stream**.
  - Adjust **Confidence Threshold**, **IoU Threshold**, and **Class Filters** (*All 80 Classes* or *Core 4: Person, Dog, Cat, Car*).
  - Use **Start**, **Pause/Resume**, **Capture Snapshot**, **Record Video**, and **Download Output**.
- **Image Detection Studio (`/app/image`)**: Drag-and-drop JPG/JPEG/PNG/WEBP, click **Detect Objects**, inspect via **Comparison Slider / Side by Side / Detected Only**, hover classifications to highlight boxes, and download annotated image or JSON report.
- **Video Detection Studio (`/app/video`)**: Upload MP4/MOV/AVI/MKV/WEBM, configure frame sampling (every Nth frame for faster CPU processing), click **Start Processing**, monitor progress & ETA, cancel if needed, play the H.264 MP4 output, and download.
- **Detection History (`/app/history`)**: Search filenames, filter by object class, source type, date range, and minimum confidence; sort, paginate, inspect snapshots, export JSON, or delete owned sessions.
- **Analytics (`/app/analytics`)**: Explore **Daily / Weekly / Monthly / Custom** aggregations of real database rows.
- **Reports (`/app/reports`)**: Generate any of the **12 report templates** as **PDF**, **CSV**, or **JSON**, track checksums, and download authorized exports.
- **Settings (`/app/settings`)**: Switch Dark/Light theme, view your assigned roles/permissions, and inspect your recent sign-in history.
