import base64
import io
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import worker


class DetectorTests(unittest.TestCase):
    def setUp(self):
        worker.load_yolo.cache_clear()
        self.addCleanup(worker.load_yolo.cache_clear)
        self.request = {"code": "QA32GN650", "name": "모니터", "category": "모니터"}
        self.adapter = SimpleNamespace(load=Mock(), verify=Mock())

    def run_request(self, request):
        with patch("sys.stdin", io.StringIO(json.dumps(request))):
            return worker.main()

    def test_missing_detector_or_failed_load_stops_before_network(self):
        scenarios = [
            ({}, None),
            ({"MINIROOM_YOLO_ADAPTER": "qa_adapter"}, FileNotFoundError("weights")),
            ({"MINIROOM_YOLO_ADAPTER": "qa_adapter"}, RuntimeError("could not read weights")),
        ]
        for settings, error in scenarios:
            with self.subTest(error=error), patch.dict(os.environ, settings, clear=True), patch(
                "worker.import_module", return_value=self.adapter
            ), patch("openai.OpenAI") as image_client, patch("worker.candidates") as search:
                self.adapter.load.side_effect = error
                with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                    self.run_request(self.request)
                image_client.assert_not_called()
                search.assert_not_called()

    def test_only_accepted_inference_calls_image_generation(self):
        options = [{"name": "모니터", "page": "https://example.test/product"}]
        client = Mock()
        client.images.edit.return_value = SimpleNamespace(data=[SimpleNamespace(b64_json="sprite")])
        with patch.dict(os.environ, {"MINIROOM_YOLO_ADAPTER": "qa_adapter", "MINIROOM_OPENAI_IMAGE_KEY": "test"}), patch(
            "worker.import_module", return_value=self.adapter
        ), patch("openai.OpenAI", return_value=client), patch("worker.candidates", return_value=options), patch(
            "worker.select_photo", side_effect=lambda items, category, _: (worker.yolo_check(None, category), items[0], b"photo")
        ):
            self.adapter.verify.side_effect = [OSError("inference failed"), {"accepted": False}, {"accepted": False}]
            with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                self.run_request(self.request)
            with self.assertRaisesRegex(ValueError, "^detector_rejected$"):
                self.run_request(self.request)
            client.images.edit.assert_not_called()
            self.adapter.verify.side_effect = None
            self.adapter.verify.return_value = {"accepted": True, "score": 0.91}
            result = self.run_request(self.request)
            self.assertEqual(result["verification"], {"status": "verified", "score": 0.91})
            self.adapter.load.assert_called_once()
            client.images.edit.assert_called_once()

    def test_manual_redraw_from_reviewer_photo_remains_available(self):
        request = dict(self.request, referencePhoto=base64.b64encode(b"reviewer-photo").decode())
        with patch.dict(os.environ, {"MINIROOM_OPENAI_IMAGE_KEY": "test"}, clear=True), patch(
            "openai.OpenAI"
        ) as image_client, patch("worker.require_yolo") as detector:
            image_client.return_value.images.edit.return_value = SimpleNamespace(data=[SimpleNamespace(b64_json="sprite")])
            self.assertEqual(self.run_request(request), {"art": "sprite"})
            detector.assert_not_called()
            image_client.return_value.images.edit.assert_called_once()

    def test_redraw_uses_the_photo_and_only_the_requested_projection(self):
        with patch.dict(os.environ, {"MINIROOM_OPENAI_IMAGE_KEY": "test"}, clear=True), patch(
            "openai.OpenAI"
        ) as client:
            edit = client.return_value.images.edit
            edit.return_value = SimpleNamespace(data=[SimpleNamespace(b64_json="sprite")])
            for projection, expected in (("photo", "exact camera angle"), ("front", "straight-on frontal"),
                                         ("room", "fixed orthographic 2:1")):
                request = dict(self.request, projection=projection,
                               referencePhoto=base64.b64encode(b"chosen-photo").decode())
                self.run_request(request)
                args = edit.call_args.kwargs
                self.assertEqual(args["image"][1], b"chosen-photo")
                self.assertIn(expected, args["prompt"])
                self.assertEqual("three-quarter" in args["prompt"], projection == "room")

    def test_physical_parts_follow_photo_for_all_projection_paths(self):
        categories = ("TV", "모니터", "냉장고", "세탁기", "건조기", "스타일러", "에어컨", "공기청정기",
                      "가습기", "제습기", "청소기", "무선청소기", "로봇청소기", "센서", "조명 스위치", "조명", "AI 홈 허브", "기타")
        for category in categories:
            for projection in (None, "photo", "front", "room"):
                with self.subTest(category=category, projection=projection):
                    request = {"category": category}
                    if projection:
                        request.update(projection=projection, feedback="Keep a standard desktop stand")
                    prompt = worker.sprite_prompt(request)
                    self.assertIn("sole source of physical parts", prompt)
                    self.assertIn("If uncertain, omit the part", prompt)
                    if projection:
                        self.assertGreater(prompt.index("sole source"), prompt.index("Reviewer correction"))
                    if category in ("TV", "모니터"):
                        self.assertIn("below its bottom bezel transparent", prompt)
                        self.assertIn("Include a stand only if clearly visible", prompt)
                        self.assertNotIn("Keep the same stand", prompt)

    def test_fridge_model_is_used_only_for_refrigerator_candidates(self):
        fridge = SimpleNamespace(load_fridge=Mock(), verify_fridge=Mock(return_value={"accepted": True, "score": .9}))
        self.adapter.verify.return_value = {"accepted": True}
        with patch.dict(os.environ, {"MINIROOM_YOLO_ADAPTER": "qa_adapter", "MINIROOM_FRIDGE_MODEL_DIR": "test-model"}, clear=True), patch.dict(
            "sys.modules", {"fridge_detector": fridge}
        ), patch("worker.import_module", return_value=self.adapter):
            photo = object()
            self.assertEqual(worker.yolo_check(photo, "냉장고")["detector"], "yolo11n-refrigerator")
            fridge.verify_fridge.assert_called_once_with(photo, "test-model")
            worker.yolo_check(photo, "모니터")
            self.adapter.verify.assert_called_once_with(photo, "모니터")

    def test_missing_fridge_weights_block_automatic_generation(self):
        fridge = SimpleNamespace(load_fridge=Mock(side_effect=FileNotFoundError("fridge weights")), verify_fridge=Mock())
        request = {"code": "QA-FRIDGE", "name": "냉장고", "category": "냉장고"}
        with patch.dict(os.environ, {"MINIROOM_FRIDGE_MODEL_DIR": "missing"}, clear=True), patch.dict(
            "sys.modules", {"fridge_detector": fridge}
        ), patch("openai.OpenAI") as client:
            with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                self.run_request(request)
            client.assert_not_called()
            fridge.verify_fridge.assert_not_called()

    def test_dryer_uses_its_own_model_and_rejects_ineligible_photos(self):
        dryer = SimpleNamespace(load_dryer=Mock(), verify_dryer=Mock(side_effect=[
            {"accepted": False, "score": 0.13}, {"accepted": True, "score": 0.91},
        ]))
        with patch.dict(os.environ, {"MINIROOM_DRYER_MODEL_DIR": "dryer-model"}, clear=True), patch.dict(
            "sys.modules", {"dryer_detector": dryer}
        ), patch("worker.import_module") as generic:
            photo = object()
            with self.assertRaisesRegex(ValueError, "^detector_rejected$"):
                worker.yolo_check(photo, "건조기")
            self.assertEqual(worker.yolo_check(photo, "건조기"), {
                "status": "verified", "score": 0.91, "detector": "yolo11n-dryer",
            })
            dryer.verify_dryer.assert_called_with(photo, "dryer-model")
            generic.assert_not_called()

    def test_missing_or_invalid_dryer_weights_keep_photo_in_review(self):
        request = {"code": "QA-DRYER", "name": "건조기", "category": "건조기"}
        for folder, error in (("", None), ("missing", FileNotFoundError()), ("invalid", ValueError())):
            with self.subTest(folder=folder):
                dryer = SimpleNamespace(load_dryer=Mock(side_effect=error), verify_dryer=Mock())
                with patch.dict(os.environ, {"MINIROOM_DRYER_MODEL_DIR": folder}, clear=True), patch.dict(
                    "sys.modules", {"dryer_detector": dryer}
                ), patch("openai.OpenAI") as client, patch("worker.candidates") as search:
                    with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                        self.run_request(request)
                    dryer.verify_dryer.assert_not_called()
                    client.assert_not_called()
                    search.assert_not_called()

    def test_dehumidifier_uses_its_own_photo_verification(self):
        detector = SimpleNamespace(load_dehumidifier=Mock(), verify_dehumidifier=Mock(side_effect=[
            {"accepted": False, "score": .18}, {"accepted": True, "score": .94},
        ]))
        with patch.dict(os.environ, {"MINIROOM_DEHUMIDIFIER_MODEL_DIR": "dehumidifier-model"}, clear=True), patch.dict(
            "sys.modules", {"dehumidifier_detector": detector}
        ), patch("worker.import_module") as generic:
            photo = object()
            with self.assertRaisesRegex(ValueError, "^detector_rejected$"):
                worker.yolo_check(photo, "제습기")
            self.assertEqual(worker.yolo_check(photo, "제습기"), {
                "status": "verified", "score": .94, "detector": "yolo11n-dehumidifier",
            })
            detector.verify_dehumidifier.assert_called_with(photo, "dehumidifier-model")
            generic.assert_not_called()

    def test_missing_or_invalid_dehumidifier_weights_stop_before_automation(self):
        request = {"code": "QA-DEHUMIDIFIER", "name": "제습기", "category": "제습기"}
        for folder, error in (("", None), ("missing", FileNotFoundError()), ("invalid", ValueError())):
            with self.subTest(folder=folder):
                detector = SimpleNamespace(load_dehumidifier=Mock(side_effect=error), verify_dehumidifier=Mock())
                with patch.dict(os.environ, {"MINIROOM_DEHUMIDIFIER_MODEL_DIR": folder}, clear=True), patch.dict(
                    "sys.modules", {"dehumidifier_detector": detector}
                ), patch("openai.OpenAI") as client, patch("worker.candidates") as search:
                    with self.assertRaisesRegex(ValueError, "^detector_unavailable$"):
                        self.run_request(request)
                    detector.verify_dehumidifier.assert_not_called()
                    client.assert_not_called()
                    search.assert_not_called()


if __name__ == "__main__":
    unittest.main()
