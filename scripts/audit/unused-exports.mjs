#!/usr/bin/env node
// Deterministic unreferenced-export audit for the UVE modules (V5-13).
// Lists exports of template_project/.claude/ukit/index/uve-*.mjs that have no production reference
// (no use inside their own file beyond the declaration, no word-match in any other non-test source:
// src, bin, scripts, template_project, docs/.codex/.omp adapters excluded from "production" but reported as testRefs).
// Usage: node scripts/audit/unused-exports.mjs [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const UVE_DIR = 'template_project/.claude/ukit/index';
const SKIP = new Set(['node_modules', '.git', '.cache', '.ukit', 'coverage']);
const CODE = /\.(?:m?js|cjs|json)$/;
const DECL = /export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g;
const LIST = /export\s*\{([^}]*)\}(?!\s*from)/g;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (CODE.test(e.name)) out.push(p);
  }
  return out;
}

const count = (text, name) => (text.match(new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')) || []).length;

export function exportsOf(text) {
  const names = new Set();
  for (const m of text.matchAll(DECL)) names.add(m[1]);
  for (const m of text.matchAll(LIST)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop();
      if (n) names.add(n);
    }
  }
  return [...names];
}

export function findUnreferenced(root = ROOT) {
  const dir = path.join(root, UVE_DIR);
  const uveFiles = fs.readdirSync(dir).filter((f) => /^uve-.*\.mjs$/.test(f)).sort();
  const files = ['template_project', 'src', 'bin', 'scripts', 'tests']
    .flatMap((d) => walk(path.join(root, d)))
    .filter((f) => !f.endsWith(path.join('scripts', 'audit', 'unused-exports.mjs')));
  const isTest = (f) => path.relative(root, f).split(path.sep)[0] === 'tests';
  const texts = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]));
  const result = [];
  for (const file of uveFiles) {
    const abs = path.join(dir, file);
    const own = fs.readFileSync(abs, 'utf8');
    for (const name of exportsOf(own).sort()) {
      // own file: declaration (+ optional export-list mention) is not a use; any extra mention is internal use
      const declCount = count(own, name) - (own.match(new RegExp(`export\\s*\\{[^}]*(?<![\\w$])${name}(?![\\w$])[^}]*\\}`)) ? 1 : 0);
      if (declCount > 1) continue;
      let prod = 0; let testRefs = 0;
      for (const [f, t] of texts) {
        if (f === abs) continue;
        const c = count(t, name);
        if (!c) continue;
        if (isTest(f)) testRefs += c; else prod += c;
      }
      if (prod === 0) result.push({ file: `${UVE_DIR}/${file}`, name, testRefs });
    }
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = findUnreferenced();
  if (process.argv.includes('--json')) console.log(JSON.stringify(list, null, 2));
  else for (const r of list) console.log(`${r.file}: ${r.name} (test refs: ${r.testRefs})`);
}
