# MyOCR

Personal handwriting OCR with active learning. Upload photos of your handwriting, get searchable text, correct mistakes, and train a model tuned to your specific writing.

## Features

- **Google Sign-In** for authentication
- **Multiple input sources**: file upload, camera capture, Google Photos (albums or individual)
- **OCR with confidence scoring** via EasyOCR with per-word confidence tracking
- **Full-text search** across all recognized text, with links to page images
- **Play mode**: review low-confidence pages, hear the recognized text read aloud, type or speak corrections
- **Active learning**: corrections automatically feed a fine-tuning pipeline that improves recognition of your handwriting
- **One-click model export**: download your personalized model at any time
- **Responsive UI**: works on phone and laptop

## Architecture

```
frontend/          Next.js 14 + React + TailwindCSS
backend/           Python FastAPI
  ocr_engine.py    EasyOCR wrapper with per-word confidence
  fine_tune.py     PyTorch CRNN fine-tuning from corrections
  models.py        SQLAlchemy models (User, Document, Page, WordConfidence, Correction)
  routes/          API endpoints (auth, documents, corrections, google photos)
data/              Local storage (SQLite DB, uploaded images, trained models)
```

## Setup

### Prerequisites

- Python 3.11+
- Node.js 18+
- Tesseract OCR (`apt install tesseract-ocr` or `brew install tesseract`)

### 1. Google OAuth Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project, enable "Google Identity" and "Photos Library API"
3. Create OAuth 2.0 credentials (Web application type)
4. Add `http://localhost:3000` to authorized JavaScript origins
5. Copy client ID and secret

### 2. Environment

```bash
cp .env.example .env
# Edit .env with your Google OAuth credentials
```

### 3. Backend

```bash
cd backend
python -m venv ../venv
source ../venv/bin/activate
pip install -r requirements.txt
cd ..
uvicorn backend.main:app --reload --port 8000
```

### 4. Frontend

```bash
cd frontend
npm install
# Create frontend/.env.local with:
# NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-google-client-id
npm run dev
```

Open http://localhost:3000

## How Active Learning Works

1. Upload handwriting images -> EasyOCR generates text with per-word confidence scores
2. Pages are ranked by confidence (lowest first) in Play mode
3. You review OCR output, correcting mistakes via typing or speech
4. Corrections with bounding boxes become (image crop, correct text) training pairs
5. Every 5 corrections, the CRNN recognition model is fine-tuned on your data
6. The fine-tuned model is automatically used for subsequent OCR, improving accuracy
7. Export your model at any time from the Model page
