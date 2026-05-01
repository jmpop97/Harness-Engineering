import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.modules.googleDrive.router import router as drive_router
from app.modules.health.router import router as health_router
from app.modules.googleForms.router import router as forms_router


logger = logging.getLogger(__name__)

app = FastAPI(title="BackServer", version=settings.backend_version)

origins = [o.strip() for o in (settings.backend_cors_origins or "").split(",") if o.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


app.include_router(health_router, prefix="/health")
app.include_router(forms_router, prefix="/google")
app.include_router(drive_router, prefix="/google")


@app.on_event("startup")
async def _log_effective_google_service_account_file() -> None:
    # Log to container stdout (docker logs) for debugging env/config.
    logger.info("settings.google_service_account_file=%s", settings.google_service_account_file)
    logger.info("settings.google_drive_upload_folder_id=%s", settings.google_drive_upload_folder_id)
    logger.info("settings.google_drive_make_public=%s", settings.google_drive_make_public)
