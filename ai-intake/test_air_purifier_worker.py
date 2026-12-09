import io
import json
import os
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from PIL import Image
import torch

from air_purifier_detector import verify_air_purifier
import worker


class AirPurifierWorkerTests(unittest.TestCase):
    def test_applies_air_purifier_model_to_the_verified_candidate(self):
        model = SimpleNamespace(load_air_purifier=Mock(), verify_air_purifier=Mock(side_effect=[
            {"accepted": False, "score": .24}, {"accepted": True, "score": .87},
        ]))
        with patch.dict(os.environ, {"MINIROOM_AIR_PURIFIER_MODEL_DIR": "ac-model"}, clear=True), patch.dict(
            "sys.modules", {"air_purifier_detector": model}
        ), patch("worker.import_module") as generic:
            photo = object()
            with self.assertRaisesRegex(ValueError, "^detector_rejected$"):
                worker.yolo_check(photo, "공기청정기")
            self.assertEqual(worker.yolo_check(photo, "공기청정기"), {
                "status": "verified", "score": .87, "detector": "yolo11n-air-purifier",
            })
            model.verify_air_purifier.assert_called_with(photo, "ac-model")
            generic.assert_not_called()

    def test_unavailable_air_purifier_bundle_stops_before_automatic_generation(self):
        request = {"code": "QA-AIR-PURIFIER", "name": "공기청정기", "category": "공기청정기"}
        for folder, error in (("", None), ("missing", FileNotFoundError()), ("invalid", ValueError())):
            with self.subTest(folder=folder):
                model = SimpleNamespace(load_air_purifier=Mock(side_effect=error), verify_air_purifier=Mock())
                with patch.dict(os.environ, {"MINIROOM_AIR_PURIFIER_MODEL_DIR": folder}, clear=True), patch.dict(
                    "sys.modules", {"air_purifier_detector": model}
                ), patch("openai.OpenAI") as client, patch("worker.candidates") as search, patch(
                    "sys.stdin", io.StringIO(json.dumps(request))
                ):
                    with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                        worker.main()
                    client.assert_not_called()
                    search.assert_not_called()
                    model.verify_air_purifier.assert_not_called()

    def test_requires_both_the_quality_score_and_the_parts_score(self):
        photo = Image.new("RGB", (40, 50), "white")
        backbone = Mock(return_value=torch.zeros(3, 2560))
        loader = (backbone, object(), object(), (.82, .835))
        for quality, guard, accepted in ((.93, .90, True), (.80, .90, False), (.93, .80, False)):
            with self.subTest(quality=quality, guard=guard), patch(
                "air_purifier_detector.load_air_purifier", return_value=loader
            ), patch("air_purifier_detector.score", side_effect=[quality, guard]):
                decision = verify_air_purifier(photo, "purifier-model")
                self.assertEqual(decision, {"accepted": accepted, "score": min(quality, guard)})
