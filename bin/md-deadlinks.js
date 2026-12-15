#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { listMarkdown, check } = require('../lib/deadlinks');

const HELP = `md-deadlinks: find broken links inside Markdown files, offline.

Usage: md-deadlinks [paths...] [options]
  paths            files or folders (default: current folder)
Options:
  --root <dir>     folder that links starting with "/" are resolved from (default: current folder)
  --ignore <name>  folder name to skip (repeatable; node_modules and .git are always skipped)
  --unused         also report reference definitions that are never used
  --json           print the result as JSON
  -h, --help       show this help
  -v, --version    show the version

Checked: relative file links, images, #anchors against real headings, reference links,
letter case of paths. Not checked: http(s), mailto and other external links (no network is used).
Exit code: 0 no problems, 1 problems found, 2 usage error.`;

function main(argv) {
  const paths = []; const ignore = []; let root = process.cwd(); let json = false; let unused = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { console.log(HELP); return 0; }
    if (a === '-v' || a === '--version') { console.log(require('../package.json').version); return 0; }
    if (a === '--json') json = true;
    else if (a === '--unused') unused = true;
    else if (a === '--root' || a === '--ignore') {
      const v = argv[++i];
      if (!v) { console.error(`${a} needs a value`); return 2; }
      if (a === '--root') root = v; else ignore.push(v);
    } else if (a.startsWith('-')) { console.error(`unknown option ${a}\n\n${HELP}`); return 2; }
    else paths.push(a);
  }
  if (!paths.length) paths.push('.');
  let files = [];
  for (const p of paths) {
    if (!fs.existsSync(p)) { console.error(`not found: ${p}`); return 2; }
    files = files.concat(listMarkdown(p, ignore));
  }
  files = [...new Set(files.map((f) => path.resolve(f)))];
  const r = check(files, { root, unused });
  const rel = (f) => path.relative(process.cwd(), f).split(path.sep).join('/') || f;
  if (json) {
    console.log(JSON.stringify({ ...r, problems: r.problems.map((p) => ({ ...p, file: rel(p.file) })) }, null, 2));
  } else {
    for (const p of r.problems) console.log(`${rel(p.file)}:${p.line}:${p.col}  ${p.code}  ${p.message}`);
    const n = r.problems.length;
    console.log(`${n ? '\n' : ''}${r.files} file${r.files === 1 ? '' : 's'}, ${r.checked} local link${r.checked === 1 ? '' : 's'} checked, ${r.skippedExternal} external skipped, ${n} problem${n === 1 ? '' : 's'}`);
  }
  return r.problems.length ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
