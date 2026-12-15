'use strict';
// md-deadlinks: offline checker for links inside Markdown files.
// Finds links to files that do not exist, anchors that match no heading,
// reference links with no definition, and paths that differ only by letter case.
const fs = require('fs');
const path = require('path');

/** GitHub-style heading slug. Duplicates get -1, -2 ... (handled by slugsOf). */
function slug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')                 // inline HTML
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links and images keep their text
    .replace(/[`*~]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** Blank out fenced and inline code so links inside code are not checked. Keeps line numbers. */
function stripCode(src) {
  const lines = src.split(/\r?\n/);
  let fence = null;
  return lines.map((line) => {
    const m = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
      return '';
    }
    if (m) { fence = m[1]; return ''; }
    return line.replace(/(`+)[^`]*?\1/g, (s) => ' '.repeat(s.length));
  });
}

function slugsOf(src) {
  const lines = stripCode(src);
  const seen = new Map();
  const out = new Set();
  const add = (text) => {
    const base = slug(text);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    out.add(n === 0 ? base : `${base}-${n}`);
  };
  lines.forEach((line, i) => {
    const h = line.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (h) add(h[1]);
    else if (i > 0 && /^\s{0,3}(=+|-+)\s*$/.test(line) && lines[i - 1].trim() && !/^\s{0,3}([-*+]|\d+\.)\s/.test(lines[i - 1])) {
      if (/^\s{0,3}=+\s*$/.test(line) || /^\s{0,3}-{2,}\s*$/.test(line)) add(lines[i - 1]);
    }
    for (const a of line.matchAll(/<a\s[^>]*?(?:id|name)=["']([^"']+)["']/gi)) out.add(a[1]);
  });
  return out;
}

/** Extract links: inline [t](dest), images, reference uses [t][ref], and definitions [ref]: dest. */
function linksOf(src) {
  const lines = stripCode(src);
  const defs = new Map();
  const links = [];
  lines.forEach((line, i) => {
    const d = line.match(/^\s{0,3}\[([^\]]+)\]:\s*<?([^\s>]+)>?/);
    if (d) { defs.set(d[1].trim().toLowerCase(), { dest: d[2], line: i + 1, used: false }); lines[i] = ''; }
  });
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/(!?)\[((?:[^\[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]*)>?(?:\s+["'(][^)]*)?\)/g)) {
      links.push({ dest: m[3], line: i + 1, col: m.index + 1, image: m[1] === '!' });
    }
    for (const m of line.matchAll(/(!?)\[([^\]]+)\]\[([^\]]*)\]/g)) {
      const key = (m[3] || m[2]).trim().toLowerCase();
      const def = defs.get(key);
      if (def) { def.used = true; links.push({ dest: def.dest, line: i + 1, col: m.index + 1, image: m[1] === '!' }); }
      else links.push({ dest: null, ref: m[3] || m[2], line: i + 1, col: m.index + 1 });
    }
    for (const m of line.matchAll(/<(?:img|a)\s[^>]*?(?:src|href)=["']([^"']+)["']/gi)) {
      links.push({ dest: m[1], line: i + 1, col: m.index + 1, image: /^<img/i.test(m[0]) });
    }
  });
  return { links, defs };
}

/** True when the path exists if letter case is ignored (used to tell a wrong-case link from a missing file on Linux). */
function existsAnyCase(baseDir, rel) {
  let cur = baseDir;
  for (const p of rel.split(/[\\/]+/)) {
    if (!p || p === '.') continue;
    if (p === '..') { cur = path.dirname(cur); continue; }
    let names;
    try { names = fs.readdirSync(cur); } catch { return false; }
    const hit = names.find((n) => n.toLowerCase() === p.toLowerCase());
    if (!hit) return false;
    cur = path.join(cur, hit);
  }
  return true;
}

/** True when each segment written in the link exists with exactly that letter case (matters on Linux and GitHub). */
function exactCase(baseDir, rel) {
  let cur = baseDir;
  for (const p of rel.split(/[\\/]+/)) {
    if (!p || p === '.') continue;
    if (p === '..') { cur = path.dirname(cur); continue; }
    let names;
    try { names = fs.readdirSync(cur); } catch { return true; }
    if (!names.includes(p)) return false;
    cur = path.join(cur, p);
  }
  return true;
}

function listMarkdown(target, ignore = []) {
  const out = [];
  const skip = new Set(['node_modules', '.git', ...ignore]);
  const walk = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(p).sort()) if (!skip.has(n)) walk(path.join(p, n));
    } else if (/\.(md|markdown|mdx)$/i.test(p)) out.push(p);
  };
  walk(target);
  return out;
}

/**
 * Check files. Returns { files, checked, skippedExternal, problems: [{file,line,col,code,message}] }.
 * root: links that start with "/" are resolved from here (the repository root).
 */
function check(files, opts = {}) {
  const root = path.resolve(opts.root || process.cwd());
  const cache = new Map();
  const slugs = (f) => {
    if (!cache.has(f)) cache.set(f, slugsOf(fs.readFileSync(f, 'utf8')));
    return cache.get(f);
  };
  const problems = [];
  let checked = 0, skippedExternal = 0;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const { links, defs } = linksOf(src);
    const add = (l, code, message) => problems.push({ file, line: l.line, col: l.col || 1, code, message });
    for (const l of links) {
      if (l.dest === null) { add(l, 'undefined-reference', `reference "[${l.ref}]" has no definition`); continue; }
      const dest = l.dest;
      if (dest === '') { add(l, 'empty-link', 'link has no destination'); continue; }
      if (/^[a-z][a-z0-9+.-]*:/i.test(dest) || dest.startsWith('//')) { skippedExternal++; continue; }
      checked++;
      let [p, frag] = dest.split('#');
      p = p.split('?')[0];
      try { p = decodeURIComponent(p); frag = frag === undefined ? frag : decodeURIComponent(frag); } catch { /* keep raw */ }
      const target = p === '' ? file : p.startsWith('/') ? path.join(root, p) : path.resolve(path.dirname(file), p);
      const base = p.startsWith('/') ? root : path.dirname(file);
      const caseMsg = `letter case differs from the real file name: ${p} (works on Windows and macOS, breaks on Linux and GitHub)`;
      if (!fs.existsSync(target)) {
        if (existsAnyCase(base, p)) add(l, 'wrong-case', caseMsg);
        else add(l, l.image ? 'missing-image' : 'missing-file', `${l.image ? 'image' : 'file'} not found: ${p}`);
        continue;
      }
      if (p !== '' && !exactCase(base, p)) { add(l, 'wrong-case', caseMsg); continue; }
      if (frag && /\.(md|markdown|mdx)$/i.test(target) && fs.statSync(target).isFile()) {
        const f = frag.toLowerCase();
        if (!slugs(target).has(f) && !slugs(target).has(frag)) add(l, 'missing-anchor', `no heading matches #${frag} in ${path.basename(target)}`);
      }
    }
    if (opts.unused) for (const [k, d] of defs) if (!d.used) problems.push({ file, line: d.line, col: 1, code: 'unused-definition', message: `definition "[${k}]" is never used` });
  }
  problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col);
  return { files: files.length, checked, skippedExternal, problems };
}

module.exports = { slug, slugsOf, linksOf, stripCode, listMarkdown, check, exactCase };
