import json
import unittest
from unittest.mock import patch
from worker import find_photo, prepare_photo
from PIL import Image
from product_pages import page_photos
from public_sources import product_url, public_ips


class SourceTests(unittest.TestCase):
    def photos(self, record, heading="LG RD21GSG", page="https://prod.danawa.com/info/?pcode=123"):
        html = '<h1>' + heading + '</h1><script type="application/ld+json">' + json.dumps(record) + '</script>'
        return list(page_photos(html, page, "RD21GSG"))

    def product(self, **fields):
        return {"@type":"Product","name":"LG전자 트롬 RD21GSG","sku":"18685517",
                "image":["https://img.danuri.io/catalog-image/a.jpg"],**fields}

    def test_lg(self):
        self.assertEqual(self.photos(self.product(mpn="RD21GSG"),page="https://www.lge.co.kr/product/test")[0]["sourceType"],"official")

    def test_retailer_number(self):
        self.assertEqual(self.photos(self.product())[0]["match"],"product_and_page_title")

    def test_other_model_and_bundle(self):
        for record in (self.product(name="LG RD21GSGR"),self.product(mpn="RD21GSGR"),
                       self.product(name="LG RD21GSG 세트"),self.product(name="LG RD21GSG 리모컨"),
                       self.product(name="LG RD21GSG / RD21GSGR")):
            self.assertFalse(self.photos(record))

    def test_unrelated_photo(self):
        self.assertFalse(self.photos(self.product(),heading="LG RD21GSGR"))
        self.assertFalse(self.photos(self.product(image=["https://encrypted-tbn0.gstatic.com/image"])))

    def test_lg_first_then_danawa(self):
        req = {"code": "RD21GSG", "category": "건조기", "name": "트롬"}
        selected = ({"status": "deferred"}, {"image": "verified"}, b"photo")
        for replies, expected in [([selected], ["lg"]),
                                  ([ValueError("no_single_product"), selected], ["lg", "danawa"])]:
            with patch("worker.candidates", return_value=[]) as search, patch("worker.select_photo", side_effect=replies):
                self.assertEqual(find_photo(req, None)[1:], selected)
                self.assertEqual([c.args[-1] for c in search.call_args_list], expected)
        with patch("worker.candidates", return_value=[]), patch("worker.select_photo", side_effect=ValueError("insufficient_candidates")):
            with self.assertRaisesRegex(ValueError, "insufficient_candidates"):
                find_photo(req, None)

    def test_regional_gallery_accepts_generic_caption_for_exact_model_only(self):
        page = "https://www.lg.com/au/vacuum-cleaners/handstick-vacuum-cleaners/a9x-auto2/"
        complete = "/content/a9x-auto2/gallery/2010x1334/06_RightSide_Vaccum.jpg"
        opened = "/content/a9x-auto2/gallery/2010x1334/02_Front_Open.jpg"
        html = (
            f'<img src="{complete}/jcr:content/renditions/thumb.jpeg?w=800" alt="right side view">'
            f'<img src="{complete}" alt="other caption">'
            f'<img src="{opened}" alt="open front">'
            '<img src="/content/a9x-auto3/gallery/06_RightSide_Vaccum.jpg" alt="right side view">'
            '<img src="/content/a9x-auto2/features/banner.jpg" alt="features">'
        )
        photos = list(page_photos(html, page, "A9X-AUTO2"))
        self.assertEqual(len(photos), 2)
        self.assertTrue(photos[0]["preferredView"])
        self.assertFalse(photos[1]["preferredView"])
        self.assertEqual(photos[0]["match"], "lg_exact_gallery_view")

    def test_retries_later_views_and_retains_yolo_rejection(self):
        request = {"code": "RD21GSG", "category": "건조기", "name": "트롬"}
        photos = [{"image": str(i)} for i in range(4)]
        with patch("worker.candidates", side_effect=[photos, []]), patch(
            "worker.select_photo",
            side_effect=[ValueError("no_single_product"), ValueError("detector_rejected"), ValueError("insufficient_candidates")],
        ) as select:
            with self.assertRaisesRegex(ValueError, "detector_rejected"):
                find_photo(request, None)
            self.assertEqual([call.args[0] for call in select.call_args_list], [photos[:3], photos[3:], []])

    def test_only_reviewed_photo_panel_is_prepared(self):
        from hashlib import sha256

        raw = b"reviewed bytes"
        url = "https://www.lge.co.kr/example/gallery/a.jpg"
        reference = {"model": "32GN650", "path": "/example/gallery/a.jpg", "panel": [[3, 3], [7, 3], [7, 7], [3, 7]]}
        image = Image.new("RGB", (10, 10), "white")
        candidate = {"sourceType": "official", "model": "32GN650", "downloadedImage": url}
        with patch("worker.REVIEWED_DISPLAYS", {sha256(raw).hexdigest(): reference}):
            prepared, proof = prepare_photo(image, raw, candidate, "모니터")
            self.assertEqual(proof["imagePreparation"], "active_display_masked")
            self.assertEqual(prepared.getpixel((5, 5)), (38, 39, 42))
            self.assertEqual(prepared.getpixel((0, 0)), (255, 255, 255))
            self.assertEqual(image.getpixel((5, 5)), (255, 255, 255))
            for source, data in [(dict(candidate, model="27GN800"), raw), (candidate, b"changed"),
                                 (dict(candidate, downloadedImage="https://elsewhere.example/example/gallery/a.jpg"), raw)]:
                self.assertIs(prepare_photo(image, data, source, "모니터")[0], image)

    def test_network(self):
        self.assertFalse(product_url("http://example.org"))
        self.assertFalse(product_url("https://user:pw@example.org"))
        for addr in ("127.0.0.1","169.254.169.254","10.0.0.3","::1","::ffff:127.0.0.1"):
            with patch("socket.getaddrinfo",return_value=[(None,None,None,None,(addr,443))]):
                with self.assertRaises(ValueError):
                    public_ips("test.invalid")


if __name__ == "__main__":
    unittest.main()
