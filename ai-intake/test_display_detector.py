import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from PIL import Image, ImageDraw

import worker
from display_detector import load_display_model, lone_display


class DisplayTests(unittest.TestCase):
    def test_product_must_be_alone_and_fully_visible(self):
        image = Image.new("RGB", (400, 300), "white")
        box = (30, 30, 370, 270)
        draw = ImageDraw.Draw(image)
        draw.rectangle(box, fill="gray")
        tv = ("tv", .8, box)
        self.assertTrue(lone_display(image, [tv]))
        for boxes in ([], [tv, tv], [("oven", .9, box)], [("tv", .3, box)]):
            self.assertFalse(lone_display(image, boxes))
        draw.rectangle((4, 100, 7, 120), fill="black")
        self.assertFalse(lone_display(image, [tv]))
        self.assertFalse(lone_display(image.crop((31, 0, 400, 300)), [tv]))

    def test_only_matching_source_and_category_use_specialist(self):
        official = dict(sourceType="official", downloadedImage="https://www.lge.co.kr/image.jpg",
                        match="lg_b2b_model_and_caption")
        ok = dict(accepted=True, score=.8)
        with patch.dict(os.environ, MINIROOM_DISPLAY_WEIGHTS="weights"), patch.object(
            worker, "require_yolo", return_value=Mock(return_value=ok)
        ) as primary, patch.object(worker, "verify_display", return_value=ok) as display:
            for category in ("모니터", "TV"):
                self.assertEqual(worker.yolo_check(None, category, official)["detector"], "yolo11m-display")
            for category, fields in (("모니터", {"match":"manufacturer_id"}), ("무선청소기", {}),
                                     ("TV", {"sourceType":"external"}), ("TV", {"downloadedImage":"https://example.com/tv.jpg"})):
                worker.yolo_check(None, category, dict(official, **fields))
            self.assertEqual(primary.return_value.call_count, 4)
            display.side_effect = OSError()
            with self.assertRaisesRegex(ValueError, "detector_unavailable"):
                worker.yolo_check(None, "TV", official)
            self.assertEqual(primary.return_value.call_count, 4)

    def test_missing_or_damaged_display_weights_are_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            weights = Path(folder) / "yolo11m.pt"
            with self.assertRaises(FileNotFoundError):
                load_display_model(str(weights))
            weights.write_bytes(b"damaged")
            with self.assertRaisesRegex(ValueError, "invalid_display_weights"):
                load_display_model(str(weights))
