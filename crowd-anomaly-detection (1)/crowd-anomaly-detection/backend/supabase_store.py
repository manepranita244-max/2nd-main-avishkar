"""Small async Supabase Auth and PostgREST client for the application."""

import logging
import os
import re
from pathlib import Path
from urllib.parse import quote

import httpx
from dotenv import load_dotenv
from fastapi import HTTPException, Request


PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

LOGGER = logging.getLogger(__name__)
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY", "").strip() or os.getenv(
    "SUPABASE_SERVICE_ROLE_KEY", ""
).strip()
INITIAL_ADMIN_EMAIL = os.getenv("INITIAL_ADMIN_EMAIL", "").strip().lower()
EMAIL_PATTERN = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$")


def require_supabase_config():
    if not SUPABASE_URL or not SUPABASE_ANON_KEY or not SUPABASE_SECRET_KEY:
        raise HTTPException(
            status_code=503,
            detail="Authentication storage is not configured. Set the Supabase backend environment variables.",
        )


async def supabase_request(method, path, *, service_role=True, token=None, params=None, payload=None, prefer=None):
    require_supabase_config()
    key = SUPABASE_SECRET_KEY if service_role else SUPABASE_ANON_KEY
    headers = {"apikey": key}
    if service_role and not key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {key}"
    elif token:
        headers["Authorization"] = f"Bearer {token}"
    if payload is not None:
        headers["Content-Type"] = "application/json"
    if prefer:
        headers["Prefer"] = prefer
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            response = await client.request(
                method,
                f"{SUPABASE_URL}{path}",
                headers=headers,
                params=params,
                json=payload,
            )
    except httpx.HTTPError as error:
        LOGGER.exception("Supabase request failed")
        raise HTTPException(status_code=503, detail="Authentication or analytics storage is unavailable.") from error

    if (
        response.status_code == 403
        and not service_role
        and path == "/auth/v1/user"
    ):
        LOGGER.info("Supabase rejected an invalid or expired user session (HTTP 403)")
        raise HTTPException(
            status_code=401,
            detail="Your sign-in session is invalid or expired. Sign in again to continue.",
        )
    if response.status_code >= 400:
        if response.status_code == 401 and not service_role:
            raise HTTPException(status_code=401, detail="Sign in again to continue.")
        try:
            error_body = response.json()
        except ValueError:
            error_body = {}
        error_code = error_body.get("code") or error_body.get("error") if isinstance(error_body, dict) else None
        if not isinstance(error_code, str):
            error_code = ""
        error_message = ""
        if isinstance(error_body, dict):
            error_message = (
                error_body.get("message")
                or error_body.get("msg")
                or error_body.get("details")
                or error_body.get("hint")
                or ""
            )
        if not isinstance(error_message, str):
            error_message = str(error_message or "")
        if not error_message:
            error_message = response.text
        error_message = re.sub(r"(?i)bearer\s+\S+", "Bearer [redacted]", error_message)
        error_message = re.sub(
            r"\b(?:eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|sb_(?:secret|publishable)_[A-Za-z0-9_-]+)\b",
            "[redacted-key]",
            error_message,
        )
        error_message = re.sub(
            r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b",
            "[redacted-email]",
            error_message,
            flags=re.IGNORECASE,
        )[:160]
        LOGGER.error(
            "Supabase returned HTTP %s for %s %s (code=%s, message=%s)",
            response.status_code,
            method,
            path,
            error_code or "unknown",
            error_message or "unknown",
        )
        detail = f"Supabase rejected the request (HTTP {response.status_code}"
        if error_code:
            detail += f", code={error_code}"
        elif error_message:
            detail += f", message={error_message}"
        detail += "). Check the configured schema and keys."
        raise HTTPException(status_code=502, detail=detail)
    if not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        return None


async def authenticate_token(token):
    if not token:
        raise HTTPException(status_code=401, detail="Sign-in is required.")
    user = await supabase_request(
        "GET",
        "/auth/v1/user",
        service_role=False,
        token=token,
    )
    email = str(user.get("email", "")).strip().lower()
    user_id = str(user.get("id", ""))
    app_metadata = user.get("app_metadata") or {}
    user_metadata = user.get("user_metadata") or {}
    provider = app_metadata.get("provider")
    if not email or not user_id or user.get("email_confirmed_at") is None or provider != "google":
        raise HTTPException(status_code=401, detail="A verified Google account is required.")

    if INITIAL_ADMIN_EMAIL and email == INITIAL_ADMIN_EMAIL:
        await supabase_request(
            "POST",
            "/rest/v1/authorized_users",
            params={"on_conflict": "email"},
            payload={"email": email, "role": "admin"},
            prefer="resolution=merge-duplicates,return=minimal",
        )

    rows = await supabase_request(
        "GET",
        "/rest/v1/authorized_users",
        params={"select": "email,role", "email": f"eq.{email}", "limit": "1"},
    )
    if not rows:
        raise HTTPException(status_code=403, detail="This Google account has not been authorized by an administrator.")

    return {
        "id": user_id,
        "email": email,
        "name": user_metadata.get("full_name") or user_metadata.get("name") or email,
        "role": rows[0]["role"],
        "access_token": token,
    }


async def authenticate_request(request: Request):
    authorization = request.headers.get("authorization", "")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(status_code=401, detail="Sign-in is required.")
    return await authenticate_token(token.strip())


async def require_admin(user):
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Administrator access is required.")
    return user


def validate_email(email):
    normalized = str(email).strip().lower()
    if len(normalized) > 254 or not EMAIL_PATTERN.fullmatch(normalized):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    return normalized


async def persist_record(table, record):
    await supabase_request(
        "POST",
        f"/rest/v1/{quote(table)}",
        payload=record,
        prefer="return=minimal",
    )


async def update_record(table, params, record):
    await supabase_request(
        "PATCH",
        f"/rest/v1/{quote(table)}",
        params=params,
        payload=record,
        prefer="return=minimal",
    )
