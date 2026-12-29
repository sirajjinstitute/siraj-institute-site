"""Shrink the CSS and JS of dist/, leaving the readable sources untouched.

Called by build_site.py on the finished dist/. It only drops what a browser
ignores (comments, indentation, spare spaces), so names, order and values stay
as written: no renaming, no rewriting, no dependency. Each changed file gets a
new content hash in its name and every page is pointed at it, because assets/
is served as immutable and a CDN would otherwise keep the old bytes.

The analytics and tag scripts are left exactly as they are: ad measurement is
not worth touching for a few hundred bytes.

A script is shipped shrunk only if Node still parses it; if anything looks
off, the original file goes out instead.
"""

from __future__ import annotations

import hashlib
import pathlib
import re
import shutil
import subprocess

HASHED = re.compile(r"^(.+)\.[0-9a-f]{8}(\.(?:css|js))$")
UNTOUCHED = ("analytics.", "gtm.")
CSS_TOKEN = re.compile(r"""/\*.*?\*/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)'"]*\)|\s+|[^\s"'/u]+|.""", re.S)


def css(text: str) -> str:
    """Drop comments, collapse white space, trim it around { } ; and ,"""
    out: list[str] = []
    for token in CSS_TOKEN.findall(text):
        space = token.isspace() or token.startswith("/*")
        if not space:
            if out and out[-1] == " " and token[0] in "{};,":
                out.pop()
            out.append(token)
        elif out and out[-1] != " " and out[-1][-1] not in "{};,":
            out.append(" ")
    return "".join(out).strip() + "\n"


def js(text: str) -> str | None:
    """Drop comments that fill whole lines, blank lines and indentation.

    Line breaks stay, so automatic semicolons are unaffected. Text inside a
    template literal is never touched. None means the scan lost its place.
    """
    keep = bytearray(b"\1" * len(text))
    stack: list[str] = []  # "`" inside a template, "{" inside a ${...} or a block
    i, n = 0, len(text)
    code = ""  # last characters of real code, to tell a regex from a division
    line_start = True
    while i < n:
        c = text[i]
        if stack and stack[-1] == "`":
            if c == "\\":
                i += 2
            elif c == "`":
                stack.pop()
                code = "`"
                i += 1
            elif text.startswith("${", i):
                stack.append("{")
                code = "{"
                i += 2
            else:
                i += 1
            line_start = False
            continue
        if c == "\n":
            if line_start:
                keep[i] = 0
            line_start = True
            i += 1
            continue
        if c in " \t":
            if line_start:
                keep[i] = 0
            i += 1
            continue
        if text.startswith(("//", "/*"), i):
            end = text.find("\n", i) if text[i + 1] == "/" else text.find("*/", i) + 2
            if end < i + 2:
                if text[i + 1] == "*":
                    return None
                end = n
            rest = text.find("\n", end)
            rest = n if rest < 0 else rest
            if line_start and not text[end:rest].strip():
                for k in range(i, rest):
                    keep[k] = 0
                i = rest
            else:
                line_start = False
                i = end
            continue
        line_start = False
        if c in "\"'" or (c == "/" and (not code or code[-1] in "(,=:[!&|?{};>+-*%~^" or re.search(r"\b(return|typeof|case)$", code))):
            in_class = False
            i += 1
            while i < n and (text[i] != c or in_class):
                if text[i] == "\n":
                    return None
                if text[i] == "\\":
                    i += 1
                elif c == "/" and text[i] in "[]":
                    in_class = text[i] == "["
                i += 1
            code = "0"
            i += 1
            continue
        if c == "`" or c == "{":
            stack.append(c)
        elif c == "}":
            if not stack:
                return None
            stack.pop()
        code = (code + c)[-12:]
        i += 1
    if stack:
        return None
    return "".join(ch for ch, k in zip(text, keep) if k)


def parses(path: pathlib.Path) -> bool:
    node = shutil.which("node")
    return bool(node) and subprocess.run([node, "--check", str(path)], capture_output=True).returncode == 0


def run(dist: pathlib.Path) -> tuple[int, int]:
    """Shrink dist/assets/*.css and *.js; return (files, bytes saved)."""
    renamed: dict[str, str] = {}
    saved = 0
    for path in sorted((dist / "assets").iterdir()):
        name = HASHED.match(path.name)
        if not name or path.name.startswith(UNTOUCHED):
            continue
        before = path.read_text(encoding="utf-8")
        after = css(before) if path.suffix == ".css" else js(before)
        if after is None or len(after) >= len(before):
            print(f"minify: {path.name} left as it is")
            continue
        data = after.encode("utf-8")
        target = path.with_name(f"{name[1]}.{hashlib.sha256(data).hexdigest()[:8]}{name[2]}")
        target.write_bytes(data)
        if path.suffix == ".js" and not parses(target):
            print(f"minify: {path.name} left as it is (the shrunk copy did not parse)")
            target.unlink()
            continue
        path.unlink()
        renamed[f"/assets/{path.name}"] = f"/assets/{target.name}"
        saved += len(before.encode("utf-8")) - len(data)
    for page in dist.rglob("*.html"):
        text = page.read_text(encoding="utf-8")
        new = re.sub(r"/assets/[A-Za-z0-9._-]+", lambda m: renamed.get(m[0], m[0]), text)
        if new != text:
            page.write_text(new, encoding="utf-8")
    return len(renamed), saved
