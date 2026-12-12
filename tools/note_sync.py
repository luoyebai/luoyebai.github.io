"""Optional same-origin relay for end-to-end encrypted annotation snapshots.

Run behind a TLS reverse proxy that preserves Host and strips any site prefix.
Only ciphertext and a hashed channel ID are retained. No dependency on admin.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

DEFAULT_DB = Path.home() / ".luoyebai-blog" / "annotations.sqlite3"
CHANNEL = re.compile(r"/notes-sync/v1/([0-9a-f]{64})")
MAX_DATA = 4 * 1024 * 1024
MAX_TOTAL = 128 * 1024 * 1024
MAX_CHANNELS = 1024


def exchange(db_path: Path, channel: str, incoming: dict | None):
    db_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(sqlite3.connect(db_path)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, rev TEXT, data TEXT)")
        # Compare-and-swap within a single transaction, also across processes.
        if incoming is not None:
            db.execute("BEGIN IMMEDIATE")
        rev, old = db.execute("SELECT rev,data FROM snapshots WHERE id=?", (channel,)).fetchone() or ("", "")
        if incoming is None:
            return 200, {"revision": rev, "data": old}
        if incoming["revision"] != rev:
            return 409, {"error": "revision"}
        data = incoming["data"]
        count, used = db.execute("SELECT count(*),coalesce(sum(length(cast(data as blob))),0) FROM snapshots").fetchone()
        if (not old and count >= MAX_CHANNELS) or used - len(old) + len(data) > MAX_TOTAL:
            return 507, {"error": "quota"}
        rev = hashlib.sha256(data.encode("ascii")).hexdigest()
        db.execute("INSERT OR REPLACE INTO snapshots VALUES(?,?,?)", (channel, rev, data))
        return 200, {"revision": rev}


def handle(request: BaseHTTPRequestHandler, path: str):
    def reply(status, payload=None):
        body = json.dumps(payload or {}, separators=(",", ":")).encode()
        request.send_response(status)
        request.send_header("Content-Type", "application/json")
        request.send_header("Cache-Control", "no-store")
        request.send_header("X-Content-Type-Options", "nosniff")
        request.send_header("Content-Length", str(len(body)))
        request.end_headers()
        request.wfile.write(body)

    match = CHANNEL.fullmatch(path)
    if not match:
        return reply(404)
    origin, host = request.headers.get("Origin"), request.headers.get("Host")
    if ((origin and origin not in (f"https://{host}", f"http://{host}")) or
            request.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none")):
        return reply(403)
    incoming = None
    if request.command == "PUT":
        if request.headers.get_content_type() != "application/json" or request.headers.get("Transfer-Encoding"):
            return reply(415)
        try:
            size = int(request.headers.get("Content-Length", "0"))
            if size <= 0 or size > MAX_DATA + 256:
                return reply(413)
            request.connection.settimeout(15)
            incoming = json.loads(request.rfile.read(size).decode("ascii"))
            if (not isinstance(incoming, dict) or set(incoming) != {"revision", "data"} or
                    not isinstance(incoming["revision"], str) or
                    not re.fullmatch(r"(?:[0-9a-f]{64})?", incoming["revision"]) or
                    not isinstance(incoming["data"], str) or len(incoming["data"]) > MAX_DATA or
                    not re.fullmatch(r"[A-Za-z0-9_-]{38,}", incoming["data"])):
                return reply(400)
        except (ValueError, RecursionError, TimeoutError):
            return reply(400)
    try:
        db = Path(getattr(request.server, "sync_db", os.getenv("BLOG_SYNC_DB", DEFAULT_DB)))
        return reply(*exchange(db, match[1], incoming))
    except (sqlite3.Error, OSError):
        return reply(503)


class Relay(BaseHTTPRequestHandler):
    def do_GET(self):
        handle(self, urlsplit(self.path).path)

    do_PUT = do_GET

    def log_message(self, *args):
        pass  # Access logs would expose the channel identifier.


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--port", type=int, default=4380)
    cli.add_argument("--db", type=Path, default=DEFAULT_DB)
    args = cli.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Relay) as server:
        server.sync_db = args.db
        server.serve_forever()
