import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const file = readdirSync('assets').find((name) => /^visits\.[a-f0-9]{8}\.js$/.test(name));
const source = readFileSync(`assets/${file}`, 'utf8');

function load(referrer = '') {
  const added = [];
  const window = {};
  const document = { referrer, createElement: () => ({}), head: { appendChild: (el) => added.push([el, (window.vaq || []).length]) } };
  vm.runInNewContext(source, { window, document, URL });
  const [name, rule] = window.vaq[0];
  assert.equal(name, 'beforeSend');
  return { added, send: (url) => { const out = rule({ type: 'pageview', url }); return out && { ...out }; } };
}

test('the counter script is ours to serve, and is requested only after the address rule is registered', () => {
  const { added } = load();
  assert.equal(added.length, 1);
  assert.equal(added[0][0].src, '/_vercel/insights/script.js');
  assert.equal(added[0][1], 1);
});

test('only the path leaves the browser: no query string, fragment or click id', () => {
  const { send } = load('https://www.google.com/');
  assert.deepEqual(send('https://suqyainstitute.com/blog?name=Sara&email=a%40b.c#x'), { type: 'pageview', url: 'https://suqyainstitute.com/blog' });
  assert.equal(send('not an address'), null);
});

test('an arrival from a Google ad carries a fixed marker and never the click id', () => {
  for (const param of ['gclid=SECRET1', 'gbraid=SECRET1', 'wbraid=SECRET1', 'gad_source=1&gad_campaignid=SECRET1']) {
    for (const referrer of ['https://www.google.com/', '']) {
      const { url } = load(referrer).send(`https://suqyainstitute.com/?utm_source=x&${param}`);
      assert.equal(url, 'https://suqyainstitute.com/google-ad/');
    }
  }
  assert.equal(load().send('https://suqyainstitute.com/?ngclid=1').url, 'https://suqyainstitute.com/');
});

test('moving between our own pages with the click id still on the link is not a second arrival', () => {
  for (const referrer of ['https://suqyainstitute.com/', 'https://app.suqyainstitute.com/apply']) {
    assert.equal(load(referrer).send('https://suqyainstitute.com/teachers?gclid=1').url, 'https://suqyainstitute.com/teachers');
  }
  assert.equal(load('https://suqyainstitute.com.evil.example/').send('https://suqyainstitute.com/?gclid=1').url, 'https://suqyainstitute.com/google-ad/');
});

test('the counter reads and writes nothing in the browser and ignores the cookie choice', () => {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /cookie|localStorage|sessionStorage|indexedDB|gtag|dataLayer|consent/i);
});

test('it is on every page that carries the site scripts, exactly once', () => {
  const pages = readdirSync('.').filter((name) => name.endsWith('.html'));
  const withApp = pages.filter((name) => /\/assets\/app\.[a-f0-9]{8}\.js/.test(readFileSync(name, 'utf8')));
  assert.equal(withApp.length, 27);
  for (const name of pages) {
    const count = readFileSync(name, 'utf8').split(`<script src="/assets/${file}" defer></script>`).length - 1;
    assert.equal(count, withApp.includes(name) ? 1 : 0, name);
  }
});
