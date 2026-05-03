from __future__ import annotations

import json as jsonlib
from pathlib import Path

import anyio
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account

from app.core.config import REPO_ROOT, settings


def _build_service_account_credentials(scopes: list[str]) -> service_account.Credentials:
    """
    Build service account credentials from env.

    NOTE: `ServiceAccountCredentials` in older examples refers to oauth2client's API,
    but this project uses modern `google-auth` credentials.
    """
    if settings.google_service_account_json:
        info = jsonlib.loads(settings.google_service_account_json)
        return service_account.Credentials.from_service_account_info(info, scopes=scopes)

    if settings.google_service_account_file:
        # Accept relative paths (common in .env) by resolving against repo root.
        # This avoids brittle behavior depending on the process working directory.
        p = Path(settings.google_service_account_file)
        if not p.is_absolute():
            p = (REPO_ROOT / p).resolve()
        if not p.exists():
            raise ValueError(f"Missing service account config file: {p}")
        return service_account.Credentials.from_service_account_file(str(p), scopes=scopes)

    raise ValueError("Missing service account config (GOOGLE_SERVICE_ACCOUNT_FILE or GOOGLE_SERVICE_ACCOUNT_JSON)")


_SA_CREDS_BY_SCOPES: dict[tuple[str, ...], service_account.Credentials] = {}


def _get_service_account_token_sync(scopes: list[str]) -> str:
    key = tuple(scopes)
    creds = _SA_CREDS_BY_SCOPES.get(key)
    if creds is None:
        creds = _build_service_account_credentials(scopes)
        _SA_CREDS_BY_SCOPES[key] = creds

    # Refresh if needed. google-auth keeps expiry in the credential object.
    if not creds.valid or creds.expired or not creds.token:
        creds.refresh(GoogleAuthRequest())

    if not creds.token:
        raise ValueError("Failed to mint access token from service account credentials")

    return creds.token


async def mint_service_account_access_token(*, scopes: list[str]) -> str:
    # Mint in a worker thread because google-auth refresh uses blocking I/O.
    return await anyio.to_thread.run_sync(_get_service_account_token_sync, scopes)

