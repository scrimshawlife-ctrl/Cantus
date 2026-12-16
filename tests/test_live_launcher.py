"""The Safari launch path must expose only the single release document."""

import queue
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener

import start_live


class LauncherTests(unittest.TestCase):
    def test_launch_without_dns(self):
        def opened(_url):
            raise StopIteration

        with (
            patch("socket.getfqdn", side_effect=AssertionError("Unexpected DNS lookup")),
            self.assertRaises(StopIteration),
        ):
            start_live.serve(Path(__file__), opened)

    def test_only_the_selected_html_can_be_fetched_once(self):
        with tempfile.TemporaryDirectory(prefix="Cantus # ") as folder:
            root = Path(folder)
            page = root / "Cantus Live.html"
            page.write_bytes(b"<!doctype html>\n<title>Cantus</title>")
            (root / "recording.wav").write_bytes(b"private")
            opened = queue.Queue()
            task = threading.Thread(
                target=start_live.serve, args=(page, opened.put, 8), daemon=True
            )
            task.start()
            url = opened.get(timeout=3)
            parsed = urlsplit(url)
            self.assertEqual(parsed.hostname, "127.0.0.1")
            self.assertGreater(len(parsed.path), 20)
            local = build_opener(ProxyHandler({}))
            for path in ("/", "/recording.wav", "/../recording.wav", "/Cantus%20Live.html"):
                with self.assertRaises(HTTPError) as caught:
                    local.open(parsed._replace(path=path).geturl(), timeout=2)
                self.assertEqual(caught.exception.code, 404)
            with local.open(url, timeout=2) as reply:
                self.assertEqual(reply.headers.get_content_type(), "text/html")
                self.assertEqual(reply.headers["Cache-Control"], "no-store")
                self.assertEqual(reply.read(), page.read_bytes())
            task.join(timeout=3)
            self.assertFalse(task.is_alive())
