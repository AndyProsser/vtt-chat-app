#!/usr/bin/env python3
"""Tests for whisper-idle.py: run with `python3 -I infra/compose/whisper-idle.test.py`."""

import http.client
import json
import os
import socket
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


FAKE = textwrap.dedent(
    """
    import os, sys
    from http.server import BaseHTTPRequestHandler, HTTPServer
    marker, block = sys.argv[1], sys.argv[2]
    port = int(sys.argv[sys.argv.index("--port") + 1])
    starts = int(open(marker).read() or 0) if os.path.exists(marker) else 0
    open(marker, "w").write(str(starts + 1))
    if os.path.exists(block):
        sys.exit(3)  # what whisper-server does when the GPU has no room for its model
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            self.send_response(200); self.send_header("Content-Length", "2"); self.end_headers(); self.wfile.write(b"ok")
        do_POST = do_GET
    HTTPServer(("127.0.0.1", port), H).serve_forever()
    """
)


class FakeOllama:
    """Ollama's two calls the front uses: what is loaded (/api/ps) and a generate with keep_alive 0 (unload)."""

    def __init__(self, loaded):
        self.loaded = loaded
        self.unloaded = []
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                body = json.dumps({"models": [{"name": m} for m in outer.loaded]}).encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if data.get("keep_alive") == 0:
                    outer.unloaded.append(data["model"])
                self.send_response(200)
                self.send_header("Content-Length", "2")
                self.end_headers()
                self.wfile.write(b"{}")

        self.server = HTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()


class Front:
    """whisper-idle.py in front of a fake whisper-server that will not start while the `block` file exists."""

    def __init__(self, blocked=False, wait="30", ollama=None):
        self.dir = tempfile.TemporaryDirectory()
        fake = os.path.join(self.dir.name, "fake.py")
        open(fake, "w").write(FAKE)
        self.marker = os.path.join(self.dir.name, "starts")
        self.block = os.path.join(self.dir.name, "block")
        if blocked:
            open(self.block, "w").write("1")
        self.port = free_port()
        env = dict(os.environ, PORT=str(self.port), WHISPER_START_WAIT_SECONDS=wait, WHISPER_START_RETRY_SECONDS="0.2")
        if ollama:
            env["OLLAMA_URL"] = ollama
        self.proc = subprocess.Popen(
            [sys.executable, "-I", os.path.join(HERE, "whisper-idle.py"), sys.executable, fake, self.marker, self.block],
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

    def unblock(self):
        os.remove(self.block)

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
    def test_a_request_waits_for_a_busy_gpu_and_is_answered_when_it_frees_up(self):
        front = Front(blocked=True)
        try:
            threading.Timer(1.0, front.unblock).start()
            self.assertEqual(front.get("/"), (200, b"ok"))
            self.assertGreater(front.starts(), 1)
        finally:
            front.close()

    def test_a_start_that_never_works_answers_503_after_the_wait_and_the_next_request_tries_again(self):
        front = Front(blocked=True, wait="0.5")
        try:
            status, body = front.get("/")
            self.assertEqual(status, 503)
            self.assertIn(b"exited with 3", body)
            front.unblock()
            self.assertEqual(front.get("/"), (200, b"ok"))
        finally:
            front.close()

    def test_models_answers_without_starting_the_model(self):
        # The status page asks this to see whether Whisper is there; it must not load the model or wait for the GPU.
        front = Front(blocked=True)
        try:
            status, body = front.get("/v1/models")
            self.assertEqual(status, 200)
            self.assertIn(b"whisper", body)
            self.assertEqual(front.starts(), 0)
        finally:
            front.close()

    def test_health_never_starts_the_model(self):
        front = Front()
        try:
            self.assertEqual(front.get("/health")[0], 200)
            self.assertEqual(front.starts(), 0)
        finally:
            front.close()

    def test_a_failed_start_asks_ollama_to_let_go_of_its_models(self):
        ollama = FakeOllama(["qwen3.5:9b"])
        front = Front(blocked=True, wait="30", ollama=ollama.url)
        try:
            threading.Timer(1.0, front.unblock).start()
            self.assertEqual(front.get("/"), (200, b"ok"))
            self.assertEqual(ollama.unloaded[:1], ["qwen3.5:9b"])
        finally:
            front.close()
            ollama.close()

    def test_ollama_is_left_alone_when_the_model_starts_first_time(self):
        ollama = FakeOllama(["qwen3.5:9b"])
        front = Front(ollama=ollama.url)
        try:
            self.assertEqual(front.get("/"), (200, b"ok"))
            self.assertEqual(ollama.unloaded, [])
        finally:
            front.close()
            ollama.close()


if __name__ == "__main__":
    unittest.main()
