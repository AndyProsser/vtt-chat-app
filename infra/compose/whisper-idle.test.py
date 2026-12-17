#!/usr/bin/env python3
"""Tests for whisper-idle.py: run with `python3 -I infra/compose/whisper-idle.test.py`."""

import http.client
import os
import socket
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


FAKE = textwrap.dedent(
    """
    import os, sys
    from http.server import BaseHTTPRequestHandler, HTTPServer
    marker, fails = sys.argv[1], int(sys.argv[2])
    port = int(sys.argv[sys.argv.index("--port") + 1])
    starts = int(open(marker).read() or 0) if os.path.exists(marker) else 0
    open(marker, "w").write(str(starts + 1))
    if starts < fails:
        sys.exit(3)  # what whisper-server does when its model will not load
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            self.send_response(200); self.send_header("Content-Length", "2"); self.end_headers(); self.wfile.write(b"ok")
        do_POST = do_GET
    HTTPServer(("127.0.0.1", port), H).serve_forever()
    """
)


class Front:
    """whisper-idle.py in front of a fake whisper-server that fails its first `fails` starts."""

    def __init__(self, fails, attempts="2"):
        self.dir = tempfile.TemporaryDirectory()
        fake = os.path.join(self.dir.name, "fake.py")
        open(fake, "w").write(FAKE)
        self.marker = os.path.join(self.dir.name, "starts")
        self.port = free_port()
        env = dict(os.environ, PORT=str(self.port), WHISPER_START_ATTEMPTS=attempts, WHISPER_START_RETRY_SECONDS="0.2")
        self.proc = subprocess.Popen(
            [sys.executable, "-I", os.path.join(HERE, "whisper-idle.py"), sys.executable, fake, self.marker, str(fails)],
            env=env,
            stdout=subprocess.DEVNULL,
        )
        for _ in range(100):
            try:
                self.get("/health")
                return
            except OSError:
                time.sleep(0.1)
        raise RuntimeError("front did not start")

    def get(self, path):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        conn.request("GET", path)
        r = conn.getresponse()
        return r.status, r.read()

    def starts(self):
        return int(open(self.marker).read() or 0) if os.path.exists(self.marker) else 0

    def close(self):
        self.proc.terminate()
        self.proc.wait(10)
        self.dir.cleanup()


class WhisperIdle(unittest.TestCase):
    def test_a_start_that_fails_once_is_tried_again(self):
        front = Front(fails=1)
        try:
            self.assertEqual(front.get("/"), (200, b"ok"))
            self.assertEqual(front.starts(), 2)
        finally:
            front.close()

    def test_a_start_that_keeps_failing_answers_503_and_is_tried_again_by_the_next_request(self):
        front = Front(fails=2)
        try:
            status, body = front.get("/")
            self.assertEqual(status, 503)
            self.assertIn(b"exited with 3", body)
            self.assertEqual(front.starts(), 2)
            self.assertEqual(front.get("/"), (200, b"ok"))
        finally:
            front.close()

    def test_health_never_starts_the_model(self):
        front = Front(fails=0)
        try:
            self.assertEqual(front.get("/health")[0], 200)
            self.assertEqual(front.starts(), 0)
        finally:
            front.close()


if __name__ == "__main__":
    unittest.main()
