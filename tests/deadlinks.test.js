'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const { slug, slugsOf, linksOf, check, listMarkdown } = require('../lib/deadlinks');

const FIX = path.join(__dirname, 'fixtures');
const CLI = path.join(__dirname, '..', 'bin', 'md-deadlinks.js');
const run = (args, cwd = FIX) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

test('slug follows GitHub rules', () => {
  assert.strictEqual(slug("What's new in v2.0?"), 'whats-new-in-v20');
  assert.strictEqual(slug('Hello  World'), 'hello--world');
  assert.strictEqual(slug('`code` and **bold**'), 'code-and-bold');
  assert.strictEqual(slug('Instalación rápida'), 'instalación-rápida');
  assert.strictEqual(slug('[Linked](x.md) title'), 'linked-title');
  assert.strictEqual(slug('snake_case-name'), 'snake_case-name');
});

test('duplicate headings get numbered slugs', () => {
  const s = slugsOf('# FAQ\n\n## FAQ\n\n## FAQ\n');
  assert.deepStrictEqual([...s], ['faq', 'faq-1', 'faq-2']);
});

test('setext headings and html anchors count', () => {
  const s = slugsOf('Title\n=====\n\nSub\n---\n\n<a id="custom"></a>\n');
  assert.ok(s.has('title') && s.has('sub') && s.has('custom'));
});

test('headings inside code fences are ignored', () => {
  assert.ok(!slugsOf('```\n# not a heading\n```\n').has('not-a-heading'));
});

test('links inside code are ignored', () => {
  const { links } = linksOf('```\n[a](x.md)\n```\n`[b](y.md)` [c](z.md)\n');
  assert.deepStrictEqual(links.map((l) => l.dest), ['z.md']);
});

test('link titles and angle brackets are parsed', () => {
  const { links } = linksOf('[a](x.md "Title") [b](<y.md>) ![i](p.png)\n');
  assert.deepStrictEqual(links.map((l) => l.dest), ['x.md', 'y.md', 'p.png']);
  assert.strictEqual(links[2].image, true);
});

test('fixture: exactly the six planted problems are found', () => {
  const r = check(listMarkdown(FIX), { root: FIX });
  const got = r.problems.map((p) => `${p.line}:${p.code}`);
  assert.deepStrictEqual(got, ['6:missing-file', '7:missing-anchor', '8:missing-anchor', '9:missing-image', '10:wrong-case', '11:undefined-reference']);
  assert.strictEqual(r.skippedExternal, 2);
  assert.strictEqual(r.files, 2);
});

test('--unused reports the spare definition only', () => {
  const r = check(listMarkdown(FIX), { root: FIX, unused: true });
  const u = r.problems.filter((p) => p.code === 'unused-definition');
  assert.strictEqual(u.length, 1);
  assert.match(u[0].message, /spare/);
});

test('root-relative links resolve from --root', () => {
  const r = check([path.join(FIX, 'docs', 'install.md')], { root: FIX });
  assert.strictEqual(r.problems.length, 0);
  const bad = check([path.join(FIX, 'docs', 'install.md')], { root: path.join(FIX, 'docs') });
  assert.deepStrictEqual(bad.problems.map((p) => p.code), ['missing-file']);
});

test('encoded paths and queries are handled', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mdl-'));
  fs.writeFileSync(path.join(d, 'my file.md'), '# A b\n');
  fs.writeFileSync(path.join(d, 'a.md'), '[x](my%20file.md#a-b) [y](my%20file.md?plain=1)\n');
  assert.strictEqual(check([path.join(d, 'a.md')], { root: d }).problems.length, 0);
  fs.rmSync(d, { recursive: true });
});

test('CLI: exit 1 with problems, file:line:col output', () => {
  const r = run(['.']);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /README\.md:6:3  missing-file  file not found: docs\/setup\.md/);
  assert.match(r.stdout, /2 files, \d+ local links checked, 2 external skipped, 6 problems/);
});

test('CLI: exit 0 on a clean file, 2 on bad usage', () => {
  assert.strictEqual(run(['docs/install.md']).status, 0);
  assert.strictEqual(run(['nope.md']).status, 2);
  assert.strictEqual(run(['--wat']).status, 2);
  assert.strictEqual(run(['--root']).status, 2);
});

test('CLI: --json is valid and uses relative paths', () => {
  const j = JSON.parse(run(['.', '--json']).stdout);
  assert.strictEqual(j.problems.length, 6);
  assert.strictEqual(j.problems[0].file, 'README.md');
});

test('CLI: --ignore skips a folder', () => {
  const r = run(['.', '--ignore', 'docs', '--json']);
  assert.strictEqual(JSON.parse(r.stdout).files, 1);
});
