// Guards the automatic IndexNow ping after Production deploys
// (.github/workflows/indexnow.yml): which URLs it picks and what it sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseSitemap, urlForFile, changedUrls, buildPayload, KEY, SITE } from './indexnow_ping.mjs';

const sm = (entries) =>
  `<urlset>${entries.map(([loc, mod]) => `<url><loc>${loc}</loc><lastmod>${mod}</lastmod></url>`).join('')}</urlset>`;

test('the key the script sends is the key file the site serves', () => {
  assert.ok(existsSync(`${KEY}.txt`));
  assert.equal(readFileSync(`${KEY}.txt`, 'utf8').trim(), KEY);
  assert.deepEqual(buildPayload([`${SITE}/`]), {
    host: 'suqyainstitute.com',
    key: KEY,
    keyLocation: `${SITE}/${KEY}.txt`,
    urlList: [`${SITE}/`],
  });
});

test('page files map to their clean public URLs', () => {
  assert.equal(urlForFile('index.html'), `${SITE}/`);
  assert.equal(urlForFile('tajweed-rules.html'), `${SITE}/tajweed-rules`);
  assert.equal(urlForFile('llms.txt'), `${SITE}/llms.txt`);
  assert.equal(urlForFile('404.html'), null);
  assert.equal(urlForFile('assets/site.abc12345.css'), null);
  assert.equal(urlForFile('docs/SITE_SECURITY.md'), null);
  assert.equal(urlForFile('vercel.json'), null);
});

test('every real sitemap URL is a page the mapping can produce', () => {
  const sitemap = parseSitemap(readFileSync('sitemap.xml', 'utf8'));
  assert.ok(sitemap.size >= 19);
  for (const loc of sitemap.keys()) {
    const slug = loc.slice(SITE.length + 1);
    const french = slug.match(/^fr(?:\/(.+))?$/);
    const file = french ? `i18n/fr/${french[1] ?? 'home'}.json` : slug === '' ? 'index.html' : `${slug}.html`;
    assert.equal(urlForFile(file), loc);
  }
});

test('only changed pages are submitted, not the whole site', () => {
  const old = parseSitemap(sm([[`${SITE}/`, '2026-12-07'], [`${SITE}/teachers`, '2026-12-07'], [`${SITE}/terms`, '2026-12-07']]));
  const now = parseSitemap(sm([[`${SITE}/`, '2026-12-07'], [`${SITE}/teachers`, '2026-12-20'], [`${SITE}/terms`, '2026-12-07']]));
  const urls = changedUrls({
    changes: [
      { status: 'M', path: 'index.html' },
      { status: 'M', path: 'vercel.json' },
      { status: 'M', path: 'assets/x.css' },
    ],
    oldSitemap: old,
    newSitemap: now,
  });
  assert.deepEqual(urls, [`${SITE}/`, `${SITE}/teachers`]);
});

test('new, removed and llms.txt changes are submitted; non-sitemap pages are not', () => {
  const old = parseSitemap(sm([[`${SITE}/`, '1'], [`${SITE}/old-page`, '1']]));
  const now = parseSitemap(sm([[`${SITE}/`, '1'], [`${SITE}/new-page`, '1']]));
  const urls = changedUrls({
    changes: [
      { status: 'A', path: 'new-page.html' },
      { status: 'D', path: 'old-page.html' },
      { status: 'M', path: 'llms.txt' },
      { status: 'M', path: 'draft-not-in-sitemap.html' },
      { status: 'M', path: '404.html' },
    ],
    oldSitemap: old,
    newSitemap: now,
  });
  assert.deepEqual(urls, [`${SITE}/llms.txt`, `${SITE}/new-page`, `${SITE}/old-page`]);
});

test('a deploy that changes nothing public submits nothing', () => {
  const same = parseSitemap(sm([[`${SITE}/`, '1']]));
  assert.deepEqual(
    changedUrls({ changes: [{ status: 'M', path: 'CLAUDE.md' }], oldSitemap: same, newSitemap: same }),
    [],
  );
});

test('the workflow only runs for successful Production deploys and needs no secret', () => {
  const wf = readFileSync('.github/workflows/indexnow.yml', 'utf8');
  assert.match(wf, /deployment_status\.state == 'success'/);
  assert.match(wf, /deployment\.environment == 'Production'/);
  assert.doesNotMatch(wf, /secrets\./);
  assert.match(wf, /contents: read/);
});
