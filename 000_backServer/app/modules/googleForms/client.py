from __future__ import annotations

from dataclasses import dataclass
import json as jsonlib
from pathlib import Path
import re
from typing import Any, Optional
from urllib.parse import parse_qs, urlparse

import anyio
import httpx
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account

from app.core.config import REPO_ROOT, settings

FORMS_API_BASE_URL = "https://forms.googleapis.com"
DRIVE_API_BASE_URL = "https://www.googleapis.com"


@dataclass(frozen=True)
class UpstreamResponse:
    status_code: int
    json: Optional[Any]
    text: str
    headers: dict[str, str]


def _parse_scopes(scopes_csv: str) -> list[str]:
    scopes = [s.strip() for s in (scopes_csv or "").split(",") if s.strip()]
    return scopes or ["https://www.googleapis.com/auth/forms.body"]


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


async def _mint_service_account_access_token(*, scopes: list[str]) -> str:
    # Mint in a worker thread because google-auth refresh uses blocking I/O.
    return await anyio.to_thread.run_sync(_get_service_account_token_sync, scopes)


async def forms_api_request(
    *,
    method: str,
    path: str,
    json: Optional[Any] = None,
    params: Optional[dict[str, Any]] = None,
    timeout_s: float = 30.0,
) -> UpstreamResponse:
    token = await _mint_service_account_access_token(scopes=_parse_scopes(settings.google_forms_scopes))

    async with httpx.AsyncClient(base_url=FORMS_API_BASE_URL, timeout=timeout_s) as client:
        resp = await client.request(
            method=method,
            url=path,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/json",
            },
            json=json,
            params=params,
        )

    parsed_json: Optional[Any]
    try:
        parsed_json = resp.json()
    except Exception:
        parsed_json = None

    # keep a minimal header set for debugging; don't forward hop-by-hop headers
    keep_headers = {}
    for k in ("x-request-id", "x-guploader-uploadid"):
        if k in resp.headers:
            keep_headers[k] = resp.headers[k]

    return UpstreamResponse(
        status_code=resp.status_code,
        json=parsed_json,
        text=resp.text,
        headers=keep_headers,
    )


def _parse_drive_scopes(scopes_csv: str) -> list[str]:
    scopes = [s.strip() for s in (scopes_csv or "").split(",") if s.strip()]
    return scopes or ["https://www.googleapis.com/auth/drive.file"]


def _normalize_drive_folder_id(value: Optional[str]) -> Optional[str]:
    """
    Accept either a raw Google Drive folder id or a full folder URL.
    Examples:
    - 1zi-Dln7e68G7Pae6ziCn_P4OwTh1uAmW
    - https://drive.google.com/drive/folders/1zi-Dln7e68G7Pae6ziCn_P4OwTh1uAmW
    """
    if not value:
        return None
    s = value.strip()
    if not s:
        return None
    if "://" not in s:
        return s

    try:
        u = urlparse(s)
        parts = [p for p in u.path.split("/") if p]
        if "folders" in parts:
            idx = parts.index("folders")
            if idx + 1 < len(parts) and parts[idx + 1]:
                return parts[idx + 1]

        qs = parse_qs(u.query or "")
        for k in ("id", "folderId"):
            v = qs.get(k)
            if v and v[0]:
                return v[0]
    except Exception:
        pass

    m = re.search(r"/folders/([A-Za-z0-9_-]+)", s)
    if m:
        return m.group(1)

    # Fall back to the original string; Drive will return a helpful error if invalid.
    return s


def _format_google_api_error(parsed: Any, fallback_text: str) -> str:
    """
    Normalize common Google API error shapes so logs and HTTPException.detail are easy to inspect.
    Example shape:
      {"error": {"code": 403, "message": "...", "errors": [{"domain": "...", "reason": "...", "message": "..."}]}}
    """
    if not isinstance(parsed, dict):
        return fallback_text

    err = parsed.get("error")
    if not isinstance(err, dict):
        return jsonlib.dumps(parsed) if parsed else fallback_text

    code = err.get("code")
    message = err.get("message")
    parts: list[str] = []
    if code is not None:
        parts.append(f"code={code}")
    if message:
        parts.append(f"message={message}")

    errs = err.get("errors")
    if isinstance(errs, list) and errs:
        details: list[str] = []
        for e in errs[:5]:
            if not isinstance(e, dict):
                continue
            domain = e.get("domain")
            reason = e.get("reason")
            emsg = e.get("message")
            d = []
            if domain:
                d.append(f"domain={domain}")
            if reason:
                d.append(f"reason={reason}")
            if emsg:
                d.append(f"message={emsg}")
            if d:
                details.append(", ".join(d))
        if details:
            parts.append("errors=[" + " | ".join(details) + "]")

    # Include raw json as a last resort if we couldn't extract anything meaningful.
    if not parts:
        return jsonlib.dumps(parsed) if parsed else fallback_text
    return "; ".join(parts)


async def drive_upload_image(
    *,
    filename: str,
    content_type: str,
    content: bytes,
    folder_id: Optional[str] = None,
    make_public: bool = True,
    timeout_s: float = 60.0,
) -> dict[str, Any]:
    """
    Upload an image to Google Drive using the same service account credentials.

    Returns a small object with:
    - fileId
    - url: a direct-ish view URL (drive.google.com/uc?...), suitable for Forms `sourceUri`
    - googleusercontentUrl: a commonly-working googleusercontent URL variant for images
    """
    token = await _mint_service_account_access_token(scopes=_parse_drive_scopes(settings.google_drive_scopes))

    metadata: dict[str, Any] = {"name": filename, "mimeType": content_type}
    folder_id = _normalize_drive_folder_id(folder_id)
    if folder_id:
        metadata["parents"] = [folder_id]

    files = {
        "metadata": (None, jsonlib.dumps(metadata), "application/json; charset=UTF-8"),
        "file": (filename, content, content_type or "application/octet-stream"),
    }

    async with httpx.AsyncClient(base_url=DRIVE_API_BASE_URL, timeout=timeout_s) as client:
        resp = await client.request(
            method="POST",
            url="/upload/drive/v3/files",
            params={
                "uploadType": "multipart",
                "fields": "id,name,mimeType",
                # Allow creating files in Shared Drives (a.k.a. Team Drives).
                "supportsAllDrives": "true",
            },
            headers={"Authorization": f"Bearer {token}"},
            files=files,
        )
        parsed: Optional[Any]
        try:
            parsed = resp.json()
        except Exception:
            parsed = None

        if resp.status_code >= 400:
            pretty = _format_google_api_error(parsed, resp.text)
            raise ValueError(f"Drive upload failed ({resp.status_code}): {pretty}")

        file_id = str((parsed or {}).get("id") or "")
        if not file_id:
            raise ValueError("Drive upload succeeded but returned no file id")

        if make_public:
            perm_resp = await client.request(
                method="POST",
                url=f"/drive/v3/files/{file_id}/permissions",
                params={
                    "fields": "id",
                    # Allow setting permissions for files in Shared Drives too.
                    "supportsAllDrives": "true",
                },
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
                json={"type": "anyone", "role": "reader"},
            )
            if perm_resp.status_code >= 400:
                # Don't hide the file id; caller may want to inspect it.
                parsed_perm: Any
                try:
                    parsed_perm = perm_resp.json()
                except Exception:
                    parsed_perm = None
                pretty = _format_google_api_error(parsed_perm, perm_resp.text)
                raise ValueError(f"Drive permission set failed ({perm_resp.status_code}): {pretty}")

    # For Forms `sourceUri`, this style is usually acceptable as a publicly fetchable URL.
    url = f"https://drive.google.com/uc?export=view&id={file_id}"
    googleusercontent_url = f"https://lh3.googleusercontent.com/d/{file_id}"

    return {
        "fileId": file_id,
        "url": url,
        "googleusercontentUrl": googleusercontent_url,
        "filename": filename,
        "contentType": content_type,
        "bytes": len(content),
        "makePublic": make_public,
    }
