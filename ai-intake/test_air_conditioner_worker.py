import io
import json
import os
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import worker


class AirConditionerWorkerTests(unittest.TestCase):
    def test_applies_air_conditioner_model_to_the_verified_candidate(self):
        model = SimpleNamespace(load_air_conditioner=Mock(), verify_air_conditioner=Mock(side_effect=[
            {"accepted": False, "score": .24}, {"accepted": True, "score": .87},
        ]))
        with patch.dict(os.environ, {"MINIROOM_AIR_CONDITIONER_MODEL_DIR": "ac-model"}, clear=True), patch.dict(
            "sys.modules", {"air_conditioner_detector": model}
        ), patch("worker.import_module") as generic:
            photo = object()
            with self.assertRaisesRegex(ValueError, "^detector_rejected$"):
                worker.yolo_check(photo, "에어컨")
            self.assertEqual(worker.yolo_check(photo, "에어컨"), {
                "status": "verified", "score": .87, "detector": "yolo11n-air-conditioner",
            })
            model.verify_air_conditioner.assert_called_with(photo, "ac-model")
            generic.assert_not_called()

    def test_unavailable_air_conditioner_bundle_stops_before_automatic_generation(self):
        request = {"code": "QA-AIRCON", "name": "에어컨", "category": "에어컨"}
        for folder, error in (("", None), ("missing", FileNotFoundError()), ("invalid", ValueError())):
            with self.subTest(folder=folder):
                model = SimpleNamespace(load_air_conditioner=Mock(side_effect=error), verify_air_conditioner=Mock())
                with patch.dict(os.environ, {"MINIROOM_AIR_CONDITIONER_MODEL_DIR": folder}, clear=True), patch.dict(
                    "sys.modules", {"air_conditioner_detector": model}
                ), patch("openai.OpenAI") as client, patch("worker.candidates") as search, patch(
                    "sys.stdin", io.StringIO(json.dumps(request))
                ):
                    with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                        worker.main()
                    client.assert_not_called()
                    search.assert_not_called()
                    model.verify_air_conditioner.assert_not_called()
