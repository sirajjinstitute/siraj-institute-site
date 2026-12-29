# French version of the site

Owner Decision (2026-12-29): every page of the site has a French version, on its
own address under `/fr`, with a language link at the top of both versions.

## How it works

- The English HTML files stay the only source of markup. `build_site.py` calls
  `french_site.py`, which writes `dist/fr/<slug>.html` for every page that has a
  catalog in `i18n/fr/<slug>.json` (`home.json` is the home page, served at `/fr`).
- Addresses keep the English slug: `/tajweed-for-kids` and `/fr/tajweed-for-kids`.
- The build adds hreflang (`en`, `fr`, `x-default` = English) and the language
  link to both versions. They are not in the source files. The English page
  changes by nothing else (tested).
- French pages have their own canonical, title, description, Open Graph text,
  structured data and WhatsApp message; links stay in French. `/apply` is linked as
  `/apply?lang=fr`, which the platform reads (Suqya-LMS, `docs/family-admissions.md`).
- The page script is translated from `i18n/fr/app-js.json` into `app-fr.<hash>.js`;
  pricing rules, analytics events and consent code are the same code.
- Nobody is redirected by country or browser language.

## Editing

**Changing an English text needs its French entry in the same PR.** Otherwise the
build stops and prints the missing text, so a French page never shows an old price
or a mix of languages. To list what is missing:

    python3 .github/scripts/french_site.py . --missing [slug|home]

- `common.json`: texts used by several pages. `<slug>.json`: one page's texts, and
  wins over `common.json`. `same.json`: texts identical in French (names).
- `<1>…</1>` and `<2/>` stand for the inline markup of the English text (a link, an
  icon, an Arabic word). Keep each number exactly once; the order may change.
- `"text @sm"` is the short form for small buttons.
- Write a plain space before `: ; ! ? %` and inside `« »`; the build makes it no-break.
- A new French page: add its catalog, its `/fr/...` line in `sitemap.xml`. Routing,
  headers and links need nothing.

## Content rules

- Same facts, prices and offers as the English page, nothing added. Prices are in US
  dollars, written `14,99 $`.
- No page says lessons are taught in French until the owner confirms the French track
  is open. What the English pages say about teachers' English is translated as is.
- Qur'an text is never translated by us: quote a published French translation, by name.
- The guides that reproduce a book (`tajweed-rules`, `makharij-al-huruf`,
  `learn-to-read-quran`) need the author's permission for a French translation. Until
  then French pages link to the English version, marked `hreflang="en"`.

Checks: `node --test .github/scripts/test_french_site.mjs`
