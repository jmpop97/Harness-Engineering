from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _repo_root() -> Path:
    """
    Try hard to find the repo root so `.env.default`/`.env` can be found
    regardless of the current working directory or how the app is launched.
    """
    here = Path(__file__).resolve()

    # First: the known-in-repo layout (fast path).
    # 000_backServer/app/core/config.py -> repo root is 3 parents up
    try:
        candidate = here.parents[3]
        if (candidate / "000_backServer").exists():
            return candidate
    except Exception:
        pass

    # Second: walk up from this file looking for common repo markers.
    markers = ("docker-compose.yml", ".env.default", ".git", "000_backServer")
    for p in [here.parent, *here.parents]:
        if any((p / m).exists() for m in markers):
            # Prefer the directory that actually contains the back/front folders if possible.
            if (p / "000_backServer").exists():
                return p
            # Container/dev fallback: the backend image typically has WORKDIR=/app and mounts
            # `.env` / `.env.default` into that directory, but doesn't include the repo tree.
            # In that case treat that directory as the effective root for relative paths.
            if (p / ".env").exists() or (p / ".env.default").exists():
                return p

    # Third: fall back to walking up from cwd (common in container/runtime launches).
    cwd = Path.cwd().resolve()
    for p in [cwd, *cwd.parents]:
        if (p / "000_backServer").exists():
            return p
        if (p / ".env").exists() or (p / ".env.default").exists():
            return p

    # Last resort: use the best-guess candidate.
    return here.parents[3]


# Expose the resolved repo root so other modules can resolve relative paths from env
# (e.g. GOOGLE_SERVICE_ACCOUNT_FILE=google.json) regardless of the process cwd.
REPO_ROOT: Path = _repo_root()


# Captured at import time by _load_env_files().
# Keep this plain data so health endpoints can report it without depending on Settings state.
_LOADED_ENV_FILE_NAMES: list[str] = []


def _resolve_env_path(root: Path, value: str | None, default_path: Path) -> Path:
    """
    Resolve env-file path robustly.
    - If value is absolute, keep it
    - If value is relative, resolve it against repo root
    - If unset, use default_path
    """
    if not value:
        return default_path
    p = Path(value)
    return p if p.is_absolute() else (root / p)


def _fallback_env_locations(root: Path, filename: str) -> list[Path]:
    """
    Extra locations we consider if repo-root files aren't present.
    Keeps behavior predictable while being more forgiving in different run modes.
    """
    return [
        root / filename,
        root / "000_backServer" / filename,
        Path.cwd().resolve() / filename,
    ]


def _load_env_files() -> None:
    """
    Repo rule:
    - Always load .env.default first (shareable, committed)
    - Then load .env as override if present (gitignored)
    This makes CI/AI runs deterministic without requiring a local .env.
    """
    global _LOADED_ENV_FILE_NAMES
    root = REPO_ROOT
    # docker-compose can pass ENV_FILE_PRIMARY/OVERRIDE if needed
    # but defaults are repo-root .env.default / .env
    primary_env = os.getenv("ENV_FILE_PRIMARY")
    override_env = os.getenv("ENV_FILE_OVERRIDE")
    primary = _resolve_env_path(root, primary_env, root / ".env.default")
    override = _resolve_env_path(root, override_env, root / ".env")

    primary_exists = primary.exists()
    override_exists = override.exists()

    # If defaults don't exist (common in container builds), try a couple of fallback locations.
    if not primary_exists and not primary_env:
        for p in _fallback_env_locations(root, ".env.default"):
            if p.exists():
                primary = p
                primary_exists = True
                break
    if not override_exists and not override_env:
        for p in _fallback_env_locations(root, ".env"):
            if p.exists():
                override = p
                override_exists = True
                break

    if primary_exists:
        load_dotenv(primary, override=False)
    if override_exists:
        load_dotenv(override, override=True)

    # Only record the filenames that were actually read, in the order applied.
    _LOADED_ENV_FILE_NAMES = [p.name for p in (primary, override) if p.exists()]

_load_env_files()


def env_loaded_files() -> list[str]:
    # Return a copy to avoid accidental mutation by callers.
    return list(_LOADED_ENV_FILE_NAMES)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_ignore_empty=True)

    backend_version: str = Field(default="0.1.0", validation_alias="BACKEND_VERSION")
    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    backend_cors_origins: Optional[str] = "http://localhost:3000"

    # Google OAuth (env: GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET)
    google_oauth_client_id: Optional[str] = Field(default=None, validation_alias="GOOGLE_OAUTH_CLIENT_ID")
    google_oauth_client_secret: Optional[str] = Field(default=None, validation_alias="GOOGLE_OAUTH_CLIENT_SECRET")
    # Optional: used if you later implement Authorization Code exchange in backend.
    google_oauth_redirect_uri: Optional[str] = Field(default=None, validation_alias="GOOGLE_OAUTH_REDIRECT_URI")

    # Google Service Account (server-side token minting)
    # One of the following can be set:
    # - GOOGLE_SERVICE_ACCOUNT_FILE: path to service account JSON file
    # - GOOGLE_SERVICE_ACCOUNT_JSON: raw JSON string (not base64)
    google_service_account_file: Optional[str] = Field(default=None, validation_alias="GOOGLE_SERVICE_ACCOUNT_FILE")
    google_service_account_json: Optional[str] = Field(default=None, validation_alias="GOOGLE_SERVICE_ACCOUNT_JSON")

    # Default scopes for Google Forms API calls.
    # If you need more/less, override via GOOGLE_FORMS_SCOPES as comma-separated list.
    google_forms_scopes: str = Field(
        default="https://www.googleapis.com/auth/forms.body",
        validation_alias="GOOGLE_FORMS_SCOPES",
    )

    # Google Drive (for image uploads)
    # Requires the service account to have access to the target Drive (and optional folder).
    # Default uses drive.file (app-created files), which is usually enough for uploads + permission changes.
    google_drive_scopes: str = Field(
        default="https://www.googleapis.com/auth/drive.file",
        validation_alias="GOOGLE_DRIVE_SCOPES",
    )
    google_drive_upload_folder_id: Optional[str] = Field(default=None, validation_alias="GOOGLE_DRIVE_UPLOAD_FOLDER_ID")
    google_drive_make_public: bool = Field(default=True, validation_alias="GOOGLE_DRIVE_MAKE_PUBLIC")
    google_drive_max_upload_bytes: int = Field(default=10 * 1024 * 1024, validation_alias="GOOGLE_DRIVE_MAX_UPLOAD_BYTES")

    # Used by frontend routing when URL is /google/form/ (no id).
    google_default_form_id: Optional[str] = Field(default=None, validation_alias="GOOGLE_DEFAULT_FORM_ID")

    mysql_host: str = "db"
    mysql_port: int = 3306
    mysql_user: str = "app"
    mysql_password: str = "app_pw"
    mysql_database: str = "app_db"

    @property
    def sqlalchemy_database_uri(self) -> str:
        return (
            f"mysql+pymysql://{self.mysql_user}:{self.mysql_password}"
            f"@{self.mysql_host}:{self.mysql_port}/{self.mysql_database}"
            f"?charset=utf8mb4"
        )


settings = Settings()
