import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Informational learning guides (organic search). They reuse the parent-guide
// template but carry an Article, not a sales page, so they have their own checks.
const SLUGS = ['tajweed-rules', 'noorani-qaida', 'learn-to-read-quran', 'makharij-al-huruf'];
const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const home = readFileSync('index.html', 'utf8');
const build = readFileSync('.github/scripts/build_site.py', 'utf8');
const sitemap = readFileSync('sitemap.xml', 'utf8');
const llms = readFileSync('llms.txt', 'utf8');
const pages = Object.fromEntries(SLUGS.map(s => [s, readFileSync(`${s}.html`, 'utf8')]));
const one = (html, re) => (html.match(re) ?? [])[1];
const text = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
const ldOf = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));

test('each guide is published, routed, redirected from .html, under the guide CSP, in the sitemap and llms.txt', () => {
  const guideHeaders = config.headers.find(h => h.source.startsWith('/:page(online-quran-classes'));
  for (const slug of SLUGS) {
    assert.ok(build.includes(`"${slug}.html"`), slug);
    assert.ok(config.rewrites.some(r => r.source === `/${slug}` && r.destination === `/${slug}.html`), slug);
    const r = config.redirects.find(x => x.source === `/${slug}.html`);
    assert.equal(r?.destination, `/${slug}`);
    assert.equal(r?.statusCode, 308);
    assert.match(guideHeaders.source, new RegExp(`\\|${slug}[|)]`));
    assert.ok(sitemap.includes(`<loc>https://suqyainstitute.com/${slug}</loc>`), slug);
    assert.ok(llms.includes(`https://suqyainstitute.com/${slug})`), slug);
    assert.match(home, new RegExp(`<a href="/${slug}">`), `home links ${slug}`);
  }
});

test('unique search metadata, one H1, an Article and a breadcrumb that end on the page', () => {
  const titles = new Set();
  for (const [slug, html] of Object.entries(pages)) {
    const title = one(html, /<title>([^<]+)<\/title>/);
    const desc = one(html, /<meta name="description" content="([^"]+)">/);
    assert.ok(title && title.length <= 65, `${slug} title ${title?.length}`);
    assert.ok(desc && desc.length >= 120 && desc.length <= 200, `${slug} description ${desc?.length}`);
    titles.add(title);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://suqyainstitute\\.com/${slug}">`));
    assert.match(html, new RegExp(`<meta property="og:url" content="https://suqyainstitute\\.com/${slug}">`));
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.doesNotMatch(html, /tajweed-for-kids"[^>]*aria-current|aria-current="page">Tajweed for kids/);
    const ld = ldOf(html);
    const article = ld.find(d => d['@type'] === 'Article');
    assert.equal(article.url, `https://suqyainstitute.com/${slug}`);
    assert.equal(ld.find(d => d['@type'] === 'BreadcrumbList').itemListElement.at(-1).item, article.url);
    assert.doesNotMatch(html, /aggregateRating|"Review"|ratingValue|\$\d/);
  }
  assert.equal(titles.size, SLUGS.length);
});

test('the FAQ schema is exactly the visible FAQ', () => {
  for (const [slug, html] of Object.entries(pages)) {
    const faq = ldOf(html).find(d => d['@type'] === 'FAQPage');
    const visible = [...one(html, /<div class="faq-list reveal">([\s\S]*?)<\/div>/)
      .matchAll(/<summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p>/g)].map(m => [text(m[1]), text(m[2])]);
    assert.ok(visible.length >= 3, slug);
    assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), visible, slug);
  }
});

test('same safety rules as the other guides: no inline script or style, official WhatsApp only', () => {
  for (const [slug, html] of Object.entries(pages)) {
    assert.doesNotMatch(html, /\sstyle="|\son[a-z]+="|javascript:/i, slug);
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (m[2].trim()) assert.match(m[1], /type="application\/ld\+json"/, slug);
    }
    assert.equal((html.match(/wa\.me\/201032032598\?/g) ?? []).length, 3, slug);
    for (const m of html.matchAll(/<span class="ar"([^>]*)>/g)) assert.match(m[1], /lang="ar"/, slug);
  }
});

test('curriculum credit and book rights: the Tajweed author is named, and no copyrighted primer is named or reproduced', () => {
  assert.match(pages['tajweed-rules'], /Shaykha Dina Essam/);
  assert.match(pages['noorani-qaida'], /Sheikh Noor Muhammad Haqqani/);
  const based = { 'tajweed-rules': 'Shaykha Dina Essam', 'noorani-qaida': 'Sheikh Noor Muhammad Haqqani', 'learn-to-read-quran': 'Shaykha Dina Essam', 'makharij-al-huruf': 'Shaykha Dina Essam' };
  for (const [slug, html] of Object.entries(pages)) {
    assert.match(html, /<strong>Credit:<\/strong>/, `${slug} shows a visible credit`);
    assert.equal(ldOf(html).find(d => d['@type'] === 'Article').isBasedOn.author.name, based[slug]);
  }
  for (const html of Object.values(pages)) {
    assert.doesNotMatch(html, /darussalam|nur al-bayan|baghdadiyya/i);
    assert.doesNotMatch(html, /\.pdf\b|\.docx\b/i);
  }
});

test('each Jannat Al Quran page carries every lesson of its book, with its page, under the author\'s copyright', () => {
  for (const [slug, book, count] of [['learn-to-read-quran', 1, 39], ['tajweed-rules', 2, 46], ['makharij-al-huruf', 3, 68]]) {
    const html = pages[slug];
    const ids = [...html.matchAll(new RegExp(`<article class="bk-lesson" id="(b${book}-\\d{2})">`, 'g'))].map(m => m[1]);
    assert.equal(ids.length, count, slug);
    assert.equal(new Set(ids).size, count, slug);
    assert.equal((html.match(new RegExp(`<p class="bk-src">Book ${book}, pages? \\d+`, 'g')) ?? []).length, count, slug);
    assert.match(html, /published here with the author’s permission\. © Shaykha Dina Essam\./, slug);
    assert.doesNotMatch(html, /\{[a-z]:|\[\[|\]\]/, `${slug}: no raw markup`);
    for (const m of html.matchAll(/<div class="bk-scroll"([^>]*)>/g)) assert.match(m[1], /tabindex="0" role="region" aria-label="[^"]+"/, slug);
    for (const m of html.matchAll(/<img\b([^>]*)>/g)) if (/bk-fig|\/assets\/b\d-/.test(m[1])) assert.match(m[1], /alt="[^"]{20,}" loading="lazy"/, slug);
  }
});
