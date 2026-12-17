"""Identify images bound to a single product on a public product detail page."""
import json
import re
from urllib.parse import parse_qs, unquote, urljoin, urlsplit

from bs4 import BeautifulSoup
from public_sources import product_url


LG_DOMAINS = ("lge.co.kr", "lg.com", "lge.com")


def official(page):
    host = urlsplit(page).hostname or ""
    return any(host == root or host.endswith("." + root) for root in LG_DOMAINS)


class UnverifiedSet(Exception):
    """A package page must never supply a single appliance photo."""


def official_set(html, page, code):
    url = urlsplit(page)
    if url.scheme != "https" or url.netloc != "www.lge.co.kr" or not re.fullmatch(
            r"/product/[a-z-]+/[a-z0-9-]+", url.path):
        return None
    soup = BeautifulSoup(html.decode("utf-8", errors="replace"), "html.parser")
    title = [part.strip() for part in soup.title.get_text().split("|")] if soup.title else []
    if len(title) < 3 or title[1] != code or re.search("워시타워|워시콤보", title[0]):
        return None
    air = title[2] == "에어컨"
    if not air and title[2] not in ("세탁기", "건조기", "세탁 건조기", "의류건조기"):
        return None
    fields = {}
    for dt in soup.select("dl dt"):
        key = " ".join(dt.get_text(" ", strip=True).split())
        if key == "구성품" or re.fullmatch(r"(?:(?:벽걸이|스탠드) )?실[내외]기 모델명", key):
            values = [dd.get_text(" ", strip=True) for dd in dt.parent.find_all("dd", recursive=False)]
            if fields.setdefault(key, values) != values:
                raise UnverifiedSet()
    if not fields and not re.search(r"세트|패키지|\s\+\s|[234]\s*in\s*1", title[0], re.I):
        return None
    products = []
    for tag in soup.select('script[type="application/ld+json"]'):
        try:
            obj = json.loads(tag.get_text())
        except ValueError:
            continue
        if isinstance(obj, dict) and obj.get("@type") == "Product":
            products.append(obj)
    if len(products) != 1 or products[0].get("model") != code:
        raise UnverifiedSet()
    sku = str(products[0].get("sku", "")).upper()
    if sku.split(".")[0] != code or url.path.rsplit("/", 1)[1].upper() not in (code, sku.replace(".", "-")):
        raise UnverifiedSet()

    units, outdoor = [], []
    roles = {"스탠드 실내기": "에어컨", "벽걸이 실내기": "에어컨", "실내기": "에어컨",
             "세탁기": "세탁기", "건조기": "건조기"}
    specs = {k.removesuffix(" 모델명"): v[0] for k, v in fields.items() if k != "구성품" and len(v) == 1}
    for item in fields.get("구성품", []):
        # A separately itemized cover is not an indoor unit. Require both
        # exact indoor specifications before ignoring this accessory.
        if (air and {"스탠드 실내기", "벽걸이 실내기"} <= specs.keys()
                and re.fullmatch(r"[A-Z0-9-]+(?:\.[A-Z0-9]+)?\s*\(에어커버\)", item)):
            continue
        part = re.fullmatch(r"([A-Z0-9-]+)\s*\((.+)\)", item)
        if not part:
            raise UnverifiedSet()
        model, desc = part.groups()
        if air and desc == "실외기":
            outdoor.append(model)
            continue
        if air:
            role = next((k for k, v in specs.items() if v == model and "실내기" in k), desc)
            # LG 2in1 lists the stand's *sales* code and separately specifies its indoor code.
            if "에어컨 싱글" in desc and "스탠드 실내기" in specs:
                role, model = "스탠드 실내기", specs["스탠드 실내기"]
            elif "벽걸이" in desc and "2in1" in desc.lower():
                role = "벽걸이 실내기"
            if role not in roles or roles[role] != "에어컨" or specs.get(role, model) != model:
                raise UnverifiedSet()
        else:
            matches = [k for k in ("세탁기", "건조기") if k in desc]
            if len(matches) != 1 or re.search("워시타워|워시콤보|미니워시|거치대", desc):
                raise UnverifiedSet()
            role = matches[0]
        units.append({"code": model, "category": roles[role], "role": role})
    if air and not outdoor and "실외기" in specs:
        outdoor.append(specs["실외기"])
    codes = [unit["code"] for unit in units] + outdoor
    if (not units or len(units) > 2 or len(set(codes + [code])) != len(codes) + 1
            or not all(re.fullmatch(r"(?=.*[A-Z])(?=.*\d)[A-Z0-9][A-Z0-9-]{2,39}", c) for c in codes)
            or not set(specs.values()).issubset(codes)
            or (air and (len(outdoor) != 1 or (re.search(r"2\s*in\s*1", title[0], re.I) and len(units) != 2)))
            or (not air and {unit["role"] for unit in units} != {"세탁기", "건조기"})):
        raise UnverifiedSet()
    return {"code": code, "source": url._replace(query="", fragment="").geturl(),
            "units": units, "outdoor": outdoor}


# Match model-like identifiers, while allowing LG's asset IDs alongside an
# explicit requested SKU in a filename (e.g. S9BWNDNTDW1_A9X-AUTO2).
PART_ONLY = re.compile(
    r"accessor(?:y|ies)|nozzle|replacement[\s_-]*filter|remote[\s_-]*control|"
    r"brush[\s_-]*head|packaging|box[\s_-]*only|bundle|노즐|부속품|액세서리|교체용|리모컨|패키지", re.I
)
MODEL_TOKEN = re.compile(r"(?<![a-z0-9])[a-z0-9]+(?:[-.][a-z0-9]+)*(?![a-z0-9])", re.I)
TOP_LOAD = re.compile(r"통돌이|\btop[\s-]+load(?:ing)?\b", re.I)
OTHER_WASHER = re.compile(
    r"드럼|워시타워|워시콤보|트윈워시|세트|패키지|front[\s-]+load|wash[\s-]*tower|laundry center|"
    r"washer\s*(?:and|&)\s*dryer|bundle", re.I
)


def top_load_title(text):
    return bool(TOP_LOAD.search(text) and not OTHER_WASHER.search(text))


def conflicts_with_model(text, code, *, filename=False):
    text = re.sub(r"(?<![a-z0-9])LG-", "", text, flags=re.I)
    text = re.sub(r"[-_]?\d{2,5}x\d{2,5}", " ", text, flags=re.I)
    tokens = [t.upper() for t in MODEL_TOKEN.findall(text) if len(t) >= 5
              and re.search(r"[a-z]", t, re.I) and re.search(r"\d", t)]
    # The filenames of regional photos may contain both internal and retail
    # codes. Explicit sibling model codes still take precedence over a match.
    family = re.match(r"^[A-Z]*\d+[A-Z]*", code)
    for token in tokens:
        if token == code:
            continue
        if not filename or code not in tokens or (family and token.startswith(family[0])):
            return True
    return False


def asset_key(url):
    parsed = urlsplit(url)
    host = "www.lge.co.kr" if korean_gallery(url) else parsed.hostname
    return host, unquote(parsed.path).split("/jcr:content/", 1)[0]


def rendition_order(url):
    parsed = urlsplit(url)
    width = parse_qs(parsed.query).get("w", [""])[0]
    return ("/jcr:content/" in parsed.path or bool(width), -int(width) if width.isdecimal() and len(width) < 7 else 0)


def asset_metadata(key):
    path = key[1]
    owner = re.search(r"/([^/]+)/gallery/", path, re.I)
    filename = re.sub(r"\.(?:jpe?g|png|webp|avif)$", "", path.rsplit("/", 1)[-1], flags=re.I)
    return owner[1].upper().removeprefix("LG-") if owner else "", filename


def conflicting_asset(owner, filename, code):
    return (conflicts_with_model(owner, code) or conflicts_with_model(filename, code, filename=True)
            or PART_ONLY.search(filename))


def korean_gallery(url):
    parsed = urlsplit(url)
    if parsed.hostname in {"www.lge.co.kr", "static.lge.co.kr"}:
        return re.fullmatch(r"(/kr/images/[a-z0-9_-]+/md[0-9]+/gallery/)(?:medium|small)[0-9]+[.]jpg", parsed.path, re.I)


def regional_views(soup, page, code, exact):
    views, rejected = {}, set()
    for image in soup.select("img[src], img[data-src]"):
        label = image.get("alt", "")
        for attr in ("data-src", "src"):
            if not image.get(attr):
                continue
            url = urljoin(page, image[attr])
            if not product_url(url):
                continue
            key = asset_key(url)
            owner, filename = asset_metadata(key)
            # Korean gallery directories use internal MD numbers rather than model codes.
            # Only the structured product record below establishes their model.
            wrong_asset = not korean_gallery(url) and conflicting_asset(owner, filename, code)
            if wrong_asset or conflicts_with_model(label, code) or PART_ONLY.search(label):
                rejected.add(key)
                continue
            gallery = owner == code and official(url)
            if not gallery and not exact.search(label):
                continue
            if key not in views:
                clean = re.search(r"vac+u+m|front|three.quarter|perspective", filename, re.I)
                views[key] = {"page": page, "name": code, "model": code, "sourceType": "official",
                              "match": "lg_exact_gallery_view" if gallery else "lg_page_and_image_label",
                              "preferredView": bool(gallery and clean and not re.search(r"open|rear|back|feature", filename, re.I)),
                              "renditions": []}
            urls = views[key]["renditions"]
            if url not in urls:
                urls.append(url)
    for key in rejected:
        views.pop(key, None)
    for candidate in views.values():
        candidate["renditions"].sort(key=rendition_order)
        candidate["image"] = candidate["renditions"][0]
    return views, rejected


def product_records(tree):
    if isinstance(tree, list):
        for record in tree:
            yield from product_records(record)
    if isinstance(tree, dict):
        kind = tree.get("@type", "")
        if kind == "Product" or isinstance(kind, list) and "Product" in kind:
            yield tree
        for key in ("@graph", "mainEntity", "hasVariant"):
            yield from product_records(tree.get(key))


def review_image(html, page, code):
    """Get a model-bound official thumbnail for review even if its quality is unknown."""
    if not official(page):
        return
    soup = BeautifulSoup(html, "html.parser")
    for script in soup.select('script[type="application/ld+json"]'):
        try:
            records = product_records(json.loads(script.get_text()))
        except ValueError:
            continue
        for record in records:
            ids = [str(record[key]).strip().upper().split(".", 1)[0] for key in ("model", "mpn") if record.get(key)]
            sku = str(record.get("sku") or "").strip().upper().split(".", 1)[0]
            if (ids and any(value != code for value in ids)) or (not ids and sku != code):
                continue
            images = record.get("image") or []
            for entry in images if isinstance(images, list) else [images]:
                raw = (entry.get("contentUrl") or entry.get("url")) if isinstance(entry, dict) else entry
                if not isinstance(raw, str) or not raw.strip():
                    continue
                image = urljoin(page, raw)
                if product_url(image) and official(image):
                    return {"page": page, "image": image, "name": str(record.get("name") or code), "model": code}
    parsed = urlsplit(page)
    model = re.escape(code)
    support = re.fullmatch(r"/[a-z_-]+/support/product/lg-" + model + r"\.[A-Z0-9]+/?", parsed.path, re.I)
    business = (parsed.hostname == "www.lge.co.kr"
                and parsed.path == "/kr/business/product/common/redirectProductDetail.do"
                and soup.title and soup.title.get_text(strip=True).split("|", 1)[0].strip().upper() == code)
    if not (support or business):
        return
    for img in soup.select("img[src], img[data-src]"):
        alt = img.get("alt", "").strip()
        image = urljoin(page, img.get("data-src") or img.get("src") or "")
        if not product_url(image) or not official(image):
            continue
        path = unquote(urlsplit(image).path)
        if support and (re.fullmatch(model + r"\.[A-Z0-9]+", alt, re.I)
                        and re.search(r"(?<![A-Z0-9])" + model + r"(?![A-Z0-9])", path, re.I)):
            return {"page":page, "image":image, "name":alt, "model":code}
        if business and (re.fullmatch(model + r"\s+1번째\s+이미지", alt, re.I)
                         and re.fullmatch(r"/kr/images/[a-z-]+/md\d+/gallery/medium01\.jpg", path, re.I)):
            return {"page":page, "image":image, "name":code, "model":code}


def page_photos(html, page, code):
    soup = BeautifulSoup(html, "html.parser")
    parsed = urlsplit(page)
    if (parsed.hostname == "www.lge.co.kr" and parsed.path.startswith("/kr/business/product/display/")
            and soup.select_one("section.ovv section.slide .uspTit")):
        if parsed.path.rstrip("/").split("/")[-1].upper() != "LG-" + code:
            return
        # This template has no structured Product record. Bind the caption and
        # model heading within the same product gallery, excluding feature art.
        for section in soup.select("section.ovv section.slide"):
            models = {el.get_text(strip=True).upper() for el in section.select(".btn-model strong span")}
            if models != {code}:
                continue
            for img in section.select(".uspTit img[src]"):
                caption = img.get("alt", "").strip()
                if not re.fullmatch(re.escape(code) + r"\s+[0-9]+번째\s+이미지", caption, re.I):
                    continue
                url = urljoin(page, img["src"])
                asset = urlsplit(url)
                if (asset.hostname != parsed.hostname or not product_url(url) or
                        not re.fullmatch(r"/kr/business/images/display/md[0-9]+/gallery/medium[0-9]+\.jpg", asset.path, re.I)):
                    continue
                yield {"page": page, "image": url, "name": code, "model": code,
                       "sourceType": "official", "match": "lg_b2b_model_and_caption"}
        return
    exact = re.compile(r"(?<![A-Z0-9.-])" + re.escape(code) + r"(?![A-Z0-9.-])", re.I)
    single_model = re.compile(r"(?=[A-Z0-9.-]*[A-Z])(?=[A-Z0-9.-]*\d)[A-Z0-9][A-Z0-9.-]{4,}", re.I)
    page_model = urlsplit(page).path.rstrip("/").split("/")[-1].upper()
    regional = official(page) and page_model in (code, "LG-" + code)
    views, rejected = regional_views(soup, page, code, exact) if regional else ({}, set())
    detail_title = soup.select_one("h1")
    heading = detail_title.get_text(" ", strip=True) if detail_title else ""
    title_tag = soup.select_one('meta[property="og:title"]')
    product_title = title_tag.get("content", "") if title_tag else ""
    if regional and (top_load_title(heading) or top_load_title(product_title)):
        for candidate in views.values():
            candidate["washerStyle"] = "top_load"
    for script in soup.select('script[type="application/ld+json"]'):
        try:
            tree = json.loads(script.get_text())
        except ValueError:
            continue
        for record in product_records(tree):
            name = str(record.get("name") or "")
            if re.search(r"세트|패키지|호환용|리모컨|교체용|전용\s*필터|accessor(?:y|ies)|bundle|remote control|compatible with",name,re.I):
                continue
            brand = record.get("brand") or ""
            if isinstance(brand, dict):
                brand = brand.get("name", "")
            if not official(page) and not re.search(r"\bLG\b|LG전자|LG디스플레이",str(brand)+" "+name,re.I):
                continue
            manufacturer_ids = [str(record[k]).strip().upper() for k in ("model", "mpn") if record.get(k)]
            if manufacturer_ids and code not in manufacturer_ids:
                continue
            ident = code in manufacturer_ids or str(record.get("sku","")).upper() == code
            # Retailer SKU is often an internal number. Match both independent
            # titles and use only photos in that same structured Product record.
            if not ident and not (exact.search(heading) and exact.search(name)):
                continue
            if any(token.upper() != code for token in single_model.findall(name)):
                continue
            images = record.get("image") or []
            for entry in images if isinstance(images,list) else [images]:
                raw = (entry.get("contentUrl") or entry.get("url")) if isinstance(entry,dict) else entry
                if not isinstance(raw,str) or not raw.strip():
                    continue
                url = urljoin(page, raw)
                if product_url(url):
                    key = asset_key(url)
                    gallery = korean_gallery(url) if urlsplit(page).hostname in {"lge.co.kr", "www.lge.co.kr"} and ident else None
                    if regional and (key in rejected or (not gallery and conflicting_asset(*asset_metadata(key), code))):
                        continue
                    if key in views:
                        candidate = views[key]
                        if official(page) and top_load_title(name):
                            candidate["washerStyle"] = "top_load"
                        urls = candidate["renditions"]
                        if url not in urls:
                            urls.append(url)
                            urls.sort(key=rendition_order)
                            candidate["image"] = urls[0]
                        continue
                    candidate = {"page":page,"image":url,"name":name or code,"model":code,
                                 "sourceType":"official" if official(page) else "external",
                                 "match":"manufacturer_id" if ident else "product_and_page_title"}
                    if official(page) and top_load_title(name):
                        candidate["washerStyle"] = "top_load"
                    yield candidate
                    # The Korean LG storefront puts alternate views in the exact
                    # product-specific gallery directory named by its Product record.
                    if gallery:
                        source = str(soup)
                        for view in dict.fromkeys(re.findall(re.escape(gallery.group(1)) + r"medium[0-9]+[.]jpg",source,re.I)):
                            if view != urlsplit(url).path and asset_key(urljoin(url, view)) not in rejected:
                                yield dict(candidate,image=urljoin(url,view))

    yield from views.values()
