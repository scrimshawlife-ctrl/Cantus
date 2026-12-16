"""Open the self-contained Cantus document on this computer, once."""

import base64
import html
import secrets
import subprocess
import sys
import time
import webbrowser
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from socketserver import TCPServer


def document(page, source):
    if source is None:
        yield page
        return
    if not source.is_file() or source.stat().st_size > 200_000_000:
        raise ValueError("Choose a local file up to 200 MB.")
    before, marker, script = page.rpartition(b"\n<script>")
    if not marker:
        raise ValueError("Rebuild Cantus Live.html before selecting a file.")
    # Send only the chosen bytes. A template keeps the payload inert and the
    # script hash intact. Each non-final block is a multiple of three bytes.
    name = html.escape(source.name)
    with source.open("rb") as stream:
        yield before + f'<template id="cantus-input" data-name="{name}">'.encode()
        total = 0
        while chunk := stream.read(3 * 65536):
            total += len(chunk)
            if total > 200_000_000:
                raise ValueError("The selected file grew beyond 200 MB.")
            yield base64.b64encode(chunk)
    yield b"</template>" + marker + script


def serve(page, opened, timeout=90, *, source=None):
    data = page.read_bytes()
    route = "/" + secrets.token_urlsafe(24)
    served = False

    class Document(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self, *args):
            pass  # Keep the one-use address out of logs.

        def do_GET(self):
            nonlocal served
            if self.path != route:
                self.send_error(404)
                return
            parts = document(data, source)
            first = next(parts)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            if source is None:
                self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(first)
            for part in parts:
                self.wfile.write(part)
            served = True

    # HTTPServer does a reverse DNS lookup on bind. This page needs no hostname.
    with TCPServer(("127.0.0.1", 0), Document) as server:
        server.timeout = 0.5
        opened(f"http://127.0.0.1:{server.server_address[1]}{route}")
        deadline = time.monotonic() + timeout
        while not served:
            if time.monotonic() >= deadline:
                raise TimeoutError("Cantus Live did not open. Run the launcher to try again.")
            server.handle_request()


def launch(url):
    if sys.platform == "darwin":
        subprocess.run(["/usr/bin/open", "-a", "Safari", url], check=True)
    elif not webbrowser.open(url):
        raise RuntimeError("Open Cantus Live.html in a desktop browser.")


if __name__ == "__main__":
    selected = Path(sys.argv[1]) if len(sys.argv) == 2 else None
    if selected is not None and (not selected.is_file() or selected.stat().st_size > 200_000_000):
        raise SystemExit("Choose a local file up to 200 MB.")
    serve(Path(__file__).with_name("Cantus Live.html"), launch, source=selected)
