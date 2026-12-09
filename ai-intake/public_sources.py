"""Fetch only public HTTPS origins; pin each TLS connection to the inspected DNS answer."""
import ipaddress
import socket
import ssl
from urllib.parse import urljoin, urlsplit

import urllib3


def product_url(url):
    try:
        u = urlsplit(url)
        host = (u.hostname or "").rstrip(".").lower()
        if not (u.scheme == "https" and host and u.port in (None, 443)):
            return False
        if u.username is not None or u.password is not None or any(ord(c) < 33 for c in url) or "\\" in url:
            return False
        # Search-result redirects, thumbnails and caches are discovery sources only.
        return not (host in {"google.com", "google.co.kr", "googleusercontent.com", "gstatic.com"} or
                    host.endswith((".google.com", ".google.co.kr", ".googleusercontent.com", ".gstatic.com")))
    except (TypeError, ValueError):
        return False


def public_ips(host):
    answers = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    ips = [ipaddress.ip_address(info[4][0]) for info in answers]
    if not ips or any(not a.is_global or a.is_reserved or a.is_multicast or
                      (a.version == 6 and (a.ipv4_mapped or a.sixtofour or a.teredo or
                       a in ipaddress.ip_network("64:ff9b::/96"))) for a in ips):
        raise ValueError("nonpublic_source")
    return list(dict.fromkeys(str(a) for a in ips))


def download(url, limit, *, allowed=None):
    for _ in range(5):
        if not product_url(url) or (allowed is not None and not allowed(url)):
            raise ValueError("source_url")
        u = urlsplit(url)
        host = u.hostname.encode("idna").decode("ascii")
        path = u.path or "/"
        if u.query:
            path += "?" + u.query
        address = public_ips(host)[0]
        with urllib3.HTTPSConnectionPool(address, port=443, cert_reqs=ssl.CERT_REQUIRED,
                                         assert_hostname=host, server_hostname=host) as pool:
            resp = pool.urlopen("GET", path, headers={"Host": host, "Accept-Encoding": "identity",
                                "User-Agent": "Mozilla/5.0 (compatible; MiniRoomCatalog/1.0)"},
                                timeout=urllib3.Timeout(connect=5, read=12), redirect=False,
                                retries=False, preload_content=False)
            try:
                if resp.status in (301, 302, 303, 307, 308):
                    if not resp.headers.get("Location"):
                        raise ValueError("source_redirect")
                    url = urljoin(url, resp.headers["Location"])
                    continue
                if resp.status != 200:
                    raise ValueError("source_unavailable")
                if resp.headers.get("Content-Encoding", "identity") != "identity":
                    raise ValueError("source_encoding")
                body = resp.read(limit + 1, decode_content=False)
                if len(body) > limit:
                    raise ValueError("oversize")
                return body, url
            finally:
                resp.close()
    raise ValueError("redirect_limit")
