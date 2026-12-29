import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* Google's consent-mode ping for Google Ads goes to this host while the visitor has not
   accepted cookies: https://developers.google.com/tag-platform/security/guides/csp */
const PING = 'https://pagead2.googlesyndication.com';
const policies = JSON.parse(readFileSync('vercel.json', 'utf8')).headers.flatMap((rule) =>
  rule.headers
    .filter((h) => h.key === 'Content-Security-Policy' && h.value.includes('googletagmanager.com'))
    .map((h) => [rule.source, Object.fromEntries(h.value.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v]))]),
);

test('every page that runs the Google tag lets its cookieless ads ping through', () => {
  assert.ok(policies.length >= 4);
  for (const [source, csp] of policies) {
    assert.ok(csp['connect-src'].includes(PING), `${source} connect-src`);
    assert.ok(csp['img-src'].includes(PING), `${source} img-src`);
  }
});

test('the ping host can never run code, and remarketing hosts stay blocked', () => {
  for (const [source, csp] of policies) {
    assert.ok(!csp['script-src'].includes(PING), `${source} script-src`);
    assert.deepEqual(csp['frame-src'], ["'none'"], source);
    assert.doesNotMatch(JSON.stringify(csp), /doubleclick\.net|googleadservices\.com|https:\/\/(www|\*)\.google\.com/, source);
  }
});
