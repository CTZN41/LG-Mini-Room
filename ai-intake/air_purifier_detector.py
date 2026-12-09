"""Confirm that a candidate shows the complete air purifier."""

import json
import math
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import numpy as np
import torch
from PIL import Image

from fridge_detector import Backbone, encoded_image, foreground, head, regions

LAYOUT_FEATURES = 103


def picture_layout(photo, body):
    def grid(values):
        return values.reshape(4, 12, 4, 12).mean((1, 3)).ravel()

    measures = []
    for image in (photo, body):
        pixels = np.asarray(image.resize((48, 48), Image.Resampling.BILINEAR), dtype=np.float32) / 255
        light = pixels.mean(2)
        edges = np.abs(light - np.roll(light, 1, 0)) + np.abs(light - np.roll(light, 1, 1))
        measures.extend(grid((light < .94).astype(np.float32)))
        measures.extend(grid((light < .71).astype(np.float32)))
        measures.extend(grid(np.where(edges > .11, edges, 0)))
    left, top, right, bottom = foreground(photo)
    width, height = photo.size
    aspect = np.log2(max(1, right - left) / max(1, bottom - top))
    measures.extend(((right - left) / width, (bottom - top) / height, .5 + np.clip(aspect, -3, 3) / 6,
                     left / width, top / height, (width - right) / width, (height - bottom) / height))
    return torch.tensor(measures, dtype=torch.float32) * 3


def load_head(weights, shape):
    mean, std = weights["mean"], weights["std"]
    if mean.shape != shape or std.shape != shape:
        raise ValueError("invalid air purifier feature shape")
    if not torch.isfinite(mean).all() or not torch.isfinite(std).all() or not (std > 0).all():
        raise ValueError("invalid air purifier feature normalization")
    layer = head(mean.numel()).eval()
    layer.load_state_dict(weights["head"])
    return layer, mean, std


@lru_cache(maxsize=1)
def load_air_purifier(folder):
    root = Path(folder)
    policy = json.loads((root / "policy.json").read_text(encoding="utf-8"))
    path = root / "air_purifier_quality.pt"
    if sha256(path.read_bytes()).hexdigest() != policy["weights_sha256"]:
        raise ValueError("invalid air purifier weights checksum")
    names = ("quality_threshold", "guard_threshold")
    thresholds = tuple(float(policy[key]) for key in names)
    if not all(0 < value < 1 for value in thresholds):
        raise ValueError("invalid air purifier thresholds")
    weights = torch.load(path, map_location="cpu", weights_only=True)
    if tuple(weights[key] for key in names) != thresholds:
        raise ValueError("air purifier threshold mismatch")
    backbone = Backbone().eval()
    backbone.blocks.load_state_dict(weights["backbone"])
    quality = load_head(weights["quality"], (3, 2560))
    guard = load_head(weights["guard"], (2, 2560 + LAYOUT_FEATURES))
    return backbone, quality, guard, thresholds


def score(features, model):
    layer, mean, std = model
    inputs = ((features - mean) / std).flatten().unsqueeze(0)
    return float(layer(inputs).softmax(-1)[0, 0])


@torch.inference_mode()
def verify_air_purifier(image, folder):
    backbone, quality, guard, (quality_cut, guard_cut) = load_air_purifier(folder)
    photo = image.convert("RGB")
    photo.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
    parts = regions(photo)
    views = backbone(torch.stack([encoded_image(part) for part in parts]))
    layout = picture_layout(parts[0], parts[1])
    guard_views = torch.cat((views[:2], layout.expand(2, -1)), dim=1)
    quality_score, guard_score = score(views, quality), score(guard_views, guard)
    if not all(math.isfinite(value) for value in (quality_score, guard_score)):
        return {"accepted": False, "score": None}
    return {"accepted": quality_score >= quality_cut and guard_score >= guard_cut, "score": min(quality_score, guard_score)}
