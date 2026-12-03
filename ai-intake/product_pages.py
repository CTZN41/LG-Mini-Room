"""Identify images bound to a single product on a public product detail page."""
import json
import re
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup
from public_sources import product_url


def official(page):
    host = urlsplit(page).hostname or ""
    return any(host == root or host.endswith("." + root) for root in ("lge.co.kr", "lge.com", "lg.com"))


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


def page_photos(html, page, code):
    soup = BeautifulSoup(html, "html.parser")
    exact = re.compile(r"(?<![A-Z0-9.-])" + re.escape(code) + r"(?![A-Z0-9.-])", re.I)
    single_model = re.compile(r"(?=[A-Z0-9.-]*[A-Z])(?=[A-Z0-9.-]*\d)[A-Z0-9][A-Z0-9.-]{4,}", re.I)
    detail_title = soup.select_one("h1")
    heading = detail_title.get_text(" ", strip=True) if detail_title else ""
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
                    candidate = {"page":page,"image":url,"name":name or code,"model":code,
                                 "sourceType":"official" if official(page) else "external",
                                 "match":"manufacturer_id" if ident else "product_and_page_title"}
                    yield candidate
                    # The Korean LG storefront puts alternate views in the exact
                    # product-specific gallery directory named by its Product record.
                    gallery = re.fullmatch(r"(/kr/images/[a-z0-9_-]+/md[0-9]+/gallery/)medium[0-9]+[.]jpg",
                                           urlsplit(url).path, re.I)
                    if gallery and urlsplit(page).hostname in {"lge.co.kr","www.lge.co.kr"} and official(url):
                        source = str(soup)
                        for view in dict.fromkeys(re.findall(re.escape(gallery.group(1)) + r"medium[0-9]+[.]jpg",source,re.I)):
                            if view != urlsplit(url).path:
                                yield dict(candidate,image=urljoin(url,view))


    # LG regional storefronts also describe the model directly in gallery alt text.
    if official(page) and urlsplit(page).path.rstrip("/").split("/")[-1].upper() in (code,"LG-"+code):
        for image in soup.select("img[alt]"):
            label = image.get("alt","")
            if not exact.search(label) or any(token.upper() != code for token in single_model.findall(label)):
                continue
            raw = image.get("data-src") or image.get("src")
            if raw and product_url(urljoin(page,raw)):
                yield {"page":page,"image":urljoin(page,raw),"name":code,"model":code,"sourceType":"official",
                       "match":"lg_page_and_image_label"}
