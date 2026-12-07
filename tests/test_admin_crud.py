import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

PROJECT = Path(__file__).resolve().parents[1] / "crowd-anomaly-detection (1)" / "crowd-anomaly-detection"
sys.path.insert(0, str(PROJECT))

from backend import server


ADMIN = {"id": "admin-1", "email": "admin@example.com", "role": "admin"}
USER = {"id": "user-1", "email": "user@example.com", "role": "user"}


class AdminCrudTests(unittest.IsolatedAsyncioTestCase):
    async def test_admin_session_list_is_not_owner_scoped(self):
        with patch.object(server.supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            request.return_value = []
            await server.list_monitoring_sessions(ADMIN)

        params = request.await_args.kwargs["params"]
        self.assertNotIn("owner_id", params)
        self.assertIn("admin_note", params["select"])

    async def test_user_session_list_remains_owner_scoped(self):
        with patch.object(server.supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            request.return_value = []
            await server.list_monitoring_sessions(USER)

        params = request.await_args.kwargs["params"]
        self.assertEqual(params["owner_id"], "eq.user-1")
        self.assertNotIn("admin_note", params["select"])

    async def test_admin_session_list_reads_every_page(self):
        pages = [[{"id": str(index)} for index in range(1000)], [{"id": "last"}]]
        with patch.object(server.supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            request.side_effect = pages
            result = await server.list_monitoring_sessions(ADMIN)

        self.assertEqual(len(result["sessions"]), 1001)
        self.assertEqual(request.await_args_list[1].kwargs["params"]["offset"], "1000")

    async def test_admin_can_authorize_another_admin(self):
        with patch.object(server.supabase_store, "require_admin", new_callable=AsyncMock), patch.object(
            server.supabase_store, "supabase_request", new_callable=AsyncMock
        ) as request:
            request.return_value = {"user": {"email": "operator@example.com", "role": "admin"}}
            result = await server.authorize_user(
                server.AuthorizedUserRequest(email="Operator@Example.com", role="admin"),
                ADMIN,
            )

        self.assertEqual(result["user"]["role"], "admin")
        self.assertEqual(request.await_args.kwargs["payload"]["p_action"], "create")

    async def test_admin_role_update_uses_audited_rpc(self):
        with patch.object(server.supabase_store, "require_admin", new_callable=AsyncMock), patch.object(
            server.supabase_store, "supabase_request", new_callable=AsyncMock
        ) as request:
            request.return_value = {"user": {"email": "operator@example.com", "role": "admin"}}
            result = await server.update_authorized_user(
                "Operator@Example.com",
                server.AuthorizedUserRoleRequest(role="admin"),
                ADMIN,
            )

        self.assertEqual(result["user"]["role"], "admin")
        self.assertEqual(request.await_args.args[1], "/rest/v1/rpc/admin_manage_authorized_user")
        self.assertEqual(request.await_args.kwargs["payload"]["p_action"], "update_role")
        self.assertEqual(request.await_args.kwargs["payload"]["p_email"], "operator@example.com")

    async def test_session_note_update_uses_audited_rpc(self):
        with patch.object(server.supabase_store, "require_admin", new_callable=AsyncMock), patch.object(
            server.supabase_store, "supabase_request", new_callable=AsyncMock
        ) as request:
            request.return_value = {"session": {"id": "a1b2", "admin_note": "reviewed"}}
            result = await server.update_monitoring_session_note(
                "a1b2",
                server.AdminSessionNoteRequest(admin_note="  reviewed  "),
                ADMIN,
            )

        self.assertEqual(result["session"]["admin_note"], "reviewed")
        self.assertEqual(request.await_args.args[1], "/rest/v1/rpc/admin_update_session_note")
        self.assertEqual(request.await_args.kwargs["payload"]["p_note"], "reviewed")

    async def test_admin_cannot_delete_a_running_session(self):
        with patch.object(server.supabase_store, "require_admin", new_callable=AsyncMock), patch.object(
            server, "SESSIONS", {"a1b2": {"running": True}}
        ), patch.object(server.supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            with self.assertRaises(HTTPException) as raised:
                await server.delete_monitoring_session("a1b2", ADMIN)

        self.assertEqual(raised.exception.status_code, 409)
        request.assert_not_awaited()

    async def test_non_admin_cannot_update_session_notes(self):
        with patch.object(server.supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            with self.assertRaises(HTTPException) as raised:
                await server.update_monitoring_session_note(
                    "a1b2",
                    server.AdminSessionNoteRequest(admin_note="note"),
                    USER,
                )

        self.assertEqual(raised.exception.status_code, 403)
        request.assert_not_awaited()

    async def test_admin_can_read_audit_history(self):
        with patch.object(server.supabase_store, "require_admin", new_callable=AsyncMock), patch.object(
            server.supabase_store, "supabase_request", new_callable=AsyncMock
        ) as request:
            request.return_value = [{"action": "update_note"}]
            result = await server.list_admin_audit_log(ADMIN)

        self.assertEqual(result[0]["action"], "update_note")
        self.assertEqual(request.await_args.args[1], "/rest/v1/admin_audit_log")

    async def test_non_admin_cannot_read_audit_history(self):
        with patch.object(server.supabase_store, "supabase_request", new_callable=AsyncMock) as request:
            with self.assertRaises(HTTPException) as raised:
                await server.list_admin_audit_log(USER)

        self.assertEqual(raised.exception.status_code, 403)
        request.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
