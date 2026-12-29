#!/usr/bin/env node
// Tells Bing and the other IndexNow engines which public pages changed in a
// Production deploy, so nobody has to remember to do it by hand.
//
// Run by .github/workflows/indexnow.yml after Vercel reports a successful
// Production deployment. Google does not use IndexNow; it reads sitemap.xml
// through Search Console instead.
//
// Which URLs: the pages whose HTML changed between the previous Production
// deployment (BASE_SHA) and this one (HEAD_SHA), pages whose sitemap <lastmod>
// changed or that were added to the sitemap, and llms.txt when it changed.
// With no usable BASE_SHA it submits every sitemap URL (19 today).
//
// The IndexNow key is public by design (it is served at the site root), so no
// secret is involved.
//
// Usage: node .github/scripts/indexnow_ping.mjs [--dry-run] [--all]
// Env:   BASE_SHA, HEAD_SHA (default HEAD)
// Exit:  0 = submitted, nothing to submit, or IndexNow unreachable/5xx
//            (warning only: the site is already live, a missed ping is harmless)
//        1 = IndexNow rejected the request (4xx: key or host misconfigured)

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const SITE = 'https://suqyainstitute.com';
export const HOST = 'suqyainstitute.com';
export const KEY = '385bb3ad019a4df3a5ce4096d0786e74';
export const ENDPOINT = 'https://api.indexnow.org/indexnow';

// <loc> -> <lastmod> for every <url> in a sitemap.
export function parseSitemap(xml) {
  const map = new Map();
  for (const block of xml.match(/<url>[\s\S]*?<\/url>/g) || []) {
    const loc = block.match(/<loc>\s*([^<]+?)\s*<\/loc>/);
    if (!loc) continue;
    const lastmod = block.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/);
    map.set(loc[1], lastmod ? lastmod[1] : '');
  }
  return map;
}

// Public URL of a root-level page file, or null for anything else.
export function urlForFile(path) {
  if (path === 'index.html') return `${SITE}/`;
  if (path === 'llms.txt') return `${SITE}/llms.txt`;
  // French pages are built from a catalog, one per page (docs/FRENCH_SITE.md).
  const fr = path.match(/^i18n\/fr\/([a-z0-9-]+)\.json$/);
  if (fr) {
    if (['common', 'same', 'app-js'].includes(fr[1])) return null;
    return fr[1] === 'home' ? `${SITE}/fr` : `${SITE}/fr/${fr[1]}`;
  }
  const m = path.match(/^([a-z0-9-]+)\.html$/);
  if (!m || m[1] === '404') return null;
  return `${SITE}/${m[1]}`;
}

// changes: [{status: 'A'|'M'|'D'|..., path}]
export function changedUrls({ changes, oldSitemap, newSitemap }) {
  const urls = new Set();
  const live = new Set(newSitemap.keys());
  for (const { status, path } of changes) {
    const url = urlForFile(path);
    if (!url) continue;
    // A page counts when it is listed in the sitemap, when it was removed
    // (IndexNow wants removals too), or when it is llms.txt.
    if (live.has(url) || status.startsWith('D') || path === 'llms.txt') urls.add(url);
  }
  for (const [loc, lastmod] of newSitemap) {
    if (!oldSitemap.has(loc) || oldSitemap.get(loc) !== lastmod) urls.add(loc);
  }
  for (const loc of oldSitemap.keys()) {
    if (!newSitemap.has(loc)) urls.add(loc);
  }
  return [...urls].filter((u) => u === SITE || u.startsWith(`${SITE}/`)).sort();
}

export function buildPayload(urlList) {
  return { host: HOST, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function gitChanges(base, head) {
  return git(['diff', '--name-status', '--no-renames', base, head])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status, path] = line.split('\t');
      return { status, path };
    });
}

function sitemapAt(sha) {
  try {
    return parseSitemap(git(['show', `${sha}:sitemap.xml`]));
  } catch {
    return new Map();
  }
}

function resolves(sha) {
  if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha)) return false;
  try {
    git(['cat-file', '-e', `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

async function main(argv) {
  const dryRun = argv.includes('--dry-run');
  const all = argv.includes('--all');
  const head = process.env.HEAD_SHA || 'HEAD';
  const base = process.env.BASE_SHA || '';
  // Read the sitemap as deployed (HEAD_SHA), falling back to the working tree.
  const atHead = resolves(head) || head === 'HEAD' ? sitemapAt(head) : new Map();
  const newSitemap = atHead.size ? atHead : parseSitemap(readFileSync('sitemap.xml', 'utf8'));

  let urls;
  if (all || !resolves(base)) {
    if (!all) console.log(`No usable previous Production commit (${base || 'none'}); submitting the whole sitemap.`);
    urls = [...newSitemap.keys()].sort();
  } else {
    urls = changedUrls({ changes: gitChanges(base, head), oldSitemap: sitemapAt(base), newSitemap });
    console.log(`Changes ${base.slice(0, 7)}..${head.slice(0, 7)}: ${urls.length} URL(s).`);
  }

  if (urls.length === 0) {
    console.log('No public page changed; nothing to submit.');
    return 0;
  }
  urls.forEach((u) => console.log(`  ${u}`));
  if (dryRun) {
    console.log('Dry run: not contacting IndexNow.');
    return 0;
  }

  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(buildPayload(urls)),
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    console.log(`::warning::IndexNow unreachable (${err.name}); pages are live, the ping was skipped.`);
    return 0;
  }
  console.log(`IndexNow answered HTTP ${res.status}.`);
  if (res.status === 200 || res.status === 202) return 0;
  if (res.status >= 500 || res.status === 429) {
    console.log(`::warning::IndexNow returned ${res.status}; pages are live, the ping was skipped.`);
    return 0;
  }
  console.log(`::error::IndexNow rejected the request (HTTP ${res.status}); check the key file at ${SITE}/${KEY}.txt.`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.exitCode = await main(process.argv.slice(2));
}
