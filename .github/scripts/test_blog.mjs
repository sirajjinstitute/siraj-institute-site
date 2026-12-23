import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The blog: an index page and articles that answer parents' questions.
// Same safety and truthfulness rules as the parent guides.
const ARTICLES = ['how-to-choose-an-online-quran-teacher', 'online-quran-classes-cost', 'are-online-quran-classes-safe-for-kids', 'online-quran-classes-vs-madrasah', 'how-many-quran-classes-per-week', 'what-age-should-a-child-start-learning-quran', 'how-long-does-it-take-to-learn-to-read-quran', 'learn-quran-without-speaking-arabic', 'teaching-quran-to-a-child-with-adhd', 'help-child-memorize-quran-at-home'];
const SLUGS = ['blog', ...ARTICLES];
const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const home = readFileSync('index.html', 'utf8');
const build = readFileSync('.github/scripts/build_site.py', 'utf8');
const sitemap = readFileSync('sitemap.xml', 'utf8');
const llms = readFileSync('llms.txt', 'utf8');
const pages = Object.fromEntries(SLUGS.map(s => [s, readFileSync(`${s}.html`, 'utf8')]));
const one = (html, re) => (html.match(re) ?? [])[1];
const text = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
const ldOf = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));

test('blog pages are published, routed, redirected from .html, under the guide CSP, in the sitemap, llms.txt and linked from home', () => {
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
    if (slug === 'blog' || slug === ARTICLES[0]) assert.match(home, new RegExp(`<a href="/${slug}">`), `home links ${slug}`);
  }
  for (const a of ARTICLES) assert.match(pages.blog, new RegExp(`<a href="/${a}">`), `blog lists ${a}`);
});

test('unique search metadata, one H1, breadcrumbs that end on the page', () => {
  const titles = new Set(); const descs = new Set();
  for (const [slug, html] of Object.entries(pages)) {
    const title = one(html, /<title>([^<]+)<\/title>/);
    const desc = one(html, /<meta name="description" content="([^"]+)">/);
    assert.ok(title && title.length <= 65, `${slug} title ${title?.length}`);
    assert.ok(desc && desc.length >= 120 && desc.length <= 200, `${slug} description ${desc?.length}`);
    titles.add(title); descs.add(desc);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://suqyainstitute\\.com/${slug}">`));
    assert.match(html, new RegExp(`<meta property="og:url" content="https://suqyainstitute\\.com/${slug}">`));
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, slug);
    assert.equal(ldOf(html).find(d => d['@type'] === 'BreadcrumbList').itemListElement.at(-1).item, `https://suqyainstitute.com/${slug}`);
    assert.doesNotMatch(JSON.stringify(ldOf(html)), /aggregateRating|ratingValue|"Review"/);
  }
  assert.equal(titles.size, SLUGS.length);
  assert.equal(descs.size, SLUGS.length);
});

test('each article is a BlogPosting in the Suqya Blog, and its FAQ schema is exactly the visible FAQ', () => {
  for (const slug of ARTICLES) {
    const html = pages[slug];
    const post = ldOf(html).find(d => d['@type'] === 'BlogPosting');
    assert.equal(post.url, `https://suqyainstitute.com/${slug}`);
    assert.equal(post.isPartOf.url, 'https://suqyainstitute.com/blog');
    assert.equal(post.headline, text(one(html, /<h1[^>]*>([\s\S]*?)<\/h1>/)));
    const listed = ldOf(pages.blog).find(d => d['@type'] === 'Blog').blogPost.find(p => p.url === post.url);
    assert.equal(listed?.datePublished, post.datePublished);
    const faq = ldOf(html).find(d => d['@type'] === 'FAQPage');
    const visible = [...one(html, /<div class="faq-list reveal">([\s\S]*?)<\/div>/)
      .matchAll(/<summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p>/g)].map(m => [text(m[1]), text(m[2])]);
    assert.ok(visible.length >= 3, slug);
    assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), visible, slug);
  }
});

test('no inline script or style, official WhatsApp only, and every in-page link points to a real target', () => {
  for (const [slug, html] of Object.entries(pages)) {
    assert.doesNotMatch(html, /\sstyle="|\son[a-z]+="|javascript:/i, slug);
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (m[2].trim()) assert.match(m[1], /type="application\/ld\+json"/, slug);
    }
    for (const m of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) assert.match(m[0], /rel="[^"]*noopener/, slug);
    assert.equal((html.match(/wa\.me\/201032032598\?/g) ?? []).length, 3, slug);
    for (const m of html.matchAll(/href="#([a-z-]+)"/g)) assert.match(html, new RegExp(`id="${m[1]}"`), `${slug} #${m[1]}`);
    for (const m of html.matchAll(/href="\/([a-z0-9-]+)"/g)) {
      const target = m[1];
      if (target === 'apply') continue;
      assert.ok(build.includes(`"${target}.html"`), `${slug} links /${target}, which is published`);
    }
  }
});

test('owner-confirmed facts only: no testimonials, background checks or recorded-lesson claims, and only published prices', () => {
  for (const [slug, html] of Object.entries(pages)) {
    const copy = text(html);
    assert.doesNotMatch(copy, /\bDBS\b|background[- ]check|lessons are recorded|recorded lessons|testimonial/i, slug);
    for (const m of copy.matchAll(/\$\d+(?:\.\d+)?/g)) assert.ok(home.includes(m[0]), `${slug}: ${m[0]} is on the home page`);
  }
});
