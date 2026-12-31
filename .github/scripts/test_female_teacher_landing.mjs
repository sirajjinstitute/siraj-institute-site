import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// The female teachers page is written for women, mothers and girls. It shows
// female teachers only and may only promise what the institute does.
const page = readFileSync('female-quran-teacher-online.html', 'utf8');
const home = readFileSync('index.html', 'utf8');
const grab = (html, re) => html.match(re)?.[0] ?? assert.fail(`missing ${re}`);
const copy = page.slice(page.indexOf('<main'), page.indexOf('</main>'))
  .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&rsquo;/g, '’').replace(/\s+/g, ' ');

test('the first screen says what it is, who it is for, that it is free, and how to book', () => {
  const hero = grab(page, /<section class="hero ku-hero wm-hero"[\s\S]*?<\/section>/);
  assert.match(grab(hero, /<h1[\s\S]*?<\/h1>/), /Online female Quran teacher/);
  assert.match(hero, /women, mothers and girls/);
  assert.match(hero, /first lesson is free/i);
  const book = hero.indexOf('href="/apply"');
  assert.ok(book > 0 && book < hero.indexOf('wa.me/'), 'booking comes before WhatsApp');
});

test('the page has its own photograph, and preloads exactly the files the hero uses', () => {
  const hero = grab(page, /<picture class="hero-bg">[\s\S]*?<\/picture>/);
  const files = [...hero.matchAll(/\/assets\/[\w.-]+/g)].map(m => m[0]);
  assert.ok(files.length >= 10 && files.every(f => f.startsWith('/assets/women-') && existsSync(f.slice(1))));
  assert.match(hero, /alt="[^"]*woman[^"]*female teacher[^"]*"/);
  const preloads = [...page.matchAll(/imagesrcset="([^"]+)"/g)].map(m => m[1]);
  const avif = [...hero.matchAll(/type="image\/avif" srcset="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(preloads, avif);
});

test('every female teacher on the home page is shown here, and no male teacher', () => {
  const women = grab(home, /<div class="t-group" data-group="women">[\s\S]*?<\/ul>\s*<\/div>/);
  const ids = html => [...html.matchAll(/<article class="t-card reveal" aria-labelledby="t-([a-z-]+)"/g)].map(m => m[1]).sort();
  assert.ok(ids(women).length > 0);
  assert.deepEqual(ids(page), ids(women));
  assert.doesNotMatch(page, /<span class="t-hon">Shaykh<\/span>/);
});

test('a woman gets a female teacher without asking, and the page is honest about who may join', () => {
  assert.match(copy, /Women and girls learn with a female teacher here, so you don(’|&rsquo;)t need to ask for one/);
  assert.doesNotMatch(copy, /in the note at the end|if you ask for one|(write|add) (“|&ldquo;)female teacher/i);
  assert.match(copy, /From time to time, a supervising female teacher may join/);
  assert.match(copy, /someone from our team can join to answer your questions, but only if you would like that/);
  assert.doesNotMatch(copy, /quick hello from our team|team also joins/);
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
  assert.doesNotMatch(copy, /testimonial|\breviews\b|trusted by|\d+\+? (families|students|sisters|women)|guarantee|women[- ]only|\bcamera\b|\bDBS\b|Ofsted|safeguard|only \d+ (places|spots)|limited (time|places)|hurry|best (online|quran)|£/i);
  assert.doesNotMatch(copy, /(all|every) (of )?our (female )?teachers? (hold|has|have) (an )?ijazah/i);
  assert.match(copy, /made-up details/, 'the family example says it is an example');
});

test('the page does not state how many teachers there are', () => {
  const count = /\b(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen)\b(\s+\w+)?\s+teachers\b/i;
  assert.doesNotMatch(copy, count);
  assert.doesNotMatch(page.slice(0, page.indexOf('</head>')), count);
});
