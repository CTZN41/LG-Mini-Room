"""YOLO screen verification for single-unit catalog photos on a white backdrop."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

from PIL import ImageChops


# Ultralytics v8.4.0 release asset yolo11m.pt. Never download a model in a request.
WEIGHTS_SHA256 = "d5ffc1a674953a08e11a8d21e022781b1b23a19b730afc309290bd9fb5305b95"


@lru_cache(maxsize=1)
def load_display_model(filename):
    weights = Path(filename)
    if not weights.is_absolute() or sha256(weights.read_bytes()).hexdigest() != WEIGHTS_SHA256:
        raise ValueError("invalid_display_weights")
    from ultralytics import YOLO
    model = YOLO(str(weights), task="detect")
    if model.names.get(62) != "tv":
        raise ValueError("invalid_display_classes")
    return model


def lone_display(image, detections):
    if len(detections) != 1:
        return False
    label, confidence, box = detections[0]
    if label != "tv" or confidence < 0.50:
        return False
    width, height = image.size
    x0, y0, x1, y1 = box
    if (x1-x0)*(y1-y0) < 0.15*width*height or x1-x0 < 0.85*(y1-y0):
        return False
    # Check actual pixels as well as the predicted box. Crops can still have a
    # plausible detector box; a stand or accessory can sit outside that box.
    red, green, blue = image.convert("RGB").split()
    mask = ImageChops.darker(ImageChops.darker(red, green), blue).point(lambda p: 255 if p < 225 else 0)
    bounds = mask.getbbox()
    if not bounds:
        return False
    left, top, right, bottom = bounds
    if min(left / width, top / height, (width-right) / width, (height-bottom) / height) < 0.012:
        return False
    return all(abs(a-b) <= tolerance for a, b, tolerance in
               zip(box, bounds, (width*.05, height*.05, width*.05, height*.05)))


def verify_display(image, filename):
    model = load_display_model(filename)
    prediction = model.predict(image, imgsz=640, conf=0.20, device="cpu", verbose=False)[0]
    detections = [(model.names[int(label)], float(score), box) for label, score, box in
                  zip(prediction.boxes.cls.tolist(), prediction.boxes.conf.tolist(), prediction.boxes.xyxy.tolist())]
    accepted = lone_display(image, detections)
    return {"accepted": accepted, "reason": "single_display" if accepted else "unsuitable_display",
            "score": detections[0][1] if accepted else 0.0}
