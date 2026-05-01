from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Body, File, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.modules.googleDrive.driver import (
    drive_delete_file,
    drive_get_file,
    drive_list_files,
    drive_update_file,
    drive_upload_file,
)

router = APIRouter(tags=["googleDrive"])


def _map_error(e: ValueError) -> HTTPException:
    return HTTPException(status_code=500, detail=str(e))


@router.get("/drive/files")
async def list_files(
    folderId: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    pageSize: int = Query(default=50, ge=1, le=1000),
    pageToken: Optional[str] = Query(default=None),
    fields: str = Query(default="files(id,name,mimeType,parents,webViewLink,createdTime,modifiedTime),nextPageToken"),
):
    try:
        effective_folder = folderId if folderId is not None else settings.google_drive_upload_folder_id
        result = await drive_list_files(
            folder_id=effective_folder,
            q=q,
            page_size=pageSize,
            page_token=pageToken,
            fields=fields,
        )
        return JSONResponse(status_code=200, content=result)
    except ValueError as e:
        raise _map_error(e)


@router.get("/drive/files/{fileId}")
async def get_file(
    fileId: str,
    fields: str = Query(default="id,name,mimeType,parents,webViewLink,createdTime,modifiedTime,size"),
):
    try:
        result = await drive_get_file(file_id=fileId, fields=fields)
        return JSONResponse(status_code=200, content=result)
    except ValueError as e:
        raise _map_error(e)


@router.get("/drive/files:default")
async def get_default_file(
    fields: str = Query(default="id,name,mimeType,parents,webViewLink,createdTime,modifiedTime,size"),
):
    """
    Convenience endpoint: when caller doesn't have a fileId in the URL, use the env default.
    Note: A path like /drive/files/{fileId} cannot match when fileId is missing (it becomes a 404),
    so we expose this explicit route.
    """
    file_id = str(settings.google_default_form_id or "").strip()
    if not file_id:
        raise HTTPException(status_code=400, detail="Missing GOOGLE_DEFAULT_FORM_ID")
    try:
        result = await drive_get_file(file_id=file_id, fields=fields)
        return JSONResponse(status_code=200, content=result)
    except ValueError as e:
        raise _map_error(e)


@router.post("/drive/files:upload")
async def upload_file(
    file: UploadFile = File(...),
    folderId: Optional[str] = Query(default=None),
    makePublic: Optional[bool] = Query(default=None),
):
    try:
        content = await file.read()
        if len(content) > int(settings.google_drive_max_upload_bytes):
            raise HTTPException(
                status_code=413,
                detail=f"File too large ({len(content)} bytes). Max is {settings.google_drive_max_upload_bytes}.",
            )

        effective_folder = folderId if folderId is not None else settings.google_drive_upload_folder_id
        effective_public = bool(settings.google_drive_make_public) if makePublic is None else bool(makePublic)
        ct = str(file.content_type or "application/octet-stream")

        result = await drive_upload_file(
            filename=str(file.filename or "upload.bin"),
            content_type=ct,
            content=content,
            folder_id=effective_folder,
            make_public=effective_public,
        )
        return JSONResponse(status_code=200, content=result)
    except HTTPException:
        raise
    except ValueError as e:
        raise _map_error(e)


@router.patch("/drive/files/{fileId}")
async def update_file(
    fileId: str,
    body: dict[str, Any] = Body(...),
):
    try:
        name = body.get("name")
        add_parents = body.get("addParents")
        remove_parents = body.get("removeParents")
        result = await drive_update_file(
            file_id=fileId,
            name=name if name is None else str(name),
            add_parents=add_parents if add_parents is None else str(add_parents),
            remove_parents=remove_parents if remove_parents is None else str(remove_parents),
        )
        return JSONResponse(status_code=200, content=result)
    except ValueError as e:
        raise _map_error(e)


@router.delete("/drive/files/{fileId}")
async def delete_file(fileId: str):
    try:
        await drive_delete_file(file_id=fileId)
        return JSONResponse(status_code=200, content={"ok": True, "fileId": fileId})
    except ValueError as e:
        raise _map_error(e)
