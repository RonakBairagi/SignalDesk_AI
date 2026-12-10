"""Server-side application configuration loaded from environment variables."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic import BaseModel, Field

# Load .env from project root or backend directory if present (never overwrite explicit env vars)
_ROOT_DIR = Path(__file__).resolve().parents[2]
_BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(_ROOT_DIR / ".env", override=False)
load_dotenv(_BACKEND_DIR / ".env", override=False)

_PLACEHOLDER_PREFIXES = ("your_", "replace_", "example_")


def _is_key_set(raw: str | None) -> bool:
    val = (raw or "").strip()
    if not val:
        return False
    lower = val.lower()
    return not any(lower.startswith(p) for p in _PLACEHOLDER_PREFIXES)


def _env_float(name: str, default: float, min_val: float, max_val: float) -> float:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return max(min_val, min(max_val, float(raw)))
    except ValueError:
        return default


def _env_int(name: str, default: int, min_val: int, max_val: int) -> int:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return max(min_val, min(max_val, int(raw)))
    except ValueError:
        return default


class Settings(BaseModel):
    """Typed runtime settings for Gemini, OpenAI, and Anthropic without hardcoded secrets."""

    app_name: str = "SignalDesk AI"
    gemini_api_key: str | None = Field(default=None)
    gemini_model: str = Field(default="gemini-2.5-flash")
    openai_api_key: str | None = Field(default=None)
    openai_model: str = Field(default="gpt-4o-mini")
    anthropic_api_key: str | None = Field(default=None)
    anthropic_model: str = Field(default="claude-haiku-4-5")
    database_path: str = Field(default=str(_BACKEND_DIR / "signaldesk.db"))
    ai_request_timeout_seconds: float = Field(default=45.0, ge=5.0, le=180.0)
    ai_max_retries: int = Field(default=2, ge=0, le=5)
    ai_max_output_tokens: int = Field(default=1400, ge=256, le=4096)
    provider_verify_cache_ttl_seconds: int = Field(default=300, ge=10, le=3600)
    rate_limit_window_seconds: int = Field(default=60, ge=10, le=600)
    rate_limit_max_requests: int = Field(default=20, ge=2, le=200)
    market_data_timeout_seconds: float = Field(default=15.0, ge=3.0, le=60.0)
    max_shock_payload_chars: int = Field(default=12000, ge=500, le=50000)
    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )
    cors_origin_regex: str | None = Field(default=None)

    @property
    def is_gemini_configured(self) -> bool:
        return _is_key_set(self.gemini_api_key)

    @property
    def is_openai_configured(self) -> bool:
        return _is_key_set(self.openai_api_key)

    @property
    def is_anthropic_configured(self) -> bool:
        return _is_key_set(self.anthropic_api_key)

    @property
    def all_three_configured(self) -> bool:
        return self.is_gemini_configured and self.is_openai_configured and self.is_anthropic_configured

    @property
    def any_provider_configured(self) -> bool:
        return self.is_gemini_configured or self.is_openai_configured or self.is_anthropic_configured


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings read from current process environment."""
    raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    origins = [o.strip() for o in raw_origins.split(",") if o.strip() and o.strip() != "*"]
    for host_var in (
        "VERCEL_URL",
        "VERCEL_BRANCH_URL",
        "VERCEL_PROJECT_PRODUCTION_URL",
        "RENDER_EXTERNAL_URL",
    ):
        host = os.getenv(host_var, "").strip()
        if host:
            origin = host if host.startswith("http") else f"https://{host}"
            if origin not in origins:
                origins.append(origin)
    raw_regex = os.getenv("CORS_ORIGIN_REGEX", "").strip() or None

    raw_db = os.getenv("DATABASE_PATH", "").strip()
    if raw_db:
        db_path = raw_db
    elif os.getenv("VERCEL") or os.getenv("VERCEL_ENV"):
        # Vercel function filesystem outside /tmp is read-only
        db_path = "/tmp/signaldesk.db"
    else:
        db_path = str(_BACKEND_DIR / "signaldesk.db")

    return Settings(
        gemini_api_key=os.getenv("GEMINI_API_KEY") or None,
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash",
        openai_api_key=os.getenv("OPENAI_API_KEY") or None,
        openai_model=os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini",
        anthropic_api_key=os.getenv("ANTHROPIC_API_KEY") or None,
        anthropic_model=os.getenv("ANTHROPIC_MODEL", "claude-haiku-4-5").strip() or "claude-haiku-4-5",
        database_path=db_path,
        ai_request_timeout_seconds=_env_float("AI_REQUEST_TIMEOUT_SECONDS", 45.0, 5.0, 180.0),
        ai_max_retries=_env_int("AI_MAX_RETRIES", 2, 0, 5),
        ai_max_output_tokens=_env_int("AI_MAX_OUTPUT_TOKENS", 1400, 256, 4096),
        provider_verify_cache_ttl_seconds=_env_int("PROVIDER_VERIFY_CACHE_TTL_SECONDS", 300, 10, 3600),
        rate_limit_window_seconds=_env_int("RATE_LIMIT_WINDOW_SECONDS", 60, 10, 600),
        rate_limit_max_requests=_env_int("RATE_LIMIT_MAX_REQUESTS", 20, 2, 200),
        market_data_timeout_seconds=_env_float("MARKET_DATA_TIMEOUT_SECONDS", 15.0, 3.0, 60.0),
        cors_origins=origins,
        cors_origin_regex=raw_regex,
    )
