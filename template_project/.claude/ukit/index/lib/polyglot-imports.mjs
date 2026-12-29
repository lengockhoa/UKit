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

// Frameworks load modules they are given as strings. Only settings-like files are read for every dotted string;
// elsewhere only the calls that take a module name are.
const PY_SETTINGS_FILE = /(^|\/)((settings[^/]*|urls|celery|celeryconfig|celeryapp|wsgi|asgi)\.py|settings\/[^/]+\.py)$/;
// Django and Celery import these from every app in the list, without any file naming them.
const APP_MODULES = ['models', 'apps', 'admin', 'signals', 'tasks'];
const PY_NAME = String.raw`(['"])([A-Za-z_]\w*(?:\.\w+)*)(?::\w+)?\1`;
function frameworkNames(filePath, text) {
  const out = [];
  const strings = (body) => [...body.matchAll(new RegExp(PY_NAME, 'g'))].map((m) => m[2]);
  const calls = new RegExp(String.raw`\b(?:include|from_object|config_from_object|import_string|uvicorn\.run)\s*\(\s*${PY_NAME}`, 'g');
  // Pygments and others have an `include("state")` of their own: a module path has a dot.
  for (const m of text.matchAll(calls)) if (m[2].includes('.')) out.push(m[2]);
  for (const m of text.matchAll(/DJANGO_SETTINGS_MODULE['"]?[\s\]),=:]+(['"])([A-Za-z_]\w*(?:\.\w+)*)\1/g)) out.push(m[2]);
  for (const m of text.matchAll(/(?:\b[A-Z_]*APPS\s*\+?=|\bautodiscover_tasks\s*\()\s*[[(]([^\])]*)/g)) {
    for (const name of strings(m[1])) {
      const app = name.replace(/\.apps\.\w+$/, '');
      out.push(name, ...APP_MODULES.map((module) => `${app}.${module}`));
    }
  }
  if (PY_SETTINGS_FILE.test(filePath)) out.push(...strings(text).filter((name) => name.includes('.')));
  return out;
}

// `a = 1; import x` and `if y: from z import w`, up to the first quote or comment of the line. Each pattern reads the
// line once: a long generated line must not be rescanned from its start for every `;`.
function splitStatements(line) {
  if (!/[;:][ \t]*(?:import|from)[ \t]/.test(line)) return line;
  const cut = line.search(/['"#]/);
  const head = cut < 0 ? line : line.slice(0, cut);
  return head
    .replace(/^([ \t]*(?:if|elif|else|try|except|finally|with|for|while|def|class)\b[^;]*?):[ \t]*(?=(?:import|from)[ \t])/, '$1\n')
    .replace(/;[ \t]*(?=(?:import|from)[ \t])/g, '\n') + (cut < 0 ? '' : line.slice(cut));
}

function extractPython(filePath, content) {
  // Strings and comments are read in order, so quotes inside one do not open a docstring. A backslash joins two lines.
  // A statement after `;` or after `if ...:` / `try:` on the same line gets its own line.
  const text = String(content).replace(/^\uFEFF/, '')
    .replace(/("""|''')(?:\\[\s\S]|(?!\1)[^\\])*\1|'(?:\\[\s\S]|[^'\\\n])*'?|"(?:\\[\s\S]|[^"\\\n])*"?|#[^\n]*/g, (whole, triple) => (triple ? '' : whole))
    .replace(/\\\r?\n/g, ' ')
    .replace(/[^\r\n]+/g, splitStatements);
  const out = [];
  // A file that edits sys.path can reach a module from any folder: resolution has to know.
  const syspath = /\bsys\.path\b|\bfrom[ \t]+sys[ \t]+import\b[^\n#]*\bpath\b/.test(text);
  const push = (raw, optional = false) => out.push({ from: filePath, to: raw, kind: 'py-import', raw, ...(optional ? { optional: true } : {}), ...(syspath ? { syspath: true } : {}) });
  // `patch("pkg.mod.name")`, `monkeypatch.setattr("pkg.mod.name", v)` and `import_module("pkg.mod")` load a module too. Which prefix is the module is not
  // written, so each one is a candidate.
  const loaded = [...text.matchAll(/\b(?:patch(?:\.dict|\.multiple)?|setattr|delattr|import_module|__import__|importorskip|run_module)\s*\(\s*(?:(?:target|in_dict|name|modname|mod_name)\s*=\s*)?(['"])([A-Za-z_]\w*(?:\.\w+)*)\1/g)].map((m) => m[2]);
  // pytest imports the modules a `pytest_plugins` declaration names.
  for (const m of text.replace(/#[^'"\n]*$|^[ \t]*#[^\n]*/gm, '').matchAll(/^pytest_plugins[ \t]*(?::[^=\n]+)?\+?=[ \t]*(\[[^\]]*\]|\([^)]*\)|['"][^'"\n]*['"])/gm)) {
    loaded.push(...[...m[1].matchAll(/['"]([A-Za-z_]\w*(?:\.\w+)*)['"]/g)].map((s) => s[1]));
  }
  loaded.push(...frameworkNames(filePath, text));
  for (const name of new Set(loaded)) {
    const names = name.split('.');
    for (let i = 1; i <= names.length; i += 1) push(names.slice(0, i).join('.'), true);
  }
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([^\n#;]+)/gm)) {
    for (const part of m[1].split(',')) {
      const mod = part.trim().split(/\s+/)[0];
      if (/^[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*$/u.test(mod)) push(mod);
    }
  }
  for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.*(?:[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*)?)[ \t]+import[ \t]+(\([^)]*\)|[^\n#;]*)/gmu)) {
    const mod = m[1];
    if (!mod) continue;
    push(mod);
    // `from pkg import name`: name may be a submodule. Candidate edge only; absent file = it was a symbol.
    for (const part of m[2].replace(/[()\\]/g, ' ').split(',')) {
      const name = part.trim().split(/\s+/)[0];
      if (/^[\p{L}\p{N}_]+$/u.test(name)) push(mod.endsWith('.') ? `${mod}${name}` : `${mod}.${name}`, true);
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
      const cleaned = full.replace(/\s+as\s+[\p{L}\p{N}_]+$/u, '').replace(/::\*$/, '').replace(/\s+/g, '');
      if (/^(?:::)?[\p{L}\p{N}_]+(?:::[\p{L}\p{N}_]+)*$/u.test(cleaned)) out.push({ from: filePath, to: cleaned, kind: 'rs-use', raw: cleaned });
    }
  }
  return out;
}

// The names a Python `body` takes from the files `targets`; null when an import of one of them cannot be read.
export function importedPyNames(body, targets) {
  const stems = new Set(targets.map((t) => path.posix.basename(t.endsWith('/__init__.py') ? path.posix.dirname(t) : t, '.py')));
  const names = []; const found = new Set();
  for (const m of body.matchAll(/^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+)?import[ \t]+(\([^)]*\)|[^\n#;]*)/gm)) {
    const module = m[1]?.split('.').filter(Boolean).at(-1);
    for (const part of m[2].replace(/#.*$/gm, '').replace(/[()\\]/g, ' ').split(',')) {
      const [name, , alias] = part.trim().split(/\s+/);
      if (!name) continue;
      const stem = [module, ...name.split('.')].find((s) => stems.has(s));
      if (!stem) continue;
      if (name === '*') return null;
      found.add(stem);
      names.push(alias ?? name.split('.')[0]);
    }
  }
  return found.size === stems.size ? names : null;
}

// ---------------------------------------------------------------- resolution

function makeCtx(files, rootDir, readText) {
  const dirs = new Set(['']);
  for (const f of files) {
    let d = posix.dirname(f);
    while (d && d !== '.' && !dirs.has(d)) { dirs.add(d); d = posix.dirname(d); }
  }
  return { files, dirs, rootDir, readText, crates: null, tops: null, syspath: new Set(), settings: new Map(), configs: new Map(), py: new Map() };
}

// Module name -> the folders it could be imported from: every folder holding `name.py`, or a `name/` with Python below.
function pyTops(ctx) {
  if (ctx.tops) return ctx.tops;
  ctx.tops = new Map();
  for (const f of ctx.files) {
    if (!isPy(f)) continue;
    const segs = f.slice(0, -3).split('/');
    for (let i = 0; i < segs.length; i += 1) {
      if (segs[i] === '__main__' || segs[i] === '__init__') continue; // the program being run, not a module name
      if (!ctx.tops.has(segs[i])) ctx.tops.set(segs[i], new Set());
      ctx.tops.get(segs[i]).add(segs.slice(0, i).join('/'));
    }
  }
  return ctx.tops;
}

// What one folder's files say: read once, however many folders lie below it.
function configAt(dir, ctx) {
  let out = ctx.configs.get(dir);
  if (out) return out;
  out = { configured: ctx.syspath.has(join(dir, 'conftest.py')), renames: [] };
  for (const file of ['pyproject.toml', 'setup.cfg', 'setup.py', 'pytest.ini', '.pytest.ini', 'pytest.toml', '.pytest.toml', 'tox.ini']) {
    const text = ctx.readText?.(join(dir, file));
    if (!text) continue;
    if (/pythonpath|package[-_]dir/i.test(text)) out.configured = true;
    for (const block of text.matchAll(/package[-_]dir["']?\s*[=:]\s*(\{[^}]*\}|(?:\r?\n[ \t]+[^\n]+)+)/g)) {
      for (const m of block[1].matchAll(/["']?([A-Za-z_][\w.]*)["']?[ \t]*[=:][ \t]*["']?([\w./-]+)/g)) {
        out.renames.push({ name: m[1].split('.'), dir: posix.normalize(join(dir, m[2])).replace(/^\.$|\/$/g, '') });
      }
    }
    // TOML also writes the map as a table (`[tool.setuptools.package-dir]`) or a dotted key; hatch's `sources` is folder -> name.
    const rename = (name, to) => out.renames.push({ name: name.split(/[./]/), dir: posix.normalize(join(dir, to)).replace(/^\.$|\/$/g, '') });
    for (const m of text.matchAll(/^[ \t]*package-dir\.["']?([A-Za-z_][\w.]*)["']?[ \t]*=[ \t]*["']([\w./-]*)["']/gm)) rename(m[1], m[2]);
    for (const [, table, body] of text.matchAll(/^\[(tool\.setuptools\.package-dir|tool\.hatch\.build(?:\.targets\.\w+)?\.sources)\][^\n]*((?:\n(?![ \t]*\[).*)*)/gm)) {
      for (const m of body.matchAll(/^[ \t]*["']?([\w./-]+)["']?[ \t]*=[ \t]*["']([\w./-]*)["']/gm)) {
        const hatch = table.includes('hatch'); const name = m[hatch ? 2 : 1];
        if (/^[A-Za-z_]/.test(name)) { out.configured = true; rename(name, m[hatch ? 1 : 2]); }
      }
    }
  }
  ctx.configs.set(dir, out);
  return out;
}

// What the project files above the importer (configuration, conftest.py) say about import paths. `configured`: some path setting exists, so the
// folder an import comes from cannot be told from the layout. `renames`: setuptools `package-dir` entries with a name.
function pySettings(dir, ctx) {
  const known = ctx.settings.get(dir);
  if (known) return known;
  const out = { configured: false, renames: [] };
  for (const a of ancestors(dir)) {
    const own = configAt(a, ctx);
    if (own.configured) out.configured = true;
    out.renames.push(...own.renames);
  }
  ctx.settings.set(dir, out);
  return out;
}

// Names a project folder of the same name does not shadow unless a path setting puts it first.
const PY_STDLIB = new Set(('abc argparse array ast asyncio base64 bisect builtins calendar collections concurrent configparser contextlib copy csv ctypes '
  + 'dataclasses datetime decimal difflib dis email enum errno fnmatch fractions functools gc getpass gettext glob gzip hashlib heapq hmac html http '
  + 'importlib inspect io ipaddress itertools json keyword locale logging lzma math mimetypes multiprocessing numbers operator os pathlib pickle '
  + 'platform plistlib pprint queue random re secrets select shlex shutil signal site smtplib socket sqlite3 ssl stat statistics string struct '
  + 'subprocess sys sysconfig tarfile tempfile textwrap threading time timeit tkinter token tokenize tomllib trace traceback types typing unicodedata '
  + 'unittest urllib uuid venv warnings wave weakref xml zipfile zipimport zlib zoneinfo').split(' '));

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

// A Python import resolves by the importer's folder, not by the importer: one answer serves every file there.
function resolvePyOnce(edge, ctx) {
  const key = `${posix.dirname(edge.from)}\0${edge.raw}\0${edge.syspath === true ? 1 : 0}`;
  let r = ctx.py.get(key);
  if (!r) ctx.py.set(key, r = resolvePy(edge, ctx));
  return r;
}

function resolvePy(edge, ctx) {
  const raw = edge.raw;
  const dots = raw.match(/^\.*/)[0].length;
  const parts = raw.slice(dots).split('.').filter(Boolean);
  const tryFrom = (base, names = parts) => {
    const hits = [];
    const pkgInit = join(base, '__init__.py');
    if (ctx.files.has(pkgInit)) hits.push(pkgInit);
    let dir = base;
    let leaf = null;
    for (let i = 0; i < names.length; i += 1) {
      const mod = join(dir, `${names[i]}.py`);
      const pkg = join(dir, names[i], '__init__.py');
      const last = i === names.length - 1;
      if (ctx.files.has(mod) && last) { leaf = mod; hits.push(mod); break; }
      if (ctx.files.has(pkg)) { hits.push(pkg); leaf = pkg; dir = join(dir, names[i]); continue; }
      if (ctx.dirs.has(join(dir, names[i]))) { dir = join(dir, names[i]); leaf = last ? 'namespace' : null; continue; }
      return null;
    }
    if (names.length === 0) return hits.length ? hits : (ctx.dirs.has(base) ? [] : null);
    return leaf ? hits : null;
  };
  if (dots > 0) {
    let base = posix.dirname(edge.from);
    base = base === '.' ? '' : base;
    for (let i = 1; i < dots; i += 1) { if (!base) return { uncertain: true }; base = posix.dirname(base); base = base === '.' ? '' : base; }
    const hits = tryFrom(base);
    return hits ? { hits } : { uncertain: true };
  }
  const from = posix.dirname(edge.from);
  const roots = [...ancestors(from), 'src'];
  const top = parts[0];
  const settings = pySettings(from === '.' ? '' : from, ctx);
  const { renames } = settings;
  const configured = settings.configured || edge.syspath === true;
  // A folder that is itself a package (tests/app beside app) is not on the path, so its match does not end the search.
  let near = null;
  const packaged = [];
  for (const r of roots) {
    const hits = tryFrom(r);
    if (!hits?.length) continue;
    if (r && ctx.files.has(join(r, '__init__.py'))) packaged.push(...hits);
    else { near = [...packaged, ...hits]; break; }
  }
  if (near && !configured) return { hits: near };
  // pytest's `pythonpath`, sys.path edits, src layouts, a sub-project or a Django folder put other folders on the
  // path, often in ways no file states. So every folder that could hold the name counts: an extra run costs less
  // than a test reported unaffected. A folder that is itself a package is only a root when something edits the path.
  const hits = [...(near ?? packaged)];
  let local = false;
  const std = PY_STDLIB.has(top);
  if (configured || !std) {
    for (const base of pyTops(ctx).get(top) ?? []) {
      const inPackage = ctx.files.has(join(base, '__init__.py'));
      if (inPackage && (!configured || std)) continue;
      const found = tryFrom(base);
      if (found) hits.push(...found.filter((hit) => hit !== join(base, '__init__.py')));
      // A missing submodule below a folder that looks like the module's home: the import is local, its target unknown.
      else if (!std && !inPackage && (configured || ctx.files.has(join(base, `${top}.py`)) || ctx.files.has(join(base, top, '__init__.py')))) local = true;
    }
  }
  for (const { name, dir } of renames) {
    if (!name.every((part, i) => parts[i] === part)) continue;
    // `import pkg` itself is the mapped folder's __init__.py.
    const rest = parts.slice(name.length);
    const found = rest.length ? tryFrom(dir, rest) : (ctx.files.has(join(dir, '__init__.py')) ? [join(dir, '__init__.py')] : null);
    if (found) hits.push(...found); else local = true;
  }
  if (hits.length) return { hits };
  local ||= roots.some((r) => ctx.files.has(join(r, `${top}.py`)) || ctx.dirs.has(join(r, top)));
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
  const reader = readText ?? (rootDir ? (rel) => { try { const file = path.join(rootDir, rel); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null; } catch { return null; } } : null);
  const ctx = makeCtx(fileSet, rootDir, reader);
  ctx.syspath = new Set(imports.filter((edge) => edge?.syspath === true).map((edge) => edge.from));
  const out = [];
  const seen = new Set();
  for (const edge of imports) {
    if (!isPolyglotEdge(edge)) { out.push(edge); continue; }
    const key = `${edge.from}\0${edge.kind}\0${edge.raw}\0${edge.optional ? 1 : 0}\0${edge.pathAttr ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const base = { from: edge.from, kind: edge.kind, raw: edge.raw, ...(edge.optional ? { optional: true } : {}), ...(edge.pathAttr ? { pathAttr: edge.pathAttr } : {}), ...(edge.syspath ? { syspath: true } : {}) };
    const r = isPy(edge.from) ? resolvePyOnce(edge, ctx) : resolveRs(edge, ctx);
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
