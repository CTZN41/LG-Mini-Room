import json
import unittest
from unittest.mock import Mock

import worker


class PhotoRecheckTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.create = self.client.chat.completions.create
        self.photo = dict(name="LG 업소용 청소기", model="VP8000S", sourceType="official",
                          page="https://www.lge.co.kr/product/vacuum-cleaners/vp8000s",
                          downloadedImage="https://static.lge.co.kr/kr/images/vp8000s.jpg")
        self.good = dict(category="청소기", bodyCount=1, complete=True, cleanView=True, noSet=True, certain=True)

    def check(self, **changes):
        self.create.return_value.choices = [Mock()]
        self.create.return_value.choices[0].message.content = json.dumps(dict(self.good, **changes))
        return worker.second_opinion(self.client, b"image", self.photo, "청소기", "VP8000S", "multiple_bodies")

    def test_single_complete_product(self):
        result = self.check()
        self.assertEqual(result["detector"], "openai-recheck")
        self.assertEqual(result["status"], "verified")

    def test_mismatched_sources_are_not_sent(self):
        for field, value in (("model", "VP800S"), ("sourceType", "manual"),
                             ("downloadedImage", "https://example.org/x.jpg")):
            with self.subTest(field=field):
                old = self.photo[field]
                self.photo[field] = value
                self.assertIsNone(self.check())
                self.create.assert_not_called()
                self.photo[field] = old

    def test_unsafe_or_uncertain_verdicts(self):
        for key, value in (("bodyCount", 2), ("bodyCount", True), ("noSet", False), ("certain", None),
                           ("category", "TV"), ("cleanView", "true"), ("complete", False)):
            with self.subTest(key=key):
                self.assertIsNone(self.check(**{key: value}))
        self.create.side_effect = TimeoutError()
        self.assertIsNone(self.check())
