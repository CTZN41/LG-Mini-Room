import json
import os
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from product_pages import page_photos
import worker


class TopLoaderWorkerTests(unittest.TestCase):
    code = "T17DX3"
    page = "https://www.lge.co.kr/product/washing-machines/t17dx3"
    photo = "https://static.lge.co.kr/front.jpg"

    def candidate(self, title, page=None):
        data = {"@type": "Product", "brand": "LG", "mpn": self.code, "name": title, "image": self.photo}
        html = '<script type="application/ld+json">' + json.dumps(data) + "</script>"
        return next(page_photos(html, page or self.page, self.code), None)

    def test_only_exact_official_product_title_identifies_top_loading(self):
        for title in ("LG 통돌이 세탁기", "LG Top-Load Washer"):
            self.assertEqual(self.candidate(title)["washerStyle"], "top_load")
        for title in ("LG 드럼 세탁기", "LG Front Load Washer", "LG WashTower", "LG 일반 세탁기"):
            self.assertNotIn("washerStyle", self.candidate(title))
        self.assertIsNone(self.candidate("LG 통돌이 세탁기 세트"))
        self.assertNotIn("washerStyle", self.candidate("LG Top Load Washer", "https://example.test/washers/t17dx3"))

    def test_exact_official_gallery_uses_canonical_product_title(self):
        html = '<h1>LG 4.1 cu. ft. Top Load Washer</h1><img src="https://www.lg.com/t17dx3/gallery/front.jpg">'
        candidate, = page_photos(html, "https://www.lg.com/ca_en/laundry/washers/t17dx3", self.code)
        self.assertEqual(candidate["washerStyle"], "top_load")

    def test_routes_verified_top_loader_and_preserves_other_washer_routes(self):
        image = object()
        candidate = dict(self.candidate("LG 통돌이 세탁기"), downloadedImage=self.photo)
        model = SimpleNamespace(load_top_loader=Mock(), verify_top_loader=Mock(side_effect=[
            {"accepted": True, "score": .93}, {"accepted": False, "score": .07},
        ]))
        generic = Mock(return_value={"accepted": True, "score": .87})
        with patch.dict(os.environ, {"MINIROOM_TOP_LOADER_MODEL_DIR": "top-model"}, clear=True), patch.dict(
            "sys.modules", {"top_loader_detector": model}
        ), patch("worker.require_yolo", return_value=generic):
            self.assertEqual(worker.yolo_check(image, "세탁기", candidate)["detector"], "yolo11n-top-loader")
            with self.assertRaisesRegex(ValueError, "^detector_rejected$"):
                worker.yolo_check(image, "세탁기", candidate)
            self.assertNotIn("detector", worker.yolo_check(image, "세탁기", dict(candidate, washerStyle="front_load")))
            self.assertNotIn("detector", worker.yolo_check(image, "세탁기", dict(candidate, sourceType="external")))
            self.assertNotIn("detector", worker.yolo_check(image, "세탁기", dict(candidate, downloadedImage="https://others.test/front.jpg")))
            self.assertEqual(generic.call_count, 3)

    def test_missing_or_invalid_top_loader_weights_keep_verified_candidate_in_review(self):
        candidate = dict(self.candidate("LG 통돌이 세탁기"), downloadedImage=self.photo)
        for folder, error in (("", None), ("missing", FileNotFoundError()), ("invalid", ValueError())):
            with self.subTest(folder=folder):
                model = SimpleNamespace(load_top_loader=Mock(side_effect=error), verify_top_loader=Mock())
                with patch.dict(os.environ, {"MINIROOM_TOP_LOADER_MODEL_DIR": folder}, clear=True), patch.dict(
                    "sys.modules", {"top_loader_detector": model}
                ), patch("worker.require_yolo") as generic:
                    with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                        worker.yolo_check(object(), "세탁기", candidate)
                    generic.assert_not_called()
                    model.verify_top_loader.assert_not_called()
