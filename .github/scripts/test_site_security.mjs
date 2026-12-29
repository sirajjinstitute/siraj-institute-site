import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const html = readFileSync('index.html', 'utf8');
const notFound = readFileSync('404.html', 'utf8');
const build = readFileSync('.github/scripts/build_site.py', 'utf8');

// A source may appear in several header rules; search them all.
const headerFor = (source, key) => config.headers
  .filter(h => h.source === source)
  .flatMap(h => h.headers)
  .find(h => h.key === key)?.value;

test('only the allowlisted site is published, never the repository', () => {
  assert.equal(config.outputDirectory, 'dist');
  assert.match(config.buildCommand, /build_site\.py/);
  // Checks run before the copy, so a failing check stops the deploy.
  assert.ok(config.buildCommand.indexOf('verify_asset_hashes') < config.buildCommand.indexOf('build_site'));
  assert.ok(config.buildCommand.indexOf('scan_secrets') < config.buildCommand.indexOf('build_site'));
  for (const internal of ['CLAUDE.md', 'docs', 'vercel.json', '.github', '.claude']) {
    assert.ok(!build.includes(`"${internal}"`), `${internal} must not be published`);
  }
});

test('the landing page enforces a strict CSP', () => {
  for (const source of ['/', '/index.html']) {
    const csp = headerFor(source, 'Content-Security-Policy');
    assert.ok(csp, `${source} has an enforced CSP`);
    assert.equal(headerFor(source, 'Content-Security-Policy-Report-Only'), undefined);
    for (const directive of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "object-src 'none'",
      "base-uri 'none'", "frame-ancestors 'self'", "form-action 'none'", "frame-src 'none'"]) {
      assert.ok(csp.includes(directive), `${source}: ${directive}`);
    }
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|youtube/);
    assert.equal(headerFor(source, 'Cross-Origin-Opener-Policy'), 'same-origin');
  }
});

test('the pages need no inline script or style, so the CSP cannot break them', () => {
  for (const page of [html, notFound]) {
    assert.doesNotMatch(page, /\sstyle="/);
    assert.doesNotMatch(page, /\son[a-z]+="/);
    assert.doesNotMatch(page, /javascript:/i);
    // Only JSON-LD data blocks may be inline; they are never executed.
    for (const m of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (m[2].trim()) assert.match(m[1], /type="application\/ld\+json"/);
    }
  }
});

test('every external link opened in a new tab cannot reach back to this page', () => {
  for (const m of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
    assert.match(m[0], /rel="[^"]*noopener[^"]*"/);
  }
});

test('search metadata is complete and consistent', () => {
  assert.match(html, /<link rel="canonical" href="https:\/\/suqyainstitute\.com\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/suqyainstitute\.com\/assets\/og-cover\.[0-9a-f]{8}\.jpg">/);
  assert.match(html, /<meta property="og:image:width" content="1200">/);
  assert.match(notFound, /<meta name="robots" content="noindex">/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const org = ld.find(d => d['@type'] === 'EducationalOrganization');
  // The profile links must be Suqya's real handles (checked against YouTube and Instagram on 2026-12-20).
  assert.ok(org.sameAs.includes('https://www.youtube.com/@suqyainstitute'), 'sameAs has the real YouTube handle');
  assert.ok(org.sameAs.includes('https://www.instagram.com/suqyainstitute'), 'sameAs has the real Instagram handle');
  for (const page of readdirSync('.').filter(f => f.endsWith('.html'))) {
    const text = readFileSync(page, 'utf8');
    assert.doesNotMatch(text, /@syqyainstitute/, `${page} has no misspelled YouTube handle`);
    assert.doesNotMatch(text, /instagram\.com\/suqyainst(?!itute)/, `${page} has no old Instagram handle`);
  }
  // The schema's profile links must be the ones the footer shows.
  for (const url of org.sameAs) {
    const handle = url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '');
    assert.ok(html.includes(handle), `${url} also appears on the page`);
  }
});

test('the Privacy Policy and Terms pages are published, routed, linked and locked down', () => {
  for (const page of ['privacy', 'terms', 'refund-policy']) {
    const file = readFileSync(`${page}.html`, 'utf8');
    assert.ok(build.includes(`"${page}.html"`), `${page}.html is in the publish allowlist`);
    assert.ok(config.rewrites.some(r => r.source === `/${page}` && r.destination === `/${page}.html`), `/${page} is routed`);
    assert.match(html, new RegExp(`<a href="/${page}">`), `the home page footer links /${page}`);
    assert.match(file, new RegExp(`<link rel="canonical" href="https://suqyainstitute\\.com/${page}">`));
    // The legal pages load only the consent-gated GTM asset and the ad-pixel loader (both wait for Accept); no inline script.
    assert.deepEqual([...file.matchAll(/<script\b[^>]*>/g)].map(m => m[0].replace(/gtm\.[0-9a-f]{8}\.js/, 'gtm.HASH.js')), ['<script src="/assets/gtm.HASH.js" defer>', '<script src="https://app.suqyainstitute.com/ad-pixels-loader.js" defer>']);
    assert.doesNotMatch(file, /\sstyle="|\son[a-z]+="|javascript:/i);
    const csp = headerFor('/:page(privacy|terms|refund-policy)', 'Content-Security-Policy');
    assert.doesNotMatch(csp, /script-src[^;]*'(self|unsafe-inline|unsafe-eval)'/);
    assert.match(csp, /script-src [^;]*https:\/\/app\.suqyainstitute\.com/);
    assert.match(csp, /default-src 'self'/);
    assert.equal(headerFor('/:page(privacy|terms|refund-policy)', 'Cross-Origin-Opener-Policy'), 'same-origin');
  }
});

test('the legal pages ship with no unfilled owner placeholder', () => {
  for (const page of ['privacy', 'terms', 'refund-policy']) {
    assert.doesNotMatch(readFileSync(`${page}.html`, 'utf8'), /OWNER TO CONFIRM|class="todo"/, `${page}.html`);
  }
});

test('the site publishes only the official WhatsApp number', () => {
  const app = readdirSync('assets').filter(f => /^app\.[0-9a-f]{8}\.js$/.test(f)).map(f => readFileSync(`assets/${f}`, 'utf8')).join('\n');
  for (const text of [html, notFound, app]) assert.doesNotMatch(text, /1004751455|100[ -]475[ -]1455/);
  assert.equal((html.match(/wa\.me\/201032032598\?/g) ?? []).length, 3);
  assert.match(app, /const waNumber = '201032032598';/);
});

test('Google Advanced Consent Mode: GA4 cookieless until Accept, GTM only after Accept, and every page asks (owner 2026-12-23)', () => {
  const read = (re) => readdirSync('assets').filter(f => re.test(f)).map(f => readFileSync(`assets/${f}`, 'utf8'));
  const analytics = read(/^analytics\.[0-9a-f]{8}\.js$/);
  const gtm = read(/^gtm\.[0-9a-f]{8}\.js$/);
  assert.equal(analytics.length, 1);
  assert.equal(gtm.length, 1);
  const js = analytics[0];
  // GA4 starts for every visitor, but only after the denied defaults; "granted" only via grantAll (Accept).
  const start = js.indexOf('function startAnalytics');
  assert.ok(start > 0 && js.indexOf('googletagmanager.com') > start);
  assert.match(js, /if \(choice === 'granted'\) grantAll\(\);\n\s+else startAnalytics\(\);/);
  assert.equal((js.match(/consentUpdate\('granted'\)/g) ?? []).length, 1);
  assert.ok(js.indexOf("consentUpdate('granted')") > js.indexOf('function grantAll'));
  assert.match(js, /gtag\('set', 'ads_data_redaction', true\)/);
  // Consent Mode v2 defaults go out before anything else, denied for all four signals.
  const defaults = js.indexOf("gtag('consent', 'default'");
  assert.ok(defaults > 0 && defaults < start);
  for (const k of ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization']) assert.match(js, new RegExp(`${k}: 'denied'`));
  // Accept sets the shared cookie the app's pixel loader reads, then tells GTM and the loader.
  assert.match(js, /var ADS_COOKIE = 'suqya_ads_consent';/);
  assert.match(js, /Domain=\.suqyainstitute\.com/);
  assert.match(js, /new Event\('suqya:consent-granted'\)/);
  assert.doesNotMatch(js, /data-consent.*ok/);
  // GTM waits for the same choice.
  assert.match(gtm[0], /getItem\('suqya-analytics-consent'\)/);
  assert.match(gtm[0], /if \(choice === 'granted'\) load\(\);\n\s+else w\.addEventListener\('suqya:consent-granted', load, \{ once: true \}\);/);
  // Every page that loads analytics.js offers Reject and Accept, never a bare OK.
  for (const f of readdirSync('.').filter(f => f.endsWith('.html'))) {
    const page = readFileSync(f, 'utf8');
    if (!/\/assets\/analytics\.[0-9a-f]{8}\.js/.test(page)) continue;
    assert.match(page, /<div class="cookie-bar" id="cookieBar"[^>]*hidden>/, f);
    assert.match(page, /data-consent="reject">Reject<\/button>/, f);
    assert.match(page, /data-consent="accept">Accept<\/button>/, f);
    assert.doesNotMatch(page, /data-consent="ok"/, f);
    assert.match(page, /id="cookieSettings"[^>]*>Cookie settings<\/button>/, f);
    // Short, plain banner text (owner 2026-12-29); the details live in the Privacy Policy it links to.
    assert.match(page, /<p>We use cookies to measure our ads\. <a href="\/privacy#cookies">Privacy Policy<\/a><\/p>/, f);
    assert.doesNotMatch(page, /scrambled \(hashed\)/, f);
    assert.doesNotMatch(page, /Is that OK\?/, f);
  }
  const privacy = readFileSync('privacy.html', 'utf8');
  assert.match(privacy, /Meta, TikTok and Snapchat load only after you press &ldquo;Accept&rdquo;/);
  assert.match(privacy, /they set no cookies and send nothing that identifies you or your device/);
  assert.match(privacy, /id="enhanced-conversions"/);
  assert.match(privacy, /never send Meta, TikTok or Snapchat your name, email, phone number or any information about your child/);
  assert.doesNotMatch(privacy, /These pixels run for every visitor/);
  assert.doesNotMatch(privacy, /We never send them your name, email, phone number/, 'no line may still say ad platforms never get the (hashed) email / phone');
});
