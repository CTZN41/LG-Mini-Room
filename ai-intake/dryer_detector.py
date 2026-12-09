"""Check dryer photos with the optional dryer model bundle."""

import json
import math
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import torch
from PIL import Image

from fridge_detector import Backbone, encoded_image, foreground, head


@lru_cache(maxsize=1)
def load_dryer(folder):
    root = Path(folder)
    policy = json.loads((root / "policy.json").read_text(encoding="utf-8"))
    weights_path = root / "dryer_quality.pt"
    if sha256(weights_path.read_bytes()).hexdigest() != policy["weights_sha256"]:
        raise ValueError("invalid dryer weights checksum")
    quality_threshold = float(policy["quality_threshold"])
    aspect_floor = float(policy["standalone_aspect_floor"])
    if not 0 < quality_threshold < 1 or not 0 < aspect_floor < 1:
        raise ValueError("invalid dryer thresholds")
    weights = torch.load(weights_path, map_location="cpu", weights_only=True)
    if weights["index"] != [0, 1] or policy["views"] != [0, 1]:
        raise ValueError("invalid dryer views")
    backbone = Backbone().eval()
    backbone.blocks.load_state_dict(weights["backbone"])
    mean, std = weights["mean"][:2], weights["std"][:2]
    if mean.shape != (2, 2560) or std.shape != mean.shape:
        raise ValueError("invalid dryer features")
    if not torch.isfinite(mean).all() or not torch.isfinite(std).all() or not (std > 0).all():
        raise ValueError("invalid dryer feature normalization")
    layer = head(mean.numel()).eval()
    layer.load_state_dict(weights["head"])
    return backbone, layer, mean, std, quality_threshold, aspect_floor


@torch.inference_mode()
def verify_dryer(image, folder):
    backbone, layer, mean, std, quality_threshold, aspect_floor = load_dryer(folder)
    picture = image.convert("RGB")
    picture.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
    left, top, right, bottom = foreground(picture)
    aspect = (right - left) / max(1, bottom - top)
    if aspect < aspect_floor:
        return {"accepted": False, "score": 0.0}
    body = picture.crop((left, top, right, bottom))
    features = backbone(torch.stack([encoded_image(picture), encoded_image(body)]))
    score = float(layer(((features - mean) / std).flatten().unsqueeze(0)).softmax(-1)[0, 0])
    if not math.isfinite(score):
        return {"accepted": False, "score": None}
    return {"accepted": score >= quality_threshold, "score": score}
