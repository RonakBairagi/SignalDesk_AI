"""Top-level ASGI entrypoint for Vercel FastAPI deployment and uvicorn."""

from app.main import app

__all__ = ["app"]
