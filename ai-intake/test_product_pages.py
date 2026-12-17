import io
import json
import unittest
from unittest.mock import Mock, patch
from worker import candidates, find_photo, prepare_photo, select_photo
from PIL import Image
from product_pages import official, page_photos, official_set, UnverifiedSet
from public_sources import download, product_url, public_ips


class PackageTests(unittest.TestCase):
    def parse(self, name, family, parts, specs="", sku="TEST01.AKOR"):
        record = {"@type": "Product", "sku": sku, "model": "TEST01"}
        html = (f'<title>{name} | TEST01 | {family} | LG전자</title>'
                f'<script type="application/ld+json">{json.dumps(record)}</script>'
                '<dl><dt>구성품</dt>' + ''.join(f'<dd>{p}</dd>' for p in parts) + '</dl>' + specs)
        return official_set(html.encode(), "https://www.lge.co.kr/product/test/test01-akor", "TEST01")

    def test_indoor_spec_and_outdoor(self):
        parts = ["IN09A (실내기)", "OUT19B (실외기)"]
        specs = '<dl><div><dt>벽걸이 실내기 모델명</dt><dd>IN09A</dd></div></dl>'
        sale = self.parse("벽걸이에어컨", "에어컨", parts, specs)
        self.assertEqual(sale["units"], [{"role": "벽걸이 실내기", "code": "IN09A", "category": "에어컨"}])
        self.assertEqual(sale["outdoor"], ["OUT19B"])
        with self.assertRaises(UnverifiedSet):
            self.parse("벽걸이에어컨", "에어컨", parts, specs.replace("IN09A", "IN09B"))
        with self.assertRaises(UnverifiedSet):
            self.parse("벽걸이에어컨", "에어컨", parts, sku="TEST01X.AKOR")

    def test_dual_uses_spec_not_nested_stand_set(self):
        specs = ('<dl><div><dt>스탠드 실내기 모델명</dt><dd>IN99B</dd></div>'
                 '<div><dt>실외기 모델명</dt><dd>OUT99C</dd></div></dl>')
        parts = ["PACK77 (에어컨 싱글 (2시리즈))", "IN78A (벽걸이에어컨 (2in1))"]
        sale = self.parse("LG 2in1", "에어컨", parts, specs)
        self.assertEqual([p["code"] for p in sale["units"]], ["IN99B", "IN78A"])
        with self.assertRaises(UnverifiedSet):
            self.parse("LG 2in1", "에어컨", parts[:1], specs)

    def test_air_cover_requires_verified_pair(self):
        parts = ["FW16FC1EAN (스탠드 실내기)", "FW22FCAU (실외기)", "SW06FA1WAJ (조합벽걸이)", "PCEC02A.AKOR (에어커버)"]
        specs = ("<dl><div><dt>스탠드 실내기 모델명</dt><dd>FW16FC1EAN</dd></div>"
                 "<div><dt>벽걸이 실내기 모델명</dt><dd>SW06FA1WAJ</dd></div></dl>")
        sale = self.parse("LG 2in1", "에어컨", parts, specs)
        self.assertEqual([p["code"] for p in sale["units"]], ["FW16FC1EAN", "SW06FA1WAJ"])
        self.assertEqual(sale["outdoor"], ["FW22FCAU"])
        with self.assertRaises(UnverifiedSet):
            self.parse("LG 2in1", "에어컨", parts, specs.replace("SW06FA1WAJ", "SW06FA1WAN"))
        with self.assertRaises(UnverifiedSet):
            self.parse("LG 2in1", "에어컨", parts + ["AA19 (미확인)"], specs)

    def test_laundry_and_integrated_products(self):
        parts = ["AA19 (LG 세탁기)", "BB23 (LG 건조기)"]
        sale = self.parse("LG 세탁기 + 건조기", "세탁 건조기", parts)
        self.assertEqual([p["category"] for p in sale["units"]], ["세탁기", "건조기"])
        for name in ("LG 워시타워", "LG 워시콤보"):
            self.assertIsNone(self.parse(name, "세탁기", parts))
        with self.assertRaises(UnverifiedSet):
            self.parse("LG 세트", "세탁기", parts + ["ST19 (거치대)"])


class SourceTests(unittest.TestCase):
    def photos(self, record, heading="LG RD21GSG", page="https://prod.danawa.com/info/?pcode=123"):
        html = '<h1>' + heading + '</h1><script type="application/ld+json">' + json.dumps(record) + '</script>'
        return list(page_photos(html, page, "RD21GSG"))

    def product(self, **fields):
        return {"@type":"Product","name":"LG전자 트롬 RD21GSG","sku":"18685517",
                "image":["https://img.danuri.io/catalog-image/a.jpg"],**fields}

    def test_lg(self):
        self.assertEqual(self.photos(self.product(mpn="RD21GSG"),page="https://www.lge.co.kr/product/test")[0]["sourceType"],"official")

    def test_korean_gallery_internal_id_belongs_to_exact_product_record(self):
        page = "https://www.lge.co.kr/product/monitors/32gn650"
        directory = "/kr/images/monitors/md08745556/gallery/"
        cover = "https://www.lge.co.kr" + directory + "medium01.jpg"
        extra = directory + "medium02.jpg"
        record = {"@type": "Product", "model": "32GN650", "name": "LG 울트라기어 게이밍모니터", "image": cover}
        def photos(model, caption=""):
            html = ('<script type="application/ld+json">' + json.dumps(dict(record, model=model)) +
                    '</script><img src="' + extra + '" alt="' + caption + '">')
            return [item["image"] for item in page_photos(html, page, "32GN650")]
        self.assertEqual(photos("32GN650"), [cover, "https://www.lge.co.kr" + extra])
        self.assertEqual(photos("32GN650R"), [])
        self.assertEqual(photos("32GN650", "32GN650R rear"), [cover])

    def test_retailer_number(self):
        self.assertEqual(self.photos(self.product())[0]["match"],"product_and_page_title")

    def test_b2b_signage_uses_the_exact_models_gallery(self):
        page = "https://www.lge.co.kr/kr/business/product/display/lg-49UH5C"
        directory = "/kr/business/images/display/md00025896/gallery/"
        html = f"""
        <section class="ovv"><section class="slide">
          <div class="btn-model"><strong>모델명 : <span>49UH5C</span></strong></div>
          <ul class="uspTit">
            <li><img src="{directory}medium01.jpg" alt="49UH5C 1번째 이미지"></li>
            <li><img src="{directory}medium02.jpg" alt="49UH5CR 2번째 이미지"></li>
            <li><img src="{directory}medium03.jpg" alt="49UH5C 리모컨"></li>
            <li><img src="https://example.org{directory}medium04.jpg" alt="49UH5C 4번째 이미지"></li>
          </ul>
        </section></section>
        <img src="{directory}medium05.jpg" alt="49UH5C 5번째 이미지">"""
        photos = list(page_photos(html, page, "49UH5C"))
        self.assertEqual([p["image"] for p in photos], ["https://www.lge.co.kr" + directory + "medium01.jpg"])
        self.assertEqual(list(page_photos(html, page, "55UH5C")), [])
        wrong_heading = html.replace("<span>49UH5C", "<span>55UH5C")
        self.assertEqual(list(page_photos(wrong_heading, page, "49UH5C")), [])

    def test_monitor_lookup_tries_b2b_when_search_returns_no_links(self):
        page = "https://www.lge.co.kr/kr/business/product/display/lg-55UH5C"
        match = {"page": page, "image": page + "/image"}
        with patch.dict("os.environ", MINIROOM_OPENAI_IMAGE_KEY="test"), patch(
            "langchain_openai.ChatOpenAI"
        ) as llm, patch("worker.download", side_effect=[ValueError("source_unavailable"), (b"page", page)]) as fetch, patch(
            "worker.page_photos", return_value=[match]
        ):
            llm.return_value.bind_tools.return_value.invoke.return_value.content = []
            self.assertEqual(candidates("55UH5C", "LG", "모니터"), [match])
            self.assertEqual(fetch.call_args.args[0], page)

    def test_other_model_and_bundle(self):
        for record in (self.product(name="LG RD21GSGR"),self.product(mpn="RD21GSGR"),
                       self.product(name="LG RD21GSG 세트"),self.product(name="LG RD21GSG 리모컨"),
                       self.product(name="LG RD21GSG / RD21GSGR")):
            self.assertFalse(self.photos(record))

    def test_unrelated_photo(self):
        self.assertFalse(self.photos(self.product(),heading="LG RD21GSGR"))
        self.assertFalse(self.photos(self.product(image=["https://encrypted-tbn0.gstatic.com/image"])))

    def test_search_passes_lg_domains_and_discards_non_lg_citations(self):
        page = "https://www.lg.com/kr/support/product"
        valid = {"image": "https://www.lg.com/gallery/image.jpg"}
        with patch.dict("os.environ", MINIROOM_OPENAI_IMAGE_KEY="test"), patch(
            "langchain_openai.ChatOpenAI"
        ) as llm, patch("worker.download", return_value=(b"html", page)) as fetch, patch(
            "worker.page_photos", return_value=[valid, {"image": "https://img.danawa.com/foreign.jpg"}]
        ):
            llm.return_value.bind_tools.return_value.invoke.return_value.content = [{"annotations": [
                {"url": "https://prod.danawa.com/info/?pcode=123"}, {"url": page}
            ]}]
            self.assertEqual(candidates("RD21GSG", "트롬", "건조기"), [valid])
            self.assertEqual(fetch.call_count, 1)
            self.assertEqual(fetch.call_args.args[0], page)
            self.assertEqual(llm.return_value.bind_tools.call_args.args[0][0]["filters"]["allowed_domains"],
                             ["lge.co.kr", "lg.com", "lge.com"])

    def test_no_official_candidate_is_reviewed_without_selection(self):
        request = {"code": "RD21GSG", "category": "건조기", "name": "트롬"}
        with patch("worker.candidates", return_value=[]) as search, patch("worker.select_photo") as select:
            with self.assertRaisesRegex(ValueError, "insufficient_candidates"):
                find_photo(request, None)
            search.assert_called_once()
            select.assert_not_called()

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

    def test_gallery_conflicting_models_and_accessories(self):
        page = "https://www.lg.com/au/vacuum-cleaners/a9x-auto2/"
        for directory, filename, alt in [
            ("a9x-auto3", "front.jpg", "A9X-AUTO2"),
            ("a9x-auto2", "front.jpg", "LG A9X-AUTO3 front view"),
            ("a9x-auto2", "A9X-AUTO2_A9X-AUTO3_Front.jpg", "front view"),
            ("a9x-auto2", "A9X-AUTO2R_Front.jpg", "front view"),
            ("a9x-auto2", "front.jpg", "Nozzle accessory only"),
            ("a9x-auto2", "nozzle-front.jpg", "front view"),
        ]:
            with self.subTest(directory=directory, filename=filename, alt=alt):
                path = f"/content/{directory}/gallery/{filename}"
                record = self.product(name="LG A9X-AUTO2", mpn="A9X-AUTO2", image=[path])
                html = (f'<script type="application/ld+json">{json.dumps(record)}</script>'
                        f'<img src="{path}" alt="{alt}">')
                self.assertEqual(list(page_photos(html, page, "A9X-AUTO2")), [])

    def test_structured_product_cannot_restore_a_conflicting_image(self):
        page = "https://www.lg.com/au/vacuum-cleaners/a9x-auto2/"
        record = self.product(name="LG A9X-AUTO2", mpn="A9X-AUTO2", image=[
            "/content/a9x-auto3/gallery/Front.jpg", "/content/a9x-auto2/gallery/nozzle.jpg",
            "/content/a9x-auto2/gallery/A9X-AUTO3_Front.jpg", "/content/a9x-auto2/gallery/front.jpg",
        ])
        html = f'<script type="application/ld+json">{json.dumps(record)}</script>'
        photos = list(page_photos(html, page, "A9X-AUTO2"))
        self.assertEqual([row["image"] for row in photos], ["https://www.lg.com/content/a9x-auto2/gallery/front.jpg"])

    def test_gallery_preserves_good_original_and_falls_back_to_usable_rendition(self):
        page = "https://www.lg.com/au/handstick-vacuum-cleaners/a9x-auto2/"
        asset = page + "gallery/S9BWNDNTDW1_A9X-AUTO2_AP_Vaccum-2010X1334.jpg"
        small, large = [asset + "/jcr:content/renditions/thumb.jpeg?w=" + w for w in ("80", "800")]
        html = f'<img src="{small}" data-src="{large}" alt="Right side view"><img src="{asset}">'
        options = list(page_photos(html, page, "A9X-AUTO2"))
        self.assertEqual(len(options), 1)
        self.assertEqual(options[0]["renditions"], [asset, large, small])
        self.assertTrue(options[0]["preferredView"])
        client = Mock()
        reply = Mock()
        reply.message.content = '{"index":0}'
        client.chat.completions.create.return_value.choices = [reply]
        for original_available in (True, False):
            def download(url, limit, *, allowed=None):
                if url == asset and not original_available:
                    raise OSError("unavailable")
                buf = io.BytesIO()
                Image.new("RGB", (80, 80) if url == small else (800, 600)).save(buf, "JPEG")
                return buf.getvalue(), url
            with patch("worker.download", side_effect=download), patch("worker.yolo_check", return_value={"status":"verified"}):
                _, chosen, photo = select_photo(options, "무선청소기", client)
            self.assertEqual(chosen["downloadedImage"], asset if original_available else large)
            self.assertEqual(Image.open(io.BytesIO(photo)).size, (800, 600))

    def test_retries_later_views_and_retains_yolo_rejection(self):
        request = {"code": "RD21GSG", "category": "건조기", "name": "트롬"}
        photos = [{"image": str(i)} for i in range(4)]
        with patch("worker.candidates", return_value=photos), patch(
            "worker.select_photo",
            side_effect=[ValueError("no_single_product"), ValueError("detector_rejected")],
        ) as select:
            with self.assertRaisesRegex(ValueError, "detector_rejected"):
                find_photo(request, None)
            self.assertEqual([call.args[0] for call in select.call_args_list], [photos[:3], photos[3:]])

    def test_hold_keeps_lunas_first_choice_instead_of_last_rejected_photo(self):
        from worker import hold_result

        base = "https://www.lg.com/au/vacuum-cleaners/a9x-auto2/"
        options = [{"image": base + f"{i}.jpg", "page": base, "name": "LG A9", "model": "A9X-AUTO2"} for i in range(2)]
        client = Mock()
        client.chat.completions.create.side_effect = [
            Mock(choices=[Mock(message=Mock(content='{"index":1}'))]),
            Mock(choices=[Mock(message=Mock(content='{"index":0}'))]),
        ]
        def download(url, limit, *, allowed=None):
            buf = io.BytesIO()
            Image.new("RGB", (300, 300), "red" if url.endswith("1.jpg") else "blue").save(buf, "JPEG")
            return buf.getvalue(), url

        evidence = {"firstPage": {"page": base}}
        with patch("worker.download", side_effect=download), patch("worker.yolo_check", side_effect=ValueError("detector_rejected")):
            with self.assertRaisesRegex(ValueError, "detector_rejected"):
                select_photo(options, "무선청소기", client, review=evidence)
        held = hold_result(evidence, "detector_rejected")["hold"]
        self.assertEqual(held["firstPage"]["page"], base)
        self.assertEqual(held["candidate"]["downloadedImage"], base + "1.jpg")
        self.assertEqual(held["candidate"]["kind"], "selected")
        self.assertEqual(client.chat.completions.create.call_count, 2)

    def test_review_only_support_gallery_requires_same_model_in_caption_and_asset(self):
        from product_pages import review_image

        url = "https://www.lg.com/us/support/product/lg-WT5480CW.ABWEPUS"
        html = """
            <img alt="WT5480CW.ABWEPUS" src="/gallery/wt5480cv-front.jpg">
            <img alt="WT5480CW.ABWEPUS" src="https://media.us.lg.com/x/wt5480cw-front.jpg">
        """
        self.assertEqual(list(page_photos(html, url, "WT5480CW")), [])
        self.assertEqual(review_image(html, url, "WT5480CW")["image"],
                         "https://media.us.lg.com/x/wt5480cw-front.jpg")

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
        with patch("public_sources.public_ips") as lookup, patch("urllib3.HTTPSConnectionPool") as connection:
            lookup.return_value = ["192.0.2.1"]
            response = connection.return_value.__enter__.return_value.urlopen.return_value
            response.status = 302
            response.headers = {"Location": "https://prod.danawa.com/info/"}
            with self.assertRaisesRegex(ValueError, "source_url"):
                download("https://www.lge.co.kr/gallery/photo.jpg", 1000, allowed=official)
            lookup.assert_called_once_with("www.lge.co.kr")
        self.assertFalse(product_url("http://example.org"))
        self.assertFalse(product_url("https://user:pw@example.org"))
        for addr in ("127.0.0.1","169.254.169.254","10.0.0.3","::1","::ffff:127.0.0.1"):
            with patch("socket.getaddrinfo",return_value=[(None,None,None,None,(addr,443))]):
                with self.assertRaises(ValueError):
                    public_ips("test.invalid")


if __name__ == "__main__":
    unittest.main()
