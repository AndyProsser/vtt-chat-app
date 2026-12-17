#!/usr/bin/env python3
"""A small front for whisper.cpp's whisper-server that gives the GPU back when Whisper is idle.

whisper-server loads its model once and keeps it in VRAM for as long as it runs. On a server that is
also somebody's gaming PC that is the wrong trade: transcription runs for an hour after a session, once
a week. So this listens on PORT (default 8080) in front of whisper-server, starts it on the first
request, forwards requests to it, and stops it again after WHISPER_IDLE_SECONDS (default 60) without
one. The price is a model load (seconds) on the first request after a pause. GET /health and
GET /v1/models answer without starting anything, so a healthcheck or the status page never loads the model.

When the GPU is busy with something else (an Ollama model that is mid-job) the model cannot load. A
request then waits, up to WHISPER_START_WAIT_SECONDS, trying again every WHISPER_START_RETRY_SECONDS, and
if OLLAMA_URL is set each failed try asks Ollama to unload its models: it does so as soon as the job it is
running ends, which frees the GPU for this one. Only after the wait does the request get a 503.

    whisper-idle.py /app/build/bin/whisper-server -m /models/x.bin --inference-path /v1/... -l en

Everything after the script name is the whisper-server command line, without --host/--port.
Standard library only; it runs in the CUDA image next to whisper-server (whisper-cuda.Dockerfile).
"""

import http.client
import json
import os
import signal
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "8080"))
INNER = PORT + 1
IDLE = float(os.environ.get("WHISPER_IDLE_SECONDS", "60"))
# A start fails while the GPU is short of memory (another program, usually Ollama, has it), so it is tried again for
# this long. A request that waits is a queued request: the caller's own timeout is the limit that matters.
START_WAIT = float(os.environ.get("WHISPER_START_WAIT_SECONDS", "900"))
START_RETRY = float(os.environ.get("WHISPER_START_RETRY_SECONDS", "5"))
OLLAMA_URL = os.environ.get("OLLAMA_URL", "").rstrip("/")
COMMAND = sys.argv[1:]
HOP = {"connection", "keep-alive", "transfer-encoding", "te", "upgrade", "proxy-connection"}

lock = threading.Lock()
proc = None
busy = 0
last_used = time.monotonic()


def log(message):
    print(f"whisper-idle: {message}", flush=True)


def running():
    return proc is not None and proc.poll() is None


def start_once():
    """One try at starting whisper-server and waiting until it answers; RuntimeError if it exits first."""
    global proc
    log("starting whisper-server (model load)")
    proc = subprocess.Popen(COMMAND + ["--host", "127.0.0.1", "--port", str(INNER)])
    deadline = time.monotonic() + 600
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"whisper-server exited with {proc.returncode}")
        try:
            conn = http.client.HTTPConnection("127.0.0.1", INNER, timeout=2)
            conn.request("GET", "/")
            conn.getresponse().read()
            conn.close()
            log("whisper-server is ready")
            return
        except OSError:
            time.sleep(0.25)
    raise RuntimeError("whisper-server did not start within 600 s")


def free_ollama():
    """Asks Ollama to unload what it has loaded (it does so when its running job ends), so the GPU frees up."""
    if not OLLAMA_URL:
        return
    try:
        with urllib.request.urlopen(f"{OLLAMA_URL}/api/ps", timeout=5) as response:
            loaded = [m["name"] for m in json.load(response).get("models", [])]
        for name in loaded:
            request = urllib.request.Request(
                f"{OLLAMA_URL}/api/generate",
                data=json.dumps({"model": name, "keep_alive": 0}).encode(),
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(request, timeout=5) as response:
                response.read()
            log(f"asked Ollama to unload {name}")
    except (OSError, ValueError, KeyError) as error:
        log(f"could not reach Ollama to free the GPU: {error}")


def ensure_started():
    """Starts whisper-server if it is not running, trying again for START_WAIT seconds. Call with `lock` held."""
    if running():
        return
    deadline = time.monotonic() + START_WAIT
    attempt = 0
    while True:
        attempt += 1
        try:
            return start_once()
        except RuntimeError as error:
            stop_server()
            if time.monotonic() + START_RETRY > deadline:
                log(f"{error} (attempt {attempt}; gave up after {int(START_WAIT)} s)")
                raise
            log(f"{error} (attempt {attempt}); waiting for the GPU")
            free_ollama()
            time.sleep(START_RETRY)


def stop_server():
    global proc
    if running():
        proc.terminate()
        try:
            proc.wait(30)
        except subprocess.TimeoutExpired:
            proc.kill()
    proc = None


def reaper():
    while True:
        time.sleep(5)
        with lock:
            if running() and busy == 0 and time.monotonic() - last_used > IDLE:
                log(f"idle for {int(IDLE)} s: stopping whisper-server (frees its memory)")
                stop_server()


def read_body(handler):
    if "chunked" in handler.headers.get("Transfer-Encoding", "").lower():
        parts = []
        while True:
            size = int(handler.rfile.readline().split(b";")[0].strip() or b"0", 16)
            if size == 0:
                handler.rfile.readline()
                break
            parts.append(handler.rfile.read(size))
            handler.rfile.readline()
        return b"".join(parts)
    return handler.rfile.read(int(handler.headers.get("Content-Length", "0") or 0))


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # quiet: whisper-server logs the work itself
        pass

    def reply(self, status, body, content_type="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, b'{"status":"ok"}', "application/json")
            return
        if self.path.split("?")[0] == "/v1/models":
            # "Is Whisper there?" is answered without loading the model or waiting for the GPU: asleep is not gone.
            self.reply(200, b'{"object":"list","data":[{"id":"whisper","object":"model"}]}', "application/json")
            return
        self.forward()

    def do_POST(self):
        self.forward()

    def forward(self):
        global busy, last_used
        body = read_body(self) if self.command == "POST" else b""
        with lock:
            busy += 1
            try:
                ensure_started()
            except RuntimeError as error:
                busy -= 1
                self.reply(503, str(error).encode())
                return
        try:
            conn = http.client.HTTPConnection("127.0.0.1", INNER, timeout=3600)
            headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP}
            headers["Content-Length"] = str(len(body))
            conn.request(self.command, self.path, body=body, headers=headers)
            response = conn.getresponse()
            data = response.read()
            self.send_response(response.status)
            for key, value in response.getheaders():
                if key.lower() not in HOP and key.lower() != "content-length":
                    self.send_header(key, value)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            conn.close()
        except OSError as error:
            self.reply(502, f"whisper-server: {error}".encode())
        finally:
            with lock:
                busy -= 1
                last_used = time.monotonic()


def main():
    if not COMMAND:
        sys.exit("usage: whisper-idle.py <whisper-server> [args...]")
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)

    def shutdown(*_):
        with lock:
            stop_server()
        sys.exit(0)

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    threading.Thread(target=reaper, daemon=True).start()
    log(f"listening on :{PORT}; whisper-server starts on demand, stops after {int(IDLE)} s idle")
    server.serve_forever()


if __name__ == "__main__":
    main()
