"""Active learning routes: corrections, play mode, model export."""

import logging
import os
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auth import get_current_user
from backend.config import settings
from backend.database import get_db
from backend.fine_tune import add_training_pair, should_retrain, run_fine_tune, export_model, get_training_pair_count
from backend.models import User, Page, Document, WordConfidence, Correction

logger = logging.getLogger(__name__)
router = APIRouter(tags=["corrections"])


class CorrectionRequest(BaseModel):
    page_id: str
    original_text: str
    corrected_text: str
    bbox_x: int | None = None
    bbox_y: int | None = None
    bbox_w: int | None = None
    bbox_h: int | None = None


class CorrectionResponse(BaseModel):
    id: str
    status: str
    training_pairs: int
    retrain_triggered: bool


class PlayItem(BaseModel):
    """A single item in the 'play' queue, prioritized by low confidence."""
    page_id: str
    document_id: str
    document_title: str
    page_number: int
    image_url: str
    ocr_text: str
    avg_confidence: float
    # Low-confidence words that need attention
    uncertain_words: list[dict]


class PageCorrectionRequest(BaseModel):
    """Correct the full text of a page."""
    page_id: str
    corrected_text: str


class ModelStatsResponse(BaseModel):
    training_pairs: int
    has_custom_model: bool
    corrections_count: int


@router.post("/corrections", response_model=CorrectionResponse)
async def submit_correction(
    body: CorrectionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Submit a correction for a word/region. Feeds into the training pipeline."""
    result = await db.execute(
        select(Page).join(Document).where(
            Page.id == body.page_id,
            Document.user_id == user.id,
        )
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")

    # Save correction
    correction = Correction(
        user_id=user.id,
        page_id=page.id,
        original_text=body.original_text,
        corrected_text=body.corrected_text,
        bbox_x=body.bbox_x,
        bbox_y=body.bbox_y,
        bbox_w=body.bbox_w,
        bbox_h=body.bbox_h,
    )
    db.add(correction)

    # Add training pair if we have bbox
    training_count = 0
    if body.bbox_x is not None and body.bbox_y is not None:
        training_count = add_training_pair(
            user_id=user.id,
            image_path=page.image_path,
            bbox=(body.bbox_x, body.bbox_y, body.bbox_w or 100, body.bbox_h or 50),
            correct_text=body.corrected_text,
        )

    await db.commit()

    # Check if we should retrain
    retrain = should_retrain(user.id)
    if retrain:
        # Run in background in production; here we run sync for simplicity
        run_fine_tune(user.id)

    return CorrectionResponse(
        id=correction.id,
        status="saved",
        training_pairs=training_count,
        retrain_triggered=retrain,
    )


@router.post("/corrections/page", response_model=CorrectionResponse)
async def submit_page_correction(
    body: PageCorrectionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Submit a full-page text correction."""
    result = await db.execute(
        select(Page).join(Document).where(
            Page.id == body.page_id,
            Document.user_id == user.id,
        )
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")

    original = page.ocr_text or ""
    page.corrected_text = body.corrected_text

    correction = Correction(
        user_id=user.id,
        page_id=page.id,
        original_text=original,
        corrected_text=body.corrected_text,
    )
    db.add(correction)
    await db.commit()

    training_count = get_training_pair_count(user.id)

    return CorrectionResponse(
        id=correction.id,
        status="saved",
        training_pairs=training_count,
        retrain_triggered=False,
    )


@router.get("/play", response_model=list[PlayItem])
async def get_play_queue(
    limit: int = 10,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get pages prioritized for active learning: lowest confidence first.

    This powers the 'Play' mode where the user sees images and corrects OCR.
    """
    result = await db.execute(
        select(Page, Document)
        .join(Document, Page.document_id == Document.id)
        .where(
            Document.user_id == user.id,
            Page.ocr_complete == True,
            Page.avg_confidence.isnot(None),
            Page.corrected_text.is_(None),  # Not yet corrected
        )
        .order_by(Page.avg_confidence.asc())  # Lowest confidence first
        .limit(limit)
    )
    rows = result.all()

    items = []
    for row in rows:
        page = row.Page
        doc = row.Document

        # Get uncertain words for this page
        wc_result = await db.execute(
            select(WordConfidence)
            .where(WordConfidence.page_id == page.id)
            .order_by(WordConfidence.confidence.asc())
            .limit(20)
        )
        uncertain = wc_result.scalars().all()

        items.append(PlayItem(
            page_id=page.id,
            document_id=doc.id,
            document_title=doc.title,
            page_number=page.page_number,
            image_url=f"/api/images/{user.id}/{os.path.basename(page.image_path)}",
            ocr_text=page.ocr_text or "",
            avg_confidence=page.avg_confidence or 0.0,
            uncertain_words=[
                {
                    "word": w.word_text,
                    "confidence": w.confidence,
                    "bbox": {"x": w.bbox_x, "y": w.bbox_y, "w": w.bbox_w, "h": w.bbox_h},
                }
                for w in uncertain
                if w.confidence < settings.confidence_threshold
            ],
        ))

    return items


@router.get("/model/stats", response_model=ModelStatsResponse)
async def get_model_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get stats about the user's model and training data."""
    training_pairs = get_training_pair_count(user.id)
    has_model = os.path.exists(os.path.join(settings.model_dir, user.id, "custom.pth"))

    result = await db.execute(
        select(func.count(Correction.id)).where(Correction.user_id == user.id)
    )
    corrections_count = result.scalar() or 0

    return ModelStatsResponse(
        training_pairs=training_pairs,
        has_custom_model=has_model,
        corrections_count=corrections_count,
    )


@router.post("/model/export")
async def export_user_model(
    user: User = Depends(get_current_user),
):
    """One-click export of the user's fine-tuned model."""
    path = export_model(user.id)
    if not path:
        raise HTTPException(status_code=404, detail="No custom model found. Submit corrections first.")

    return FileResponse(
        path,
        media_type="application/zip",
        filename=f"myocr_model.zip",
    )


@router.post("/model/retrain")
async def trigger_retrain(
    user: User = Depends(get_current_user),
):
    """Manually trigger model retraining."""
    success = run_fine_tune(user.id)
    if not success:
        raise HTTPException(
            status_code=400,
            detail="Retraining failed. Need at least 5 corrections with bounding boxes.",
        )
    return {"status": "retrained"}
