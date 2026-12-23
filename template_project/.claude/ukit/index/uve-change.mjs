// What a change did to a file's structure: symbols, import edges and exported contracts, base version against the working
// tree. Facts for the reader and for tools reading the plan. Test selection stays at file level, which is a superset, so
// nothing here can remove a test; a file that cannot be parsed is reported as such and still counts as changed.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { extractImports, extractScriptContent, extractSymbols } from './lib/index-core.mjs';
import { extractPolyglotImports } from './lib/polyglot-imports.mjs';

export const CHANGE_LIMITS = Object.freeze({ files: 60, bytes: 512 * 1024 });
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|java|cs|php|rb|rs|sql)$/i;

// `export { a as b }` and CommonJS exports carry a contract without a declaration of their own.
function exportNames(text) {
  const out = new Map();
  const put = (n, how) => { if (n && !out.has(n)) out.set(n, how); };
  for (const m of text.matchAll(/^[ \t]*export\s+(?:type\s+)?\{([^}]*)\}([^\n;]*)/gm)) for (const part of m[1].split(',')) { const [from, to] = part.trim().split(/\s+as\s+/); put((to ?? from).trim(), `${part.trim()}${m[2].trim()}`); }
  for (const m of text.matchAll(/^[ \t]*export\s+(?!type\s*\{|\{|\*)([^\n]*)/gm)) { const n = /^(?:default\b)/.test(m[1]) ? 'default' : /(?:function\s*\*?|class|const|let|var|interface|enum|type)\s+([A-Za-z_$][\w$]*)/.exec(m[1])?.[1]; put(n, m[1].replace(/=>[\s\S]*|\{\s*$|\{.*\}\s*$/, '').replace(/\s+/g, ' ').trim()); } // the callable shape, not its body
  for (const m of text.matchAll(/^[ \t]*(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=([^\n]*)/gm)) put(m[1], m[2].trim());
  return out;
}

export function structureOf(file, text) {
  const symbols = new Map();
  const rows = extractSymbols(file, text).filter((s) => s.line).sort((a, b) => a.line - b.line);
  const lines = text.split(/\r?\n/);
  const starts = [...new Set(rows.map((r) => r.line))];
  for (const r of rows) {
    const key = r.parent ? `${r.parent}.${r.name}` : r.name;
    const end = starts.find((l) => l > r.line) ?? lines.length + 1;
    const body = lines.slice(r.line - 1, end - 1).map((l) => l.trim()).filter(Boolean).join('\n');
    if (!symbols.get(key)?.includes(body)) symbols.set(key, `${symbols.get(key) ?? ''}${body}`);
  }
  const script = extractScriptContent(file, text) ?? text;
  const edges = new Map([...extractImports(file, script), ...extractPolyglotImports(file, text)].map((e) => [String(e.to ?? e.specifier), e.kind ?? 'import']));
  return { symbols, edges, contracts: exportNames(script) };
}

const diff = (a, b) => ({
  added: [...b.keys()].filter((k) => !a.has(k)).sort(),
  removed: [...a.keys()].filter((k) => !b.has(k)).sort(),
  changed: [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k)).sort(),
});

export function structuralChange({ root, base = 'HEAD', files = [], limits = CHANGE_LIMITS }) {
  const out = [];
  for (const [i, file] of files.entries()) {
    const skip = (reason) => out.push({ file, parsed: false, reason });
    if (i >= limits.files) { skip('over the file limit'); continue; }
    if (!CODE.test(file)) { skip('not a source file this parser reads'); continue; }
    let now = '';
    try { now = fs.readFileSync(path.join(root, file), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') { skip('unreadable'); continue; } }
    // A file absent at the base (new) or absent now (deleted) compares with the empty text, so all its parts are added/removed.
    const g = spawnSync('git', ['show', `${base}:./${file}`], { cwd: root, encoding: 'utf8', timeout: 20000, maxBuffer: 16 << 20, windowsHide: true });
    const before = g.status === 0 ? g.stdout : '';
    if (Math.max(now.length, before.length) > limits.bytes) { skip('over the size limit'); continue; }
    try {
      const a = structureOf(file, before); const b = structureOf(file, now);
      out.push({ file, parsed: true, symbols: diff(a.symbols, b.symbols), edges: diff(a.edges, b.edges), contracts: diff(a.contracts, b.contracts) });
    } catch (e) { skip(String(e?.message ?? e).slice(0, 80)); }
  }
  return { base, files: out };
}
