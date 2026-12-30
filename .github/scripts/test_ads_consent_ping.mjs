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
    assert.doesNotMatch(JSON.stringify(csp), /doubleclick\.net|\*\.google\.com|\*\.googleadservices/, source);
  }
});

/* Owner 2026-12-30: the WhatsApp click is a Google Ads follow-up conversion. After Accept the
   conversion request goes to these two hosts (Google's CSP guide, Google Ads section). They are
   allowed for images and requests only, never for scripts or frames, and only on the pages that
   carry the WhatsApp links. */
const CONVERSION_HOSTS = ['https://www.googleadservices.com', 'https://www.google.com'];
test('pages with WhatsApp links let the Google Ads conversion request through, and only those', () => {
  for (const [source, csp] of policies) {
    const legal = /privacy\|terms\|refund-policy/.test(source);
    for (const host of CONVERSION_HOSTS) {
      for (const directive of ['img-src', 'connect-src']) {
        assert.equal(csp[directive].includes(host), !legal, `${source} ${directive} ${host}`);
      }
      assert.ok(!csp['script-src'].includes(host), `${source} script-src ${host}`);
    }
  }
});
