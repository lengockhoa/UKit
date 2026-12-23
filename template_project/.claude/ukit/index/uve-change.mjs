// What a change did to a file's structure: symbols, import edges and exported contracts, base version against the working
// tree. Facts for the reader and for tools reading the plan. Test selection stays at file level, which is a superset, so
// nothing here can remove a test; a file that cannot be parsed is reported as such and still counts as changed.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { extractImports, extractScriptContent, extractSymbols, stripCommentsStringAware } from './lib/index-core.mjs';
import { extractPolyglotImports } from './lib/polyglot-imports.mjs';
import { keyOf } from './uve-keys.mjs';

export const CHANGE_LIMITS = Object.freeze({ files: 60, bytes: 512 * 1024 });
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|java|cs|php|rb|rs|sql)$/i;

const JS = /\.(?:[cm]?[jt]sx?|vue|svelte)$/i;
const NAME = '[A-Za-z_$][\\w$]*';

// Where the text from `i` ends: at the body of a function or class (`header`), or at the end of the whole statement. Strings, templates and
// regular expressions are stepped over. When in doubt it reads too much, which can only turn "implementation" into "interface".
function endOf(text, i, header) {
  const open = []; let last = '';
  for (; i < text.length; i += 1) {
    const c = text[i];
    if (/["'`]/.test(c) || (c === '/' && (!last || /[=(,:;!&|?{}[>\n]/.test(last)))) {
      let set = false; i += 1;
      for (; i < text.length && (text[i] !== c || set); i += 1) { if (text[i] === '\\') i += 1; else if (c === '/') { if (text[i] === '[') set = true; else if (text[i] === ']') set = false; else if (text[i] === '\n') break; } }
      last = c; continue;
    }
    if (header && !open.length && text.startsWith('=>', i)) return i;
    if (header && !open.length && c === '{' && !/[:|&<,]/.test(last)) return i; // after a colon it is a type, not the body
    if (/[([{]/.test(c)) open.push(c);
    else if (/[)\]}]/.test(c)) { if (!open.length) return i; open.pop(); if (!header && !open.length && c === '}' && /^\s*(?:\n|;|$)/.test(text.slice(i + 1, i + 200))) return i + 1; }
    else if (!open.length && c === ';') return i;
    else if (!open.length && c === '\n' && !/[=,|&+?:<>(]/.test(last) && !/^\s*[.=|&?:+{]/.test(text.slice(i + 1, i + 200))) return i;
    if (!/\s/.test(c)) last = c;
  }
  return i;
}
const flat = (t) => t.replace(/\s+/g, ' ').trim();
const isFunction = (t) => /^(?:async\s+)?(?:function\b|\([^]*|[A-Za-z_$][\w$]*\s*=>)/.test(t) && /^(?:async\s+)?function\b|=>/.test(t);

/** What a user of a declaration can see: the header of a function; the header and the member headers of a class; everything of a value or a type. */
function visible(code, at) {
  const from = code.slice(at); const lead = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?/.exec(from)[0].length; const rest = from.slice(lead);
  if (/^(?:async\s+)?function\b/.test(rest)) return flat(rest.slice(0, endOf(rest, 0, true)));
  if (/^(?:abstract\s+)?class\b/.test(rest)) {
    const start = endOf(rest, 0, true); const end = endOf(rest, start, false); const body = rest.slice(start + 1, end); const members = [];
    for (let i = 0; i < body.length; i += 1) {
      if (/[\s;,}]/.test(body[i])) continue;
      const stop = endOf(body, i, true); const isBody = body[stop] === '{'; const head = flat(body.slice(i, stop));
      if (head && !/^(?:#|private\b|static\s*$)/.test(head)) members.push(head);
      i = isBody ? endOf(body, stop, false) - 1 : Math.max(stop, i);
    }
    return `${flat(rest.slice(0, start))} { ${members.sort().join('; ')} }`;
  }
  const value = new RegExp(`^(?:const|let|var)\\s+${NAME}\\s*(?::[^=]*)?=\\s*`).exec(rest);
  if (value && isFunction(flat(rest.slice(value[0].length, endOf(rest, value[0].length, false))))) return flat(rest.slice(0, endOf(rest, value[0].length, true)));
  return flat(rest.slice(0, endOf(rest, 0, false)));
}

// Every exported name with what its users can see. `export { a as b }` and CommonJS exports lead to the declaration in the same file.
function exportNames(code) {
  const out = new Map(); const put = (n, how) => { if (n && !out.has(n)) out.set(n, how); };
  const local = (n) => { const m = new RegExp(`^[ \\t]*(?:async\\s+function\\s*\\*?|function\\s*\\*?|(?:abstract\\s+)?class|const|let|var|interface|enum|type)\\s+${n.replace(/\$/g, '\\$')}(?![\\w$])`, 'm').exec(code); return m ? visible(code, m.index + /^[ \t]*/.exec(m[0])[0].length) : ''; };
  for (const m of code.matchAll(/^[ \t]*export\s+(?:type\s+)?\{([^}]*)\}([^\n;]*)/gm)) for (const part of m[1].split(',')) { const [from, to] = part.trim().split(/\s+as\s+/); put((to ?? from).trim(), flat(`${part} ${m[2]} ${m[2].trim() ? '' : local(from)}`)); }
  for (const m of code.matchAll(/^[ \t]*export\s+\*([^\n;]*)/gm)) put(`*${m[1].replace(/\s+/g, ' ')}`, 'everything of that module');
  for (const m of code.matchAll(/^[ \t]*(?=export\s+(?!type\s*\{|\{|\*))/gm)) {
    const at = m.index + m[0].length; const line = code.slice(at, at + 300);
    if (/^export\s+default\b/.test(line)) { const ref = new RegExp(`^export\\s+default\\s+(${NAME})\\s*(?:;|\\n|$)`).exec(line)?.[1]; put('default', `${visible(code, at)}${ref ? ` ${local(ref)}` : ''}`); continue; }
    const many = /^export\s+(?:const|let|var)\s*[{[]([^=]*)[}\]]\s*=/.exec(line);
    if (many) { for (const n of many[1].split(',')) put(n.split(':').pop().trim(), visible(code, at)); continue; }
    put(new RegExp(`(?:function\\s*\\*?|class|const|let|var|interface|enum|type|namespace)\\s*(${NAME})`).exec(line)?.[1], visible(code, at));
  }
  for (const m of code.matchAll(new RegExp(`^[ \\t]*(?:module\\.)?exports\\.(${NAME})\\s*=\\s*`, 'gm'))) { const at = m.index + m[0].length; const end = endOf(code, at, false); const v = flat(code.slice(at, end)); put(m[1], isFunction(v) ? flat(code.slice(at, endOf(code, at, true))) : `${v} ${/^[A-Za-z_$][\w$]*$/.test(v) ? local(v) : ''}`); }
  for (const m of code.matchAll(/^[ \t]*module\.exports\s*=\s*/gm)) { const at = m.index + m[0].length; const v = flat(code.slice(at, endOf(code, at, false))); put('module.exports', v); for (const n of new Set(v.match(new RegExp(NAME, 'g')))) if (v.length < 4000 && local(n)) put(`module.exports.${n}`, local(n)); }
  return out;
}

/** Names an import statement brings into the file, as written in the file. */
const importedNames = (code) => new Set([...code.matchAll(/(?:^|[;\n])\s*import\s+(?:type\s+)?([^'";]+?)\s+from\s*['"]|(?:const|let|var)\s+(\{[^}]*\}|[\w$]+)\s*=\s*(?:await\s+import|require)\s*\(/g)]
  .flatMap((m) => (m[1] ?? m[2]).split(/[{},]/)).map((x) => x.trim().split(/\s+as\s+|\s*:\s*/).pop().trim()).filter((x) => /^[A-Za-z_$][\w$]*$/.test(x)));

// Which function calls which, and which class extends which, among the names this file declares or imports. A call through a value is not seen.
function relationsOf(code, symbols) {
  const known = new Set([...[...symbols.keys()].filter((k) => !k.includes('.')), ...importedNames(code)]); const out = new Map();
  for (const [from, body] of symbols) {
    for (const m of body.matchAll(/(?<![\w$.])(function\s*\*?\s*|class\s+)?([A-Za-z_$][\w$]*)\s*\((?![^()]*\)\s*(?::[^{;=()]+)?\{)/g)) if (!m[1] && m[2] !== from && known.has(m[2])) out.set(`${from} -> ${m[2]}`, 'calls');
    const up = /\bclass\s+[\w$]+(?:<[^>]*>)?\s+extends\s+([\w$.]+)/.exec(body)?.[1]; if (up) out.set(`${from} extends ${up}`, 'extends');
  }
  return out;
}

/** The identity of a symbol: its file, its owner and its name. Lines, order and body are not part of it, so ordinary edits keep it. */
export const symbolId = (file, key) => keyOf('symbol', `${file}#${key}`);

export function structureOf(file, text) {
  const symbols = new Map();
  const rows = extractSymbols(file, text).filter((s) => s.line); const js = JS.test(file); const seen = new Set(rows.map((s) => s.name));
  // Values declared at the top level are symbols here too; the search index lists only what can be called.
  if (js) for (const m of text.matchAll(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) if (!seen.has(m[1])) { seen.add(m[1]); rows.push({ name: m[1], line: text.slice(0, m.index).split('\n').length }); }
  rows.sort((a, b) => a.line - b.line);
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
  const code = js ? stripCommentsStringAware(script) : text;
  return { symbols, edges, contracts: js ? exportNames(code) : new Map(), relations: js ? relationsOf(code, symbols) : new Map(), code: flat(code) };
}

// `interface`: something its users can see is different. `implementation`: the code is different and nothing visible is. Null: this language is not told apart.
function verdictOf(file, a, b, contracts) {
  if (!JS.test(file)) return null;
  if (contracts.added.length + contracts.removed.length + contracts.changed.length) return 'interface';
  return a.code === b.code ? 'none' : 'implementation';
}

/**
 * Symbols that went away in one place and came up in another with the same code: `renamed` in the same file, `relocated` with the same name
 * in another one. Only a match that no other symbol could also claim counts; anything else stays "removed" and "added".
 */
function movedSymbols(parsed) {
  const gone = []; const come = [];
  const shape = (key, body) => { const name = key.split('.').pop(); return body.replace(/^export\s+(?:default\s+)?/gm, '').replace(new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'), '\0'); };
  for (const { file, a, b, symbols } of parsed) {
    for (const k of symbols.removed) gone.push({ file, key: k, body: shape(k, a.symbols.get(k)) });
    for (const k of symbols.added) come.push({ file, key: k, body: shape(k, b.symbols.get(k)) });
  }
  const pair = (same) => gone.flatMap((g) => { const hits = come.filter((c) => c.body === g.body && same(g, c)); return hits.length === 1 && gone.filter((o) => o.body === g.body && same(o, hits[0])).length === 1 ? [{ from: symbolId(g.file, g.key), to: symbolId(hits[0].file, hits[0].key) }] : []; });
  return { renamed: pair((g, c) => g.file === c.file), relocated: pair((g, c) => g.file !== c.file && g.key === c.key) };
}

const diff = (a, b) => ({
  added: [...b.keys()].filter((k) => !a.has(k)).sort(),
  removed: [...a.keys()].filter((k) => !b.has(k)).sort(),
  changed: [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k)).sort(),
});

/** `importers(file)`: the files that import it, when the caller has the graph; then each visible change also names the files that mention it. */
export function structuralChange({ root, base = 'HEAD', files = [], limits = CHANGE_LIMITS, importers = null }) {
  const out = []; const parsed = [];
  const mentions = (file, names) => {
    const users = [...(importers?.(file) ?? [])].sort().map((f) => { try { return [f, stripCommentsStringAware(fs.readFileSync(path.join(root, f), 'utf8'))]; } catch { return [f, '']; } });
    return Object.fromEntries(names.map((n) => [n, users.filter(([, t]) => new RegExp(`(?<![\\w$])${n.replace(/^module\.exports\./, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`).test(t)).map(([f]) => f)]));
  };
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
      const symbols = diff(a.symbols, b.symbols); const contracts = diff(a.contracts, b.contracts); parsed.push({ file, a, b, symbols });
      out.push({ file, parsed: true, verdict: verdictOf(file, a, b, contracts), symbols, edges: diff(a.edges, b.edges), contracts, relations: diff(a.relations, b.relations), ...(importers ? { usedBy: mentions(file, [...contracts.removed, ...contracts.changed]) } : {}) });
    } catch (e) { skip(String(e?.message ?? e).slice(0, 80)); }
  }
  return { base, files: out, ...movedSymbols(parsed) };
}
