"""MyOCR Backend - FastAPI application."""

import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

from backend.config import settings
from backend.database import init_db
from backend.routes import auth_routes, document_routes, correction_routes, google_photos_routes

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="MyOCR", version="1.0.0", docs_url="/api/docs")

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# API routes
app.include_router(auth_routes.router, prefix="/api")
app.include_router(document_routes.router, prefix="/api")
app.include_router(correction_routes.router, prefix="/api")
app.include_router(google_photos_routes.router, prefix="/api")


@app.on_event("startup")
async def startup():
    await init_db()
    logger.info("Database initialized")


@app.get("/api/images/{user_id}/{filename}")
async def serve_image(user_id: str, filename: str):
    """Serve uploaded images."""
    filepath = os.path.join(settings.upload_dir, user_id, filename)
    if not os.path.exists(filepath):
        return {"error": "Not found"}, 404
    return FileResponse(filepath)


@app.get("/api/health")
async def health():
    return {"status": "ok"}
