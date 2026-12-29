import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const section = html.match(/<section class="watch[^>]*id="watch"[\s\S]*?<\/section>/)?.[0] ?? '';
const script = readFileSync(html.match(/\/(assets\/watch\.[0-9a-f]{8}\.js)/)[1], 'utf8');

test('the video costs nothing until the visitor presses Play', () => {
  assert.match(section, /<video\b[^>]*\bpreload="none"/);
  assert.doesNotMatch(section, /\sautoplay|\sposter="/);
  assert.match(section, /\sdata-poster="\/brand\//);
});

test('the video is same-origin, never an outside player', () => {
  assert.match(section, /<video\b[^>]*\ssrc="\/brand\/[a-z0-9.-]+\.mp4"/);
  assert.doesNotMatch(section, /<iframe|https?:\/\//);
});

test('the video sits after the hero headline and trial button', () => {
  const hero = html.indexOf('class="hero-actions');
  const watch = html.indexOf('id="watch"');
  assert.ok(hero > 0 && hero < watch && watch < html.indexOf('id="about"'));
});

test('it is named, has a text version and a real trial link', () => {
  assert.match(section, /<video\b[^>]*\saria-label="[^"]+"/);
  assert.match(section, /<details class="watch-text">/);
  assert.match(section, /<a href="\/apply"/);
});

test('without script the native controls work and no dead button shows', () => {
  assert.match(section, /<video\b[^>]*\scontrols/);
  assert.match(section, /class="watch-play" hidden/);
  assert.match(section, /class="watch-end" hidden/);
  assert.match(script, /video\.controls = false/);
});
