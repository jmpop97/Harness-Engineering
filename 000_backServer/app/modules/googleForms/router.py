from __future__ import annotations

import re
from typing import Any, Optional

from fastapi import APIRouter, Body, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse, PlainTextResponse

from app.core.config import settings
from app.modules.googleForms.form import drive_upload_image, forms_api_request


router = APIRouter(tags=["googleForms"])

_UPSTREAM_STATUS_RE = re.compile(r"\((\d{3})\)")


def _to_fastapi_response(*, status_code: int, payload_json: Optional[Any], payload_text: str):
    if payload_json is not None:
        return JSONResponse(status_code=status_code, content=payload_json)
    return PlainTextResponse(status_code=status_code, content=payload_text)


def _map_auth_error(e: ValueError) -> HTTPException:
    msg = str(e)
    # Preserve upstream Drive HTTP status codes when present.
    m = _UPSTREAM_STATUS_RE.search(msg)
    if m:
        try:
            code = int(m.group(1))
        except Exception:
            code = 500
        if 400 <= code <= 599:
            return HTTPException(status_code=code, detail=msg)

    # Otherwise: ValueError here is typically a server-side misconfig (service account missing, etc).
    return HTTPException(status_code=500, detail=msg)


@router.get("/forms")
async def get_default_form_id():
    # Used by frontend when the route is /google/form/ (no id).
    return JSONResponse(status_code=200, content={"formId": str(settings.google_default_form_id or "")})


@router.post("/forms")
async def create_form(
    body: dict[str, Any] = Body(...),
):
    """
    Google Forms API
    - create: POST /v1/forms
    """
    try:
        upstream = await forms_api_request(
            method="POST",
            path="/v1/forms",
            json=body,
        )
    except ValueError as e:
        raise _map_auth_error(e)

    return _to_fastapi_response(
        status_code=upstream.status_code,
        payload_json=upstream.json,
        payload_text=upstream.text,
    )


@router.get("/forms/{formId}")
async def get_form(
    formId: str,
):
    """
    Google Forms API
    - get: GET /v1/forms/{formId}
    """
    try:
        upstream = await forms_api_request(
            method="GET",
            path=f"/v1/forms/{formId}",
        )
    except ValueError as e:
        raise _map_auth_error(e)

    return _to_fastapi_response(
        status_code=upstream.status_code,
        payload_json=upstream.json,
        payload_text=upstream.text,
    )


@router.post("/forms/{formId}:batchUpdate")
async def batch_update_form(
    formId: str,
    body: dict[str, Any] = Body(...),
):
    """
    Google Forms API
    - batchUpdate: POST /v1/forms/{formId}:batchUpdate
    """
    try:
        upstream = await forms_api_request(
            method="POST",
            path=f"/v1/forms/{formId}:batchUpdate",
            json=body,
        )
    except ValueError as e:
        raise _map_auth_error(e)

    return _to_fastapi_response(
        status_code=upstream.status_code,
        payload_json=upstream.json,
        payload_text=upstream.text,
    )


@router.post("/forms/{formId}:setPublishSettings")
async def set_publish_settings(
    formId: str,
    body: dict[str, Any] = Body(...),
):
    """
    Google Forms API
    - setPublishSettings: POST /v1/forms/{formId}:setPublishSettings
    """
    try:
        upstream = await forms_api_request(
            method="POST",
            path=f"/v1/forms/{formId}:setPublishSettings",
            json=body,
        )
    except ValueError as e:
        raise _map_auth_error(e)

    return _to_fastapi_response(
        status_code=upstream.status_code,
        payload_json=upstream.json,
        payload_text=upstream.text,
    )


@router.post("/images:upload")
async def upload_image_to_google(
    file: UploadFile = File(...),
):
    """
    Upload an image to Google Drive and return a publicly fetchable URL.

    This is intended to be used as Forms `sourceUri` (input-only).
    """
    try:
        content = await file.read()
        if len(content) > int(settings.google_drive_max_upload_bytes):
            raise HTTPException(
                status_code=413,
                detail=f"File too large ({len(content)} bytes). Max is {settings.google_drive_max_upload_bytes}.",
            )

        ct = str(file.content_type or "application/octet-stream")
        result = await drive_upload_image(
            filename=str(file.filename or "upload.bin"),
            content_type=ct,
            content=content,
            folder_id=settings.google_drive_upload_folder_id,
            make_public=bool(settings.google_drive_make_public),
        )
        return JSONResponse(status_code=200, content=result)
    except HTTPException:
        raise
    except ValueError as e:

        raise _map_auth_error(e)
