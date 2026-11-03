from __future__ import annotations

import os
from pathlib import Path, PurePosixPath
from typing import Protocol
from urllib.parse import quote

import httpx


class PrivateStorage(Protocol):
    def put(self, key: str, content: bytes, content_type: str) -> None: ...
    def get(self, key: str) -> bytes: ...
    def delete(self, key: str) -> None: ...


class LocalPrivateStorage:
    """Development/test storage outside the static frontend tree, with private file modes."""

    def __init__(self, root: str | Path) -> None:
        self.root = Path(root).expanduser().resolve()
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.root.chmod(0o700)

    def put(self, key: str, content: bytes, content_type: str) -> None:
        target = self._path(key)
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        target.parent.chmod(0o700)
        descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "wb") as file:
            file.write(content)

    def get(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        path = self._path(key)
        try:
            path.unlink()
        except FileNotFoundError:
            return
        parent = path.parent
        while parent != self.root and self.root in parent.parents:
            try:
                parent.rmdir()
            except OSError:
                break
            parent = parent.parent

    def _path(self, key: str) -> Path:
        relative = PurePosixPath(key)
        if relative.is_absolute() or not relative.parts or any(part in {"", ".", ".."} for part in relative.parts):
            raise ValueError("Invalid private object key")
        target = (self.root / Path(*relative.parts)).resolve()
        if self.root not in target.parents:
            raise ValueError("Private object key escapes the storage root")
        return target


class SupabasePrivateStorage:
    """Use Supabase Storage's private-object API with the service-role key."""

    def __init__(self, url: str, service_role_key: str, bucket: str, client: httpx.Client | None = None) -> None:
        self.url = url.rstrip("/")
        self.service_role_key = service_role_key
        self.bucket = bucket
        self.client = client

    def put(self, key: str, content: bytes, content_type: str) -> None:
        response = self._request("POST", key, content=content, headers={"Content-Type": content_type, "x-upsert": "false"})
        if response.status_code not in (200, 201):
            raise RuntimeError(f"Private document upload failed with status {response.status_code}.")

    def get(self, key: str) -> bytes:
        response = self._request("GET", key)
        if response.status_code != 200:
            raise FileNotFoundError("Private document could not be retrieved.")
        return response.content

    def delete(self, key: str) -> None:
        response = self._request("DELETE", key)
        if response.status_code not in (200, 204):
            raise RuntimeError(f"Private document deletion failed with status {response.status_code}.")

    def _request(self, method: str, key: str, **kwargs: object) -> httpx.Response:
        object_path = "/".join(quote(part, safe="") for part in PurePosixPath(key).parts)
        bucket = quote(self.bucket, safe="")
        url = f"{self.url}/storage/v1/object/{bucket}/{object_path}"
        headers = dict(kwargs.pop("headers", {}) or {})
        headers.update({"apikey": self.service_role_key, "Authorization": f"Bearer {self.service_role_key}"})
        if self.client is not None:
            return self.client.request(method, url, headers=headers, **kwargs)
        return httpx.request(method, url, headers=headers, timeout=20.0, **kwargs)


def get_private_storage() -> PrivateStorage:
    supabase_url = os.getenv("SUPABASE_URL", "")
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if supabase_url and service_role_key:
        return SupabasePrivateStorage(
            supabase_url,
            service_role_key,
            os.getenv("SUPABASE_STORAGE_BUCKET", "homebound-private"),
        )
    if os.getenv("HOMEBOUND_ENV", "development").lower() == "production":
        raise RuntimeError("Supabase private storage credentials are required in production.")
    default_root = Path(__file__).resolve().parents[1] / ".private_uploads"
    root = os.getenv("HOMEBOUND_PRIVATE_UPLOAD_DIR", str(default_root))
    return LocalPrivateStorage(root)
