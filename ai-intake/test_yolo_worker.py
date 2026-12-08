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


if __name__ == "__main__":
    unittest.main()
