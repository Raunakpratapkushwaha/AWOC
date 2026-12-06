"""Local preview server that behaves like Vercel's cleanUrls: /login serves login.html.

Usage, from the project folder:  python3 scripts/serve.py [port]   (default 8000)
"""
import http.server
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def translate_path(self, path):
        p = super().translate_path(path)
        if not os.path.exists(p) and os.path.exists(p + ".html"):
            return p + ".html"
        return p


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
print(f"AWoC preview on http://localhost:{port}  (Ctrl+C to stop)")
http.server.ThreadingHTTPServer(("", port), Handler).serve_forever()
