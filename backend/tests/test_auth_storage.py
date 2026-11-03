from __future__ import annotations

import os
from uuid import uuid4
from urllib.parse import quote

import httpx
import pytest
from fastapi import HTTPException

from app.auth import SupabaseAuth, get_current_user
from app.storage import LocalPrivateStorage, SupabasePrivateStorage


def test_supabase_auth_accepts_valid_token_and_rejects_invalid(monkeypatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://unit.test")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-test")
    client = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200, json={"id": "auth-user", "email": "student@example.test"})))
    user = SupabaseAuth(client).verify_user("token")
    assert user.id == "auth-user"
    invalid_client = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(401)))
    with pytest.raises(HTTPException) as error:
        SupabaseAuth(invalid_client).verify_user("expired")
    assert error.value.status_code == 401


def test_auth_configuration_and_missing_bearer_are_rejected(monkeypatch) -> None:
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_ANON_KEY", raising=False)
    with pytest.raises(HTTPException) as error:
        SupabaseAuth().verify_user("token")
    assert error.value.status_code == 503
    with pytest.raises(HTTPException) as error:
        get_current_user(None, SupabaseAuth())
    assert error.value.status_code == 401


def test_private_storage_modes_path_traversal_and_supabase_private_api(tmp_path) -> None:
    storage = LocalPrivateStorage(tmp_path / "private")
    storage.put("owner/semester/file.pdf", b"synthetic", "application/pdf")
    assert storage.get("owner/semester/file.pdf") == b"synthetic"
    assert (tmp_path / "private/owner/semester/file.pdf").stat().st_mode & 0o777 == 0o600
    with pytest.raises(ValueError):
        storage.get("../../outside")
    requests = []
    client = httpx.Client(transport=httpx.MockTransport(lambda request: (requests.append(request), httpx.Response(200, content=b"private"))[1]))
    remote = SupabasePrivateStorage("https://unit.test", "service-secret", "academic-private", client)
    remote.put("user/semester/file.pdf", b"private", "application/pdf")
    assert remote.get("user/semester/file.pdf") == b"private"
    assert all(request.headers["Authorization"] == "Bearer service-secret" for request in requests)
    assert "/object/academic-private/" in str(requests[0].url)


@pytest.mark.skipif(
    not all(os.getenv(key) for key in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "TEST_SUPABASE_VALID_TOKEN", "TEST_SUPABASE_EXPIRED_TOKEN")),
    reason="Configure Supabase and dedicated valid/expired test tokens to run live auth checks",
)
def test_live_supabase_valid_and_expired_access_tokens() -> None:
    assert SupabaseAuth().verify_user(os.environ["TEST_SUPABASE_VALID_TOKEN"]).id
    with pytest.raises(HTTPException) as error:
        SupabaseAuth().verify_user(os.environ["TEST_SUPABASE_EXPIRED_TOKEN"])
    assert error.value.status_code == 401


@pytest.mark.skipif(
    not all(os.getenv(key) for key in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_STORAGE_BUCKET")),
    reason="Configure a dedicated private Supabase Storage bucket to run live storage checks",
)
def test_live_supabase_private_storage_upload_read_delete() -> None:
    storage = SupabasePrivateStorage(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"], os.environ["SUPABASE_STORAGE_BUCKET"])
    key = f"integration-tests/{uuid4()}.txt"
    storage.put(key, b"synthetic private storage probe", "text/plain")
    try:
        assert storage.get(key) == b"synthetic private storage probe"
        public_path = quote(key, safe="/")
        public_response = httpx.get(
            f"{os.environ['SUPABASE_URL'].rstrip('/')}/storage/v1/object/public/{os.environ['SUPABASE_STORAGE_BUCKET']}/{public_path}",
            timeout=10.0,
        )
        assert public_response.status_code in (400, 401, 403, 404)
    finally:
        storage.delete(key)
