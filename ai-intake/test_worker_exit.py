import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class WorkerExitTests(unittest.TestCase):
    def test_abrupt_exit_routes_to_the_stage_that_was_running(self):
        with tempfile.TemporaryDirectory() as folder:
            tmp = Path(folder)
            (tmp / "qa_detector.py").write_text(
                """import os, sys
def stop_at(stage):
    if os.environ['QA_EXIT_AT'] == stage:
        print('native_library_stopped', file=sys.stderr, flush=True)
        os._exit(23)
def load():
    stop_at('load')
def verify(image, category):
    stop_at('inference')
    return {'accepted': True}
""", encoding="utf-8")
            (tmp / "openai.py").write_text(
                """import __main__ as worker
from pathlib import Path
from qa_detector import stop_at
def offline_photo(request, client, review=None):
    return [], worker.yolo_check(None, request['category']), {'name':'QA','page':'https://www.lge.co.kr/'}, b'photo'
worker.find_photo = offline_photo
class OpenAI:
    def __init__(self, **kwargs):
        self.images = self
    def edit(self, **kwargs):
        Path(worker.os.environ['QA_IMAGE_CALL']).touch()
        stop_at('generation')
""", encoding="utf-8")
            image_call = tmp / "image-call"
            # The initial search can finish without starting an image generation.
            lookup = subprocess.run(
                [sys.executable, str(Path(__file__).with_name("worker.py"))],
                input=json.dumps({"view":"check-duplicate", "category":"monitor", "code":"QATEST239"}),
                capture_output=True, text=True, timeout=30,
                env={**os.environ, "PYTHONPATH":folder, "MINIROOM_OPENAI_IMAGE_KEY":"offline-test",
                     "MINIROOM_YOLO_ADAPTER":"qa_detector", "MINIROOM_LOCAL_TRACE":"",
                     "QA_EXIT_AT":"generation", "QA_IMAGE_CALL":str(image_call)})
            self.assertEqual(lookup.returncode, 0, lookup.stderr)
            self.assertEqual(json.loads(lookup.stdout)["photo"], "cGhvdG8=")
            self.assertFalse(image_call.exists())
            for stage, reason in (("load", "photo_worker_failed"), ("inference", "photo_worker_failed"),
                                  ("generation", "worker_failed")):
                with self.subTest(stage=stage):
                    proc = subprocess.run(
                        ["node", "--input-type=module", "-e", """
import {runAI} from './ai-intake/catalog.mjs';
try { await runAI({code:'QATEST239', category:'monitor', name:'QA'}); }
catch (error) { console.log(JSON.stringify(error.message)); }
"""], cwd=Path(__file__).resolve().parents[1], timeout=30, capture_output=True, text=True,
                        env={**os.environ, "PYTHONPATH": folder, "MINIROOM_AI_PYTHON": sys.executable,
                             "MINIROOM_OPENAI_IMAGE_KEY": "offline-test", "MINIROOM_YOLO_ADAPTER": "qa_detector",
                             "MINIROOM_LOCAL_TRACE": "", "QA_EXIT_AT": stage, "QA_IMAGE_CALL": str(image_call)})
                    self.assertEqual(proc.returncode, 0, proc.stderr)
                    self.assertEqual(json.loads(proc.stdout), reason)
                    self.assertEqual(image_call.exists(), stage == "generation")
