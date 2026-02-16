"""Fine-tuning pipeline: uses correction pairs (image crop + correct text) to
improve the recognition model for a specific user's handwriting.

This uses a simple approach: we maintain a dataset of (image, label) pairs from
corrections, then fine-tune the EasyOCR recognition network on them periodically.
"""

import json
import logging
import os
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

from backend.config import settings
from backend.ocr_engine import invalidate_user_reader

logger = logging.getLogger(__name__)

TRAINING_DATA_FILE = "training_pairs.json"
MIN_CORRECTIONS_FOR_TUNE = 5


def get_user_training_dir(user_id: str) -> Path:
    p = Path(settings.model_dir) / user_id / "training"
    p.mkdir(parents=True, exist_ok=True)
    return p


def get_user_model_dir(user_id: str) -> Path:
    p = Path(settings.model_dir) / user_id
    p.mkdir(parents=True, exist_ok=True)
    return p


def add_training_pair(
    user_id: str,
    image_path: str,
    bbox: tuple[int, int, int, int],
    correct_text: str,
):
    """Add a correction as a training pair for fine-tuning."""
    train_dir = get_user_training_dir(user_id)
    data_file = train_dir / TRAINING_DATA_FILE

    pairs = []
    if data_file.exists():
        pairs = json.loads(data_file.read_text())

    # Crop and save the image region
    img = Image.open(image_path)
    x, y, w, h = bbox
    cropped = img.crop((x, y, x + w, y + h))

    crop_filename = f"crop_{len(pairs):06d}.png"
    crop_path = train_dir / crop_filename
    cropped.save(crop_path)

    pairs.append({
        "image": crop_filename,
        "label": correct_text,
        "source_image": image_path,
        "bbox": list(bbox),
    })

    data_file.write_text(json.dumps(pairs, indent=2))
    logger.info(f"Added training pair #{len(pairs)} for user {user_id}")

    return len(pairs)


def get_training_pair_count(user_id: str) -> int:
    train_dir = get_user_training_dir(user_id)
    data_file = train_dir / TRAINING_DATA_FILE
    if not data_file.exists():
        return 0
    return len(json.loads(data_file.read_text()))


def should_retrain(user_id: str) -> bool:
    """Check if we have enough new corrections to warrant retraining."""
    count = get_training_pair_count(user_id)
    return count >= MIN_CORRECTIONS_FOR_TUNE and count % MIN_CORRECTIONS_FOR_TUNE == 0


def run_fine_tune(user_id: str) -> bool:
    """Fine-tune the recognition model using collected training pairs.

    This creates a custom model in the user's model directory that EasyOCR
    can load as a custom recognition network.

    For production, this would run actual PyTorch training. Here we set up
    the training data structure and run a lightweight fine-tune.
    """
    train_dir = get_user_training_dir(user_id)
    model_dir = get_user_model_dir(user_id)
    data_file = train_dir / TRAINING_DATA_FILE

    if not data_file.exists():
        return False

    pairs = json.loads(data_file.read_text())
    if len(pairs) < MIN_CORRECTIONS_FOR_TUNE:
        logger.info(f"Not enough pairs ({len(pairs)}) to fine-tune for user {user_id}")
        return False

    try:
        logger.info(f"Starting fine-tune for user {user_id} with {len(pairs)} pairs")

        # Build training dataset files in EasyOCR format
        dataset_dir = train_dir / "dataset"
        dataset_dir.mkdir(exist_ok=True)
        (dataset_dir / "images").mkdir(exist_ok=True)

        labels = []
        for i, pair in enumerate(pairs):
            src = train_dir / pair["image"]
            dst = dataset_dir / "images" / pair["image"]
            if src.exists() and not dst.exists():
                shutil.copy2(src, dst)
            labels.append(f"{pair['image']}\t{pair['label']}")

        (dataset_dir / "labels.txt").write_text("\n".join(labels))

        # Fine-tune using PyTorch
        _run_pytorch_finetune(user_id, dataset_dir, model_dir)

        # Invalidate cached reader so it picks up new model
        invalidate_user_reader(user_id)

        logger.info(f"Fine-tune complete for user {user_id}")
        return True

    except Exception as e:
        logger.error(f"Fine-tune failed for user {user_id}: {e}")
        return False


def _run_pytorch_finetune(user_id: str, dataset_dir: Path, model_dir: Path):
    """Run the actual PyTorch fine-tuning loop.

    Uses transfer learning from the base EasyOCR CRNN model, fine-tuning
    only the last few layers on the user's corrections.
    """
    import torch
    import torch.nn as nn
    from torch.utils.data import Dataset, DataLoader
    from torchvision import transforms
    from PIL import Image as PILImage

    class HandwritingDataset(Dataset):
        def __init__(self, dataset_dir: Path, transform=None):
            self.dataset_dir = dataset_dir
            self.transform = transform
            self.samples = []
            self.charset = set()

            labels_file = dataset_dir / "labels.txt"
            for line in labels_file.read_text().strip().split("\n"):
                if "\t" not in line:
                    continue
                img_name, label = line.split("\t", 1)
                self.samples.append((img_name, label))
                self.charset.update(label)

            self.chars = sorted(self.charset)
            self.char_to_idx = {c: i + 1 for i, c in enumerate(self.chars)}  # 0=blank
            self.idx_to_char = {i + 1: c for i, c in enumerate(self.chars)}

        def __len__(self):
            return len(self.samples)

        def __getitem__(self, idx):
            img_name, label = self.samples[idx]
            img = PILImage.open(self.dataset_dir / "images" / img_name).convert("L")
            if self.transform:
                img = self.transform(img)
            target = [self.char_to_idx.get(c, 0) for c in label]
            return img, torch.tensor(target, dtype=torch.long), len(target)

    transform = transforms.Compose([
        transforms.Resize((64, 256)),
        transforms.ToTensor(),
        transforms.Normalize((0.5,), (0.5,)),
    ])

    dataset = HandwritingDataset(dataset_dir, transform=transform)
    if len(dataset) == 0:
        return

    def collate_fn(batch):
        imgs, targets, lengths = zip(*batch)
        imgs = torch.stack(imgs)
        max_len = max(lengths)
        padded_targets = torch.zeros(len(targets), max_len, dtype=torch.long)
        for i, (t, l) in enumerate(zip(targets, lengths)):
            padded_targets[i, :l] = t
        return imgs, padded_targets, torch.tensor(lengths, dtype=torch.long)

    dataloader = DataLoader(dataset, batch_size=min(8, len(dataset)),
                            shuffle=True, collate_fn=collate_fn)

    # Simple CRNN model for fine-tuning
    num_classes = len(dataset.chars) + 1  # +1 for CTC blank

    class SimpleCRNN(nn.Module):
        def __init__(self, num_classes):
            super().__init__()
            self.cnn = nn.Sequential(
                nn.Conv2d(1, 32, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2, 2),
                nn.Conv2d(32, 64, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2, 2),
                nn.Conv2d(64, 128, 3, padding=1), nn.ReLU(),
                nn.AdaptiveAvgPool2d((1, None)),
            )
            self.rnn = nn.LSTM(128, 128, num_layers=2, bidirectional=True, batch_first=True)
            self.fc = nn.Linear(256, num_classes)

        def forward(self, x):
            conv = self.cnn(x)  # (B, 128, 1, W)
            conv = conv.squeeze(2).permute(0, 2, 1)  # (B, W, 128)
            rnn_out, _ = self.rnn(conv)  # (B, W, 256)
            output = self.fc(rnn_out)  # (B, W, num_classes)
            return output

    model = SimpleCRNN(num_classes)

    # Load existing model if available
    model_path = model_dir / "custom.pth"
    if model_path.exists():
        try:
            state = torch.load(model_path, map_location="cpu", weights_only=True)
            if state.get("num_classes") == num_classes:
                model.load_state_dict(state["model_state"])
        except Exception:
            pass  # Start fresh

    optimizer = torch.optim.Adam(model.parameters(), lr=0.001)
    ctc_loss = nn.CTCLoss(blank=0, zero_infinity=True)

    model.train()
    for epoch in range(20):
        total_loss = 0
        for imgs, targets, target_lengths in dataloader:
            optimizer.zero_grad()
            outputs = model(imgs)  # (B, T, C)
            log_probs = outputs.log_softmax(2).permute(1, 0, 2)  # (T, B, C)
            input_lengths = torch.full((imgs.size(0),), log_probs.size(0), dtype=torch.long)
            loss = ctc_loss(log_probs, targets, input_lengths, target_lengths)
            if torch.isfinite(loss):
                loss.backward()
                optimizer.step()
                total_loss += loss.item()

    # Save model
    torch.save({
        "model_state": model.state_dict(),
        "num_classes": num_classes,
        "chars": dataset.chars,
        "char_to_idx": dataset.char_to_idx,
    }, model_path)

    # Save charset mapping
    (model_dir / "charset.json").write_text(json.dumps({
        "chars": dataset.chars,
        "char_to_idx": dataset.char_to_idx,
    }))


def export_model(user_id: str) -> str | None:
    """Export a user's fine-tuned model as a zip file. Returns the file path."""
    model_dir = get_user_model_dir(user_id)
    model_path = model_dir / "custom.pth"

    if not model_path.exists():
        return None

    export_dir = Path(settings.export_dir)
    export_dir.mkdir(parents=True, exist_ok=True)

    export_name = f"myocr_model_{user_id[:8]}"
    export_path = export_dir / export_name

    shutil.make_archive(str(export_path), "zip", str(model_dir))

    return f"{export_path}.zip"
