from __future__ import annotations

import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    app_name: str = "PaisaPulse API"
    app_env: str = "development"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    cors_origin_regex: str = ""

    # Supabase Postgres (Transaction Pooler port 6543) & Auth JWT
    database_url: str = ""
    supabase_url: str = ""
    supabase_anon_key: str = ""
    next_public_supabase_anon_key: str = ""
    supabase_jwt_secret: str = ""

    # Zero-cost adapter env vars (all optional; graceful local fallbacks when unset)
    upstash_redis_rest_url: str = ""
    upstash_redis_rest_token: str = ""
    qdrant_url: str = ""
    qdrant_api_key: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"
    sarvam_api_key: str = ""
    posthog_api_key: str = ""
    posthog_host: str = "https://us.i.posthog.com"
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_host: str = "https://cloud.langfuse.com"

    # Local fallback storage path (used only when DATABASE_URL is unset or placeholder)
    sqlite_path: str = str(REPO_ROOT / "backend" / "data" / "paisapulse.db")
    ephemeral_ttl_hours: int = 24

    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / "backend" / ".env"),
        extra="ignore",
    )


settings = Settings()
os.makedirs(Path(settings.sqlite_path).parent, exist_ok=True)
