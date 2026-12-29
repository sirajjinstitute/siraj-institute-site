import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const html = readFileSync('index.html', 'utf8');
const head = html.slice(0, html.indexOf('</head>'));

/** Run minify_assets.run() on a throwaway dist holding `files`; return the assets it leaves. */
function minify(files, page = '') {
  const dist = mkdtempSync(join(tmpdir(), 'dist-'));
  try {
    mkdirSync(join(dist, 'assets'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dist, 'assets', name), text);
    writeFileSync(join(dist, 'index.html'), page);
    execFileSync('python3', ['-B', '-c', 'import pathlib,sys; sys.path.insert(0,".github/scripts"); import minify_assets; minify_assets.run(pathlib.Path(sys.argv[1]))', dist]);
    const out = Object.fromEntries(readdirSync(join(dist, 'assets')).map((n) => [n, readFileSync(join(dist, 'assets', n), 'utf8')]));
    return { out, page: readFileSync(join(dist, 'index.html'), 'utf8') };
  } finally {
    rmSync(dist, { recursive: true });
  }
}

test('the video stylesheet loads at its section and never blocks the hero', () => {
  assert.doesNotMatch(head, /watch\.[0-9a-f]{8}\.css/);
  const link = html.search(/<link rel="stylesheet" href="\/assets\/watch\./);
  assert.ok(link > html.indexOf('class="hero-actions') && link < html.indexOf('id="watch"'));
});

test('the header logo link keeps its name when the text beside it is hidden', () => {
  assert.match(html, /<a href="#top" class="brand" aria-labelledby="brandName">/);
  assert.match(html, /id="brandName"><strong>Suqya Institute<\/strong>/);
});

test('phones do not download the hero logo they never show', () => {
  assert.match(html, /<source media="\(max-width: 700px\)" srcset="data:image\/gif[^"]+"><img class="hero-logo"/);
});

test('initPage reads the layout before it changes the page', () => {
  const app = readFileSync(head.match(/\/(assets\/app\.[0-9a-f]{8}\.js)/)[1], 'utf8');
  const body = app.slice(app.indexOf('initPage'));
  const firstWrite = body.search(/classList\.add|\.append(Child)?\(|setProperty/);
  assert.ok(body.indexOf('getBoundingClientRect') < firstWrite, 'geometry is measured before the first change');
});

test('minifying keeps strings, templates and regexes, renames the file and updates the page', () => {
  const js = "// note\nconst a = 'x // y';\n\n  const t = `one\n    // two`;\nconst r = /[/*]/;\n";
  const css = '/* note */\n.a , .b {\n  content: "  /* x */  ";\n  width: calc(1px + 2px);\n}\n';
  const { out, page } = minify({ 'x.00000000.js': js, 'y.00000000.css': css }, '<script src="/assets/x.00000000.js"></script>');
  const [x, y] = Object.keys(out).sort();
  assert.equal(out[x], "const a = 'x // y';\nconst t = `one\n    // two`;\nconst r = /[/*]/;\n");
  assert.equal(out[y], '.a,.b{content: "  /* x */  ";width: calc(1px + 2px);}\n');
  assert.notEqual(x, 'x.00000000.js');
  assert.equal(page, `<script src="/assets/${x}"></script>`);
});

test('the measurement scripts and anything that will not parse ship untouched', () => {
  const tag = '// gtm\nlet g = 1;\n';
  const broken = '// broken\nlet = = 1;\n';
  const { out } = minify({ 'gtm.00000000.js': tag, 'analytics.00000000.js': tag, 'bad.00000000.js': broken });
  assert.deepEqual(out, { 'gtm.00000000.js': tag, 'analytics.00000000.js': tag, 'bad.00000000.js': broken });
});
