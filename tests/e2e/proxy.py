#!/usr/bin/env python3
"""Test HTTP proxy for tests/run-e2e.sh: logs "METHOD target auth=<0|1>" per request.
Requires Basic u:pw (answers 407 first), answers every request 200 "ok";
the page /a goes on to /late by itself after 20 s (for the IDLE=1 test)."""
import base64, sys, http.server, socketserver

LOG = sys.argv[2]
GOOD = "Basic " + base64.b64encode(b"u:pw").decode()

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def handle_one(self):
        ok = self.headers.get("Proxy-Authorization") == GOOD
        with open(LOG, "a") as f:
            f.write("%s %s auth=%d\n" % (self.command, self.path, ok))
        if not ok:
            self.send_response(407)
            self.send_header("Proxy-Authenticate", 'Basic realm="t"')
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        body = b"<title>ok</title>ok"
        if self.path.endswith("/a"):
            body += b'<meta http-equiv="refresh" content="20;url=/late">'
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    do_GET = do_POST = do_HEAD = do_CONNECT = handle_one

class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

S(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
