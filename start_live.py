"""Open the self-contained Cantus document on this computer, once."""

import secrets
import subprocess
import sys
import time
import webbrowser
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from socketserver import TCPServer


def serve(page, opened, timeout=90):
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
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(data)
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
    serve(Path(__file__).with_name("Cantus Live.html"), launch)
