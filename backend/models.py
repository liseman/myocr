import datetime
import uuid

from sqlalchemy import (
    Column, String, Float, Text, DateTime, ForeignKey, Integer, Boolean, Index
)
from sqlalchemy.orm import relationship

from backend.database import Base


def gen_id():
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, default=gen_id)
    google_id = Column(String, unique=True, nullable=False, index=True)
    email = Column(String, unique=True, nullable=False)
    name = Column(String, nullable=False)
    picture = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    documents = relationship("Document", back_populates="user", cascade="all, delete-orphan")
    corrections = relationship("Correction", back_populates="user", cascade="all, delete-orphan")


class Document(Base):
    __tablename__ = "documents"

    id = Column(String, primary_key=True, default=gen_id)
    user_id = Column(String, ForeignKey("users.id"), nullable=False)
    title = Column(String, nullable=False)
    source = Column(String, nullable=False)  # "upload", "camera", "google_photos"
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    user = relationship("User", back_populates="documents")
    pages = relationship("Page", back_populates="document", cascade="all, delete-orphan",
                         order_by="Page.page_number")


class Page(Base):
    __tablename__ = "pages"

    id = Column(String, primary_key=True, default=gen_id)
    document_id = Column(String, ForeignKey("documents.id"), nullable=False)
    page_number = Column(Integer, nullable=False)
    image_path = Column(String, nullable=False)
    ocr_text = Column(Text, nullable=True)
    corrected_text = Column(Text, nullable=True)
    avg_confidence = Column(Float, nullable=True)
    ocr_complete = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    document = relationship("Document", back_populates="pages")
    word_confidences = relationship("WordConfidence", back_populates="page",
                                     cascade="all, delete-orphan")
    corrections = relationship("Correction", back_populates="page",
                                cascade="all, delete-orphan")

    __table_args__ = (
        Index("ix_pages_fts", "ocr_text"),
        Index("ix_pages_confidence", "avg_confidence"),
    )


class WordConfidence(Base):
    """Per-word confidence scores from OCR for active learning prioritization."""
    __tablename__ = "word_confidences"

    id = Column(String, primary_key=True, default=gen_id)
    page_id = Column(String, ForeignKey("pages.id"), nullable=False)
    word_index = Column(Integer, nullable=False)
    word_text = Column(String, nullable=False)
    confidence = Column(Float, nullable=False)
    bbox_x = Column(Integer, nullable=True)
    bbox_y = Column(Integer, nullable=True)
    bbox_w = Column(Integer, nullable=True)
    bbox_h = Column(Integer, nullable=True)

    page = relationship("Page", back_populates="word_confidences")


class Correction(Base):
    """User corrections used to fine-tune the model."""
    __tablename__ = "corrections"

    id = Column(String, primary_key=True, default=gen_id)
    user_id = Column(String, ForeignKey("users.id"), nullable=False)
    page_id = Column(String, ForeignKey("pages.id"), nullable=False)
    original_text = Column(Text, nullable=False)
    corrected_text = Column(Text, nullable=False)
    # Region of the image this correction applies to
    bbox_x = Column(Integer, nullable=True)
    bbox_y = Column(Integer, nullable=True)
    bbox_w = Column(Integer, nullable=True)
    bbox_h = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    user = relationship("User", back_populates="corrections")
    page = relationship("Page", back_populates="corrections")
