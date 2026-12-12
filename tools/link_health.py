"""Optional public link validation for the local writing desk.

Request only public HTTP(S) services on their normal ports. Pin each
connection to a validated address and repeat validation after redirects.
"""
import http.client
import ipaddress
import socket
import ssl
from urllib.parse import urljoin, urlsplit, quote, urlunsplit


def public_address(host, port):
    addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    for *_, sockaddr in addresses:
        ip = ipaddress.ip_address(sockaddr[0])
        if not ip.is_global or ip.is_multicast or getattr(ip, "ipv4_mapped", None):
            raise ValueError("只检查公网地址")
    return addresses[0][-1][0]


def head(url):
    p = urlsplit(url)
    secure = p.scheme == "https"
    port = 443 if secure else 80
    if p.scheme not in {"http", "https"} or not p.hostname or p.username is not None or (
            p.port is not None and p.port != port) or "%" in p.hostname or "\\" in p.netloc:
        raise ValueError("不支持的地址")
    host = p.hostname.encode("idna").decode("ascii")
    addr = public_address(host, port)
    target = urlunsplit(("", "", quote(p.path or "/", safe="/%-._~!$&'()*+,;=:@"),
                         quote(p.query, safe="/?%-._~!$&'()*+,;=:@"), ""))
    conn = http.client.HTTPConnection(host, port, timeout=4)
    try:
        conn.sock = socket.create_connection((addr, port), timeout=4)
        if secure:
            conn.sock = ssl.create_default_context().wrap_socket(conn.sock, server_hostname=host)
        conn.request("HEAD", target, headers={"User-Agent": "BlogLinkCheck/1.0", "Connection": "close"})
        with conn.getresponse() as r:
            return r.status, r.getheader("Location")
    finally:
        conn.close()


def check(url):
    try:
        for _ in range(4):
            status, location = head(url)
            if 300 <= status < 400 and location:
                url = urljoin(url, location)
                continue
            return dict(state="broken" if status in (404, 410) else "ok" if 200 <= status < 300 else "unknown",
                        detail=f"HTTP {status}")
        return dict(state="unknown", detail="重定向过多")
    except (OSError, ValueError, UnicodeError, http.client.HTTPException):
        return dict(state="unknown", detail="未能确认，可能超时、受限或地址不支持")
