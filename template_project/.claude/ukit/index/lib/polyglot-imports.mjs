// Python + Rust import edges for imports.json (WP-05).
//
// Extraction is syntactic and file-local (`extractPolyglotImports`); resolution needs the indexed file set and
// runs at build time (`resolvePolyglotImports`), re-deriving every edge from its stored `raw` field so a file
// added/removed later never leaves a stale target. Output edge contract (consumed by uve.mjs, the native
// impact op and index-core):
//   resolved   { from, to: <project file>, kind, raw }
//   external   { from, to: <module name>, kind, raw }          std / third-party: no project file
//   uncertain  { from, to: './<path-ish>', kind, raw, uncertain: true }   looks project-local, no file found.
// Uncertain edges start with '.' so every consumer treats them as UNRESOLVED (never silently dropped).
import fs from 'node:fs';
import path from 'node:path';

const posix = path.posix;
export const POLYGLOT_KINDS = new Set(['py-import', 'rs-mod', 'rs-use']);
export const isPolyglotEdge = (edge) => POLYGLOT_KINDS.has(edge?.kind);
const isPy = (p) => typeof p === 'string' && p.endsWith('.py');
const isRs = (p) => typeof p === 'string' && p.endsWith('.rs');

// ---------------------------------------------------------------- extraction

export function extractPolyglotImports(filePath, content) {
  if (isPy(filePath)) return extractPython(filePath, content);
  if (isRs(filePath)) return extractRust(filePath, content);
  return [];
}

function extractPython(filePath, content) {
  const text = String(content).replace(/^\uFEFF/, '').replace(/("""|''')[\s\S]*?\1/g, '');
  const out = [];
  const push = (raw, optional = false) => out.push({ from: filePath, to: raw, kind: 'py-import', raw, ...(optional ? { optional: true } : {}) });
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([^\n#;]+)/gm)) {
    for (const part of m[1].split(',')) {
      const mod = part.trim().split(/\s+/)[0];
      if (/^\w+(?:\.\w+)*$/.test(mod)) push(mod);
    }
  }
  for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.*(?:\w+(?:\.\w+)*)?)[ \t]+import[ \t]+(\([^)]*\)|[^\n#;]*)/gm)) {
    const mod = m[1];
    if (!mod) continue;
    push(mod);
    // `from pkg import name`: name may be a submodule. Candidate edge only; absent file = it was a symbol.
    for (const part of m[2].replace(/[()\\]/g, ' ').split(',')) {
      const name = part.trim().split(/\s+/)[0];
      if (/^\w+$/.test(name)) push(mod.endsWith('.') ? `${mod}${name}` : `${mod}.${name}`, true);
    }
  }
  return out;
}

function expandUse(spec) {
  // `a::{b, c::d, self}` -> ['a::b', 'a::c::d', 'a']
  const brace = spec.indexOf('{');
  if (brace < 0) return [spec.trim()];
  const prefix = spec.slice(0, brace).replace(/::\s*$/, '').trim();
  let depth = 0;
  let start = brace + 1;
  const parts = [];
  for (let i = brace + 1; i < spec.length; i += 1) {
    const ch = spec[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') { if (depth === 0) { parts.push(spec.slice(start, i)); break; } depth -= 1; }
    else if (ch === ',' && depth === 0) { parts.push(spec.slice(start, i)); start = i + 1; }
  }
  const out = [];
  for (const part of parts) {
    const p = part.trim();
    if (!p) continue;
    for (const sub of expandUse(p)) out.push(sub === 'self' ? prefix : (prefix ? `${prefix}::${sub}` : sub));
  }
  return out;
}

function extractRust(filePath, content) {
  const text = String(content).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const out = [];
  for (const m of text.matchAll(/(#\[\s*path\s*=\s*"([^"]+)"\s*\]\s*)?^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?mod[ \t]+(\w+)[ \t]*;/gm)) {
    out.push({ from: filePath, to: m[3], kind: 'rs-mod', raw: m[3], ...(m[2] ? { pathAttr: m[2] } : {}) });
  }
  for (const m of text.matchAll(/^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+([^;]+);/gm)) {
    for (const full of expandUse(m[1])) {
      const cleaned = full.replace(/\s+as\s+\w+$/, '').replace(/::\*$/, '').replace(/\s+/g, '');
      if (/^(?:::)?\w+(?:::\w+)*$/.test(cleaned)) out.push({ from: filePath, to: cleaned, kind: 'rs-use', raw: cleaned });
    }
  }
  return out;
}

// ---------------------------------------------------------------- resolution

function makeCtx(files, rootDir, readText) {
  const dirs = new Set(['']);
  for (const f of files) {
    let d = posix.dirname(f);
    while (d && d !== '.' && !dirs.has(d)) { dirs.add(d); d = posix.dirname(d); }
  }
  return { files, dirs, rootDir, readText, crates: null };
}

// Project-relative './' specifier from the importer: every downstream resolver (uve.mjs, native impact, index-core) already handles it.
function relSpec(from, target) {
  const r = posix.relative(posix.dirname(from), target);
  return r.startsWith('.') ? r : `./${r}`;
}

function ancestors(dir) {
  const out = [];
  let d = dir === '.' ? '' : dir;
  for (;;) { out.push(d); if (!d) break; const n = posix.dirname(d); d = n === '.' ? '' : n; }
  return out;
}
const join = (...p) => posix.join(...p.filter((x) => x !== '')) ;

function resolvePy(edge, ctx) {
  const raw = edge.raw;
  const dots = raw.match(/^\.*/)[0].length;
  const parts = raw.slice(dots).split('.').filter(Boolean);
  const tryFrom = (base) => {
    const hits = [];
    const pkgInit = join(base, '__init__.py');
    if (ctx.files.has(pkgInit)) hits.push(pkgInit);
    let dir = base;
    let leaf = null;
    for (let i = 0; i < parts.length; i += 1) {
      const mod = join(dir, `${parts[i]}.py`);
      const pkg = join(dir, parts[i], '__init__.py');
      const last = i === parts.length - 1;
      if (ctx.files.has(mod) && last) { leaf = mod; hits.push(mod); break; }
      if (ctx.files.has(pkg)) { hits.push(pkg); leaf = pkg; dir = join(dir, parts[i]); continue; }
      if (ctx.dirs.has(join(dir, parts[i]))) { dir = join(dir, parts[i]); leaf = last ? 'namespace' : null; continue; }
      return null;
    }
    if (parts.length === 0) return hits.length ? hits : (ctx.dirs.has(base) ? [] : null);
    return leaf ? hits : null;
  };
  if (dots > 0) {
    let base = posix.dirname(edge.from);
    base = base === '.' ? '' : base;
    for (let i = 1; i < dots; i += 1) { if (!base) return { uncertain: true }; base = posix.dirname(base); base = base === '.' ? '' : base; }
    const hits = tryFrom(base);
    return hits ? { hits } : { uncertain: true };
  }
  const roots = [...ancestors(posix.dirname(edge.from)), 'src'];
  for (const r of roots) {
    const hits = tryFrom(r);
    if (hits && hits.length) return { hits };
  }
  const top = parts[0];
  const local = roots.some((r) => ctx.files.has(join(r, `${top}.py`)) || ctx.dirs.has(join(r, top)));
  return local ? { uncertain: true } : { external: true };
}

function rustCrateRoot(from, ctx) {
  for (const a of ancestors(posix.dirname(from))) {
    for (const cand of [join(a, 'lib.rs'), join(a, 'main.rs'), join(a, 'src', 'lib.rs'), join(a, 'src', 'main.rs')]) {
      if (ctx.files.has(cand)) return cand;
    }
  }
  return null;
}
const modDirOf = (file) => (['lib.rs', 'main.rs', 'mod.rs'].includes(posix.basename(file)) ? posix.dirname(file) : join(posix.dirname(file), posix.basename(file, '.rs'))).replace(/^\.$/, '');
function modFile(dir, name, ctx) {
  for (const c of [join(dir, `${name}.rs`), join(dir, name, 'mod.rs')]) if (ctx.files.has(c)) return c;
  return null;
}
function workspaceCrates(ctx) {
  if (ctx.crates) return ctx.crates;
  const map = new Map();
  for (const f of ctx.files) {
    if (!/(^|\/)src\/lib\.rs$/.test(f)) continue;
    const crateDir = f.replace(/(^|\/)src\/lib\.rs$/, '').replace(/\/$/, '');
    let name = null;
    try { name = ctx.readText?.(join(crateDir, 'Cargo.toml'))?.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1] ?? null; } catch { /* fall back */ }
    name = name ?? (crateDir ? posix.basename(crateDir) : null);
    if (name) map.set(name.replace(/-/g, '_'), f);
  }
  ctx.crates = map;
  return map;
}

function descend(startDir, segs, ctx) {
  const hits = [];
  let dir = startDir;
  for (const seg of segs) {
    const f = modFile(dir, seg, ctx);
    if (!f) break;
    hits.push(f);
    dir = modDirOf(f);
  }
  return hits;
}

function resolveRs(edge, ctx) {
  const { from, raw } = edge;
  if (edge.kind === 'rs-mod') {
    const f = edge.pathAttr ? join(posix.dirname(from) === '.' ? '' : posix.dirname(from), edge.pathAttr) : modFile(modDirOf(from), raw, ctx);
    return f && ctx.files.has(posix.normalize(f)) ? { hits: [posix.normalize(f)] } : { uncertain: true };
  }
  const segs = raw.replace(/^::/, '').split('::');
  const head = segs[0];
  if (head === 'crate') {
    const root = rustCrateRoot(from, ctx);
    if (!root) return { uncertain: true };
    return { hits: [root, ...descend(modDirOf(root), segs.slice(1), ctx)] };
  }
  if (head === 'self') return { hits: [from, ...descend(modDirOf(from), segs.slice(1), ctx)] };
  if (head === 'super') {
    let dir = modDirOf(from);
    let i = 0;
    for (; segs[i] === 'super'; i += 1) dir = posix.dirname(dir) === '.' ? '' : posix.dirname(dir);
    const root = rustCrateRoot(from, ctx);
    const parentFile = [join(dir, 'mod.rs'), `${dir}.rs`, join(dir, 'lib.rs'), join(dir, 'main.rs')].find((c) => ctx.files.has(c)) ?? null;
    if (!parentFile && !root) return { uncertain: true };
    return { hits: [...(parentFile ? [parentFile] : [root]), ...descend(dir, segs.slice(i), ctx)] };
  }
  const child = modFile(modDirOf(from), head, ctx);
  if (child) return { hits: [child, ...descend(modDirOf(child), segs.slice(1), ctx)] };
  const lib = workspaceCrates(ctx).get(head);
  if (lib) return { hits: [lib, ...descend(modDirOf(lib), segs.slice(1), ctx)] };
  return { external: true };
}

/**
 * Re-derive every py/rs edge from its `raw` field against `fileSet` (a Set of project-relative posix paths).
 * Non-polyglot edges pass through untouched. Idempotent.
 */
export function resolvePolyglotImports(imports, fileSet, { rootDir = null, readText = null } = {}) {
  if (!imports.some(isPolyglotEdge)) return imports;
  const reader = readText ?? (rootDir ? (rel) => { try { return fs.readFileSync(path.join(rootDir, rel), 'utf8'); } catch { return null; } } : null);
  const ctx = makeCtx(fileSet, rootDir, reader);
  const out = [];
  const seen = new Set();
  for (const edge of imports) {
    if (!isPolyglotEdge(edge)) { out.push(edge); continue; }
    const key = `${edge.from}\0${edge.kind}\0${edge.raw}\0${edge.optional ? 1 : 0}\0${edge.pathAttr ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const base = { from: edge.from, kind: edge.kind, raw: edge.raw, ...(edge.optional ? { optional: true } : {}), ...(edge.pathAttr ? { pathAttr: edge.pathAttr } : {}) };
    const r = isPy(edge.from) ? resolvePy(edge, ctx) : resolveRs(edge, ctx);
    if (r.hits) {
      for (const hit of new Set(r.hits)) if (hit !== edge.from) out.push({ ...base, to: relSpec(edge.from, hit) });
    } else if (r.uncertain && !edge.optional) {
      out.push({ ...base, to: `./${edge.raw.replace(/^\.+/, '').replace(/[.:]+/g, '/') || '.'}?unresolved`, uncertain: true });
    } else {
      // external / optional-without-file: kept (never dropped) so a later-added file re-resolves from `raw`.
      out.push({ ...base, to: edge.raw });
    }
    // optional submodule candidate with no file: it was a symbol import; the primary edge already exists.
  }
  return out;
}
