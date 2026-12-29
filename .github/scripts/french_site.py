#!/usr/bin/env python3
"""French version of the public pages (Owner request, 2026-12-29).

The English HTML files stay the single source of markup. A page gets a French
twin at /fr/<slug> when i18n/fr/<slug>.json exists: this module copies the
English page, replaces every piece of text with its French entry, and points
canonical, hreflang, structured data and internal links at the French site.
Nothing is translated automatically: a text with no French entry stops the
build and is listed, so a French page can never show stale prices or a mix of
languages after an English edit.

Catalogs (i18n/fr/*.json) are {"English text": "French text"}.
  common.json    texts shared by several pages
  <slug>.json    texts of one page (home.json is index.html); wins over common
                 ("text @sm" is the short form used on small buttons)
  same.json      a list of texts that are identical in French (names, brands)
  app-js.json    [["English literal", "French literal"], ...] for assets/app.*.js
Inline markup inside a text is written <1>...</1> (or <2/> for an element kept
as is, such as an icon or Arabic), numbered in English order; French may move
the numbers around but must keep each one exactly once.

    python3 .github/scripts/french_site.py . --missing [slug]   list what is missing
"""

from __future__ import annotations

import hashlib
import html
import json
import pathlib
import re
import sys
from html.parser import HTMLParser

SITE = "https://suqyainstitute.com"
CATALOG = pathlib.Path("i18n/fr")
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
INLINE = {"a", "abbr", "b", "bdi", "bdo", "br", "cite", "code", "em", "i", "img", "kbd", "mark", "q", "s",
          "small", "span", "strong", "sub", "sup", "svg", "time", "u", "wbr"}
SKIP = {"script", "style", "svg", "noscript"}
TEXT_ATTRS = ("alt", "aria-label", "title", "placeholder", "data-share")
META = {"description", "og:title", "og:description", "og:image:alt", "twitter:title", "twitter:description",
        "twitter:image:alt"}
LD_TEXT = {"name", "description", "text", "headline", "jobTitle", "knowsAbout", "alternateName", "unitText",
           "contactType", "articleSection", "keywords", "about", "educationalLevel", "teaches", "audienceType",
           "abstract", "caption", "educationalRole", "category", "honorificPrefix", "credentialCategory"}
# The school's own identity is one entity in both languages.
LD_KEEP_CATEGORY = {"Paid", "Free"}
LETTERS = re.compile(r"[A-Za-z]")
NBSP = "\u00a0"


class Node:
    __slots__ = ("tag", "attrs", "start", "inner", "inner_end", "end", "children", "parent")

    def __init__(self, tag, attrs, start, inner, parent):
        self.tag, self.attrs, self.start, self.inner, self.parent = tag, attrs, start, inner, parent
        self.inner_end = self.end = inner
        self.children: list = []


class Tree(HTMLParser):
    """A small DOM that remembers where everything sits in the source."""

    def __init__(self, source: str):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.lines = [0]
        for m in re.finditer("\n", source):
            self.lines.append(m.end())
        self.root = Node("#root", {}, 0, 0, None)
        self.root.inner_end = self.root.end = len(source)
        self.cur = self.root
        self.feed(source)
        self.close()

    def at(self):
        line, col = self.getpos()
        return self.lines[line - 1] + col

    def handle_starttag(self, tag, attrs, closed=False):
        start = self.at()
        node = Node(tag, dict(attrs), start, start + len(self.get_starttag_text()), self.cur)
        self.cur.children.append(node)
        if tag not in VOID and not closed:
            self.cur = node

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs, closed=True)

    def handle_endtag(self, tag):
        node = self.cur
        while node and node.tag != tag:
            node = node.parent
        if not node:
            return
        pos = self.at()
        stop = self.source.index(">", pos) + 1
        while self.cur is not node:
            self.cur.inner_end = self.cur.end = pos
            self.cur = self.cur.parent
        node.inner_end, node.end = pos, stop
        self.cur = node.parent

    def _text(self, length):
        start = self.at()
        kids = self.cur.children
        if kids and isinstance(kids[-1], tuple) and kids[-1][1] == start:
            kids[-1] = (kids[-1][0], start + length)
        else:
            kids.append((start, start + length))

    def handle_data(self, data):
        self._text(len(data))

    def handle_entityref(self, name):
        start = self.at()
        self._text(len(name) + 1 + (self.source[start + len(name) + 1:start + len(name) + 2] == ";"))

    def handle_charref(self, name):
        start = self.at()
        self._text(len(name) + 2 + (self.source[start + len(name) + 2:start + len(name) + 3] == ";"))


def atomic(node) -> bool:
    return node.tag in SKIP or node.tag in VOID or node.attrs.get("lang") == "ar" or node.attrs.get("translate") == "no"


def plain(text: str) -> str:
    text = html.unescape(text).replace("\u2011", "-").replace("\u00ad", "")
    return " ".join(text.split())


def typo(text: str) -> str:
    """French spacing: a no-break space inside guillemets and before : ; ! ? %"""
    text = text.replace("'", "\u2019")
    text = re.sub(r"« ?", "«" + NBSP, text)
    text = re.sub(r" ?»", NBSP + "»", text)
    text = re.sub(r" ([:;!?%€$])", NBSP + r"\1", text)
    return text


class Missing(Exception):
    pass


class Catalog:
    def __init__(self, root: pathlib.Path, slug: str):
        base = root / CATALOG
        self.entries: dict[str, str] = {}
        for name in ("common", slug or "home"):
            path = base / f"{name}.json"
            if path.exists():
                self.entries.update(json.loads(path.read_text(encoding="utf-8")))
        self.same = set(json.loads((base / "same.json").read_text(encoding="utf-8"))) if (base / "same.json").exists() else set()
        self.flat = {plain(re.sub(r"</?\d+/?>", "", k)): re.sub(r"</?\d+/?>", "", v) for k, v in self.entries.items()}
        self.missing: list[str] = []
        self.used: set[str] = set()

    def get(self, key: str) -> str:
        if key in self.entries:
            self.used.add(key)
            return self.entries[key]
        if key in self.same or not LETTERS.search(re.sub(r"</?\d+/?>", "", key)):
            return key
        if key not in self.missing:
            self.missing.append(key)
        return key

    def text(self, value: str) -> str:
        """A plain string (attribute or structured data): same words, no markup."""
        key = plain(value)
        if key in self.entries:
            return typo(self.get(key))
        if key in self.flat:
            return typo(" ".join(self.flat[key].split()))
        return typo(self.get(key))


def slug_of(path: str) -> str:
    return "" if path in ("", "/") else path.strip("/")


class Page:
    def __init__(self, source: str, slug: str, catalog: Catalog, french: set[str]):
        self.source, self.slug, self.cat, self.french = source, slug, catalog, french
        self.edits: list[tuple[int, int, str]] = []

    # ---- links -------------------------------------------------------
    def url(self, href: str) -> str:
        """The French address of an internal link; anything else is unchanged."""
        absolute = href.startswith(SITE)
        rest = href[len(SITE):] if absolute else href
        if not rest.startswith("/") or rest.startswith("//"):
            return href
        m = re.match(r"^(/[a-z0-9-]*)(\?[^#]*)?(#.*)?$", rest)
        if not m:
            return href
        path, query, frag = m.group(1), m.group(2) or "", m.group(3) or ""
        if path == "/apply":
            return (SITE if absolute else "") + "/apply?lang=fr" + ("&" + query[1:] if query else "") + frag
        slug = slug_of(path)
        if slug not in self.french:
            return href
        return (SITE if absolute else "") + ("/fr/" + slug if slug else "/fr") + query + frag

    # ---- attributes --------------------------------------------------
    def tag(self, node) -> str:
        raw = self.source[node.start:node.inner]
        def put(name, value):
            nonlocal raw
            raw, n = re.subn(r'(\s%s=)"[^"]*"' % re.escape(name), lambda m: m.group(1) + '"' + html.escape(value, quote=True).replace("&#x27;", "'") + '"', raw, count=1)
            if not n:
                raise ValueError(f"cannot rewrite {name} in {raw[:80]}")
        a = node.attrs
        for name in TEXT_ATTRS:
            if a.get(name) and LETTERS.search(a[name]):
                put(name, self.cat.text(a[name]))
        if node.tag == "html":
            put("lang", "fr")
        if node.tag == "a" and a.get("href"):
            new = self.url(a["href"])
            m = re.match(r"^(https://wa\.me/\d+\?text=)(.+)$", new)
            if m:
                from urllib.parse import quote, unquote
                new = m.group(1) + quote(self.cat.text(unquote(m.group(2))), safe="")
            if new != a["href"]:
                put("href", new)
            elif re.match(r"^/[a-z0-9-]*(#.*)?$", new) and "hreflang" not in a:
                raw = raw[:-1] + ' hreflang="en">'  # this page has no French version yet
        if node.tag == "link" and a.get("rel") == "canonical":
            put("href", self.url(a["href"]))
        if node.tag == "meta":
            key = a.get("name") or a.get("property") or ""
            if key in META:
                put("content", self.cat.text(a["content"]))
            elif key == "og:url":
                put("content", self.url(a["content"]))
            elif key == "og:locale":
                put("content", "fr_FR")
        return raw

    # ---- text --------------------------------------------------------
    def direct_text(self, run) -> bool:
        return any(isinstance(c, tuple) and LETTERS.search(plain(self.source[c[0]:c[1]])) for c in run)

    def bounds(self, child):
        return child if isinstance(child, tuple) else (child.start, child.end)

    def walk(self, node):
        if node.tag != "#root" and node.tag not in SKIP:
            raw = self.tag(node)
            if raw != self.source[node.start:node.inner]:
                self.edits.append((node.start, node.inner, raw))
        if atomic(node):
            return
        run: list = []
        for child in node.children + [None]:
            if child is not None and (isinstance(child, tuple) or child.tag in INLINE):
                run.append(child)
                continue
            self.flush(run, node)
            run = []
            if child is not None:
                self.walk(child)

    def flush(self, run, parent):
        if self.direct_text(run):
            while run and not self.has_words(run[0]):
                self.skip(run.pop(0))
            while run and not self.has_words(run[-1]):
                self.skip(run.pop())
            self.unit(run, parent)
        else:
            for child in run:
                if isinstance(child, tuple):
                    self.number(*child)
                self.skip(child)

    def number(self, start, end):
        """A figure on its own: $59.96 is written 59,96 $ and 6,236 is 6 236."""
        raw = self.source[start:end]
        new = re.sub(r"\$(\d[\d,]*)(?:\.(\d\d))?", lambda m: m.group(1).replace(",", NBSP) + ("," + m.group(2) if m.group(2) else "") + NBSP + "$", raw)
        new = re.sub(r"\b\d{1,3}(?:,\d{3})+\b", lambda m: m.group(0).replace(",", NBSP), new)
        if new != raw:
            self.edits.append((start, end, new))

    def has_words(self, child) -> bool:
        if isinstance(child, tuple):
            return bool(self.source[child[0]:child[1]].strip())
        return not (atomic(child) and child.attrs.get("lang") != "ar")

    def skip(self, child):
        if not isinstance(child, tuple):
            self.walk(child)

    def unit(self, run, parent):
        start, end = self.bounds(run[0])[0], self.bounds(run[-1])[1]
        slots: dict[int, Node] = {}
        key = plain(self.key(run, slots).replace("&nbsp;", " "))
        # A small button has room for fewer words: "text @sm" is its own entry.
        small = "btn-sm" in parent.attrs.get("class", "") and f"{key} @sm" in self.cat.entries
        value = self.cat.get(f"{key} @sm" if small else key)
        lead = re.match(r"\s*", self.source[start:end]).group(0)
        tail = re.search(r"\s*$", self.source[start:end]).group(0)
        self.edits.append((start, end, lead + self.render(value, slots, key) + tail))

    def key(self, run, slots) -> str:
        out = []
        for child in run:
            if isinstance(child, tuple):
                out.append(self.source[child[0]:child[1]].replace("&lt;", "\ue000").replace("&gt;", "\ue001"))
                continue
            n = len(slots) + 1
            slots[n] = child
            if atomic(child) or not child.children:
                out.append(f"<{n}/>")
            else:
                out.append(f"<{n}>{self.key(child.children, slots)}</{n}>")
        return "".join(out)

    def render(self, value: str, slots, key: str) -> str:
        seen = []
        def swap(m):
            if m.group(1):
                n = int(m.group(1)); seen.append(n)
                return "\ue010%d\ue011" % n
            if m.group(2):
                n = int(m.group(2)); seen.append(n)
                return "\ue012%d\ue011" % n
            return "\ue013%d\ue011" % int(m.group(3))
        value = re.sub(r"<(\d+)/>|<(\d+)>|</(\d+)>", swap, value)
        if sorted(seen) != sorted(slots):
            raise ValueError(f"French entry must keep each <n> exactly once: {key!r}")
        value = html.escape(typo(value), quote=False).replace("\ue000", "&lt;").replace("\ue001", "&gt;")
        value = re.sub("\ue010(\\d+)\ue011", lambda m: self.whole(slots[int(m.group(1))]), value)
        value = re.sub("\ue012(\\d+)\ue011", lambda m: self.tag(slots[int(m.group(1))]), value)
        return re.sub("\ue013(\\d+)\ue011", lambda m: f"</{slots[int(m.group(1))].tag}>", value)

    def whole(self, node) -> str:
        return (self.tag(node) if node.tag not in SKIP else self.source[node.start:node.inner]) + self.source[node.inner:node.end]

    # ---- structured data ---------------------------------------------
    def ld(self, value, key="", parent=None):
        if isinstance(value, dict):
            return {k: self.ld(v, k, value) for k, v in value.items()}
        if isinstance(value, list):
            return [self.ld(v, key, parent) for v in value]
        if not isinstance(value, str):
            return value
        if key == "@id" and parent and set(parent) & {"logo", "worksFor"}:
            return value  # the institute and its teachers: one entity, two languages
        if key == "@id" and value in (f"{SITE}/#organization",):
            return value
        if key in ("url", "item", "@id", "mainEntityOfPage"):
            return self.url(value) if not (parent and parent.get("@id") == f"{SITE}/#organization") else value
        if key == "inLanguage" and parent and parent.get("@type") != "Course":
            return "fr"
        if key == "category" and value in LD_KEEP_CATEGORY:
            return value
        if key in LD_TEXT:
            return self.cat.text(value)
        return value

    def build(self) -> str:
        tree = Tree(self.source)
        self.walk(tree.root)
        for m in re.finditer(r'(<script type="application/ld\+json">)([\s\S]*?)(</script>)', self.source):
            data = self.ld(json.loads(m.group(2)))
            self.edits.append((m.start(2), m.end(2), "\n" + json.dumps(data, ensure_ascii=False, indent=1).replace("</", "<\\/") + "\n"))
        out, pos = [], 0
        for start, end, text in sorted(self.edits):
            if start < pos:
                raise ValueError(f"overlapping edits near {self.source[start:start+60]!r}")
            out += [self.source[pos:start], text]
            pos = end
        return "".join(out) + self.source[pos:]


# ---- both languages ---------------------------------------------------
def alternates(slug: str) -> str:
    en = f"{SITE}/{slug}"
    fr = f"{SITE}/fr/{slug}" if slug else f"{SITE}/fr"
    return (f'<link rel="alternate" hreflang="en" href="{en}">\n'
            f'<link rel="alternate" hreflang="fr" href="{fr}">\n'
            f'<link rel="alternate" hreflang="x-default" href="{en}">\n')


def switcher(slug: str, to: str) -> str:
    """A plain link to the same page in the other language. No redirect, no cookie."""
    if to == "fr":
        href, code, label = f"/fr/{slug}" if slug else "/fr", "FR", "Voir cette page en français"
    else:
        href, code, label = f"/{slug}", "EN", "View this page in English"
    return (f'<a href="{href}" class="lang-link" hreflang="{to}" lang="{to}" aria-label="{code}: {label}" '
            f'title="{label}">{code}</a>')


def add_language_links(page: str, slug: str, to: str) -> str:
    page, n = re.subn(r'(<link rel="canonical" [^>]*>\n)', lambda m: m.group(1) + alternates(slug), page, count=1)
    if n != 1:
        raise ValueError(f"{slug or 'home'}: no canonical link to attach hreflang to")
    link = switcher(slug, to)
    # The narrowest phones show the link inside the menu instead (styles: .lang-menu).
    menu = link.replace('class="lang-link"', 'class="lang-menu"')
    menu = re.sub(r">(FR|EN)<", lambda m: ">" + {"FR": "Français", "EN": "English"}[m.group(1)] + "<", re.sub(r' (aria-label|title)="[^"]*"', "", menu))
    page = re.sub(r'(<a href="https://app\.suqyainstitute\.com/login#install-app" class="nav-app">[\s\S]*?</a>)', lambda m: m.group(1) + "\n      " + menu, page, count=1)
    # Marketing pages: beside "Log in". Legal pages: beside their one button.
    page, n = re.subn(r'(\n\s*)(<a href="https://app\.suqyainstitute\.com/login" class="nav-login">)', lambda m: m.group(1) + link + m.group(0), page, count=1)
    if not n:
        page, n = re.subn(r'(\n\s*)(<a href="/apply[^"]*" class="btn btn-gold btn-sm">)', lambda m: m.group(1) + link + m.group(0), page, count=1)
    if n != 1:
        raise ValueError(f"{slug or 'home'}: no place for the language link")
    if to == "fr":
        page = page.replace('<meta property="og:locale" content="en_US">', '<meta property="og:locale" content="en_US">\n<meta property="og:locale:alternate" content="fr_FR">', 1)
    else:
        page = page.replace('<meta property="og:locale" content="fr_FR">', '<meta property="og:locale" content="fr_FR">\n<meta property="og:locale:alternate" content="en_US">', 1)
    return page


def french_slugs(root: pathlib.Path) -> set[str]:
    """Pages that have a French catalog; "" is the home page."""
    names = {p.stem for p in (root / CATALOG).glob("*.json")} - {"common", "same", "app-js"}
    return {"" if n == "home" else n for n in names}


def french_app_js(root: pathlib.Path, home: str) -> tuple[str, str, str]:
    """(English file name, French file name, French source) of the page script."""
    name = re.search(r"/assets/(app\.[0-9a-f]{8}\.js)", home).group(1)
    code = (root / "assets" / name).read_text(encoding="utf-8")
    for english, french in json.loads((root / CATALOG / "app-js.json").read_text(encoding="utf-8")):
        if english not in code:
            raise ValueError(f"app-js.json: not in {name}: {english!r}")
        code = code.replace(english, french)
    digest = hashlib.sha256(code.encode("utf-8")).hexdigest()[:8]
    return name, f"app-fr.{digest}.js", code


def build(root: pathlib.Path, out: pathlib.Path) -> int:
    """Write the French pages and link both languages in `out`. Returns the page count."""
    slugs = french_slugs(root)
    if not slugs:
        return 0
    problems = []
    app_en, app_fr, code = french_app_js(root, (root / "index.html").read_text(encoding="utf-8"))
    (out / "assets" / app_fr).write_text(code, encoding="utf-8", newline="")
    (out / "fr").mkdir()
    for slug in sorted(slugs):
        name = f"{slug or 'index'}.html"
        source = (root / name).read_text(encoding="utf-8")
        cat = Catalog(root, slug)
        page = Page(source, slug, cat, slugs).build().replace(f"/assets/{app_en}", f"/assets/{app_fr}")
        problems += [f"{name}: {text}" for text in cat.missing]
        (out / "fr" / name).write_text(add_language_links(page, slug, "en"), encoding="utf-8", newline="")
        (out / name).write_text(add_language_links(source, slug, "fr"), encoding="utf-8", newline="")
    if problems:
        raise Missing("\n".join(problems))
    return len(slugs)


def main(argv: list[str]) -> int:
    root = pathlib.Path(argv[1]).resolve()
    only = argv[3] if len(argv) > 3 else None
    seen: set[str] = set()
    for path in sorted(root.glob("*.html"), key=lambda p: (p.name != "index.html", p.name)):
        slug = "" if path.stem == "index" else path.stem
        if path.stem == "404" or (only is not None and (slug or "home") != only):
            continue
        cat = Catalog(root, slug)
        cat.entries = dict(cat.entries)
        page = Page(path.read_text(encoding="utf-8"), slug, cat, set())
        try:
            page.build()
        except ValueError as e:
            print(f"!! {path.name}: {e}", file=sys.stderr)
        new = [t for t in cat.missing if t not in seen]
        seen |= set(new)
        print(f"## {slug or 'home'} ({len(new)})")
        for text in new:
            print(json.dumps(text, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
