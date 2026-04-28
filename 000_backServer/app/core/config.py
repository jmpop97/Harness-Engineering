from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict


def _repo_root() -> Path:
    # 000_backServer/app/core/config.py -> repo root is 3 parents up
    return Path(__file__).resolve().parents[3]


def _load_env_files() -> None:
    """
    Repo rule:
    - Always load .env.default first (shareable, committed)
    - Then load .env as override if present (gitignored)
    This makes CI/AI runs deterministic without requiring a local .env.
    """
    root = _repo_root()
    # docker-compose can pass ENV_FILE_PRIMARY/OVERRIDE if needed
    # but defaults are repo-root .env.default / .env
    primary = Path(os.getenv("ENV_FILE_PRIMARY") or (root / ".env.default"))
    override = Path(os.getenv("ENV_FILE_OVERRIDE") or (root / ".env"))

    if primary.exists():
        load_dotenv(primary, override=False)
    if override.exists():
        load_dotenv(override, override=True)

_load_env_files()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_ignore_empty=True)

    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    backend_cors_origins: Optional[str] = "http://localhost:3000"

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
