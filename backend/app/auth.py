from __future__ import annotations

import os
from typing import Annotated

import httpx
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel


class AuthenticatedUser(BaseModel):
    id: str
    email: str | None = None


class SupabaseAuth:
    """Validate access tokens against Supabase Auth's authenticated user endpoint."""

    def __init__(self, client: httpx.Client | None = None) -> None:
        self.url = os.getenv("SUPABASE_URL", "").rstrip("/")
        self.anon_key = os.getenv("SUPABASE_ANON_KEY", "")
        self.client = client

    def verify_user(self, access_token: str) -> AuthenticatedUser:
        if not self.url or not self.anon_key:
            raise HTTPException(status_code=503, detail="Supabase authentication is not configured.")
        try:
            request = lambda client: client.get(
                f"{self.url}/auth/v1/user",
                headers={"apikey": self.anon_key, "Authorization": f"Bearer {access_token}"},
            )
            if self.client is not None:
                response = request(self.client)
            else:
                with httpx.Client(timeout=5.0) as client:
                    response = request(client)
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=503, detail="Could not validate the Supabase session.") from exc
        if response.status_code in (401, 403):
            raise HTTPException(status_code=401, detail="The Supabase session is invalid or expired.")
        if response.status_code != 200:
            raise HTTPException(status_code=502, detail="Supabase Auth could not validate the session.")
        try:
            user = response.json()
            return AuthenticatedUser(id=str(user["id"]), email=user.get("email"))
        except (KeyError, TypeError, ValueError) as exc:
            raise HTTPException(status_code=502, detail="Supabase Auth returned an invalid user response.") from exc


bearer_scheme = HTTPBearer(auto_error=False)


def get_supabase_auth() -> SupabaseAuth:
    return SupabaseAuth()


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    auth: Annotated[SupabaseAuth, Depends(get_supabase_auth)],
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="A valid Bearer access token is required.")
    return auth.verify_user(credentials.credentials)
