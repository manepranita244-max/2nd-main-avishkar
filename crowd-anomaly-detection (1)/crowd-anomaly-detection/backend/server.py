"""
server.py
---------
FastAPI backend that:
  1. Serves the HTML/CSS/JS frontend (static files).
  2. Accepts an uploaded video file OR a webcam/RTSP/CCTV source string.
  3. Streams processed (annotated) frames as base64 JPEG over a WebSocket,
     along with JSON metadata (people count, anomaly alerts, stats).
  4. Exposes a REST endpoint to fetch the rolling alert log.

Run with:
    uvicorn server:app --reload --host 0.0.0.0 --port 8000

Then open http://localhost:8000 in a browser.
"""

import asyncio
import base64
import json
import logging
import os
import shutil
import time
import uuid
from datetime import datetime, timezone

import cv2
from fastapi import Depends, FastAPI, UploadFile, File, WebSocket, WebSocketDisconnect, Body, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:
    from .pipeline import CrowdAnomalyPipeline
    from . import supabase_store
except ImportError:
    from pipeline import CrowdAnomalyPipeline
    import supabase_store

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.abspath(os.path.join(BASE_DIR, ".."))
FRONTEND_DIR = os.path.join(BASE_DIR, "..", "frontend")
UPLOAD_DIR = os.path.join(BASE_DIR, "..", "sample_data", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

LOGGER = logging.getLogger(__name__)
app = FastAPI(title="Crowd Anomaly Detection")
allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS",
        "http://localhost:8000,http://127.0.0.1:8000,http://localhost:5500,http://127.0.0.1:5500",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Holds active pipeline + capture per session id so multiple browser tabs
# don't fight over the same state.
SESSIONS = {}


class AuthorizedUserRequest(BaseModel):
    email: str
    role: str = "user"


class AuthorizedUserRoleRequest(BaseModel):
    role: str


class AdminSessionNoteRequest(BaseModel):
    admin_note: str = Field(max_length=2000)


async def admin_rpc(function_name, payload):
    result = await supabase_store.supabase_request(
        "POST",
        f"/rest/v1/rpc/{function_name}",
        payload=payload,
    )
    if not isinstance(result, dict) or not result.get("error"):
        return result
    errors = {
        "already_authorized": (409, "This email is already authorized."),
        "active_session": (409, "Stop the active monitoring session before deleting it."),
        "invalid_action": (422, "Unsupported account operation."),
        "invalid_role": (422, "Role must be admin or user."),
        "last_admin": (409, "The last administrator cannot be removed or demoted."),
        "not_found": (404, "The requested record was not found."),
        "note_too_long": (422, "Session notes must be 2000 characters or fewer."),
        "protected_account": (409, "The bootstrap administrator cannot be changed here."),
        "self_change_not_allowed": (409, "You cannot revoke or demote your own account."),
    }
    status_code, detail = errors.get(result["error"], (502, "The administrative operation failed."))
    raise HTTPException(status_code=status_code, detail=detail)


def validate_session_id(session_id):
    if not session_id or len(session_id) > 64 or any(
        char not in "0123456789abcdef-" for char in session_id.lower()
    ):
        raise HTTPException(status_code=404, detail="Monitoring session not found.")
    return session_id


async def current_user(request: Request):
    return await supabase_store.authenticate_request(request)


def public_user(user):
    return {key: user[key] for key in ("id", "email", "name", "role")}


@app.get("/")
async def index():
    return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))


@app.get("/config.js")
async def frontend_config():
    return FileResponse(os.path.join(FRONTEND_DIR, "config.js"), media_type="application/javascript")


@app.get("/app.js")
async def frontend_app():
    return FileResponse(os.path.join(FRONTEND_DIR, "app.js"), media_type="application/javascript")


@app.get("/style.css")
async def frontend_styles():
    return FileResponse(os.path.join(FRONTEND_DIR, "style.css"), media_type="text/css")


@app.get("/favicon.ico")
@app.get("/favicon.svg")
async def frontend_favicon():
    return FileResponse(
        os.path.join(FRONTEND_DIR, "favicon.svg"),
        media_type="image/svg+xml",
    )


app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/api/auth/me")
async def auth_me(user=Depends(current_user)):
    return public_user(user)


@app.get("/api/auth/admin/users")
async def list_authorized_users(user=Depends(current_user)):
    await supabase_store.require_admin(user)
    users = await supabase_store.supabase_request(
        "GET",
        "/rest/v1/authorized_users",
        params={"select": "email,role,created_at", "order": "created_at.asc"},
    )
    return [
        {
            **authorized_user,
            "protected": (
                authorized_user["email"] == supabase_store.INITIAL_ADMIN_EMAIL
                or authorized_user["email"] == user["email"]
            ),
        }
        for authorized_user in users
    ]


@app.post("/api/auth/admin/users")
async def authorize_user(payload: AuthorizedUserRequest, user=Depends(current_user)):
    await supabase_store.require_admin(user)
    email = supabase_store.validate_email(payload.email)
    if payload.role not in {"admin", "user"}:
        raise HTTPException(status_code=422, detail="Role must be admin or user.")
    return await admin_rpc(
        "admin_manage_authorized_user",
        {
            "p_action": "create",
            "p_email": email,
            "p_role": payload.role,
            "p_actor_email": user["email"],
            "p_bootstrap_email": supabase_store.INITIAL_ADMIN_EMAIL,
        },
    )


@app.patch("/api/auth/admin/users/{email}")
async def update_authorized_user(email: str, payload: AuthorizedUserRoleRequest, user=Depends(current_user)):
    await supabase_store.require_admin(user)
    normalized_email = supabase_store.validate_email(email)
    if payload.role not in {"admin", "user"}:
        raise HTTPException(status_code=422, detail="Role must be admin or user.")
    return await admin_rpc(
        "admin_manage_authorized_user",
        {
            "p_action": "update_role",
            "p_email": normalized_email,
            "p_role": payload.role,
            "p_actor_email": user["email"],
            "p_bootstrap_email": supabase_store.INITIAL_ADMIN_EMAIL,
        },
    )


@app.delete("/api/auth/admin/users/{email}")
async def revoke_user(email: str, user=Depends(current_user)):
    await supabase_store.require_admin(user)
    normalized_email = supabase_store.validate_email(email)
    return await admin_rpc(
        "admin_manage_authorized_user",
        {
            "p_action": "revoke",
            "p_email": normalized_email,
            "p_role": "",
            "p_actor_email": user["email"],
            "p_bootstrap_email": supabase_store.INITIAL_ADMIN_EMAIL,
        },
    )


@app.post("/api/upload", dependencies=[Depends(current_user)])
async def upload_video(file: UploadFile = File(...)):
    """Save an uploaded video file and return a session_id + source path
    that the websocket endpoint can be told to open."""
    ext = os.path.splitext(file.filename)[1] or ".mp4"
    fname = f"{uuid.uuid4().hex}{ext}"
    fpath = os.path.join(UPLOAD_DIR, fname)
    with open(fpath, "wb") as f:
        shutil.copyfileobj(file.file, f)
    return JSONResponse({"source": fpath, "filename": file.filename})


@app.get("/api/sources")
async def list_sources():
    """Helpful info for the frontend: what source types are supported."""
    return {
        "webcam": "0 (or any integer index of a local webcam)",
        "rtsp_example": "rtsp://username:password@camera-ip:554/stream",
        "http_example": "http://camera-ip:8080/video",
        "note": "For a real CCTV feed, paste its RTSP/HTTP URL into the 'Live Feed URL' field.",
    }


@app.get("/api/analytics/sessions")
async def list_monitoring_sessions(user=Depends(current_user)):
    admin = user["role"] == "admin"
    page_size = 1000 if admin else 100
    params = {
        "select": (
            "id,owner_email,source_kind,model,admin_note,status,started_at,ended_at,total_frames,anomaly_count,peak_people_count"
            if admin
            else "id,source_kind,model,status,started_at,ended_at,total_frames,anomaly_count,peak_people_count"
        ),
        "order": "started_at.desc",
        "limit": str(page_size),
    }
    if not admin:
        params["owner_id"] = f"eq.{user['id']}"
    sessions = []
    offset = 0
    while True:
        params["offset"] = str(offset)
        page = await supabase_store.supabase_request(
            "GET",
            "/rest/v1/monitoring_sessions",
            params=params,
        )
        sessions.extend(page)
        if not admin or len(page) < page_size:
            break
        offset += page_size
    return {"sessions": sessions}


@app.get("/api/analytics/events")
async def list_user_anomaly_events(user=Depends(current_user)):
    params = {
        "select": "session_id,frame_idx,detected_at,type,label,score,detail",
        "order": "detected_at.desc",
        "limit": "1000",
    }
    if user["role"] != "admin":
        params["owner_id"] = f"eq.{user['id']}"
    return await supabase_store.supabase_request(
        "GET",
        "/rest/v1/anomaly_events",
        params=params,
    )


async def owned_session(session_id, user):
    validate_session_id(session_id)
    params = {
        "select": "id",
        "id": f"eq.{session_id}",
        "limit": "1",
    }
    if user["role"] != "admin":
        params["owner_id"] = f"eq.{user['id']}"
    rows = await supabase_store.supabase_request(
        "GET",
        "/rest/v1/monitoring_sessions",
        params=params,
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Monitoring session not found.")


@app.get("/api/analytics/sessions/{session_id}/frames")
async def session_frame_metrics(session_id: str, user=Depends(current_user)):
    await owned_session(session_id, user)
    return await supabase_store.supabase_request(
        "GET",
        "/rest/v1/frame_metrics",
        params={
            "select": "frame_idx,recorded_at,people_count,mean_magnitude,motion_std,direction_entropy,processing_fps,latency_ms",
            "session_id": f"eq.{session_id}",
            "order": "frame_idx.asc",
            "limit": "3000",
        },
    )


@app.patch("/api/admin/sessions/{session_id}")
async def update_monitoring_session_note(
    session_id: str,
    payload: AdminSessionNoteRequest,
    user=Depends(current_user),
):
    await supabase_store.require_admin(user)
    validate_session_id(session_id)
    return await admin_rpc(
        "admin_update_session_note",
        {
            "p_session_id": session_id,
            "p_note": payload.admin_note.strip(),
            "p_actor_email": user["email"],
        },
    )


@app.delete("/api/admin/sessions/{session_id}")
async def delete_monitoring_session(session_id: str, user=Depends(current_user)):
    await supabase_store.require_admin(user)
    validate_session_id(session_id)
    if SESSIONS.get(session_id, {}).get("running"):
        raise HTTPException(status_code=409, detail="Stop the active monitoring session before deleting it.")
    return await admin_rpc(
        "admin_delete_monitoring_session",
        {"p_session_id": session_id, "p_actor_email": user["email"]},
    )


@app.get("/api/admin/audit")
async def list_admin_audit_log(user=Depends(current_user)):
    await supabase_store.require_admin(user)
    return await supabase_store.supabase_request(
        "GET",
        "/rest/v1/admin_audit_log",
        params={
            "select": "id,entity_type,entity_id,action,actor_email,changes,created_at",
            "order": "created_at.desc",
            "limit": "200",
        },
    )


@app.get("/api/analytics/sessions/{session_id}/events")
async def session_anomaly_events(session_id: str, user=Depends(current_user)):
    await owned_session(session_id, user)
    return await supabase_store.supabase_request(
        "GET",
        "/rest/v1/anomaly_events",
        params={
            "select": "frame_idx,detected_at,type,label,score,detail,track_ids,region",
            "session_id": f"eq.{session_id}",
            "order": "frame_idx.desc",
            "limit": "1000",
        },
    )


@app.post("/api/evaluate")
async def evaluate_predictions(payload: dict = Body(...)):
    """Evaluate frame labels against supplied ground truth without inventing data."""
    truth = [str(value).upper() for value in payload.get("ground_truth", [])]
    predicted = [str(value).upper() for value in payload.get("predictions", [])]
    if not truth or len(truth) != len(predicted):
        return JSONResponse(
            {"error": "ground_truth and predictions must be non-empty and equal length"},
            status_code=400,
        )

    labels = sorted(set(truth) | set(predicted))
    accuracy = sum(actual == guess for actual, guess in zip(truth, predicted)) / len(truth)
    precision_values = []
    recall_values = []
    f1_values = []
    false_positive_rates = []
    for label in labels:
        tp = sum(actual == label and guess == label for actual, guess in zip(truth, predicted))
        fp = sum(actual != label and guess == label for actual, guess in zip(truth, predicted))
        fn = sum(actual == label and guess != label for actual, guess in zip(truth, predicted))
        tn = len(truth) - tp - fp - fn
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        fpr = fp / (fp + tn) if fp + tn else 0.0
        precision_values.append(precision)
        recall_values.append(recall)
        f1_values.append(f1)
        false_positive_rates.append(fpr)

    return {
        "samples": len(truth),
        "labels": labels,
        "accuracy": round(accuracy, 4),
        "precision": round(sum(precision_values) / len(precision_values), 4),
        "recall": round(sum(recall_values) / len(recall_values), 4),
        "f1": round(sum(f1_values) / len(f1_values), 4),
        "false_positive_rate": round(sum(false_positive_rates) / len(false_positive_rates), 4),
    }


def open_capture(source):
    """Open a source with a small buffer so processing does not trail input."""
    capture = cv2.VideoCapture(source)
    capture.set(cv2.CAP_PROP_BUFFERSIZE, 1)
    return capture


async def analytics_writer(queue, write_errors):
    while True:
        item = await queue.get()
        try:
            if item is None:
                return
            table, record = item
            await supabase_store.persist_record(table, record)
        except HTTPException as error:
            LOGGER.error("Could not persist monitoring analytics: %s", error.detail)
            if not write_errors:
                write_errors.append("Some analytics could not be saved. Check the Supabase database configuration.")
        finally:
            queue.task_done()


def source_category(source):
    if isinstance(source, int):
        return "webcam"
    if isinstance(source, str) and source.lower().startswith(("rtsp://", "http://", "https://")):
        return "network_stream"
    return "uploaded_video"


def validate_uploaded_source(source):
    if not isinstance(source, str):
        return
    if source.lower().startswith(("rtsp://", "http://", "https://")):
        return
    resolved_source = os.path.realpath(source)
    resolved_upload_dir = os.path.realpath(UPLOAD_DIR)
    try:
        if os.path.commonpath((resolved_upload_dir, resolved_source)) != resolved_upload_dir:
            raise HTTPException(status_code=400, detail="Video source must be uploaded through the dashboard.")
    except ValueError as error:
        raise HTTPException(status_code=400, detail="Invalid uploaded video path.") from error
    if not os.path.isfile(resolved_source):
        raise HTTPException(status_code=400, detail="Uploaded video is no longer available. Upload it again.")


def require_stream_source(source):
    if source is None or (isinstance(source, str) and not source.strip()):
        raise HTTPException(
            status_code=400,
            detail="Choose a video or live feed source before starting monitoring.",
        )
    return source


@app.websocket("/ws/stream")
async def stream_ws(websocket: WebSocket):
    await websocket.accept()
    pipeline = None
    cap = None
    analytics_queue = None
    writer_task = None
    analytics_errors = []
    user = None
    completion_status = "interrupted"
    processed_frames = 0
    anomaly_count = 0
    peak_people_count = 0
    last_info = None
    last_metric_frame = 0
    session_id = uuid.uuid4().hex

    try:
        # First message from client must specify the source:
        # {"source": "<path or 0 or rtsp url>", "model": "yolo11n.pt", "conf": 0.35}
        init_msg = await websocket.receive_text()
        cfg = json.loads(init_msg)
        user = await supabase_store.authenticate_token(cfg.get("access_token"))
        source = require_stream_source(cfg.get("source"))
        model_path = cfg.get("model", "yolo11n.pt")
        if not os.path.isabs(model_path):
            project_model_path = os.path.join(PROJECT_DIR, model_path)
            if os.path.isfile(project_model_path):
                model_path = project_model_path
        conf = float(cfg.get("conf", 0.35))

        # numeric strings -> int (webcam index)
        if isinstance(source, str) and source.strip().lstrip("-").isdigit():
            source = int(source)
        validate_uploaded_source(source)

        pipeline = CrowdAnomalyPipeline(model_path=model_path, conf=conf)
        SESSIONS[session_id] = {"pipeline": pipeline, "running": True}

        cap = open_capture(source)
        if not cap.isOpened():
            await websocket.send_text(json.dumps({
                "type": "error",
                "message": f"Could not open video source: {source}",
            }))
            return

        await supabase_store.persist_record("monitoring_sessions", {
            "id": session_id,
            "owner_id": user["id"],
            "owner_email": user["email"],
            "source_kind": source_category(source),
            "model": os.path.basename(model_path),
            "status": "running",
        })
        analytics_queue = asyncio.Queue()
        writer_task = asyncio.create_task(analytics_writer(analytics_queue, analytics_errors))
        SESSIONS[session_id] = {
            "pipeline": pipeline,
            "running": True,
            "owner_id": user["id"],
            "analytics_queue": analytics_queue,
        }

        # Reduce stale-frame buffering and prefer a higher capture FPS where the
        # source supports it. This keeps the live stream responsive instead of
        # queueing old frames behind a slow processing loop.
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        requested_fps = float(cfg.get("fps", 90.0) or 90.0)
        if requested_fps > 0:
            cap.set(cv2.CAP_PROP_FPS, requested_fps)

        await websocket.send_text(json.dumps({"type": "started", "session_id": session_id}))

        frame_skip = max(0, int(cfg.get("frame_skip", 0)))  # process every Nth frame for speed
        preview_fps = float(cfg.get("preview_fps", 12.0))
        if not 1.0 <= preview_fps <= 30.0:
            raise ValueError("preview_fps must be between 1 and 30")
        preview_interval = 1.0 / preview_fps
        last_preview_at = 0.0
        last_metric_at = time.monotonic()
        count = 0

        reconnect_attempts = 0
        while True:
            # allow client to send control messages (e.g. stop) without blocking
            try:
                control = await asyncio.wait_for(websocket.receive_text(), timeout=0.001)
                msg = json.loads(control)
                if msg.get("action") == "stop":
                    completion_status = "completed"
                    break
            except asyncio.TimeoutError:
                pass
            except WebSocketDisconnect:
                break

            ret, frame = cap.read()
            if not ret:
                is_network_source = isinstance(source, str) and source.lower().startswith(("rtsp://", "http://", "https://"))
                if is_network_source and reconnect_attempts < 5:
                    reconnect_attempts += 1
                    cap.release()
                    await websocket.send_text(json.dumps({
                        "type": "reconnecting",
                        "attempt": reconnect_attempts,
                    }))
                    await asyncio.sleep(min(2.0, 0.25 * reconnect_attempts))
                    cap = open_capture(source)
                    if cap.isOpened():
                        continue
                await websocket.send_text(json.dumps({"type": "ended"}))
                completion_status = "completed"
                break

            reconnect_attempts = 0

            count += 1
            if frame_skip and count % (frame_skip + 1) != 0:
                continue

            annotated, info = pipeline.process_frame(frame)
            last_info = info
            processed_frames = info["frame_idx"]
            peak_people_count = max(peak_people_count, info["people_count"])
            anomalies = info.get("anomalies", [])
            anomaly_count += len(anomalies)

            for anomaly in anomalies:
                analytics_queue.put_nowait(("anomaly_events", {
                    "session_id": session_id,
                    "owner_id": user["id"],
                    "frame_idx": info["frame_idx"],
                    "detected_at": datetime.now(timezone.utc).isoformat(),
                    "type": anomaly["type"],
                    "label": anomaly["label"],
                    "score": anomaly["score"],
                    "detail": anomaly.get("detail"),
                    "track_ids": anomaly.get("track_ids"),
                    "region": anomaly.get("region"),
                }))

            now = time.monotonic()
            if now - last_metric_at >= 5.0:
                analytics_queue.put_nowait(("frame_metrics", {
                    "session_id": session_id,
                    "frame_idx": info["frame_idx"],
                    "people_count": info["people_count"],
                    "mean_magnitude": info["mean_magnitude"],
                    "motion_std": info["motion_std"],
                    "direction_entropy": info["direction_entropy"],
                    "processing_fps": info["processing_fps"],
                    "latency_ms": info["latency_ms"],
                }))
                last_metric_frame = info["frame_idx"]
                last_metric_at = now

            payload = {
                "type": "frame",
                "info": info,
            }
            if now - last_preview_at >= preview_interval:
                ok, buf = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 70])
                if ok:
                    payload["image"] = base64.b64encode(buf).decode("utf-8")
                    last_preview_at = now

            await websocket.send_text(json.dumps(payload))
            await asyncio.sleep(0)  # yield control

    except WebSocketDisconnect:
        pass
    except HTTPException as error:
        try:
            await websocket.send_text(json.dumps({"type": "error", "message": error.detail}))
        except (WebSocketDisconnect, RuntimeError):
            pass
    except Exception as e:
        try:
            await websocket.send_text(json.dumps({"type": "error", "message": str(e)}))
        except Exception:
            pass
    finally:
        if cap is not None:
            cap.release()
        if analytics_queue is not None and writer_task is not None:
            if last_info is not None and last_metric_frame != last_info["frame_idx"]:
                analytics_queue.put_nowait(("frame_metrics", {
                    "session_id": session_id,
                    "frame_idx": last_info["frame_idx"],
                    "people_count": last_info["people_count"],
                    "mean_magnitude": last_info["mean_magnitude"],
                    "motion_std": last_info["motion_std"],
                    "direction_entropy": last_info["direction_entropy"],
                    "processing_fps": last_info["processing_fps"],
                    "latency_ms": last_info["latency_ms"],
                }))
            analytics_queue.put_nowait(None)
            await analytics_queue.join()
            await writer_task
            if user is not None:
                try:
                    await supabase_store.update_record(
                        "monitoring_sessions",
                        {"id": f"eq.{session_id}", "owner_id": f"eq.{user['id']}"},
                        {
                            "status": completion_status,
                            "ended_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                            "total_frames": processed_frames,
                            "anomaly_count": anomaly_count,
                            "peak_people_count": peak_people_count,
                        },
                    )
                except HTTPException as error:
                    LOGGER.error("Could not finalize monitoring session %s: %s", session_id, error.detail)
                    analytics_errors.append("The monitoring session summary could not be saved.")
            if analytics_errors:
                try:
                    await websocket.send_text(json.dumps({
                        "type": "warning",
                        "message": " ".join(dict.fromkeys(analytics_errors)),
                    }))
                except WebSocketDisconnect:
                    pass
        SESSIONS.pop(session_id, None)
        try:
            await websocket.close()
        except Exception:
            pass


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        app,
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "8000")),
        reload=False,
    )
