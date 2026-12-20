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
    // The only script on the legal pages is the ad-pixel loader from the app domain; no inline script.
    assert.deepEqual([...file.matchAll(/<script\b[^>]*>/g)].map(m => m[0]), ['<script src="https://app.suqyainstitute.com/ad-pixels-loader.js" defer>']);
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

test('Google Analytics runs for every visitor behind one restore flag, and the home page bar is an informational notice', () => {
  const analytics = readdirSync('assets').filter(f => /^analytics\.[0-9a-f]{8}\.js$/.test(f)).map(f => readFileSync(`assets/${f}`, 'utf8'));
  assert.equal(analytics.length, 1);
  const js = analytics[0];
  // The tag and gtag are created only inside startAnalytics, reached only from a stored or fresh "granted".
  const start = js.indexOf('function startAnalytics');
  assert.ok(start > 0);
  assert.ok(js.indexOf('googletagmanager.com') > start && js.indexOf('window.gtag = gtag') > start);
  assert.match(js, /var REQUIRE_ANALYTICS_CONSENT = false;/);
  assert.match(js, /if \(!REQUIRE_ANALYTICS_CONSENT \|\| choice === 'granted'\) startAnalytics\(\);/);
  assert.match(js, /accepted \? 'granted' : 'denied'/);
  assert.match(html, /<div class="cookie-bar" id="cookieBar"[^>]*hidden>/);
  assert.match(html, /data-consent="ok">OK<\/button>/);
  assert.doesNotMatch(html, /data-consent="(reject|accept)"/);
  assert.match(html, /id="cookieSettings"[^>]*>Cookie notice<\/button>/);
  assert.match(readFileSync('privacy.html', 'utf8'), /These pixels run for every visitor/);
  assert.match(readFileSync('privacy.html', 'utf8'), /never send them your name, email, phone number or any information about your child/);
});
