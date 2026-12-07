# SENTRY — Vision-Based Crowd Anomaly Detection

A working, end-to-end system that watches a video feed (recorded file or live
camera/CCTV stream), detects people with **YOLOv11**, tracks them across
frames, and flags **crowd anomalies** — sudden running, panic, fighting,
and other unusual motion — using a **dense optical-flow** analysis engine.
A dark, console-style web dashboard (HTML/CSS/JS) shows the live annotated
video plus real-time telemetry and an alert log.

```
crowd-anomaly-detection/
├── backend/
│   ├── detector_tracker.py   # YOLOv11 person detection + tracking
│   ├── anomaly_detector.py   # optical-flow anomaly engine (the core logic)
│   ├── pipeline.py           # glues detection + anomaly + drawing together
│   ├── server.py             # FastAPI + WebSocket server (powers the web UI)
│   └── run_cli.py            # standalone CLI — no web server needed
├── frontend/
│   ├── index.html            # dashboard layout
│   ├── style.css             # dark "surveillance console" theme
│   └── app.js                # WebSocket client, live telemetry rendering
├── requirements.txt
└── README.md
```

---

## 1. How it works

**Detection & tracking** (`detector_tracker.py`)
Every frame is passed to a YOLOv11 model (`ultralytics` package) filtered to
the `person` class. Ultralytics' built-in `model.track()` (ByteTrack) assigns
a persistent ID to each person so we can follow them across frames.

**Anomaly detection** (`anomaly_detector.py`) — the chosen method is
**dense optical flow (Farneback)**, restricted to the pixels inside detected
person boxes ("crowd mask"), reduced to a few interpretable statistics each
frame:

| Statistic | What it captures |
|---|---|
| `mean_magnitude` | how fast the crowd is moving overall |
| `motion_std` | how *varied* people's speeds are (panic = high variance) |
| `direction_entropy` | how chaotic the movement directions are (0 = everyone moving the same way, 1 = totally random) |
| `local_entropy` | direction entropy computed **inside each spatial cluster** of people, so a small scuffle isn't averaged away by a calm crowd around it |

The first `calibration_frames` (default 60) frames are used to learn a
**per-video baseline** (rolling mean/std) of "normal" crowd behaviour — no
labeled training data needed. After calibration, each frame's statistics are
compared with the learned baseline. The detector currently reports five
anomaly categories:

| Category | Motion pattern used by the rule | How to interpret the alert |
|---|---|---|
| **RUNNING** | Crowd motion magnitude rises well above its baseline while direction entropy remains relatively low. The detector also looks for collective fast movement across multiple tracked people. | A group appears to accelerate or run in a broadly consistent direction, rather than scattering. This is a crowd-level motion pattern, not a per-person action label. |
| **PANIC** | Several people move quickly while speed variation, direction changes, or chaotic motion across multiple spatial clusters is also elevated. | Fast, disorganized movement appears widespread. It is distinguished from a contained disturbance by how broadly the unusual motion is distributed. |
| **FIGHTING** | A spatially contained group has unusually chaotic movement, with nearby tracks and fast movement or acceleration. | A localized altercation-like pattern may be occurring. The detector cannot confirm that people are actually fighting. |
| **THREAT** | Nearby tracks show abrupt acceleration or direction changes, but the motion does not match the more specific localized-fighting rule. | An aggressive-interaction-like motion pattern is flagged for review; proximity and movement alone do not establish intent. |
| **UNUSUAL_MOTION** | Motion magnitude, speed variation, or direction entropy is a strong statistical outlier, without matching one of the more specific rules above. | A general anomaly alert for movement that differs sharply from the scene's calibrated baseline. |

These are explainable optical-flow heuristics, not semantic action recognition:
they describe observed movement patterns and do not determine a person's intent
or confirm an incident. Results depend on camera placement, visibility,
tracking quality, crowd density, and a representative calibration period.

Each anomaly type requires **2 consecutive frames** of the same signal before
it's reported (debouncing), so single noisy frames don't trigger false alarms.

**Why optical flow instead of a trained autoencoder/LSTM?** It needs zero
labeled "anomaly" training data (which is scarce/sensitive for fighting and
panic footage), runs in real time on CPU, and self-calibrates to each new
camera/scene during the first ~60 frames.

**Pipeline & drawing** (`pipeline.py`) ties detection + anomaly detection
together and draws bounding boxes (green = normal, red = flagged), highlights
the anomaly region, and shows a status bar + alert banner on the frame.

**Server** (`server.py`) is a FastAPI app that serves the frontend and
streams annotated frames + JSON telemetry over a WebSocket
(`/ws/stream`) as base64 JPEGs, so the browser shows a live "feed".
The backend analyzes every processed frame, while the browser preview is sent
at up to 12 FPS to reduce image-transfer and rendering overhead. The dashboard
shows analyzed and preview frame numbers separately. Use **Export detections
(Excel CSV)** to download one spreadsheet row per anomaly, including its frame
number, detection time, type, score, and available details. The visible alert
list shows the latest 40 detections.

**CLI** (`run_cli.py`) runs the exact same pipeline without any web server —
useful for quickly testing on a video file and saving an annotated output.

---

## 2. Setup

### Requirements
- Python 3.9–3.12
- pip
- (Optional) an NVIDIA GPU + CUDA for faster inference — CPU works fine for
  testing, just slower.

### Install

```bash
cd crowd-anomaly-detection
pip install -r requirements.txt
```

On Windows, run `start_server.bat` from this project folder instead. It creates
a project-local `.venv` with Python 3.11 if needed, installs these dependencies
into that environment, then starts the web app. Keep its terminal open while
using the dashboard; closing it stops the server and makes localhost refuse
connections. The dependency list is saved in `requirements.txt`, and installed
packages persist in `.venv` between runs.

This installs: `ultralytics` (YOLOv11), `lap` (ByteTrack support),
`opencv-python`, `numpy`, `fastapi`, `uvicorn[standard]` (including WebSocket
support), and `python-multipart`. Ultralytics also installs PyTorch and its
supporting packages automatically.

> **First run will auto-download the YOLO weights.** The first time you run
> the detector, `ultralytics` automatically downloads `yolo11n.pt` (~5–6 MB)
> from GitHub. This requires normal internet access — if you're behind a
> restrictive firewall/proxy that blocks `github.com` /
> `release-assets.githubusercontent.com`, the download will fail; either
> allow that domain or manually download the weights from
> https://github.com/ultralytics/assets/releases and place the `.pt` file in
> the `backend/` folder (or pass its path via `--model`).

---

## 3. Running it

### Option A — Web dashboard (recommended)

On Windows, from this project folder, run:

```powershell
.\start_server.bat
```

For other platforms, or after installing dependencies in the active Python
environment, run:

```bash
uvicorn backend.server:app --host 127.0.0.1 --port 8000
```

Keep the server terminal open, then open **http://127.0.0.1:8000** in your
browser. In the dashboard:

1. **Upload a video file** (drag-and-drop or click the upload box), **or**
   type a **live source** into "Live feed URL":
   - `0` → the backend server's default webcam (only when explicitly selected)
   - `rtsp://user:pass@camera-ip:554/stream` → an RTSP CCTV camera
   - `http://camera-ip:8080/video` → an HTTP/MJPEG camera stream
   Starting without choosing a video or live source does not open a webcam.
   A hosted server such as Render does not have access to your computer's
   webcam; source `0` refers to a camera attached to the server.
2. Pick a model size (Nano = fastest, Medium = most accurate) and confidence
   threshold.
3. Click **Start monitoring**. The video panel shows the live annotated feed;
   the right panel shows live motion telemetry and the alert log.
4. The first ~60 frames calibrate the "normal" baseline for that specific
   video/camera — keep that window free of unusual activity for the best
   results, just like a real surveillance system warming up.

### Option B — Command line (no browser needed)

Process a video file and save an annotated copy:

```bash
cd backend
python run_cli.py --input /path/to/video.mp4 --output ../outputs/result.mp4
```

Live webcam, with a preview window (press `q` to quit):

```bash
python run_cli.py --input 0
```

RTSP/CCTV stream:

```bash
python run_cli.py --input "rtsp://user:pass@192.168.1.50:554/stream" --output ../outputs/cctv_result.mp4
```

Useful flags:
```
--model yolo11s.pt     # use a bigger/more accurate model (n/s/m/l/x)
--conf 0.4             # detection confidence threshold
--calib-frames 90      # longer calibration window for noisier scenes
--no-preview           # disable the cv2 window (e.g. running on a server)
```

Output: an annotated `.mp4` plus a `<output>_alerts.json` file logging every
anomaly detected (frame number, type, score, timestamp).

---

## 4. Testing without real CCTV footage

Any video with people walking works for a basic test. To see the anomaly
types fire, try clips that include:
- a calm period first (so the baseline calibrates on "normal" behaviour)
- people suddenly running
- a crowd scattering quickly
- a scuffle/fight in a small area

Stock footage sites (Pexels, Pixabay) have free "crowd walking" and
"people running" clips suitable for a quick demo.

---

## 5. Deploying for access from any device

This project uses a static frontend, an API backend, and Supabase for Google
authentication and persistent analytics:

- **Netlify** hosts the static dashboard in `frontend/`.
- **Render** runs the Python FastAPI backend, YOLO detector, OpenCV pipeline,
  uploads, and WebSocket stream.
- **Supabase** provides Google sign-in and Postgres storage for authorized
  accounts, monitoring sessions, sampled frame metrics, and alerts.

The deployment manifests at the repository root point to the application in
`crowd-anomaly-detection (1)/crowd-anomaly-detection/`.

### Configure Supabase

1. Create a Supabase project and open its SQL Editor.
2. Run [`supabase_schema.sql`](./supabase_schema.sql) to create the private
   allowlist, analytics tables, and admin audit functions. Existing deployments
   should run the updated script again to add the session-note and audit schema.
3. In **Authentication > Providers**, enable Google and add the Google OAuth
   client ID and secret. Add the Supabase callback URL shown on that page to
   the Google OAuth client's authorized redirect URIs.
4. Add the deployed frontend URL to Supabase's allowed redirect URLs.
5. Copy the project URL, publishable key, and secret key from **Project
   Settings > API Keys**. The secret key is backend-only and must never be
   committed or placed in frontend configuration.

### Deploy the backend on Render

1. Push this repository to GitHub. In Render, choose **New > Blueprint** and
   select the repository. Render reads the root-level `render.yaml`, which
   sets the application subdirectory and free service plan.
2. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SECRET_KEY` in the
   Render environment settings. The Blueprint marks these values as
   dashboard-only; do not add real values to YAML or source files.
3. Set `INITIAL_ADMIN_EMAIL` to the verified Google email that will bootstrap
   the first administrator, using Render's environment settings rather than
   committing the address. That exact account is added to the allowlist as
   admin on its first successful sign-in.
4. Set `FRONTEND_ORIGINS` to the exact deployed frontend origin, such as
   `https://your-dashboard.netlify.app` (no trailing slash).
5. Copy the API URL, such as `https://sentry-crowd-anomaly-api.onrender.com`.

The first request downloads `yolo11n.pt`, so startup can take longer. Render's
free service may sleep while idle and has limited memory; it is suitable for a
demo, not dependable low-latency monitoring. Analytics persist in Supabase even
when the backend restarts; uploaded video files are temporary backend files.
Uploaded video and camera streams are processed by Render when using this
hosted backend. Only send footage you are authorized to process on that service;
use a local backend instead for footage that must remain on your own machine.

### Deploy the dashboard on Netlify

1. Import this repository into Netlify. The root-level `netlify.toml` publishes
   the nested `frontend/` directory and runs `netlify-build.js`.
2. In Netlify's environment variables, set `SENTRY_API_URL` to the Render
   service's HTTPS origin. The build writes this public URL to the generated
   `frontend/runtime-config.js`; do not put any secret values in this variable.
3. Deploy the frontend. Add the Netlify site URL to `FRONTEND_ORIGINS` on
   Render and redeploy/restart the API.
4. In Supabase Auth URL configuration, set the site URL to the Netlify origin
   and confirm the redirect URL is allowed.

The browser uses a bearer token for API and WebSocket requests. Backend routes
verify that token with Supabase and enforce the server-side email allowlist.
Administrators can authorize Google emails, change roles, and revoke access in
**Settings**. They can view sessions across accounts, add audited session notes,
and delete sessions; deletion also removes that session's frame metrics and
anomaly events, while the admin audit history is retained. Session creation
continues through monitoring. There is no public registration. Configure HTTPS
for both deployed services. Use **Analytics** for persisted session graphs and
**Alerts** for saved frame references and exports.

The Supabase publishable/anon key in browser code is public by design and is
not an admin credential. The Supabase secret/service-role key, Google OAuth
client secret, and admin bootstrap email must remain in private provider
settings; never place them in `frontend/`, Netlify variables, or committed
configuration. Supabase row-level security and the server-side allowlist must
remain enabled. The current schema enables row-level security on its data
tables; apply it to the Supabase project before using real data.

### Local authentication setup

The dashboard stays locked until Supabase is configured; it does not fall back
to a client-only or demo login. For local use, copy `.env.example` to `.env`
in the project folder and fill in these values:

```text
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=sb_publishable_your-public-key
SUPABASE_SECRET_KEY=sb_secret_your-private-key
INITIAL_ADMIN_EMAIL=admin@example.com
FRONTEND_ORIGINS=http://127.0.0.1:8000,http://localhost:8000
```

Use the same project URL and publishable key as `frontend/config.js`. Get the
secret key from **Project Settings > API Keys**; it is backend-only. `.env` is
git-ignored. In Supabase Auth URL settings, allow `http://127.0.0.1:8000` as a
redirect, then start the app with `python server.py`. The backend still accepts
the legacy `SUPABASE_SERVICE_ROLE_KEY` variable during migration.

### Free static preview

If no paid backend is available, deploy only the `frontend/` folder to Netlify
or GitHub Pages. The dashboard automatically enters a clearly labeled browser
demo mode when the Python WebSocket is unavailable. This demonstrates the UI
and telemetry flow, but it does not run YOLO detection; real analysis still
requires the local FastAPI server or a hosted Python backend.

---

## 6. Tuning

All thresholds live at the top of `OpticalFlowAnomalyDetector.__init__` in
`anomaly_detector.py`:

| Parameter | Effect |
|---|---|
| `calibration_frames` | how many frames to learn "normal" before alerting |
| `running_z_thresh` | lower = more sensitive to speed spikes |
| `panic_z_thresh` | lower = more sensitive to panic-like dispersal |
| `fight_entropy_thresh` | lower = more sensitive to localized chaotic motion |
| `debounce_frames` | how many consecutive frames are needed before alerting |

If you get false alarms on a specific camera, try raising the relevant
threshold or extending `calibration_frames`; if real events are missed,
lower the thresholds.

---

## 7. Extending this project

- Swap `yolo11n.pt` for `yolo11s.pt`/`yolo11m.pt` for better accuracy.
- Add an LSTM/autoencoder on top of the existing optical-flow feature stream
  (`mean_magnitude`, `motion_std`, `direction_entropy` per frame) if you
  later have labeled anomaly data — the features are already extracted, so
  this would be a drop-in replacement for the rule-based `_classify` step.
- Add e-mail/SMS/webhook alerting from `pipeline.py`'s `alert_log`.
- Persist alerts to a database instead of the in-memory rolling log.
