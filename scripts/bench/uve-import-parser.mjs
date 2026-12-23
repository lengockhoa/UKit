#!/usr/bin/env node
// Compares the import scanner of the shipped index with a parser that builds a syntax tree (Rollup's), and optionally with the
// TypeScript compiler, on tracked files. Repo-only.
// Usage: node scripts/bench/uve-import-parser.mjs [--root <checkout>]... [--typescript <path of typescript.js>] [--out <file>]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseAst } from 'rollup/parseAst';
import { extractImports } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

/** Literal module specifiers named by import, export-from, import() and require(), read from the syntax tree. */
export function treeImports(code) {
  const out = new Set(); const text = (n) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : null);
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const x of n) walk(x); return; }
    let to = null;
    if (/^(?:Import|ExportNamed|ExportAll)Declaration$/.test(n.type) || n.type === 'ImportExpression') to = text(n.source);
    else if (n.type === 'CallExpression' && n.callee?.type === 'Identifier' && n.callee.name === 'require') to = text(n.arguments[0]);
    if (to != null) out.add(to);
    for (const k of Object.keys(n)) if (k !== 'type' && k !== 'start' && k !== 'end') walk(n[k]);
  };
  walk(parseAst(code, { allowReturnOutsideFunction: true })); return out;
}

export function trackedSources(root) {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 1 << 26 }).split('\0').filter((f) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(f) && !/\.d\.[cm]?ts$/.test(f));
}

/** `missing`: named by the parser, not by the scanner (a test could be left out). `extra`: the other way round (a test runs for nothing). */
export function compare(root, files, parse) {
  const r = { files: 0, unparsed: 0, imports: 0, missing: [], extra: 0, scannerMs: 0, parserMs: 0 };
  for (const f of files) {
    const code = fs.readFileSync(path.join(root, f), 'utf8'); let tree;
    let t = performance.now(); try { tree = parse(code, f); } catch { r.unparsed += 1; continue; } r.parserMs += performance.now() - t;
    t = performance.now(); const seen = new Set(extractImports(f, code).map((i) => i.to)); r.scannerMs += performance.now() - t;
    r.files += 1; r.imports += tree.size;
    for (const to of tree) if (!seen.has(to)) r.missing.push([f, to]);
    for (const to of seen) if (!tree.has(to)) r.extra += 1;
  }
  r.scannerMs = Math.round(r.scannerMs); r.parserMs = Math.round(r.parserMs); return r;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2); const all = (n) => args.flatMap((a, i) => (a === n ? [args[i + 1]] : []));
  const roots = all('--root'); if (!roots.length) roots.push(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
  const ts = all('--typescript')[0] ? createRequire(import.meta.url)(path.resolve(all('--typescript')[0])) : null;
  const result = { schema: 1, date: new Date().toISOString().slice(0, 10), node: process.version, typescript: ts?.version ?? null, projects: [] };
  for (const root of roots) {
    const files = trackedSources(root); const js = files.filter((f) => /\.[cm]?js$/.test(f));
    result.projects.push({
      name: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).name, commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 60_000 }).trim(),
      syntaxTree: compare(root, js, treeImports), typescript: ts ? compare(root, files, (c) => new Set(ts.preProcessFile(c, true, true).importedFiles.map((i) => i.fileName))) : null,
    });
  }
  const text = `${JSON.stringify(result, null, 1)}\n`; const out = all('--out')[0];
  if (out) fs.writeFileSync(out, text); else process.stdout.write(text);
}
