import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The UK kids page is written to receive ad visitors: it borrows the home
// page's photograph and video, and may only promise what the institute does.
const page = readFileSync('online-quran-classes-for-kids-uk.html', 'utf8');
const home = readFileSync('index.html', 'utf8');
const grab = (html, re) => html.match(re)?.[0] ?? assert.fail(`missing ${re}`);
const copy = page.slice(page.indexOf('<main'), page.indexOf('</main>'))
  .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&rsquo;/g, '’').replace(/\s+/g, ' ');

test('the photograph, its preloads and the video are exactly the home page ones', () => {
  for (const re of [/<picture class="hero-bg">[\s\S]*?<\/picture>/, /<section class="watch[\s\S]*?<\/section>/,
    /<link rel="preload" as="image"[\s\S]*?(?=<title>)/, /<script src="\/assets\/watch\.[0-9a-f]{8}\.js" defer><\/script>/]) {
    assert.equal(grab(page, re), grab(home, re));
  }
});

test('the first screen says what it is, the result, that it is free, and how to book', () => {
  const hero = grab(page, /<section class="hero ku-hero"[\s\S]*?<\/section>/);
  assert.match(grab(hero, /<h1[\s\S]*?<\/h1>/), /Online Quran classes for kids in the UK/);
  assert.match(hero, /first lesson is free/i);
  const book = hero.indexOf('href="/apply"');
  assert.ok(book > 0 && book < hero.indexOf('wa.me/'), 'booking comes before WhatsApp');
});

test('every trial link is the plain /apply address the click tracking listens for', () => {
  const trials = [...page.matchAll(/<a\b[^>]*href="([^"]*apply[^"]*)"/g)].map(m => m[1]);
  assert.ok(trials.length >= 10);
  assert.deepEqual([...new Set(trials)], ['/apply']);
});

test('every link to a part of this page has a target', () => {
  for (const [, id] of page.matchAll(/<a\b[^>]*href="#([^"]+)"/g)) assert.match(page, new RegExp(`\\sid="${id}"`), id);
  for (const [, id] of page.matchAll(/<use href="#([^"]+)"/g)) assert.match(page, new RegExp(`<symbol id="${id}"`), id);
});

test('no claim the institute cannot stand behind', () => {
  assert.doesNotMatch(copy, /testimonial|\breviews\b|trusted by|\d+\+? (families|students|children|parents)|guarantee|\bDBS\b|Ofsted|safeguard|only \d+ (places|spots)|limited (time|places)|hurry|best (online|quran)|£/i);
  assert.match(copy, /made-up details/, 'the portal example says it is an example');
});

test('the page does not state how many teachers there are', () => {
  const count = /\b(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen)\b(\s+\w+)?\s+teachers\b/i;
  assert.match('Four of our eight teachers', count);
  assert.doesNotMatch(copy, count);
  assert.doesNotMatch(page.slice(0, page.indexOf('</head>')), count);
  assert.doesNotMatch(copy, /\bof our (\d+|eight)\b/i);
});
