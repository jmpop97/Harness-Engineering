from __future__ import annotations

import json as jsonlib
import re
from typing import Any, Optional
from urllib.parse import parse_qs, urlparse

import httpx

from app.core.config import settings
from app.modules.googleForms.client import _mint_service_account_access_token

DRIVE_API_BASE_URL = "https://www.googleapis.com"


def _parse_drive_scopes(scopes_csv: str) -> list[str]:
    scopes = [s.strip() for s in (scopes_csv or "").split(",") if s.strip()]
    return scopes or ["https://www.googleapis.com/auth/drive.file"]


def _normalize_drive_folder_id(value: Optional[str]) -> Optional[str]:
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

    return s


def _format_google_api_error(parsed: Any, fallback_text: str) -> str:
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
            d: list[str] = []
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

    if not parts:
        return jsonlib.dumps(parsed) if parsed else fallback_text
    return "; ".join(parts)


async def _drive_request(
    *,
    method: str,
    url: str,
    params: Optional[dict[str, Any]] = None,
    json: Optional[Any] = None,
    files: Any = None,
    timeout_s: float = 30.0,
) -> httpx.Response:
    token = await _mint_service_account_access_token(scopes=_parse_drive_scopes(settings.google_drive_scopes))
    async with httpx.AsyncClient(base_url=DRIVE_API_BASE_URL, timeout=timeout_s) as client:
        return await client.request(
            method=method,
            url=url,
            params=params,
            json=json,
            files=files,
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
        )


async def drive_list_files(
    *,
    folder_id: Optional[str] = None,
    q: Optional[str] = None,
    page_size: int = 50,
    page_token: Optional[str] = None,
    fields: str = "files(id,name,mimeType,parents,webViewLink,createdTime,modifiedTime),nextPageToken",
    timeout_s: float = 30.0,
) -> dict[str, Any]:
    folder_id = _normalize_drive_folder_id(folder_id)

    clauses = []
    if q:
        clauses.append(f"({q})")
    clauses.append("trashed=false")
    if folder_id:
        clauses.append(f"'{folder_id}' in parents")
    final_q = " and ".join(clauses)

    params: dict[str, Any] = {
        "q": final_q,
        "pageSize": int(page_size),
        "fields": fields,
        "supportsAllDrives": "true",
        "includeItemsFromAllDrives": "true",
    }
    if page_token:
        params["pageToken"] = page_token

    resp = await _drive_request(method="GET", url="/drive/v3/files", params=params, timeout_s=timeout_s)
    try:
        parsed = resp.json()
    except Exception:
        parsed = None
    if resp.status_code >= 400:
        raise ValueError(f"Drive list failed ({resp.status_code}): {_format_google_api_error(parsed, resp.text)}")
    if not isinstance(parsed, dict):
        raise ValueError("Drive list returned non-object JSON")
    return parsed


async def drive_get_file(
    *,
    file_id: str,
    fields: str = "id,name,mimeType,parents,webViewLink,createdTime,modifiedTime,size",
    timeout_s: float = 30.0,
) -> dict[str, Any]:
    resp = await _drive_request(
        method="GET",
        url=f"/drive/v3/files/{file_id}",
        params={"fields": fields, "supportsAllDrives": "true"},
        timeout_s=timeout_s,
    )
    try:
        parsed = resp.json()
    except Exception:
        parsed = None
    if resp.status_code >= 400:
        raise ValueError(f"Drive get failed ({resp.status_code}): {_format_google_api_error(parsed, resp.text)}")
    if not isinstance(parsed, dict):
        raise ValueError("Drive get returned non-object JSON")
    return parsed


async def drive_delete_file(*, file_id: str, timeout_s: float = 30.0) -> None:
    resp = await _drive_request(
        method="DELETE",
        url=f"/drive/v3/files/{file_id}",
        params={"supportsAllDrives": "true"},
        timeout_s=timeout_s,
    )
    if resp.status_code >= 400:
        parsed: Any
        try:
            parsed = resp.json()
        except Exception:
            parsed = None
        raise ValueError(f"Drive delete failed ({resp.status_code}): {_format_google_api_error(parsed, resp.text)}")


async def drive_update_file(
    *,
    file_id: str,
    name: Optional[str] = None,
    add_parents: Optional[str] = None,
    remove_parents: Optional[str] = None,
    fields: str = "id,name,mimeType,parents,webViewLink,modifiedTime",
    timeout_s: float = 30.0,
) -> dict[str, Any]:
    body: dict[str, Any] = {}
    if name is not None:
        body["name"] = name

    params: dict[str, Any] = {"fields": fields, "supportsAllDrives": "true"}
    if add_parents:
        params["addParents"] = add_parents
    if remove_parents:
        params["removeParents"] = remove_parents

    resp = await _drive_request(
        method="PATCH",
        url=f"/drive/v3/files/{file_id}",
        params=params,
        json=body or None,
        timeout_s=timeout_s,
    )
    try:
        parsed = resp.json()
    except Exception:
        parsed = None
    if resp.status_code >= 400:
        raise ValueError(f"Drive update failed ({resp.status_code}): {_format_google_api_error(parsed, resp.text)}")
    if not isinstance(parsed, dict):
        raise ValueError("Drive update returned non-object JSON")
    return parsed


async def drive_upload_file(
    *,
    filename: str,
    content_type: str,
    content: bytes,
    folder_id: Optional[str] = None,
    make_public: bool = True,
    timeout_s: float = 60.0,
) -> dict[str, Any]:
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
                "fields": "id,name,mimeType,webViewLink",
                "supportsAllDrives": "true",
            },
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
            files=files,
        )
        try:
            parsed = resp.json()
        except Exception:
            parsed = None
        if resp.status_code >= 400:
            raise ValueError(f"Drive upload failed ({resp.status_code}): {_format_google_api_error(parsed, resp.text)}")

        file_id = str((parsed or {}).get("id") or "")
        if not file_id:
            raise ValueError("Drive upload succeeded but returned no file id")

        if make_public:
            perm_resp = await client.request(
                method="POST",
                url=f"/drive/v3/files/{file_id}/permissions",
                params={"fields": "id", "supportsAllDrives": "true"},
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={"type": "anyone", "role": "reader"},
            )
            if perm_resp.status_code >= 400:
                parsed_perm: Any
                try:
                    parsed_perm = perm_resp.json()
                except Exception:
                    parsed_perm = None
                raise ValueError(
                    f"Drive permission set failed ({perm_resp.status_code}): {_format_google_api_error(parsed_perm, perm_resp.text)}"
                )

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
        "webViewLink": (parsed or {}).get("webViewLink"),
    }

