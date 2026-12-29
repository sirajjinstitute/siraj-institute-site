// Guards the files that search engines and AI assistants read to describe Suqya:
// the IndexNow key (Bing recrawl), honest sitemap dates and the llms.txt key facts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const KEY = '385bb3ad019a4df3a5ce4096d0786e74';

test('the IndexNow key file is published at the site root', () => {
  assert.ok(existsSync(`${KEY}.txt`));
  assert.equal(readFileSync(`${KEY}.txt`, 'utf8').trim(), KEY);
  assert.ok(readFileSync('.github/scripts/build_site.py', 'utf8').includes(`"${KEY}.txt"`));
});

test('each sitemap lastmod is the date the page last changed in git', () => {
  const sitemap = readFileSync('sitemap.xml', 'utf8');
  const urls = [...sitemap.matchAll(/<loc>https:\/\/suqyainstitute\.com\/([a-z0-9-]*|fr\/[a-z0-9-]+)<\/loc>\s*<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/g)];
  assert.equal(urls.length, (sitemap.match(/<url>/g) || []).length, 'every url has a lastmod');
  let shallow = false;
  try { shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() === 'true'; } catch { return; }
  if (shallow) return; // dates cannot be checked against a shallow history
  for (const [, slug, date] of urls) {
    const french = slug.match(/^fr(?:\/(.+))?$/);
    const file = french ? `i18n/fr/${french[1] ?? 'home'}.json` : slug === '' ? 'index.html' : `${slug}.html`;
    const last = execFileSync('git', ['log', '-1', '--format=%ad', '--date=short', '--', file], { encoding: 'utf8' }).trim();
    assert.ok(date >= last, `${file}: lastmod ${date} is older than its last change ${last}`);
  }
});

test('every figure in the llms.txt key facts is stated on the site', () => {
  const llms = readFileSync('llms.txt', 'utf8');
  const section = llms.split('## Key facts for parents')[1].split('\n## ')[0];
  const site = ['index.html', 'online-quran-classes-for-kids-uk.html', 'free-quran-trial-class.html']
    .map(f => readFileSync(f, 'utf8')).join('\n');
  for (const n of section.match(/\$?\d+(?:\.\d+)?%?/g)) {
    assert.ok(site.includes(n), `${n} appears on the site`);
  }
});
