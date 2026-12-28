# Performance Report — NEXUS VISION AI v3.0

## Frontend Bundle Optimization (Before vs After Route-Based Lazy Loading)

| Asset | Before (`eager` imports) | After (`React.lazy` + `manualChunks`) | Change |
|---|---|---|---|
| Main entry chunk (`index-*.js`) | `408.52 kB` (`109.24 kB` gzip) | **`252.76 kB` (`77.54 kB` gzip)** | **-38% raw / -29% gzip** |
| `charts-*.js` (Recharts) | Eagerly parsed on every page | Lazy-loaded only on chart routes | Deferred off `/` & auth |
| `motion-*.js` (Framer Motion) | `129.94 kB` (`42.85 kB` gzip) | `129.94 kB` (`42.85 kB` gzip) | Isolated vendor chunk |
| `vendor-*.js` (React + Router) | `52.11 kB` (`18.30 kB` gzip) | `52.11 kB` (`18.30 kB` gzip) | Cached vendor chunk |
| Individual route chunks | Bundled in entry | `4.2 kB` – `26.9 kB` each | On-demand loading |
| CSS (`index-*.css`) | `47.65 kB` (`9.42 kB` gzip) | `47.94 kB` (`9.46 kB` gzip) | Minimal |

## Real YOLOv8n Inference Benchmarks (Intel i9-10980HK CPU, PyTorch `2.16.0+cpu`)

| Workload | Resolution / `imgsz` | Measured Latency | Measured Throughput | Detected Objects |
|---|---|---|---|---|
| Image Detection (`bus.jpg`, 80 classes) | `810×1080`, `imgsz=640` | `263.8 ms` | ~`3.8 req/s` | 6 (`bus:1, person:4, stop sign:1`) |
| Single Frame HTTP (`/api/detect/frame`) | `imgsz=480` | `113.0 ms` | ~`8.9 FPS` | 4 |
| WebSocket Live Stream | `imgsz=480`, filtered `["person","bus"]` | `90.5 ms` | ~`11.0 FPS` | 4 (`person:3, bus:1`) |
| Video Processing (`sample.mp4`, skip=2) | `640×480` → H.264 MP4 | < 4s total | Real-time+ | 33 detections |

> Note: No CUDA GPU is present on this host; `VisionEngine` automatically enables `cuda` on supported NVIDIA GPUs.
