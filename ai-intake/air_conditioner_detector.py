"""Verify complete air-conditioner photos before sprite generation."""

import json
import math
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import torch
from PIL import Image

from fridge_detector import Backbone, encoded_image, head, regions


@lru_cache(maxsize=1)
def load_air_conditioner(folder):
    root = Path(folder)
    policy = json.loads((root / "policy.json").read_text(encoding="utf-8"))
    path = root / "air_conditioner_quality.pt"
    if sha256(path.read_bytes()).hexdigest() != policy["weights_sha256"]:
        raise ValueError("invalid air-conditioner weights checksum")
    threshold = float(policy["quality_threshold"])
    if not 0 < threshold < 1:
        raise ValueError("invalid air-conditioner threshold")
    weights = torch.load(path, map_location="cpu", weights_only=True)
    if abs(float(weights["threshold"]) - threshold) > 1e-9:
        raise ValueError("air-conditioner threshold mismatch")
    mean, std = weights["mean"], weights["std"]
    if mean.shape != (3, 2560) or std.shape != mean.shape:
        raise ValueError("invalid air-conditioner features")
    if not torch.isfinite(mean).all() or not torch.isfinite(std).all() or not (std > 0).all():
        raise ValueError("invalid air-conditioner feature normalization")
    backbone = Backbone().eval()
    backbone.blocks.load_state_dict(weights["backbone"])
    layer = head(mean.numel()).eval()
    layer.load_state_dict(weights["head"])
    return backbone, layer, mean, std, threshold


@torch.inference_mode()
def verify_air_conditioner(image, folder):
    backbone, layer, mean, std, threshold = load_air_conditioner(folder)
    photo = image.convert("RGB")
    photo.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
    features = backbone(torch.stack([encoded_image(part) for part in regions(photo)]))
    prepared = ((features - mean) / std).flatten().unsqueeze(0)
    score = float(layer(prepared).softmax(-1)[0, 0])
    if not math.isfinite(score):
        return {"accepted": False, "score": None}
    return {"accepted": score >= threshold, "score": score}
