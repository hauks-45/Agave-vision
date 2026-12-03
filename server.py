#!/usr/bin/env python3
"""
ĀGAVE Local Server & Optional Gemini Vision AI Gateway.

Serves the static minimalist web application and provides POST /api/analyze
using Python 3 stdlib only.
"""

import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from analyze_core import handle_analyze_request

PORT = int(os.environ.get("PORT", "8000"))


class AgaveHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path != "/api/analyze":
            self.send_error(404, "Not Found")
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw_body = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        status, payload = handle_analyze_request(raw_body)
        self._send_json(status, payload)

    def _send_json(self, status: int, payload: dict):
        encoded = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


def main():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    server = ThreadingHTTPServer(("127.0.0.1", PORT), AgaveHandler)
    print(f"ĀGAVE server running at http://127.0.0.1:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down ĀGAVE server.", flush=True)
        server.server_close()


if __name__ == "__main__":
    main()
