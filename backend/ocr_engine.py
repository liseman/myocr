"""OCR engine using EasyOCR with per-word confidence scores and fine-tuning support."""

import io
import logging
import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

from backend.config import settings

logger = logging.getLogger(__name__)

# Lazy-loaded global reader
_reader = None
_user_readers: dict[str, object] = {}


@dataclass
class OCRWord:
    text: str
    confidence: float
    bbox: tuple[int, int, int, int]  # x, y, w, h


@dataclass
class OCRResult:
    full_text: str
    words: list[OCRWord]
    avg_confidence: float


def _get_reader(user_id: str | None = None):
    """Get EasyOCR reader, optionally with user-specific fine-tuned model."""
    global _reader
    import easyocr

    if user_id:
        user_model_path = os.path.join(settings.model_dir, user_id)
        if os.path.exists(os.path.join(user_model_path, "custom.pth")):
            if user_id not in _user_readers:
                _user_readers[user_id] = easyocr.Reader(
                    settings.ocr_languages,
                    model_storage_directory=user_model_path,
                    user_network_directory=user_model_path,
                    recog_network="custom",
                    gpu=False,
                )
            return _user_readers[user_id]

    if _reader is None:
        _reader = easyocr.Reader(settings.ocr_languages, gpu=False)
    return _reader


def invalidate_user_reader(user_id: str):
    """Remove cached reader after model update so it reloads."""
    _user_readers.pop(user_id, None)


def run_ocr(image_path: str, user_id: str | None = None) -> OCRResult:
    """Run OCR on an image and return structured results with per-word confidence."""
    reader = _get_reader(user_id)
    results = reader.readtext(image_path, detail=1, paragraph=False)

    words: list[OCRWord] = []
    for bbox_points, text, confidence in results:
        # Convert bbox from [[x1,y1],[x2,y2],[x3,y3],[x4,y4]] to (x, y, w, h)
        xs = [p[0] for p in bbox_points]
        ys = [p[1] for p in bbox_points]
        x, y = int(min(xs)), int(min(ys))
        w, h = int(max(xs) - x), int(max(ys) - y)
        words.append(OCRWord(text=text, confidence=float(confidence), bbox=(x, y, w, h)))

    full_text = " ".join(w.text for w in words)
    avg_conf = float(np.mean([w.confidence for w in words])) if words else 0.0

    return OCRResult(full_text=full_text, words=words, avg_confidence=avg_conf)


def crop_region(image_path: str, bbox: tuple[int, int, int, int]) -> Image.Image:
    """Crop a region from an image given (x, y, w, h)."""
    img = Image.open(image_path)
    x, y, w, h = bbox
    return img.crop((x, y, x + w, y + h))


def image_to_bytes(img: Image.Image, fmt: str = "PNG") -> bytes:
    """Convert PIL image to bytes."""
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()
