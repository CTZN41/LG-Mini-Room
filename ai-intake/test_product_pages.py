import json
import unittest
from unittest.mock import patch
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

    def test_network(self):
        self.assertFalse(product_url("http://example.org"))
        self.assertFalse(product_url("https://user:pw@example.org"))
        for addr in ("127.0.0.1","169.254.169.254","10.0.0.3","::1","::ffff:127.0.0.1"):
            with patch("socket.getaddrinfo",return_value=[(None,None,None,None,(addr,443))]):
                with self.assertRaises(ValueError):
                    public_ips("test.invalid")


if __name__ == "__main__":
    unittest.main()
