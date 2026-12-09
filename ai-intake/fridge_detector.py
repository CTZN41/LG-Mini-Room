"""Verifies a candidate photograph with the optional refrigerator model bundle."""

import json
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps
from torch import nn
from torch.nn import functional as F
from ultralytics import YOLO

SIZE = 320


def encoded_image(image, fill=(255, 255, 255)):
    resized = ImageOps.contain(image, (SIZE, SIZE), Image.Resampling.LANCZOS)
    output = Image.new("RGB", (SIZE, SIZE), fill)
    output.paste(resized, ((SIZE - resized.width) // 2, (SIZE - resized.height) // 2))
    return torch.from_numpy(np.array(output)).permute(2, 0, 1).float() / 255


def foreground(image):
    arr = np.array(image)
    y, x = np.where((arr.min(axis=2) < 238) & (arr.mean(axis=2) < 247))
    if not y.size:
        return (0, 0, image.width, image.height)
    l, r = np.quantile(x, [0.001, 0.999])
    t, b = np.quantile(y, [0.001, 0.999])
    pad = max(2, round(0.025 * max(r - l, b - t)))
    return (
        max(0, int(l) - pad),
        max(0, int(t) - pad),
        min(image.width, int(r) + pad + 1),
        min(image.height, int(b) + pad + 1),
    )


def regions(image):
    rgb = image.convert("RGB")
    box = foreground(rgb)
    body = rgb.crop(box)
    w, h = body.size
    head = body.crop((0, 0, w, max(1, round(h * 0.40))))
    return rgb, body, head


class Backbone(nn.Module):
    def __init__(self):
        super().__init__()
        from ultralytics.nn.tasks import ClassificationModel

        self.blocks = ClassificationModel(
            "yolo11n-cls.yaml", nc=1000, verbose=False
        ).model[:-1]

    def forward(self, batch):
        pooled = []
        for i, block in enumerate(self.blocks):
            batch = block(batch)
            if i in (4, 6, 8):
                pooled.append(F.adaptive_avg_pool2d(batch, (2, 2)).flatten(1))
                pooled.append(F.adaptive_max_pool2d(batch, (1, 1)).flatten(1))
        return torch.cat(pooled, dim=1)


def head(n):
    return nn.Sequential(
        nn.Dropout(0.12),
        nn.Linear(n, 128),
        nn.LayerNorm(128),
        nn.SiLU(),
        nn.Dropout(0.23),
        nn.Linear(128, 2),
    )


CROP_W = 28
CROP_H = 32


class BadgeNet(nn.Sequential):
    def __init__(self):
        super().__init__(
            nn.Conv2d(1, 12, 3),
            nn.BatchNorm2d(12),
            nn.SiLU(),
            nn.AvgPool2d(2),
            nn.Conv2d(12, 24, 3),
            nn.BatchNorm2d(24),
            nn.SiLU(),
            nn.AvgPool2d(2),
            nn.Conv2d(24, 20, (6, 5)),
            nn.SiLU(),
            nn.Conv2d(20, 1, 1),
        )


def upper_crop(pic, foreground):
    l, t, r, b = foreground(pic)
    pic = pic.crop((l, t, r, t + max(1, round((b - t) * 0.29)))).convert("L")
    ratio = min(220 / pic.width, 187 / pic.height)
    return np.array(
        pic.resize(
            (max(1, round(pic.width * ratio)), max(1, round(pic.height * ratio))),
            Image.Resampling.LANCZOS,
        )
    )


def grayscale(values):
    values = values.astype(np.float32) / 255.0
    return torch.from_numpy(values[np.newaxis, np.newaxis].copy())


@torch.inference_mode()
def predict_badge(model, roi):
    out = []
    for h in (11, 14, 18, 22, 27, 32, 39):
        sy = (CROP_H - 5) / h
        for aspect in (0.72, 0.94):
            sx = (CROP_W - 5) / (h * aspect)
            img = cv2.resize(roi, None, fx=sx, fy=sy, interpolation=cv2.INTER_LINEAR)
            if img.shape[0] < CROP_H or img.shape[1] < CROP_W:
                continue
            vals = model(grayscale(img))[0, 0]
            vals = vals.flatten()
            out.append(vals.max().item())
    return float(torch.sigmoid(torch.tensor(max(out)))) if out else 0.0


def area(b):
    return max(0, b[2] - b[0]) * max(0, b[3] - b[1])


def intersection(left, right):
    overlap = (
        max(left[0], right[0]),
        max(left[1], right[1]),
        min(left[2], right[2]),
        min(left[3], right[3]),
    )
    return area(overlap)


def boxes_without_nested_parts(found):
    bodies = []
    for score, box in sorted(found, key=lambda item: area(item[1]), reverse=True):
        size = area(box)
        # A detected door or drawer within the enclosing whole body is the same fridge.
        # Distinct bodies with a boundary between them are kept as separate detections.
        if not size:
            continue
        if any(
            intersection(box, other) / size >= 0.78
            and (
                size <= 0.85 * area(other)
                or intersection(box, other) / area(other) >= 0.76
            )
            for _, other in bodies
        ):
            continue
        bodies.append((score, box))
    return bodies


def load_quality(path, variant):
    weights = torch.load(path, map_location="cpu", weights_only=True)
    net = Backbone()
    net.blocks.load_state_dict(weights["backbone"])
    net.eval()
    decoders = []
    for name, weight in weights["ensembles"][variant].items():
        config = weights["heads"][name]
        index = config["index"]
        decoder = head(len(index) * weights["mean"].shape[1]).eval()
        decoder.load_state_dict(config["state"])
        decoders.append((index, decoder, weight))
    return weights["mean"], weights["std"], net, decoders


@torch.inference_mode()
def quality_score(pack, image):
    mean, std, net, decoders = pack
    frames = torch.stack([encoded_image(view) for view in regions(image)])
    features = (net(frames) - mean) / std
    return sum(
        float(decoder(features[index].reshape(1, -1)).softmax(-1)[0, 0]) * weight
        for index, decoder, weight in decoders
    )


def body_ownership(bodies, fg, size, min_conf):
    sorted_bodies = boxes_without_nested_parts(
        [(s, box) for s, box in bodies if s >= min_conf]
    )
    if len(sorted_bodies) < 2:
        return len(sorted_bodies)
    x0, y0, x1, y1 = fg
    w, h = size
    px, py = (x1 - x0) / w, (y1 - y0) / h
    other = sorted_bodies[0][1]
    ax, ay, ar, ab = other
    if (ar - ax) >= 0.73 * px and (ab - ay) >= 0.85 * py:
        # Only drop another fragment whose centre lies in a nearly full coverage box.
        underlying = [
            r
            for r in sorted_bodies[1:]
            if not (
                ax <= (r[1][0] + r[1][2]) / 2 <= ar
                and ay <= (r[1][1] + r[1][3]) / 2 <= ab
                and area(r[1]) <= 0.85 * area(other)
            )
        ]
        return 1 + len(underlying)
    return len(sorted_bodies)


@lru_cache(maxsize=1)
def load_fridge(folder):
    root = Path(folder).resolve(strict=True)
    manifest = json.loads((root / "policy.json").read_text(encoding="utf-8"))
    paths = {
        "quality": root / "fridge_quality.pt",
        "detector": root / "fridge_detector.pt",
        "badge": root / "warranty_badge.pt",
    }
    for name, path in paths.items():
        if sha256(path.read_bytes()).hexdigest() != manifest[f"{name}_sha256"]:
            raise ValueError(f"invalid refrigerator {name} checksum")
    point = manifest["point"]
    if point["detector"] != "new_geometric" or point["package"] != 256:
        raise ValueError("invalid refrigerator detector policy")
    quality = load_quality(paths["quality"], point["variant"])
    badge = BadgeNet().eval()
    badge.load_state_dict(
        torch.load(paths["badge"], map_location="cpu", weights_only=True)
    )
    detector = YOLO(str(paths["detector"]), task="detect")
    return quality, detector, badge, point


@torch.inference_mode()
def verify_fridge(image, folder):
    quality, detector, badge, policy = load_fridge(folder)
    image = image.convert("RGB")
    image.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
    score = quality_score(quality, image)
    if score < policy["confidence"]:
        return {"accepted": False, "score": score}
    result = detector.predict(
        [image], imgsz=320, device="cpu", conf=0.15, verbose=False
    )[0]
    boxes = list(zip(result.boxes.conf.tolist(), result.boxes.xyxyn.tolist()))
    bounds = foreground(image)
    count = body_ownership(boxes, bounds, image.size, policy["box_min"])
    accepted = (
        count == 1
        and predict_badge(badge, upper_crop(image, foreground)) < policy["badge"]
    )
    return {"accepted": accepted, "score": score}
