"""Verify standalone humidifier photos before sprite generation."""

import json
import math
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import torch
from PIL import Image

from fridge_detector import Backbone, encoded_image, foreground, head


@lru_cache(maxsize=1)
def load_humidifier(folder):
    root = Path(folder)
    policy = json.loads((root / "policy.json").read_text(encoding="utf-8"))
    weights_path = root / "humidifier_quality.pt"
    if sha256(weights_path.read_bytes()).hexdigest() != policy["weights_sha256"]:
        raise ValueError("invalid humidifier weights checksum")
    threshold = float(policy["quality_threshold"])
    weights = torch.load(weights_path, map_location="cpu", weights_only=True)
    if not 0 < threshold < 1 or abs(float(weights["threshold"]) - threshold) > 1e-9:
        raise ValueError("invalid humidifier threshold")
    blend = weights["blend"]
    if blend != [0.4, 0.6] or blend != policy["blend"]:
        raise ValueError("invalid humidifier model blend")
    decoders = []
    for decoder, views in zip(weights["heads"], ([0], [0, 1]), strict=True):
        if decoder["columns"] != views or decoder["pooled"]:
            raise ValueError("invalid humidifier views")
        mean, std = decoder["mean"][views], decoder["std"][views]
        if mean.shape != (len(views), 2560) or std.shape != mean.shape:
            raise ValueError("invalid humidifier features")
        if not torch.isfinite(mean).all() or not torch.isfinite(std).all() or not (std > 0).all():
            raise ValueError("invalid humidifier feature normalization")
        layer = head(mean.numel()).eval()
        layer.load_state_dict(decoder["state"])
        decoders.append((views, layer, mean, std))
    backbone = Backbone().eval()
    backbone.blocks.load_state_dict(weights["backbone"])
    return backbone, decoders, blend, threshold


@torch.inference_mode()
def verify_humidifier(image, folder):
    backbone, decoders, blend, threshold = load_humidifier(folder)
    photo = image.convert("RGB")
    photo.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
    body = photo.crop(foreground(photo))
    features = backbone(torch.stack([encoded_image(photo), encoded_image(body)]))
    score = 0.0
    for (views, layer, mean, std), weight in zip(decoders, blend, strict=True):
        inputs = ((features[views] - mean) / std).flatten().unsqueeze(0)
        score += weight * float(layer(inputs).softmax(-1)[0, 0])
    if not math.isfinite(score):
        return {"accepted": False, "score": None}
    return {"accepted": score >= threshold, "score": score}
