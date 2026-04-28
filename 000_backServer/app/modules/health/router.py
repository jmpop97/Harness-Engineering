from fastapi import APIRouter

from app.core.config import env_loaded_files, settings

router = APIRouter(tags=["health"])


@router.get("/check")
def health():
    return {
        "app": "healthCheck",
        "ok": True,
        "version": settings.backend_version,
        "env": env_loaded_files(),
    }
