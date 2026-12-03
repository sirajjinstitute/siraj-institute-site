import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

// SEO quick wins: the home counter, the Person and Course structured data,
// and the /teachers page. Structured data may only restate what the visible
// page already says: no ratings, no reviews, no new claims.
const home = readFileSync('index.html', 'utf8');
const teachers = readFileSync('teachers.html', 'utf8');
const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const build = readFileSync('.github/scripts/build_site.py', 'utf8');
const sitemap = readFileSync('sitemap.xml', 'utf8');
const ORG = 'https://suqyainstitute.com/#organization';
const ldOf = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const nodesOf = html => ldOf(html).flatMap(d => d['@graph'] ?? [d]);
const cardIds = html => [...html.matchAll(/<article class="t-card reveal" aria-labelledby="t-([a-z-]+)">/g)].map(m => m[1]);
const cardsOf = html => Object.fromEntries([...html.matchAll(/<article class="t-card reveal" aria-labelledby="t-([a-z-]+)">[\s\S]*?<\/article>/g)].map(m => [m[1], m[0]]));
const decode = s => s.replace(/&rsquo;|&lsquo;/g, "'").replace(/&amp;/g, '&');

test('the home counter ships its final figure and never paints a negative one', () => {
  const stat = home.match(/<div class="stats reveal">([\s\S]*?)<\/div>\s*<\/div>/)[1];
  assert.match(stat, /<b data-count="6236">6,236<\/b>/);
  assert.doesNotMatch(stat, /[-−]\d/);

  const file = readdirSync('assets').find(n => /^app\.[a-f0-9]{8}\.js$/.test(n));
  const src = readFileSync(`assets/${file}`, 'utf8');
  const begin = src.indexOf('/* countup:begin */'); const end = src.indexOf('/* countup:end */');
  assert.ok(begin !== -1 && end > begin, 'countup markers present');
  const run = (reduceMotion, stamps) => {
    const frames = []; const painted = [];
    const el = { dataset: { count: '6236' }, set textContent(v) { painted.push(v); } };
    const ctx = { reduceMotion, requestAnimationFrame: fn => frames.push(fn) };
    vm.runInNewContext(`${src.slice(begin, end)}\ncountUp(el);`, Object.assign(ctx, { el }));
    // Frame timestamps that start BEFORE any clock reading (the crawler case).
    for (const t of stamps) { const fn = frames.shift(); if (!fn) break; fn(t); }
    return painted;
  };
  const painted = run(false, [-5000, -4000, -3000, -1000, 0, 500, 1400, 5000]);
  for (const v of painted) {
    const n = Number(v.replace(/,/g, ''));
    assert.ok(n >= 0 && n <= 6236, `painted ${v}`);
  }
  assert.equal(painted.at(-1), '6,236');
  assert.deepEqual(run(true, []), ['6,236'], 'reduced motion shows the final value at once');
});

test('Person structured data names exactly the teachers on the home page', () => {
  const people = nodesOf(home).filter(n => n['@type'] === 'Person');
  const ids = cardIds(home);
  assert.equal(people.length, ids.length);
  assert.ok(ids.length >= 8);
  for (const p of people) {
    const id = p['@id'].split('#')[1];
    assert.ok(ids.includes(id), `${id} has a card`);
    const card = decode(cardsOf(home)[id]);
    assert.ok(card.includes(`${p.honorificPrefix}</span> ${p.name}</h4>`), `${id} name as shown`);
    assert.equal(p.worksFor['@id'], ORG);
    assert.ok(p.jobTitle && p.knowsAbout.length && p.hasCredential.length, id);
    for (const c of p.hasCredential) {
      assert.equal(c['@type'], 'EducationalOccupationalCredential');
      assert.ok(['Ijazah', 'degree'].includes(c.credentialCategory));
      if (c.credentialCategory === 'Ijazah') assert.match(card, /[Ii]jazah/, `${id} card mentions an ijazah`);
      if (c.recognizedBy) assert.ok(card.includes(c.recognizedBy.name.replace('Al-Azhar University', 'Al-Azhar')), `${id}: ${c.recognizedBy.name}`);
    }
    if (p.alumniOf) assert.ok(card.includes(p.alumniOf.name.replace('Al-Azhar University', 'Al-Azhar')), `${id} alumniOf`);
    assert.doesNotMatch(JSON.stringify(p), /telephone|email|image|@gmail|\+\d/);
  }
  const org = nodesOf(home).find(n => n['@type'] === 'EducationalOrganization' && n['@id'] === ORG);
  assert.ok(org, 'the organisation carries the @id the people and courses point to');
});

test('Course structured data covers the six programmes at the published hourly price', () => {
  const courses = nodesOf(home).filter(n => n['@type'] === 'Course');
  const shown = [...home.matchAll(/<div class="prog-body">\s*<h3>([^<]+)<\/h3>\s*<p>([^<]+)<\/p>/g)].map(m => [decode(m[1]), m[2]]);
  assert.equal(shown.length, 6);
  assert.deepEqual(courses.map(c => [c.name, c.description]), shown);
  for (const c of courses) {
    assert.equal(c.provider['@id'], ORG);
    assert.equal(c.offers.price, '14.99');
    assert.equal(c.offers.priceCurrency, 'USD');
    assert.equal(c.offers.priceSpecification.unitText, 'teaching hour');
    assert.equal(c.hasCourseInstance.courseMode, 'Online');
  }
  assert.ok(home.includes('$14.99 per teaching hour'));
});

test('no ratings or reviews anywhere in structured data', () => {
  for (const html of [home, teachers]) assert.doesNotMatch(JSON.stringify(ldOf(html)), /aggregateRating|ratingValue|"Review"/i);
});

test('the /teachers page is published, routed, in the sitemap, linked and truthful', () => {
  assert.ok(build.includes('"teachers.html"'));
  assert.ok(config.rewrites.some(r => r.source === '/teachers' && r.destination === '/teachers.html'));
  assert.ok(config.headers.find(h => h.source.startsWith('/:page(online-quran-classes')).source.includes('|teachers)'));
  assert.ok(sitemap.includes('<loc>https://suqyainstitute.com/teachers</loc>'));
  assert.match(home, /<a href="\/teachers">Our teachers<\/a>/);
  for (const f of readdirSync('.').filter(n => /^[a-z-]+\.html$/.test(n) && n !== 'teachers.html' && n !== 'index.html')) {
    const html = readFileSync(f, 'utf8');
    if (html.includes('Our teachers</a>')) assert.match(html, /<a href="\/teachers">Our teachers<\/a>/, f);
  }
  assert.match(teachers, /<link rel="canonical" href="https:\/\/suqyainstitute\.com\/teachers">/);
  assert.match(teachers, /<meta property="og:url" content="https:\/\/suqyainstitute\.com\/teachers">/);
  assert.equal((teachers.match(/<h1\b/g) ?? []).length, 1);
  const title = teachers.match(/<title>([^<]+)<\/title>/)[1];
  const desc = teachers.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(title.length <= 65 && desc.length >= 120 && desc.length <= 200);
  assert.ok(!home.includes(`<title>${title}</title>`) && !home.includes(desc));
  // Same cards as the home page, byte for byte: no new claims, no photos.
  const homeCards = cardsOf(home);
  assert.deepEqual(cardIds(teachers), cardIds(home));
  for (const [id, card] of Object.entries(cardsOf(teachers))) assert.equal(card, homeCards[id], id);
  assert.doesNotMatch(teachers, /<img[^>]*alt="[^"]+"[^>]*t-/);
  const crumbs = ldOf(teachers).find(d => d['@type'] === 'BreadcrumbList');
  assert.equal(crumbs.itemListElement.at(-1).item, 'https://suqyainstitute.com/teachers');
  const people = nodesOf(teachers).filter(n => n['@type'] === 'Person');
  assert.deepEqual(people, nodesOf(home).filter(n => n['@type'] === 'Person'));
  assert.doesNotMatch(teachers, /\sstyle="|\son[a-z]+="|javascript:/i);
  for (const m of teachers.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) if (m[2].trim()) assert.match(m[1], /application\/ld\+json/);
});

// Google cuts a meta description at about 160 characters; a very short one
// is usually replaced by text Google picks itself.
test('home and refund-policy meta descriptions fit the search snippet', () => {
  for (const file of ['index.html', 'refund-policy.html']) {
    const m = readFileSync(file, 'utf8').match(/<meta name="description" content="([^"]*)">/);
    assert.ok(m, `${file} has a meta description`);
    const len = decode(m[1]).length;
    assert.ok(len >= 120 && len <= 160, `${file} description is ${len} characters`);
  }
});
