"""Verify standalone dehumidifier photos before sprite generation."""

import json
import math
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import torch
from PIL import Image

from fridge_detector import Backbone, encoded_image, head


@lru_cache(maxsize=1)
def load_dehumidifier(folder):
    root = Path(folder)
    policy = json.loads((root / "policy.json").read_text(encoding="utf-8"))
    weights_path = root / "dehumidifier_quality.pt"
    if sha256(weights_path.read_bytes()).hexdigest() != policy["weights_sha256"]:
        raise ValueError("invalid dehumidifier weights checksum")
    threshold = float(policy["quality_threshold"])
    weights = torch.load(weights_path, map_location="cpu", weights_only=True)
    if not 0 < threshold < 1 or abs(float(weights["threshold"]) - threshold) > 1e-9:
        raise ValueError("invalid dehumidifier threshold")
    decoder, = weights["heads"]
    if decoder["columns"] != [0] or decoder["pooled"] or weights["blend"] != [1.0]:
        raise ValueError("invalid dehumidifier model definition")
    mean, std = decoder["mean"][0], decoder["std"][0]
    if mean.shape != (2560,) or std.shape != mean.shape:
        raise ValueError("invalid dehumidifier features")
    if not torch.isfinite(mean).all() or not torch.isfinite(std).all() or not (std > 0).all():
        raise ValueError("invalid dehumidifier feature normalization")
    backbone = Backbone().eval()
    backbone.blocks.load_state_dict(weights["backbone"])
    layer = head(mean.numel()).eval()
    layer.load_state_dict(decoder["state"])
    return backbone, layer, mean, std, threshold


@torch.inference_mode()
def verify_dehumidifier(image, folder):
    backbone, layer, mean, std, threshold = load_dehumidifier(folder)
    photo = image.convert("RGB")
    photo.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
    features = backbone(encoded_image(photo).unsqueeze(0))
    score = float(layer((features - mean) / std).softmax(-1)[0, 0])
    if not math.isfinite(score):
        return {"accepted": False, "score": None}
    return {"accepted": score >= threshold, "score": score}
