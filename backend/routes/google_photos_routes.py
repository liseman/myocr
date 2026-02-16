"""Google Photos integration routes."""

import logging
import os
import uuid

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import get_current_user
from backend.config import settings
from backend.database import get_db
from backend.models import User, Document, Page, WordConfidence
from backend.ocr_engine import run_ocr

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/google-photos", tags=["google_photos"])


class GooglePhotosImportRequest(BaseModel):
    """Import from Google Photos using an OAuth access token from the frontend."""
    access_token: str
    album_id: str | None = None
    media_item_ids: list[str] | None = None
    title: str = "Google Photos Import"


class GooglePhotosAlbum(BaseModel):
    id: str
    title: str
    media_items_count: int | None = None
    cover_photo_url: str | None = None


@router.post("/albums", response_model=list[GooglePhotosAlbum])
async def list_albums(
    access_token: str,
    user: User = Depends(get_current_user),
):
    """List the user's Google Photos albums."""
    async with httpx.AsyncClient() as client:
        resp = await client.get(
            "https://photoslibrary.googleapis.com/v1/albums",
            headers={"Authorization": f"Bearer {access_token}"},
            params={"pageSize": 50},
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=resp.status_code, detail="Failed to list albums")

        data = resp.json()

    albums = []
    for album in data.get("albums", []):
        albums.append(GooglePhotosAlbum(
            id=album["id"],
            title=album.get("title", "Untitled"),
            media_items_count=int(album.get("mediaItemsCount", 0)),
            cover_photo_url=album.get("coverPhotoBaseUrl"),
        ))

    return albums


@router.post("/import")
async def import_from_google_photos(
    body: GooglePhotosImportRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Import images from Google Photos (individual items or entire album)."""
    media_items = []

    async with httpx.AsyncClient() as client:
        if body.album_id:
            # Fetch all items from album
            page_token = None
            while True:
                req_body = {"albumId": body.album_id, "pageSize": 100}
                if page_token:
                    req_body["pageToken"] = page_token

                resp = await client.post(
                    "https://photoslibrary.googleapis.com/v1/mediaItems:search",
                    headers={"Authorization": f"Bearer {body.access_token}"},
                    json=req_body,
                )
                if resp.status_code != 200:
                    raise HTTPException(status_code=resp.status_code, detail="Failed to fetch album")

                data = resp.json()
                media_items.extend(data.get("mediaItems", []))
                page_token = data.get("nextPageToken")
                if not page_token:
                    break

        elif body.media_item_ids:
            # Fetch specific items
            for item_id in body.media_item_ids:
                resp = await client.get(
                    f"https://photoslibrary.googleapis.com/v1/mediaItems/{item_id}",
                    headers={"Authorization": f"Bearer {body.access_token}"},
                )
                if resp.status_code == 200:
                    media_items.append(resp.json())
        else:
            raise HTTPException(status_code=400, detail="Provide album_id or media_item_ids")

    if not media_items:
        raise HTTPException(status_code=404, detail="No media items found")

    # Filter to images only
    image_items = [
        m for m in media_items
        if m.get("mimeType", "").startswith("image/")
    ]

    if not image_items:
        raise HTTPException(status_code=404, detail="No images found")

    # Create document
    doc = Document(user_id=user.id, title=body.title, source="google_photos")
    db.add(doc)
    await db.flush()

    user_upload_dir = os.path.join(settings.upload_dir, user.id)
    os.makedirs(user_upload_dir, exist_ok=True)

    async with httpx.AsyncClient() as client:
        for i, item in enumerate(image_items):
            # Download image at full resolution
            base_url = item.get("baseUrl", "")
            download_url = f"{base_url}=d"  # =d for full resolution download

            try:
                resp = await client.get(download_url)
                if resp.status_code != 200:
                    continue

                ext = ".jpg"
                content_type = resp.headers.get("content-type", "")
                if "png" in content_type:
                    ext = ".png"

                filename = f"{uuid.uuid4()}{ext}"
                filepath = os.path.join(user_upload_dir, filename)

                with open(filepath, "wb") as f:
                    f.write(resp.content)

                page = Page(
                    document_id=doc.id,
                    page_number=i + 1,
                    image_path=filepath,
                )
                db.add(page)
                await db.flush()

                # Run OCR
                try:
                    result = run_ocr(filepath, user_id=user.id)
                    page.ocr_text = result.full_text
                    page.avg_confidence = result.avg_confidence
                    page.ocr_complete = True

                    for j, word in enumerate(result.words):
                        wc = WordConfidence(
                            page_id=page.id,
                            word_index=j,
                            word_text=word.text,
                            confidence=word.confidence,
                            bbox_x=word.bbox[0],
                            bbox_y=word.bbox[1],
                            bbox_w=word.bbox[2],
                            bbox_h=word.bbox[3],
                        )
                        db.add(wc)
                except Exception as e:
                    logger.error(f"OCR failed for Google Photos item {i}: {e}")

            except Exception as e:
                logger.error(f"Failed to download Google Photos item {i}: {e}")
                continue

    await db.commit()

    return {
        "document_id": doc.id,
        "title": doc.title,
        "pages_imported": len(doc.pages) if hasattr(doc, 'pages') else i + 1,
    }
