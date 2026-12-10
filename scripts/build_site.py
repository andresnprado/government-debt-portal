"""Build the static website in docs/ from site/ (and dashboard/ for States & Cities).

Usage (run from the project folder):
    py scripts/build_site.py            # build docs/
    py scripts/build_site.py --serve    # build, then preview at http://localhost:8000

Each page in site/pages/<name>.html starts with a one-line JSON header in an
HTML comment, then its body:

    <!--{"title": "...", "description": "...", "scripts": ["data/national.js", "assets/pages/national.js"]}-->
    <div class="page"> ... </div>

The layout (site/layout.html) adds the shared header, navigation and footer.
"{{root}}" anywhere in a page becomes the relative path to the site root, so
links work at any folder depth and on any host. Only the standard library is used.
"""

import argparse
import functools
import http.server
import json
import re
import shutil
import sys
import webbrowser
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
DOCS = ROOT / "docs"
DASHBOARD = ROOT / "dashboard" / "dashboard.html"

SITE_NAME = "Our Debt Problem"

# (output folder, nav label, page source). "" is the home page.
PAGES = [
    ("", None, "home.html"),
    ("national", "National Debt", "national.html"),
    ("states", "States & Cities", None),          # built from dashboard/dashboard.html
    ("world", "World", "world.html"),
    ("per-person", "Per Person", "per-person.html"),
    ("ratings", "Ratings", "ratings.html"),
    ("legislation", "Legislation & Issuance", "legislation.html"),
    ("case-studies", "Case Studies", "case-studies.html"),
]

STATES_DOWNLOADS = """<ul class="downloads">
  <li><a href="{{root}}data/state_debt_to_gdp.csv">State debt to GDP, FY2012&ndash;2024 (CSV)</a></li>
  <li><a href="{{root}}data/state_median_debt_to_gdp.csv">50-state median by year (CSV)</a></li>
  <li><a href="{{root}}data/city_debt_per_capita.csv">City debt per capita (CSV)</a></li>
</ul>"""


def read_page(name):
    text = (SITE / "pages" / name).read_text(encoding="utf-8")
    m = re.match(r"\s*<!--(\{.*?\})-->\s*", text, re.S)
    if not m:
        raise SystemExit(f"site/pages/{name} is missing its JSON header comment")
    return json.loads(m.group(1)), text[m.end():]


def states_page():
    """The original dashboard, wrapped in the site layout."""
    template = DASHBOARD.read_text(encoding="utf-8")
    head, sep, body = template.partition("<!--BODY-->")
    if not sep:
        raise SystemExit("dashboard/dashboard.html is missing the <!--BODY--> marker")
    # The layout supplies title, description and fonts; keep only the page's own styles.
    head = "\n".join(l for l in head.splitlines() if not re.match(r"\s*<(title|meta|link)\b", l))
    body = (body.replace("<!--DATA-->", '<script src="{{root}}data/dashboard-data.js"></script>')
                .replace("<!--DOWNLOADS-->", STATES_DOWNLOADS))
    meta = {"title": "States & Cities: State Debt to GDP",
            "description": "Long-term debt of U.S. state governments as a share of state GDP, FY2012-2024, "
                           "plus debt per resident for large cities, from Census Bureau finance data and BEA GDP."}
    return meta, head.strip(), body.strip()


def nav_html(current, root):
    links = []
    for folder, label, _ in PAGES:
        if not label:
            continue
        cur = ' aria-current="page"' if folder == current else ""
        links.append(f'<a href="{root}{folder}/"{cur}>{label}</a>')
    return "\n      ".join(links)


def build():
    layout = (SITE / "layout.html").read_text(encoding="utf-8")
    built = date.today().isoformat()

    # Shared assets
    if (DOCS / "assets").exists():
        shutil.rmtree(DOCS / "assets")
    shutil.copytree(SITE / "assets", DOCS / "assets")
    (DOCS / ".nojekyll").write_text("", encoding="utf-8")
    if (ROOT / "CNAME").exists():
        shutil.copy(ROOT / "CNAME", DOCS / "CNAME")

    for folder, label, source in PAGES:
        root = "../" if folder else ""
        if source is None:
            meta, head, body = states_page()
        else:
            meta, body = read_page(source)
            head = meta.get("head", "")
        scripts = "\n".join(f'<script src="{{{{root}}}}{s}"></script>' for s in meta.get("scripts", []))
        title = meta["title"] if folder == "" else f'{meta["title"]} | {SITE_NAME}'
        html = (layout.replace("{{title}}", title)
                      .replace("{{description}}", meta.get("description", ""))
                      .replace("{{head}}", head)
                      .replace("{{nav}}", nav_html(folder, root))
                      .replace("{{content}}", body)
                      .replace("{{scripts}}", scripts)
                      .replace("{{built}}", built)
                      .replace("{{root}}", root))
        out = DOCS / folder / "index.html" if folder else DOCS / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(html, encoding="utf-8")
        print(f"  wrote docs/{folder + '/' if folder else ''}index.html")
    print(f"Built {len(PAGES)} pages into docs/")


class PreviewServer(http.server.ThreadingHTTPServer):
    # Fail if the port is taken. (Python's default lets a second server share
    # the port on Windows, so two previews would silently run side by side.)
    allow_reuse_address = False

    def server_bind(self):
        import socket
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def serve(port, open_browser=False):
    url = f"http://localhost:{port}/"
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(DOCS))
    try:
        httpd = PreviewServer(("127.0.0.1", port), handler)
    except OSError:
        # Port taken: most likely a preview is already running, so just open it.
        print(f"Port {port} is in use - opening the preview that is already running.")
        if open_browser:
            webbrowser.open(url)
        return
    with httpd:
        print(f"Previewing at {url}  (close this window or press Ctrl+C to stop)")
        if open_browser:
            webbrowser.open(url)
        httpd.serve_forever()


def main():
    parser = argparse.ArgumentParser(description="Build the static website.")
    parser.add_argument("--serve", action="store_true", help="preview the built site locally")
    parser.add_argument("--open", action="store_true", help="with --serve, open the preview in the browser")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    build()
    if args.serve:
        serve(args.port, args.open)
    return 0


if __name__ == "__main__":
    sys.exit(main())
