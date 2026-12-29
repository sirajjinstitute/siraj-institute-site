// The French site (docs/FRENCH_SITE.md): builds dist/ and checks the French
// pages and the links between the two languages.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const SITE = 'https://suqyainstitute.com';
const NOT_PAGES = ['common', 'same', 'app-js'];
const slugs = readdirSync('i18n/fr').map(f => f.replace('.json', '')).filter(s => !NOT_PAGES.includes(s)).map(s => (s === 'home' ? '' : s));
const file = slug => `${slug || 'index'}.html`;
const enUrl = slug => `${SITE}/${slug}`;
const frUrl = slug => (slug ? `${SITE}/fr/${slug}` : `${SITE}/fr`);
const one = (html, re) => (html.match(re) ?? [])[1];
const text = s => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&rsquo;/g, '’').replace(/\s+/g, ' ').trim();
const ldOf = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const sitemap = readFileSync('sitemap.xml', 'utf8');
const pages = {};

before(() => {
  execFileSync('python3', ['.github/scripts/build_site.py', '.'], { stdio: 'pipe' });
  for (const slug of slugs) {
    pages[slug] = { en: readFileSync(`dist/${file(slug)}`, 'utf8'), fr: readFileSync(`dist/fr/${file(slug)}`, 'utf8'), source: readFileSync(file(slug), 'utf8') };
  }
});

test('each French page has its own canonical, both versions list the same hreflang set, and English is the default', () => {
  for (const [slug, { en, fr }] of Object.entries(pages)) {
    assert.match(fr, /<html lang="fr">/, slug);
    assert.match(en, /<html lang="en">/, slug);
    assert.equal(one(fr, /<link rel="canonical" href="([^"]+)">/), frUrl(slug));
    assert.equal(one(en, /<link rel="canonical" href="([^"]+)">/), enUrl(slug));
    const set = html => Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(m => [m[1], m[2]]));
    assert.deepEqual(set(en), { en: enUrl(slug), fr: frUrl(slug), 'x-default': enUrl(slug) });
    assert.deepEqual(set(fr), set(en));
  }
});

test('the visible language link goes to the same page in the other language', () => {
  for (const [slug, { en, fr }] of Object.entries(pages)) {
    assert.match(en, new RegExp(`<a href="${slug ? `/fr/${slug}` : '/fr'}" class="lang-link" hreflang="fr" lang="fr"`), slug);
    assert.match(fr, new RegExp(`<a href="/${slug}" class="lang-link" hreflang="en" lang="en"`), slug);
  }
});

test('the English page changes only by its language links and hreflang', () => {
  for (const [slug, { en, source }] of Object.entries(pages)) {
    const stripped = en.replace(/<link rel="alternate" hreflang[^>]*>\n/g, '')
      .replace(/<meta property="og:locale:alternate" content="fr_FR">\n/, '')
      .replace(/\n\s*<a href="[^"]*" class="lang-(?:link|menu)"[^>]*>[^<]*<\/a>/g, '');
    assert.equal(stripped, source, slug);
  }
});

test('links on a French page stay in French, and an English-only page is marked as English', () => {
  for (const [slug, { fr }] of Object.entries(pages)) {
    for (const m of fr.matchAll(/<a\b[^>]*href="(\/[^"]*)"[^>]*>/g)) {
      if (/class="lang-/.test(m[0])) continue;
      const path = m[1].split(/[?#]/)[0];
      if (path === '/apply') { assert.match(m[1], /^\/apply\?lang=fr/, slug); continue; }
      const target = path.match(/^\/fr(?:\/([a-z0-9-]+))?$/);
      if (target) assert.ok(existsSync(`dist/fr/${file(target[1] ?? '')}`), `${slug}: ${m[1]}`);
      else {
        assert.ok(!slugs.includes(path.slice(1)), `${slug}: ${m[1]} has a French version`);
        assert.match(m[0], /hreflang="en"/, `${slug}: ${m[1]}`);
        assert.ok(existsSync(`dist/${file(path.slice(1))}`), `${slug}: ${m[1]}`);
      }
    }
    for (const m of fr.matchAll(/href="#([A-Za-z][\w-]*)"/g)) if (!/^i-/.test(m[1])) assert.match(fr, new RegExp(`id="${m[1]}"`), `${slug} #${m[1]}`);
  }
});

test('search metadata is French, unique and of a useful length', () => {
  const titles = new Set(); const descriptions = new Set();
  for (const [slug, { en, fr }] of Object.entries(pages)) {
    const title = one(fr, /<title>([^<]+)<\/title>/); const desc = one(fr, /<meta name="description" content="([^"]+)">/);
    assert.notEqual(title, one(en, /<title>([^<]+)<\/title>/), slug);
    assert.ok(text(title).length <= 70, `${slug} title ${text(title).length}`);
    if (desc) assert.ok(desc.length <= 200, `${slug} description ${desc.length}`);
    titles.add(title); if (desc) descriptions.add(desc);
    if (/og:url/.test(fr)) assert.equal(one(fr, /<meta property="og:url" content="([^"]+)">/), frUrl(slug));
    assert.equal((fr.match(/<h1\b/g) ?? []).length, 1, slug);
  }
  assert.equal(titles.size, slugs.length);
});

test('structured data matches the visible French page', () => {
  for (const [slug, { en, fr }] of Object.entries(pages)) {
    const ld = ldOf(fr);
    assert.equal(ld.length, ldOf(en).length, slug);
    const faq = ld.find(d => d['@type'] === 'FAQPage');
    if (faq) {
      const visible = [...fr.matchAll(/<summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p>/g)].map(m => [text(m[1]), text(m[2])]);
      const quoted = s => s.replace(/[«»\u00a0 ]/g, '');
      assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text].map(quoted)), visible.map(v => v.map(quoted)), slug);
    }
    const post = ld.find(d => d['@type'] === 'BlogPosting');
    if (post) { assert.equal(post.inLanguage ?? 'fr', 'fr'); assert.equal(post.url, frUrl(slug)); }
    const crumbs = ld.find(d => d['@type'] === 'BreadcrumbList');
    if (crumbs) assert.equal(crumbs.itemListElement.at(-1).item, frUrl(slug));
    assert.doesNotMatch(JSON.stringify(ld), /aggregateRating|ratingValue|"Review"/);
  }
});

test('prices are the English prices, written the French way', () => {
  for (const [slug, { en, fr }] of Object.entries(pages)) {
    const e = [...text(en.replace(/<script[\s\S]*?<\/script>/g, ' ')).matchAll(/\$(\d+(?:\.\d\d)?)/g)].map(m => Number(m[1])).sort();
    const f = [...text(fr.replace(/<script[\s\S]*?<\/script>/g, ' ')).matchAll(/(\d+(?:,\d\d)?)\u00a0?\s?\$/g)].map(m => Number(m[1].replace(',', '.'))).sort();
    assert.deepEqual(f, e, slug);
  }
});

test('consent and tracking are the same scripts on both versions', () => {
  const scripts = html => [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => !/\/app(-fr)?\./.test(s));
  for (const [slug, { en, fr }] of Object.entries(pages)) {
    assert.deepEqual(scripts(fr), scripts(en), slug);
    for (const id of ['data-consent="accept"', 'data-consent="reject"', 'id="cookieBar"']) assert.equal(fr.includes(id), en.includes(id), `${slug} ${id}`);
  }
});

test('the French page script keeps the pricing rules of the English one', () => {
  const pick = dir => readdirSync('dist/assets').find(f => dir.test(f));
  const en = readFileSync(`dist/assets/${pick(/^app\.[0-9a-f]{8}\.js$/)}`, 'utf8');
  const fr = readFileSync(`dist/assets/${pick(/^app-fr\.[0-9a-f]{8}\.js$/)}`, 'utf8');
  const quote = code => new Function(`${code.split('/* pricing:begin */')[1].split('/* pricing:end */')[0]}; return { quote, packageInfo, durations, money };`)();
  const a = quote(en); const b = quote(fr);
  for (const students of [1, 2, 3, 4]) for (const d of Object.keys(a.durations)) for (const p of a.packageInfo) assert.deepEqual(b.quote(students, d, p), a.quote(students, d, p));
  assert.equal(b.money(1234.5).replace(/\s/g, ' '), '1 234,50 $');
  assert.match(fr, /\/apply\?lang=fr/);
});

test('French pages are routed, sent with the same security headers and listed in the sitemap', () => {
  const csp = source => config.headers.filter(h => h.source === source).flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy')?.value;
  assert.ok(csp('/fr')); assert.equal(csp('/fr'), csp('/'));
  assert.equal(csp('/fr/:page(privacy|terms|refund-policy)'), csp('/:page(privacy|terms|refund-policy)'));
  assert.equal(csp('/fr/:page((?!privacy$|terms$|refund-policy$)[a-z0-9-]+)'), csp('/'));
  assert.ok(config.rewrites.some(r => r.source === '/fr' && r.destination === '/fr/index.html'));
  assert.ok(config.rewrites.some(r => r.source === '/fr/:page([a-z0-9-]+)' && r.destination === '/fr/:page.html'));
  const listed = [...sitemap.matchAll(/<loc>https:\/\/suqyainstitute\.com\/fr(?:\/([a-z0-9-]+))?<\/loc>/g)].map(m => m[1] ?? '').sort();
  assert.deepEqual(listed, [...slugs].sort());
  // No visitor is sent to a language by place or browser setting.
  assert.doesNotMatch(JSON.stringify(config), /accept-language|x-vercel-ip-country/i);
});

test('French copy makes no claim the English site does not: no French-speaking teachers, no testimonials', () => {
  for (const [slug, { fr }] of Object.entries(pages)) {
    assert.doesNotMatch(text(fr), /enseign\w* (?:qui parlent|parlant) français|enseigne en français|cours en français|témoignage/i, slug);
  }
});
