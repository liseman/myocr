"""Document and page management routes."""

import logging
import os
import uuid

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auth import get_current_user
from backend.config import settings
from backend.database import get_db
from backend.models import User, Document, Page, WordConfidence
from backend.ocr_engine import run_ocr

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/documents", tags=["documents"])


class DocumentResponse(BaseModel):
    id: str
    title: str
    source: str
    created_at: str
    page_count: int
    avg_confidence: float | None


class PageResponse(BaseModel):
    id: str
    page_number: int
    image_url: str
    ocr_text: str | None
    corrected_text: str | None
    avg_confidence: float | None
    ocr_complete: bool


class SearchResult(BaseModel):
    page_id: str
    document_id: str
    document_title: str
    page_number: int
    image_url: str
    snippet: str
    total_pages: int


@router.post("", response_model=DocumentResponse)
async def upload_document(
    title: str = Form(...),
    files: list[UploadFile] = File(...),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Upload one or more images as a new document."""
    doc = Document(user_id=user.id, title=title, source="upload")
    db.add(doc)
    await db.flush()

    user_upload_dir = os.path.join(settings.upload_dir, user.id)
    os.makedirs(user_upload_dir, exist_ok=True)

    for i, file in enumerate(files):
        ext = os.path.splitext(file.filename or "image.png")[1] or ".png"
        filename = f"{uuid.uuid4()}{ext}"
        filepath = os.path.join(user_upload_dir, filename)

        content = await file.read()
        with open(filepath, "wb") as f:
            f.write(content)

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
            logger.error(f"OCR failed for page {i+1}: {e}")
            page.ocr_complete = False

    await db.commit()
    await db.refresh(doc)

    return DocumentResponse(
        id=doc.id,
        title=doc.title,
        source=doc.source,
        created_at=doc.created_at.isoformat(),
        page_count=len(files),
        avg_confidence=None,
    )


@router.get("", response_model=list[DocumentResponse])
async def list_documents(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all documents for the current user."""
    result = await db.execute(
        select(Document)
        .where(Document.user_id == user.id)
        .options(selectinload(Document.pages))
        .order_by(Document.created_at.desc())
    )
    docs = result.scalars().all()

    return [
        DocumentResponse(
            id=doc.id,
            title=doc.title,
            source=doc.source,
            created_at=doc.created_at.isoformat(),
            page_count=len(doc.pages),
            avg_confidence=(
                sum(p.avg_confidence for p in doc.pages if p.avg_confidence is not None)
                / max(len([p for p in doc.pages if p.avg_confidence is not None]), 1)
                if doc.pages else None
            ),
        )
        for doc in docs
    ]


@router.get("/{doc_id}", response_model=list[PageResponse])
async def get_document_pages(
    doc_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all pages for a document."""
    result = await db.execute(
        select(Document)
        .where(Document.id == doc_id, Document.user_id == user.id)
        .options(selectinload(Document.pages))
    )
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    return [
        PageResponse(
            id=page.id,
            page_number=page.page_number,
            image_url=f"/api/images/{user.id}/{os.path.basename(page.image_path)}",
            ocr_text=page.corrected_text or page.ocr_text,
            corrected_text=page.corrected_text,
            avg_confidence=page.avg_confidence,
            ocr_complete=page.ocr_complete,
        )
        for page in doc.pages
    ]


@router.get("/search/query", response_model=list[SearchResult])
async def search_documents(
    q: str = Query(..., min_length=1),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Full-text search across all OCR'd pages."""
    search_term = f"%{q}%"
    result = await db.execute(
        select(Page, Document)
        .join(Document, Page.document_id == Document.id)
        .where(
            Document.user_id == user.id,
            (Page.corrected_text.ilike(search_term)) | (Page.ocr_text.ilike(search_term)),
        )
        .order_by(Document.created_at.desc(), Page.page_number)
        .limit(50)
    )
    rows = result.all()

    # Get total page counts for each document
    doc_ids = list({row.Document.id for row in rows})
    page_counts = {}
    if doc_ids:
        count_result = await db.execute(
            select(Page.document_id, func.count(Page.id))
            .where(Page.document_id.in_(doc_ids))
            .group_by(Page.document_id)
        )
        page_counts = dict(count_result.all())

    results = []
    for row in rows:
        page = row.Page
        doc = row.Document
        text = page.corrected_text or page.ocr_text or ""

        # Extract snippet around match
        lower_text = text.lower()
        idx = lower_text.find(q.lower())
        start = max(0, idx - 60)
        end = min(len(text), idx + len(q) + 60)
        snippet = ("..." if start > 0 else "") + text[start:end] + ("..." if end < len(text) else "")

        results.append(SearchResult(
            page_id=page.id,
            document_id=doc.id,
            document_title=doc.title,
            page_number=page.page_number,
            image_url=f"/api/images/{doc.user_id}/{os.path.basename(page.image_path)}",
            snippet=snippet,
            total_pages=page_counts.get(doc.id, 0),
        ))

    return results


@router.delete("/{doc_id}")
async def delete_document(
    doc_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a document and all its pages."""
    result = await db.execute(
        select(Document)
        .where(Document.id == doc_id, Document.user_id == user.id)
        .options(selectinload(Document.pages))
    )
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    # Delete image files
    for page in doc.pages:
        if os.path.exists(page.image_path):
            os.remove(page.image_path)

    await db.delete(doc)
    await db.commit()
    return {"status": "deleted"}
