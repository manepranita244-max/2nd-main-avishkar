import unittest
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx

from fastapi import HTTPException

PROJECT = Path(__file__).resolve().parents[1] / "crowd-anomaly-detection (1)" / "crowd-anomaly-detection"
sys.path.insert(0, str(PROJECT))

from backend import supabase_store


class SupabaseStoreTests(unittest.IsolatedAsyncioTestCase):
    def test_validate_email_normalizes_address(self):
        self.assertEqual(supabase_store.validate_email("  Person@Example.com "), "person@example.com")

    def test_validate_email_rejects_bad_address(self):
        with self.assertRaises(HTTPException) as raised:
            supabase_store.validate_email("not-an-email")
        self.assertEqual(raised.exception.status_code, 422)

    async def test_unverified_or_non_google_user_is_rejected(self):
        with patch.object(supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            request.return_value = {
                "id": "user-1",
                "email": "person@example.com",
                "email_confirmed_at": "2026-01-01T00:00:00Z",
                "app_metadata": {"provider": "github"},
            }
            with self.assertRaises(HTTPException) as raised:
                await supabase_store.authenticate_token("token")
        self.assertEqual(raised.exception.status_code, 401)
        request.assert_awaited_once()

    async def test_google_user_without_allowlist_entry_is_rejected(self):
        with patch.object(supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            request.side_effect = [
                {
                    "id": "user-1",
                    "email": "person@example.com",
                    "email_confirmed_at": "2026-01-01T00:00:00Z",
                    "app_metadata": {"provider": "google"},
                    "user_metadata": {},
                },
                [],
            ]
            with self.assertRaises(HTTPException) as raised:
                await supabase_store.authenticate_token("token")
        self.assertEqual(raised.exception.status_code, 403)

    async def test_bootstrap_email_is_promoted_to_admin(self):
        with patch.object(supabase_store, "INITIAL_ADMIN_EMAIL", "admin@example.com"), patch.object(
            supabase_store,
            "supabase_request",
            new_callable=AsyncMock,
        ) as request:
            request.side_effect = [
                {
                    "id": "admin-1",
                    "email": "admin@example.com",
                    "email_confirmed_at": "2026-01-01T00:00:00Z",
                    "app_metadata": {"provider": "google"},
                    "user_metadata": {"name": "Admin"},
                },
                None,
                [{"email": "admin@example.com", "role": "admin"}],
            ]
            user = await supabase_store.authenticate_token("token")
        self.assertEqual(user["role"], "admin")
        self.assertEqual(request.await_args_list[1].kwargs["payload"]["role"], "admin")

    async def test_secret_key_uses_apikey_without_bearer_header(self):
        response = httpx.Response(200, json=[])
        client = AsyncMock()
        client.request.return_value = response
        client_context = AsyncMock()
        client_context.__aenter__.return_value = client
        with patch.object(supabase_store, "SUPABASE_URL", "https://example.supabase.co"), patch.object(
            supabase_store, "SUPABASE_ANON_KEY", "public-key"
        ), patch.object(
            supabase_store, "SUPABASE_SECRET_KEY", "sb_secret_test"
        ), patch.object(
            supabase_store.httpx, "AsyncClient", return_value=client_context
        ):
            await supabase_store.supabase_request("GET", "/rest/v1/authorized_users")
        headers = client.request.await_args.kwargs["headers"]
        self.assertEqual(headers["apikey"], "sb_secret_test")
        self.assertNotIn("Authorization", headers)

    async def test_legacy_service_role_key_keeps_bearer_compatibility(self):
        response = httpx.Response(200, json=[])
        client = AsyncMock()
        client.request.return_value = response
        client_context = AsyncMock()
        client_context.__aenter__.return_value = client
        with patch.object(supabase_store, "SUPABASE_URL", "https://example.supabase.co"), patch.object(
            supabase_store, "SUPABASE_ANON_KEY", "public-key"
        ), patch.object(
            supabase_store, "SUPABASE_SECRET_KEY", "legacy-service-role"
        ), patch.object(
            supabase_store.httpx, "AsyncClient", return_value=client_context
        ):
            await supabase_store.supabase_request("GET", "/rest/v1/authorized_users")
        headers = client.request.await_args.kwargs["headers"]
        self.assertEqual(headers["Authorization"], "Bearer legacy-service-role")

    async def test_invalid_auth_session_is_reported_as_unauthorized(self):
        response = httpx.Response(403, json={"code": "invalid_jwt", "message": "do not expose this"})
        client = AsyncMock()
        client.request.return_value = response
        client_context = AsyncMock()
        client_context.__aenter__.return_value = client
        with patch.object(supabase_store, "SUPABASE_URL", "https://example.supabase.co"), patch.object(
            supabase_store, "SUPABASE_ANON_KEY", "public-key"
        ), patch.object(
            supabase_store, "SUPABASE_SECRET_KEY", "sb_secret_test"
        ), patch.object(
            supabase_store.httpx, "AsyncClient", return_value=client_context
        ):
            with self.assertRaises(HTTPException) as raised:
                await supabase_store.supabase_request(
                    "GET",
                    "/auth/v1/user",
                    service_role=False,
                    token="user-token",
                )
        self.assertEqual(raised.exception.status_code, 401)
        self.assertIn("Sign in again", raised.exception.detail)
        self.assertNotIn("do not expose this", raised.exception.detail)

    async def test_missing_auth_session_is_reported_as_unauthorized(self):
        response = httpx.Response(
            403,
            json={
                "code": "session_not_found",
                "message": "Session from session_id claim in JWT does not exist",
            },
        )
        client = AsyncMock()
        client.request.return_value = response
        client_context = AsyncMock()
        client_context.__aenter__.return_value = client
        with patch.object(supabase_store, "SUPABASE_URL", "https://example.supabase.co"), patch.object(
            supabase_store, "SUPABASE_ANON_KEY", "public-key"
        ), patch.object(
            supabase_store, "SUPABASE_SECRET_KEY", "sb_secret_test"
        ), patch.object(
            supabase_store.httpx, "AsyncClient", return_value=client_context
        ):
            with self.assertRaises(HTTPException) as raised:
                await supabase_store.supabase_request(
                    "GET",
                    "/auth/v1/user",
                    service_role=False,
                    token="user-token",
                )
        self.assertEqual(raised.exception.status_code, 401)
        self.assertNotIn("session_id", raised.exception.detail)

    async def test_supabase_error_message_fallback_is_redacted(self):
        response = httpx.Response(
            403,
            json={"message": "Forbidden for person@example.com; token eyJabc.def.ghi"},
        )
        client = AsyncMock()
        client.request.return_value = response
        client_context = AsyncMock()
        client_context.__aenter__.return_value = client
        with patch.object(supabase_store, "SUPABASE_URL", "https://example.supabase.co"), patch.object(
            supabase_store, "SUPABASE_ANON_KEY", "public-key"
        ), patch.object(
            supabase_store, "SUPABASE_SECRET_KEY", "sb_secret_test"
        ), patch.object(
            supabase_store.httpx, "AsyncClient", return_value=client_context
        ):
            with self.assertRaises(HTTPException) as raised:
                await supabase_store.supabase_request(
                    "GET",
                    "/rest/v1/authorized_users",
                )
        self.assertIn("[redacted-email]", raised.exception.detail)
        self.assertIn("[redacted-key]", raised.exception.detail)
        self.assertNotIn("person@example.com", raised.exception.detail)
