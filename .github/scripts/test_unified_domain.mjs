import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const html = readFileSync('index.html', 'utf8');
const upstream = 'https://siraj-lms.vercel.app';

const appOrigin = 'https://app.suqyainstitute.com';
const accountPrefixes = ['login', 'admin', 'teacher', 'student', 'guardian', 'supervisor', 'coordinator'];

test('public intake stays on the visible host and account paths move to the app host', () => {
  for (const prefix of ['apply', 'jobapp', 'trial']) {
    assert.equal(config.rewrites.find(r => r.source === `/${prefix}`)?.destination, `${upstream}/${prefix}`);
    assert.equal(config.rewrites.find(r => r.source === `/${prefix}/:path*`)?.destination, `${upstream}/${prefix}/:path*`);
  }
  // The installed app is scoped to the app host only, so the marketing host
  // must never proxy account paths (that is what made the app capture links).
  for (const prefix of accountPrefixes) {
    assert.ok(!config.rewrites.some(r => r.source.split('/')[1]?.split(':')[0] === prefix), `${prefix} must not be rewritten`);
    const bare = config.redirects.find(r => r.source === `/${prefix}`);
    assert.equal(bare?.destination, `${appOrigin}/${prefix}`);
    assert.equal(bare?.statusCode, 308);
    assert.equal(config.redirects.find(r => r.source === `/${prefix}/:path*`)?.destination, `${appOrigin}/${prefix}/:path*`);
  }
  const french = { '/fr/index.html': '/fr', '/fr/:page([a-z0-9-]+).html': '/fr/:page', '/fr/apply': '/apply?lang=fr' };
  for (const r of config.redirects) {
    if (r.destination.startsWith(appOrigin)) continue;
    if (/^\/[a-z0-9-]*\.html$/.test(r.source)) continue; // .html duplicates, tested below
    if (french[r.source] === r.destination) continue; // French pages, local paths only
    assert.ok(r.has?.some(h => h.type === 'host'), `${r.source} must be host-conditioned`);
    assert.ok(r.destination.startsWith('https://suqyainstitute.com/'));
  }
  assert.equal((html.match(/href="https:\/\/app\.suqyainstitute\.com\/login"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /href="\/login/);
  assert.doesNotMatch(html, /https:\/\/siraj-lms\.vercel\.app/);
});

test('framework assets, lesson figures and API calls have their own upstream routes', () => {
  for (const prefix of ['_next', 'brand', 'curriculum', 'api']) {
    assert.equal(config.rewrites.find(r => r.source === `/${prefix}/:path*`)?.destination,
      `${upstream}/${prefix}/:path*`);
  }
  // No catch-all that would accidentally take over the marketing document/assets.
  assert.ok(config.rewrites.every(r => !['/', '/:path*', '/assets/:path*'].includes(r.source)));
  // The only local rewrites are the static legal pages, the parent guides, the blog and the French pages.
  const local = { '/fr': '/fr/index.html', '/fr/:page([a-z0-9-]+)': '/fr/:page.html', '/privacy': '/privacy.html', '/terms': '/terms.html', '/refund-policy': '/refund-policy.html' };
  for (const slug of ['online-quran-classes-for-kids-uk', 'online-quran-classes-for-kids-usa', 'quran-for-non-arabic-speakers',
    'free-quran-trial-class', 'tajweed-for-kids', 'noorani-qaida-online', 'islamic-studies-for-kids', 'teachers',
    'tajweed-rules', 'noorani-qaida', 'learn-to-read-quran', 'makharij-al-huruf',
    'online-quran-memorization-hifz', 'online-quran-classes-for-adults', 'female-quran-teacher-online',
    'blog', 'how-to-choose-an-online-quran-teacher',
    'online-quran-classes-cost', 'are-online-quran-classes-safe-for-kids', 'online-quran-classes-vs-madrasah', 'how-many-quran-classes-per-week', 'what-age-should-a-child-start-learning-quran', 'how-long-does-it-take-to-learn-to-read-quran', 'learn-quran-without-speaking-arabic', 'teaching-quran-to-a-child-with-adhd', 'help-child-memorize-quran-at-home']) local[`/${slug}`] = `/${slug}.html`;
  assert.ok(config.rewrites.every(r => r.destination.startsWith(upstream + '/') || local[r.source] === r.destination));
});

test('marketing microphone/camera restrictions and report-only CSP do not blanket the LMS', () => {
  for (const entry of config.headers) {
    if (entry.headers.some(h => ['Permissions-Policy', 'Content-Security-Policy-Report-Only'].includes(h.key))) {
      assert.ok(['/', '/index.html', '/:page(privacy|terms|refund-policy)'].includes(entry.source) || entry.source.startsWith('/:page(online-quran-classes') || /^\/fr(\/:page\(|$)/.test(entry.source));
    }
  }
  const common = config.headers.find(h => h.source === '/(.*)').headers;
  assert.ok(common.some(h => h.key === 'Content-Security-Policy' && h.value.includes("frame-ancestors 'self'")));
  assert.ok(common.some(h => h.key === 'X-Content-Type-Options' && h.value === 'nosniff'));
  assert.ok(!config.headers.some(h => h.source.includes('api') && h.headers.some(v => v.key === 'Cache-Control' && /public|immutable/.test(v.value))));
});

test('private portals and API responses opt out of search indexing', () => {
  const rule = config.headers.find(r => r.headers.some(h => h.key === 'X-Robots-Tag'));
  assert.ok(rule);
  for (const role of ['jobapp', 'admin', 'teacher', 'student', 'guardian', 'supervisor', 'coordinator', 'api']) {
    assert.ok(rule.source.includes(role));
  }
  assert.equal(rule.headers[0].value, 'noindex, nofollow');
});

test('the proxied /apply page can load its ad-pixel loader', () => {
  // /apply (served by the LMS) loads "/ad-pixels-loader.js" with a relative
  // path; without this rewrite it is a 404 here and no pixel runs on /apply.
  assert.equal(config.rewrites.find(r => r.source === '/ad-pixels-loader.js')?.destination,
    `${upstream}/ad-pixels-loader.js`);
});

test('the marketing host is not installable as the portal app', () => {
  // The portal manifest (scope "/") lives on the app host only; serving it
  // here made the installed app capture every link to the marketing site.
  for (const source of ['/manifest.webmanifest', '/sw.js']) {
    assert.ok(!config.rewrites.some(r => r.source === source), `${source} must not be proxied`);
  }
  assert.equal(config.rewrites.find(r => r.source === '/app-icons/:path*')?.destination, `${upstream}/app-icons/:path*`);
  assert.match(html, /<link rel="manifest" href="\/site\.webmanifest">/);
  assert.doesNotMatch(html, /\/manifest\.webmanifest/);
  assert.doesNotMatch(html, /install\.[0-9a-f]{8}\.js|installAppDialog|data-install-app/);
  assert.equal((html.match(/href="https:\/\/app\.suqyainstitute\.com\/login#install-app"/g) ?? []).length, 3);
});

test('every .html twin of a public page redirects (308) to its one clean URL', () => {
  const pages = config.rewrites.filter(r => r.destination === `${r.source}.html`);
  assert.ok(pages.length >= 11);
  for (const page of pages) {
    const r = config.redirects.find(x => x.source === page.destination);
    assert.equal(r?.destination, page.source, `${page.destination} must redirect`);
    assert.equal(r?.statusCode, 308);
    assert.equal(r?.has, undefined);
  }
  const home = config.redirects.find(x => x.source === '/index.html');
  assert.equal(home?.destination, '/');
  assert.equal(home?.statusCode, 308);
  // A clean URL must never redirect, or it would loop with its rewrite.
  for (const page of pages) assert.ok(!config.redirects.some(x => x.source === page.source));
});
