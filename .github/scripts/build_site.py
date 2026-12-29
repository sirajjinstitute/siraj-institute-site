#!/usr/bin/env python3
"""Copy the public site into dist/, and nothing else.

Vercel used to serve this whole repository (outputDirectory "."), so files
that are not part of the website -- CLAUDE.md, docs/, vercel.json, the CI
workflows and scripts, editor tooling -- were downloadable from the live
domain. This script publishes an explicit allowlist instead: anything not
named here is never deployed. A new public file must be added to PUBLIC.

Exit codes: 0 = built, 1 = a listed file or a French text is missing, 2 = usage error.
"""

from __future__ import annotations

import pathlib
import shutil
import sys

import french_site

# Files served from the site root.
PUBLIC = [
    "index.html",
    "404.html",
    "privacy.html",
    "terms.html",
    "refund-policy.html",
    "online-quran-classes-for-kids-uk.html",
    "online-quran-classes-for-kids-usa.html",
    "quran-for-non-arabic-speakers.html",
    "free-quran-trial-class.html",
    "tajweed-for-kids.html",
    "noorani-qaida-online.html",
    "islamic-studies-for-kids.html",
    "teachers.html",
    "online-quran-memorization-hifz.html",
    "online-quran-classes-for-adults.html",
    "female-quran-teacher-online.html",
    "tajweed-rules.html",
    "learn-to-read-quran.html",
    "makharij-al-huruf.html",
    "noorani-qaida.html",
    "blog.html",
    "how-to-choose-an-online-quran-teacher.html",
    "online-quran-classes-cost.html",
    "are-online-quran-classes-safe-for-kids.html",
    "online-quran-classes-vs-madrasah.html",
    "how-many-quran-classes-per-week.html",
    "what-age-should-a-child-start-learning-quran.html",
    "how-long-does-it-take-to-learn-to-read-quran.html",
    "learn-quran-without-speaking-arabic.html",
    "teaching-quran-to-a-child-with-adhd.html",
    "help-child-memorize-quran-at-home.html",
    "robots.txt",
    "llms.txt",
    "sitemap.xml",
    # IndexNow key: lets Bing and other IndexNow engines accept recrawl pings.
    "385bb3ad019a4df3a5ce4096d0786e74.txt",
    "site.webmanifest",
    "favicon.ico",
    "favicon-48x48.png",
    "favicon-96x96.png",
    "favicon-192x192.png",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
]
# Directories copied whole (content-hashed assets and the self-hosted fonts).
PUBLIC_DIRS = ["assets"]


def main(argv: list[str]) -> int:
    root = pathlib.Path(argv[1] if len(argv) > 1 else ".").resolve()
    if not (root / "index.html").is_file():
        print(f"error: no index.html under {root}", file=sys.stderr)
        return 2
    out = root / "dist"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir()

    missing = [name for name in PUBLIC + PUBLIC_DIRS if not (root / name).exists()]
    if missing:
        for name in missing:
            print(f"missing public file: {name}", file=sys.stderr)
        return 1

    for name in PUBLIC:
        shutil.copy2(root / name, out / name)
    for name in PUBLIC_DIRS:
        shutil.copytree(root / name, out / name)

    # French twins at /fr/... and the language links on both versions.
    try:
        french = french_site.build(root, out)
    except (french_site.Missing, ValueError) as error:
        print(f"French site: every text needs a French entry in i18n/fr/ (docs/FRENCH_SITE.md):\n{error}", file=sys.stderr)
        return 1
    print(f"French pages: {french}.")

    count = sum(1 for p in out.rglob("*") if p.is_file())
    print(f"Built dist/: {count} public files.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
