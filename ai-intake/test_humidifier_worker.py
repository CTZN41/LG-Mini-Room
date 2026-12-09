import io
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import worker


class HumidifierWorkerTests(unittest.TestCase):
    def test_verifies_humidifier_photos_with_the_category_model(self):
        detector = SimpleNamespace(load_humidifier=Mock(), verify_humidifier=Mock(side_effect=[
            {"accepted": False, "score": .16}, {"accepted": True, "score": .93},
        ]))
        with patch.dict(os.environ, {"MINIROOM_HUMIDIFIER_MODEL_DIR": "humidifier-model"}, clear=True), patch.dict(
            "sys.modules", {"humidifier_detector": detector}
        ), patch("worker.import_module") as generic:
            photo = object()
            with self.assertRaisesRegex(ValueError, "^detector_rejected$"):
                worker.yolo_check(photo, "가습기")
            self.assertEqual(worker.yolo_check(photo, "가습기"), {
                "status": "verified", "score": .93, "detector": "yolo11n-humidifier",
            })
            detector.verify_humidifier.assert_called_with(photo, "humidifier-model")
            generic.assert_not_called()

    def test_unavailable_humidifier_detector_blocks_generation(self):
        request = {"code": "QA-HUMIDIFIER", "name": "가습기", "category": "가습기"}
        for folder, error in (("", None), ("missing", FileNotFoundError()), ("invalid", ValueError())):
            with self.subTest(folder=folder):
                detector = SimpleNamespace(load_humidifier=Mock(side_effect=error), verify_humidifier=Mock())
                with patch.dict(os.environ, {"MINIROOM_HUMIDIFIER_MODEL_DIR": folder}, clear=True), patch.dict(
                    "sys.modules", {"humidifier_detector": detector}
                ), patch("openai.OpenAI") as client, patch("worker.candidates") as search, patch(
                    "sys.stdin", io.StringIO(json.dumps(request))
                ):
                    with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                        worker.main()
                    detector.verify_humidifier.assert_not_called()
                    client.assert_not_called()
                    search.assert_not_called()
