// Universal Intelligent Verification Engine (UVE) - ONE canonical engine on top of test-batches.mjs.
// Dependency-free ESM (node: builtins only). Works unchanged under Claude Code, Codex and omp.
//
// SAFETY INVARIANT: every discovered test FILE gets exactly one status and the counts sum to the universe:
//   executed   run this time          cached     valid reusable evidence (UVE-written receipt, integrity checked)
//   unaffected proven by the NATIVE impact op (never by the JS closure)   required   must run (includes everything unknown)
// A ranker/LLM can only ADD to `required`. Anything that cannot be proven falls to `required` (never dropped).
// Plan statuses are required|cached|unaffected; `executed` replaces `required` once the run happened.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileAccessKey } from './uve-file-access.mjs';
import { isBuiltin } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RANK_MODEL, rank } from './uve-rank.mjs';
import { dropGraph, keepGraph, meanings, storedPath } from './uve-graph-store.mjs';
import { WAIT_MS, askTogether, askTogetherSync, questionKey, untouchedSince } from './uve-inflight.mjs';
import { nativeImpact, resolveNativeBackend, runNativeOpSync } from './lib/native.mjs';
import { isJvmFile } from './lib/batch-kit.mjs';
import { SPAWN_SPECS, acquireOwnerLock, isTestPath, releaseLock } from './lib/impact.mjs';
import { CONFIG_COPY_RE, GENERATED_RE, projectFiles } from './uve-candidate.mjs';
import { commonInputs, declaredNeeds, declaredRelations, evidenceContracts, externalInputs, externalStateOf, factsIn, inPaths, isRunnerInput, nearerPackages, needsOf, once, readsFiles, RELATION_KINDS } from './uve-evidence-inputs.mjs';
import { FACT_RULES, hasNonLiteralLoad, langOf } from './lib/file-facts.mjs';
import { importedPyNames } from './lib/polyglot-imports.mjs';
import { packageNameOf, readJson, readText, realOf, sha256, toPosix, writeAtomic } from './lib/kit.mjs';
import { KEY_KINDS, canonical, computation, digestOf, keyOf, keyed, kindOf, nodeId, sayKey } from './uve-keys.mjs';
export { canonical, sha256 };

export const UVE_SCHEMA = 1;
export const STATUSES = Object.freeze(['executed', 'cached', 'unaffected', 'required']);
const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.py', '.rs']);
const RESOLVE_EXT = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json'];
// Env NAMES (never values) that may influence a test result; only allow-listed names that are set enter the key.
export const ENV_ALLOWLIST = Object.freeze(['CI', 'NODE_ENV', 'NODE_OPTIONS', 'TZ', 'LANG', 'LC_ALL', 'UKIT_BLOCK_BREAKER']);
export const DEFAULT_EVIDENCE_MAX = 20000;
export const EVIDENCE_MAX_AGE_MS = 30 * 86_400_000; // what no fingerprint sees (OS patches, drift) bounds how long a pass may be reused
const SELF = fileURLToPath(import.meta.url);

export const rulesHash = () => sha256(fs.readFileSync(SELF));

// quotepath=false: otherwise a changed "src/chấm công.js" arrives as an octal-escaped name no index knows, and every test runs.
// diff.relative=false: the caller rebases diff names from the repository root itself; a user setting must not do it twice.
// A hook's GIT_DIR without GIT_WORK_TREE makes git treat `root` as the top of the work tree, so a package below the top
// gets mixed names. Drop it when git finds that same repository from `root` by itself.
function gitEnv(root) {
  const { GIT_DIR: dir, ...rest } = process.env;
  if (!dir || process.env.GIT_WORK_TREE) return process.env;
  const found = spawnSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: root, env: rest, encoding: 'utf8', timeout: 20000 });
  try { return found.status === 0 && fs.realpathSync(found.stdout.trim()) === fs.realpathSync(path.resolve(root, dir)) ? rest : process.env; } catch { return process.env; }
}

function git(root, args) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', '-c', 'diff.relative=false', ...args], { cwd: root, env: gitEnv(root), encoding: 'utf8', timeout: 20000, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.split('\n').map((s) => s.trim()).filter(Boolean) : null;
}

// ---------------------------------------------------------------- changed files (staged + unstaged + untracked vs ref)

export function gitChangedFiles(root, { since = null } = {}) {
  let base = 'HEAD';
  if (since === 'last-tag') base = git(root, ['describe', '--tags', '--abbrev=0'])?.[0] ?? null;
  else if (since) base = since;
  if (!base) return { ok: false, reason: `cannot resolve --since ${since}`, files: [] };
  const diff = git(root, ['diff', '--name-only', '--no-renames', base]);
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard']);
  if (!diff || !untracked) return { ok: false, reason: 'git diff failed (not a git work tree or bad ref)', files: [] };
  const head = git(root, ['rev-parse', 'HEAD'])?.[0] ?? null;
  // git diff names files from the repository root, ls-files from `root`: in a package below the repository root,
  // name both from `root` (a change outside the package stays in the list as ../...).
  const prefix = git(root, ['rev-parse', '--show-prefix'])?.[0] ?? '';
  const changed = prefix ? diff.map((p) => path.posix.relative(prefix, toPosix(p))) : diff;
  return { ok: true, base, head, files: [...new Set([...changed, ...untracked].map(toPosix))].sort() };
}

// ---------------------------------------------------------------- index + import graph

export function loadIndex(root) {
  const dir = path.join(root, '.cache', 'index');
  const meta = readJson(path.join(dir, 'meta.json'));
  const imports = readJson(path.join(dir, 'imports.json'));
  const files = readJson(path.join(dir, 'files.json'));
  const testsMap = readJson(path.join(dir, 'tests-map.json'));
  if (!meta || !imports?.items || !files?.items) return { ok: false, reason: 'index missing (run: node .claude/ukit/index/refresh-index.mjs)' };
  if (typeof meta.schemaVersion !== 'number' || !meta.generatedAt || !(Date.parse(imports.generatedAt) <= Date.parse(meta.generatedAt)) || imports.schemaVersion !== meta.schemaVersion) {
    // An incremental refresh rewrites meta but leaves an unchanged imports.json older; that is valid. Newer-than-meta or a schema skew is not.
    return { ok: false, reason: 'index meta mismatch (meta.json vs imports.json generatedAt/schemaVersion)' };
  }
  // One build publishes several files: after a crash in between, edges and file digests can disagree.
  for (const name of Object.keys(meta.artifactDigests ?? {})) {
    if (!['imports.json', 'files.json', 'tests-map.json'].includes(name)) continue;
    const text = readText(path.join(dir, name));
    if (text == null || sha256(text) !== meta.artifactDigests[name]) return { ok: false, reason: `index ${name} is not from the build meta.json describes (run: node .claude/ukit/index/refresh-index.mjs)` };
  }
  const generatedAtMs = Date.parse(meta.generatedAt);
  if (!Number.isFinite(generatedAtMs)) return { ok: false, reason: 'index generatedAt unreadable' };
  return { ok: true, meta, generatedAtMs, imports: djangoRequestImports(root, files.items, imports.items), files: files.items, testsMap: testsMap?.items ?? [] };
}

const LIT = String.raw`(['"])[\w.@/ -]+\1`;
const FS_IMPORT = /^[ \t]*import\s+(?:(?:\*\s*as\s+)?([\w$]+)|\{([\w$,\s]+)\})\s+from\s+(['"])(?:node:)?fs\3[ \t]*;?/gm;

/**
 * The project files a module reads through `fs`, when its text names every one of them: each use of the import is
 * readFileSync/existsSync on `new URL('<literal>', import.meta.url)` or `path.join(<own directory>, '<literal>'...)`.
 * Null when any use is something else; the caller must then assume it can read anything.
 */
export function literalReads(text, file) {
  const imports = [...text.matchAll(FS_IMPORT)];
  if (imports.length !== 1 || (text.match(/['"`](?:node:)?fs['"`]/g) ?? []).length !== 1) return null;
  const [whole, ns, named] = imports[0];
  const names = ns ? [ns] : named.split(',').map((x) => x.trim()).filter(Boolean);
  if (names.some((n) => !/^[\w$]+$/.test(n) || (!ns && !/^(readFileSync|existsSync)$/.test(n)))) return null; // `a as b`
  const callee = ns ? `${ns.replace(/\$/g, '\\$')}\\.(?:readFileSync|existsSync)` : `(?:${names.join('|')})`;
  const at = `(?:new\\s+URL\\(\\s*(?<url>${LIT.replace('\\1', '\\k<q>').replace('([', '(?<q>[')})\\s*,\\s*import\\.meta\\.url\\s*\\)`
    + `|path\\.(?:join|resolve)\\(\\s*(?:__dirname|import\\.meta\\.dirname)(?<parts>(?:\\s*,\\s*(?:'[\\w.@/ -]+'|"[\\w.@/ -]+"))+)\\s*\\))`;
  const reads = new Set();
  let bad = false;
  const rest = text.replace(whole, '').replace(new RegExp(`(?<![\\w$.])${callee}\\(\\s*${at}(?=\\s*[,)])`, 'g'), (...m) => {
    const g = m.at(-1);
    const parts = g.url ? [g.url.slice(1, -1)] : [...g.parts.matchAll(/'([^']+)'|"([^"]+)"/g)].map((x) => x[1] ?? x[2]);
    const rel = path.posix.normalize(path.posix.join(path.posix.dirname(file), ...parts));
    if (parts.some((x) => x.startsWith('/')) || /^\.\.(?=$|[\\/])/.test(rel)) bad = true;
    reads.add(rel);
    return '';
  });
  if (bad || names.some((n) => new RegExp(`(?<![\\w$])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(rest))) return null;
  return [...reads].sort();
}

const JS_FROM = /\.(?:[cm]?[jt]sx?|vue|svelte)$/;
const RUNNER_PKG = /^(?:vitest|jest|mocha|@jest\/globals|@vitest\/.+)$/;

/**
 * Imports that are neither relative nor clearly external. `links`: package directory of this project -> files that import
 * it by name. `aliases`: file -> a specifier that is no file, builtin, installed or declared package (a `#name`, a bundler
 * or tsconfig alias), so it may stand for any file of the project.
 */
function projectSpecifiers(root, index, packages) {
  const dirs = new Map(); const declared = new Set();
  for (const { filePath } of index.files) {
    if (path.posix.basename(filePath) !== 'package.json') continue;
    const pkg = readJson(path.join(root, filePath));
    if (typeof pkg?.name === 'string') dirs.set(pkg.name, path.posix.dirname(filePath) === '.' ? '' : `${path.posix.dirname(filePath)}/`);
    for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) for (const n of Object.keys(pkg?.[k] ?? {})) declared.add(n);
  }
  const memo = new Map();
  const installed = (from, name) => {
    for (let d = path.posix.dirname(from); ; d = path.posix.dirname(d)) {
      const key = `${d}/node_modules/${name}`;
      if (!memo.has(key)) memo.set(key, fs.existsSync(path.join(root, key)));
      if (memo.get(key)) return true;
      if (d === '.' || d === '/') return false;
    }
  };
  const links = new Map(); const linked = new Map(); const aliases = new Map();
  for (const [from, specs] of packages) {
    if (!JS_FROM.test(from)) continue;
    for (const spec of specs) {
      if (isBuiltin(spec)) continue;
      const name = packageNameOf(spec);
      if (dirs.has(name)) { const d = dirs.get(name); if (!links.has(d)) links.set(d, new Set()); links.get(d).add(from); linked.set(from, name); continue; }
      if (spec.startsWith('#') || !(declared.has(name) || RUNNER_PKG.test(name) || installed(from, name))) aliases.set(from, spec);
    }
  }
  return { links, linked, aliases };
}

export { hasNonLiteralLoad, madeCode } from './lib/file-facts.mjs';
/** file -> { sha, facts } as the index read it, or null when it read it under other rules. A row with `facts: null` could not be read. */
export const indexedFacts = (index) => (index.meta?.factRules !== FACT_RULES ? null
  : new Map(index.files.filter((f) => f.sha256 && f.facts !== null && CODE_EXT.has(path.extname(f.filePath))).map((f) => [f.filePath, { sha: f.sha256, facts: f.facts ?? {} }])));

export function buildGraph(root, index) {
  const known = new Set(index.files.map((f) => f.filePath));
  // The path the index uses for a file, or null. The same file may be imported in another letter case (on a volume that
  // ignores case) or through a directory link; a file outside the project is not ours to follow.
  let realRoot = null;
  // Most names asked for are not there: one listing per directory answers them all. Only plain ASCII names are answered this
  // way, because volumes fold other letters by rules of their own; everything else is asked of the file system.
  const listed = new Map();
  const absent = (rel) => {
    const dir = path.posix.dirname(rel); const name = path.posix.basename(rel);
    if (!/^[\x20-\x7e]+$/.test(name)) return false;
    if (!listed.has(dir)) { let names = null; try { names = new Set(fs.readdirSync(path.join(root, dir)).map((x) => x.toLowerCase())); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') names = new Set(); } listed.set(dir, names); }
    return listed.get(dir) !== null && !listed.get(dir).has(name.toLowerCase());
  };
  const fileAt = (rel) => {
    if (known.has(rel)) return rel;
    if (absent(rel)) return null;
    try {
      if (!fs.statSync(path.join(root, rel)).isFile()) return null;
      const real = toPosix(path.relative(realRoot ??= fs.realpathSync.native(root), fs.realpathSync.native(path.join(root, rel))));
      return real.startsWith('../') || path.isAbsolute(real) ? null : real;
    } catch { return null; }
  };
  const fwd = new Map();
  const rev = new Map();
  const unresolved = new Map();
  const nodes = new Set();
  const packages = new Map(); // file -> its non-relative import specifiers
  const add = (m, k, v) => { let s = m.get(k); if (!s) m.set(k, s = new Set()); s.add(v); };
  const memo = new Map();
  // Where the file system answers a path in another way than the kept graph's rule (the first of its meanings the index knows).
  // Null when one stored path has two answers (`./dir` and `./dir/`): then that graph cannot stand for this one.
  let overrides = new Map(); const answers = new Map();
  const compare = (base, hit) => {
    const at = storedPath(base); if (answers.has(at)) { if (answers.get(at) !== hit) overrides = null; return; } answers.set(at, hit);
    if (hit !== at && (known.has(at) || hit !== `${at}.js`) && hit !== (meanings(at).find((c) => known.has(c)) ?? null)) overrides?.set(at, hit);
  };
  const resolve = (from, spec) => {
    const key = `${path.posix.dirname(from)}\0${spec}`;
    if (memo.has(key)) return memo.get(key);
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    let hit = null;
    if (!/^\.\.(?=$|[\\/])/.test(base)) {
      for (const c of [base, ...RESOLVE_EXT.map((e) => base + e), ...RESOLVE_EXT.map((e) => `${base}/index${e}`)]) if ((hit = fileAt(c))) break;
      compare(base, hit);
    }
    memo.set(key, hit);
    return hit;
  };
  for (const e of index.imports) {
    nodes.add(e.from);
    if (typeof e.to === 'string' && !e.to.startsWith('.')) add(packages, e.from, e.to);
    if (typeof e.to !== 'string' || !e.to.startsWith('.')) continue; // builtins / packages: covered by lockfile + node-version inputs
    const to = resolve(e.from, e.to);
    if (!to) { add(unresolved, e.from, e.to); continue; }
    nodes.add(to);
    add(fwd, e.from, to);
    add(rev, to, e.from);
  }
  for (const f of index.files) if (CODE_EXT.has(path.extname(f.filePath))) nodes.add(f.filePath);
  const readers = new Map();
  // null: reads no file. { reads }: reads exactly these. { opaque }: can read files its text does not name.
  const reader = (f) => {
    if (readers.has(f)) return readers.get(f);
    const all = [...(packages.get(f) ?? [])].filter(readsFiles).sort();
    if (!all.length) return null;
    let reads = null;
    if (all.every((m) => /^(node:)?fs$/.test(m))) try { reads = literalReads(fs.readFileSync(path.join(root, f), 'utf8'), f); } catch { /* opaque */ }
    if (reads?.some((r) => { try { return !fs.statSync(path.join(root, r)).isFile(); } catch { return false; } })) reads = null; // a directory
    const r = reads ? { reads } : { opaque: all.find((m) => !/^(node:)?fs$/.test(m)) ?? all[0] };
    readers.set(f, r);
    return r;
  };
  const mapped = new Set((index.testsMap ?? []).flatMap((m) => m.tests ?? [])); // tied to their sources by the tests map
  const indexedSha = new Map(index.files.map((f) => [f.filePath, f.sha256]));
  const graph = { root, fwd, rev, overrides, unresolved, nodes, known, packages, indexedSha, facts: indexedFacts(index), reader, mapped, ...projectSpecifiers(root, index, packages) };
  let support = null;
  Object.defineProperty(graph, 'support', { enumerable: false, get: () => (support ??= runnerSupport(root, graph, resolve)) });
  return graph;
}

// Files the test runner loads by itself: its configuration, the plugins and setup files that names, and what those import.
// No test imports them, so no edge leads from a test to them, yet every test runs under them.
const RUNNER_CONFIG = /(^|\/)((vitest|vite|jest|playwright|babel|ava)\.(config|workspace|setup)\b[^/]*|\.(mocharc|babelrc|swcrc)[^/]*|conftest\.py)$/;
// Where a settings module is named (runner configuration, environment files, CI), and where a project says it uses Django.
const DJANGO_CONFIG = /(^|\/)(pytest\.ini|tox\.ini|setup\.cfg|pyproject\.toml|manage\.py|\.env[^/]*|\.envrc|Dockerfile|Makefile|(docker-)?compose[^/]*\.ya?ml|\.gitlab-ci\.yml|\.github\/workflows\/[^/]+\.ya?ml)$/;
const DJANGO_DEPENDS = /(^|\/)(requirements[^/]*\.txt|requirements\/[^/]+\.txt|pyproject\.toml|setup\.(cfg|py)|Pipfile|tox\.ini|pytest\.ini)$/;
const DJANGO_SETTINGS_RE = /(?:DJANGO_SETTINGS_MODULE["']?[\s\]),=:]+|--ds[= ])\s*["']?([A-Za-z_]\w*(?:\.\w+)*)/g;
// The indexed files a dotted module named in `file` can be, looked up from that file's folder and every folder above it.
function moduleFiles(graph, file, name) {
  const module = name.replace(/\./g, '/');
  const hits = [];
  for (let dir = path.posix.dirname(file); ; dir = path.posix.dirname(dir)) {
    for (const c of [`${module}.py`, `${module}/__init__.py`, `src/${module}.py`]) {
      const hit = path.posix.join(dir, c);
      if (graph.known.has(hit)) hits.push(hit);
    }
    if (dir === '.') return hits;
  }
}
/** The settings files the project names. `unknown`: it uses Django and none is named, so any project file may be in every test. */
function djangoSettings(root, graph, top) {
  const text = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
  // Dot files and CI files are in no index: list the root, each folder with a manage.py, and the workflows.
  const files = new Set([...graph.known, ...top]);
  for (const dir of ['.github/workflows', ...[...graph.known].filter((f) => f.endsWith('/manage.py')).map((f) => path.posix.dirname(f))]) {
    try { for (const name of fs.readdirSync(path.join(root, dir))) files.add(`${dir}/${name}`); } catch { /* no such folder */ }
  }
  const modules = new Set(); let used = false;
  for (const file of files) {
    const config = DJANGO_CONFIG.test(file); const depends = DJANGO_DEPENDS.test(file);
    if (!config && !depends) continue;
    const body = text(file);
    used ||= (depends && /pytest[-_]django/i.test(body)) || (/(^|\/)manage\.py$/.test(file) && /\bdjango\b/.test(body));
    if (!config) continue;
    for (const m of body.matchAll(DJANGO_SETTINGS_RE)) for (const hit of moduleFiles(graph, file, m[1])) modules.add(hit);
  }
  // None is named: every file that sets INSTALLED_APPS may be the one.
  if (used && !modules.size) for (const f of graph.known) if (f.endsWith('.py') && /^[ \t]*(INSTALLED_APPS\b|settings\.configure\()/m.test(text(f))) modules.add(f);
  return { modules, unknown: used && !modules.size };
}
// What a request or a URL lookup loads and Django's startup does not: a test client, reverse(), resolve(), a live server.
const URL_USE = /\b\w*[Cc]lient\b|(?<![.\w])(?:reverse|reverse_lazy|resolve|resolve_url|redirect)\s*\(|live_server|LiveServer|APITestCase|get_absolute_url|(?<![\w])render\s*\(|render_to_string|get_template\b|TemplateResponse|call_command|get_resolver|\bdjango_app\b|\bselenium\b|\bpage\.goto\b|ROOT_URLCONF|mark\.urls\b|getfixturevalue\s*\((?!\s*['"])|\bself\.app\b|\bget_model\b|get_[wa]sgi_application|WSGIHandler|ASGIHandler|BaseHandler|\brun_checks\b/;
const PY_TEST_FILE = /(^|\/)(test_[^/]*|[^/]*_test|tests)\.py$/;
// The statements at the left edge, each with its body; decorators stay with what they decorate.
function pyBlocks(body) {
  const blocks = [];
  for (const part of body.split(/^(?=@|def |async def |class |[A-Za-z_])/m)) {
    if (blocks.length && /^@/.test(blocks.at(-1)) && !/^(?:async )?(?:def|class) /m.test(blocks.at(-1))) blocks[blocks.length - 1] += part;
    else blocks.push(part);
  }
  return blocks;
}
// Every `*APPS` in the settings is a list of strings, or a sum of such lists: the forms the import scan reads in full.
const APPS_LIST = /^[A-Z_]*APPS[ \t]*\+?=[ \t]*[[(](?:\s|,|(['"])[\w.]+\1|#[^\n\])]*(?=\n))*[\])](?=[ \t]*(?:#[^\n]*)?$)/gm;
const APPS_SUM = /^[A-Z_]*APPS[ \t]*=[ \t]*[A-Z_]*APPS(?:[ \t]*\+[ \t]*[A-Z_]*APPS)*(?=[ \t]*(?:#[^\n]*)?$)/gm;
function appsAreWritten(bodies) {
  const all = bodies.join('\n').replace(/\r\n?/g, '\n');
  return /^INSTALLED_APPS[ \t]*=/m.test(all) && !/APPS\b/.test(all.replace(APPS_LIST, '').replace(APPS_SUM, '').replace(/#.*$/gm, ''));
}
/**
 * The import list with ROOT_URLCONF and MIDDLEWARE moved off the settings: an edge from there says every test loads the views.
 * They hang from the test files that reach a client or a URL lookup instead. Anything not understood leaves the list as it is.
 */
function djangoRequestImports(root, files, imports) {
  const known = new Set(files.map((f) => f.filePath));
  let top = [];
  try { top = fs.readdirSync(root); } catch { /* only the indexed files */ }
  const { modules } = djangoSettings(root, { known }, top);
  if (!modules.size) return imports;
  const text = (f) => readText(path.join(root, f)) ?? '';
  const target = (e) => (typeof e.to === 'string' && e.to.startsWith('.') ? path.posix.join(path.posix.dirname(e.from), e.to) : null);
  const out = new Map(); const importers = new Map();
  for (const e of imports) {
    const to = target(e); if (!to) continue;
    if (!out.has(e.from)) out.set(e.from, []); out.get(e.from).push([e, to]);
    if (!importers.has(to)) importers.set(to, []); importers.get(to).push(e.from);
  }
  // The settings modules and what they take over (`from .base import *`).
  const settings = new Set(modules);
  for (const f of settings) for (const [e, to] of out.get(f) ?? []) if (!e.optional) settings.add(to);
  const urlconfs = new Set(); const middleware = new Set();
  for (const f of settings) {
    const body = text(f).replace(/#.*$/gm, '');
    for (const m of body.matchAll(/\bROOT_URLCONF\s*=\s*(['"])([\w.]+)\1/g)) urlconfs.add(m[2]);
    for (const m of body.matchAll(/\bMIDDLEWARE(?:_CLASSES)?\b[^=\n(]*(?:\+?=|\.(?:append|extend|insert)\()\s*[[(]?([^\])]*)/g)) for (const n of m[1].matchAll(/['"]([\w.]+)['"]/g)) middleware.add(n[1]);
  }
  const isModule = (file, name) => { const stem = name.replace(/\./g, '/'); return [`${stem}.py`, `${stem}/__init__.py`].some((c) => file === c || file.endsWith(`/${c}`)); };
  const targets = new Set(); let urls = false;
  const loads = (e, to) => {
    if (!e.optional || typeof e.raw !== 'string') return false;
    if (urlconfs.has(e.raw) && isModule(to, e.raw)) { urls = true; return true; }
    return !to.endsWith('/__init__.py') && [...middleware].some((n) => n.startsWith(`${e.raw}.`)) && isModule(to, e.raw);
  };
  const dropped = new Set();
  for (const f of settings) for (const [e, to] of out.get(f) ?? []) if (loads(e, to)) { dropped.add(e); targets.add(to); }
  // The URLconf also loads models the app list does not show: move it only when every app is written out.
  if (!urls || !appsAreWritten([...settings].map(text))) return imports;
  const users = []; const py = [...known].filter((f) => f.endsWith('.py'));
  const shared = new Map(); // conftest.py and the other files that hold fixtures or hooks, cut into top level blocks
  for (const f of py) {
    if (settings.has(f)) continue;
    const body = readText(path.join(root, f));
    if (body === null) return imports;
    // A module-level reverse() runs while Django starts: then the URLs are loaded for every test.
    if (/^\w+\s*=[^\n]*(?<![.\w])reverse\(/m.test(body)) return imports;
    // A signal receiver that asks for a URL can run under any test.
    if (/^[ \t]*@(?:[\w.]+\.)?receiver\b/m.test(body) && URL_USE.test(body)) return imports;
    const conftest = path.posix.basename(f) === 'conftest.py';
    if (conftest || (!PY_TEST_FILE.test(f) && /^@(?:[\w.]+\.)?fixture\b|\bfixture\(|^(?:async )?def pytest_/m.test(body))) shared.set(f, pyBlocks(body));
    if (!conftest && URL_USE.test(body)) users.push(f);
  }
  const fixtures = new Set(); const helpers = new Map(); // names a shared file imports from a file that can request
  const reach = () => {
    const seen = new Set(users);
    for (const f of seen) for (const from of importers.get(f) ?? []) if (!settings.has(from)) seen.add(from);
    return seen;
  };
  const seen = reach();
  for (const [f] of shared) {
    const used = (out.get(f) ?? []).filter(([, to]) => seen.has(to));
    if (!used.length) continue;
    const names = importedPyNames(text(f), used.map(([, to]) => to));
    if (!names) return imports;
    helpers.set(f, names);
  }
  // Fixtures that request, directly or through a helper or another such fixture, until no new one is found.
  for (let grew = true; grew;) {
    grew = false;
    for (const [f, blocks] of shared) {
      const names = [...fixtures, ...(helpers.get(f) ?? [])];
      const asks = names.length ? new RegExp(`(?<![\\w])(?:${names.join('|')})(?![\\w])`) : null;
      for (const block of blocks) {
        if (/^(?:from|import)\s/.test(block) || !(URL_USE.test(block) || asks?.test(block))) continue;
        const found = /^@(?:[\w.]+\.)?fixture\b([\s\S]*?)^(?:async )?def (\w+)/m.exec(block);
        // Anything else that requests (a hook, a helper, an autouse fixture, a computed name) can run for every test.
        if (!found || /autouse|name\s*=\s*(?!['"])/.test(found[1])) return imports;
        const name = /name\s*=\s*['"](\w+)['"]/.exec(found[1])?.[1] ?? found[2];
        if (!fixtures.has(name)) { fixtures.add(name); grew = true; }
      }
    }
  }
  // `usefixtures` in the pytest configuration gives a fixture to every test, without its name in any of them.
  const everywhere = (f) => /(^|\/)(\.?pytest\.(ini|toml)|tox\.ini|setup\.cfg|pyproject\.toml)$/.test(f) && /^[ \t]*usefixtures\b/m.test(text(f));
  if (fixtures.size && [...new Set([...known, ...top])].some(everywhere)) return imports;
  if (fixtures.size) {
    const asks = new RegExp(`(?<![\\w])(?:${[...fixtures].join('|')})(?![\\w])`);
    for (const f of py) if (isTestPath(f) && path.posix.basename(f) !== 'conftest.py' && asks.test(text(f))) seen.add(f);
    for (const f of seen) for (const from of importers.get(f) ?? []) if (!settings.has(from)) seen.add(from);
  }
  const added = [];
  for (const from of seen) {
    if (!isTestPath(from) || path.posix.basename(from) === 'conftest.py') continue;
    for (const to of targets) {
      const rel = path.posix.relative(path.posix.dirname(from), to);
      added.push({ from, to: rel.startsWith('.') ? rel : `./${rel}`, kind: 'py-import', raw: 'django-request', optional: true });
    }
  }
  return [...imports.filter((e) => !dropped.has(e)), ...added];
}
function runnerSupport(root, graph, resolve) {
  let top = [];
  try { top = fs.readdirSync(root); } catch { /* unreadable root: only the indexed files */ }
  const seen = new Set([...graph.known, ...graph.nodes, ...top].filter((f) => (RUNNER_CONFIG.test(f) || isRunnerInput(f)) && !CONFIG_COPY_RE.test(f)));
  // pytest-django loads the settings module its configuration names, and Django then loads the apps, for every test.
  const django = djangoSettings(root, graph, top);
  for (const file of django.modules) seen.add(file);
  seen.unknownSettings = django.unknown;
  // pytest loads the plugins `addopts = -p module` names for every test.
  for (const file of new Set([...graph.known, ...top])) {
    if (!/(^|\/)(\.?pytest\.(ini|toml)|tox\.ini|setup\.cfg|pyproject\.toml)$/.test(file)) continue;
    const body = readText(path.join(root, file)) ?? '';
    if (body.includes('addopts')) for (const m of body.matchAll(/(?<![\w-])-p[ \t"',=]*([A-Za-z_]\w*(?:\.\w+)*)/g)) for (const hit of moduleFiles(graph, file, m[1])) seen.add(hit);
  }
  const named = (from, text) => {
    for (const m of text.matchAll(/(['"`])((?:<rootDir>\/)?[\w@.][\w@./-]*)\1/g)) {
      const spec = m[2].replace('<rootDir>/', '');
      const plain = !/[./]/.test(spec.replace(/^\.+\//, '/'));
      if (plain && !m[2].startsWith('<rootDir>/')) continue; // a plain word is not a path
      // A jest `preset` names a folder; jest reads the preset file inside it, and nothing else of a `<rootDir>/name`.
      const preset = () => resolve(from, `./${path.posix.join(spec, 'jest-preset')}`);
      const hit = plain ? preset() : resolve(from, spec) ?? resolve('package.json', spec) ?? preset();
      if (hit && !/\.(test|spec)\./.test(hit) && !/^package\.json$/.test(hit)) seen.add(hit);
    }
  };
  const pkg = readJson(path.join(root, 'package.json'));
  for (const k of ['vitest', 'jest', 'mocha', 'ava', 'babel']) if (pkg?.[k]) named('package.json', JSON.stringify(pkg[k]));
  // The imports of these files are followed by the native program, the names in their text are read here, until neither adds one.
  // Without its answer the set is `incomplete`: no key is made from it and every test runs.
  for (const read = new Set(); ;) {
    if ([...seen].some((f) => !read.has(f) && graph.fwd.get(f)?.size)) { const all = follow(graph, [[...seen]]); if (!all) seen.incomplete = true; for (const f of all?.files[0] ?? []) seen.add(f); }
    const fresh = [...seen].filter((f) => !read.has(f)); if (!fresh.length) return seen;
    for (const f of fresh) { read.add(f); if (/\.([cm]?[jt]s|json|ya?ml)$|rc$/.test(f)) named(f, readText(path.join(root, f)) ?? ''); }
  }
}

// True when every mention of the changed file's name in a runner file is a whole fixed path that is certainly another file.
function namesOnlyOthers(root, file, text, changed) {
  const real = (f) => { try { return fs.realpathSync.native(f); } catch { return null; } };
  const target = real(path.join(root, changed)); if (!target) return false;
  const base = path.posix.basename(changed); const here = path.join(root, path.dirname(file));
  const rest = text.replace(/(\bnew\s+URL\(\s*|\bpath\.(?:join|resolve)\(\s*(?:__dirname|import\.meta\.dirname)\s*,\s*)?(['"])([^'"\n]*)\2(?=(\s*,\s*import\.meta\.url\s*)?\))?/g, (whole, call, _q, lit, url) => {
    if (!lit.includes(base) || (!path.isAbsolute(lit) && !(call && (/^new/.test(call) ? url : true)))) return whole;
    const hit = real(path.isAbsolute(lit) && !call ? lit : path.join(here, lit));
    return hit && hit !== target ? '' : whole;
  });
  return !rest.includes(base);
}

// What a file depends on, or with `back` what depends on it, is computed by the native `closure` op alone; here are only the imports
// each file states. { files, from } per group of starts (from: the start that led to a file, only with `back`), null without an answer.
const rowsOf = new WeakMap(); // the imports of a graph, as numbers
export function follow(graph, groups, { back = false } = {}) {
  let rows = rowsOf.get(graph);
  if (!rows) {
    const names = []; const at = new Map(); const uses = [];
    const id = (f) => { let i = at.get(f); if (i === undefined) { i = names.length; at.set(f, i); names.push(f); uses.push([]); } return i; };
    for (const [f, tos] of graph.fwd) { const i = id(f); uses[i] = [...tos].map(id); }
    rowsOf.set(graph, rows = { names, uses, id });
  }
  const { names, uses, id } = rows; const starts = groups.map((g) => [...g].map(id)); const env = nativeEnv(graph.root ?? PACKAGE_ROOT);
  const r = nativeIsOurs({ env }) ? runNativeOpSync('closure', { uses, starts, back }, { timeoutMs: 20_000, env }) : { ok: false };
  const named = (lists) => lists.map((list) => list.map((n) => names[n]));
  return r.ok && r.value.files?.length === groups.length ? { files: named(r.value.files), from: named(r.value.from) } : null;
}
const closures = new WeakMap(); const CLOSURES_AT_ONCE = 1000; // bounds the size of one answer
/** Follows the imports of many files with few questions; forwardClosure then answers from here. */
export function followImports(graph, files) {
  let known = closures.get(graph); if (!known) closures.set(graph, known = new Map());
  const open = [...new Set(files)].filter((f) => !known.has(f));
  for (let i = 0; i < open.length; i += CLOSURES_AT_ONCE) {
    const part = open.slice(i, i + CLOSURES_AT_ONCE); const answer = follow(graph, part.map((f) => [f]));
    part.forEach((f, k) => known.set(f, answer && new Set(answer.files[k])));
  }
  return known;
}
/** A file and everything it imports, directly or not; null when the native program does not answer. */
export const forwardClosure = (graph, start) => followImports(graph, [start]).get(start);

// ---------------------------------------------------------------- conservative triggers

const TRIGGERS = [
  [/(^|\/)package\.json$/, 'package.json'],
  [/(^|\/)(yarn\.lock|package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json|bun\.lockb?)$/, 'lockfile'],
  [/(^|\/)(vitest|jest)\.(config|workspace|setup)[^/]*$/, 'test runner config'],
  [/(^|\/)(setup|globalSetup|global-setup|test-setup|setupTests)[^/]*\.[cm]?[jt]sx?$/, 'test setup file'],
  [/(^|\/)tests?\/(helpers?|fixtures?|support|__fixtures__)([./]|$)/, 'shared test helper/fixture'],
  [/(^|\/)__(fixtures|mocks)__\//, 'shared test fixture'],
  [/(^|\/)fixtures?\//, 'shared fixture dir'],
  [/(^|\/)\.env(\..*)?$/, '.env file'],
  [/(^|\/)(native|prebuilds)\//, 'native / prebuilds'],
  [/(^|\/)\.claude\/settings[^/]*\.json$/, 'claude settings'],
  [/(^|\/)\.nvmrc$|(^|\/)\.node-version$|(^|\/)\.tool-versions$/, 'node version pin'],
];
// Shared code that guards access or data: a mistake there shows in tests that no import leads to, so the tests of these areas and the
// tests that cross modules run too. Other tests keep the proof they have.
const HIGH_IMPACT = [
  ['security', /^(?:security|secrets?|credentials?|crypto|cryptography|encryption|sandbox)$/],
  ['authorization', /^(?:auth|authn|authz|authentication|authorization|permissions?|rbac|acl)$/],
  ['data integrity', /^(?:integrity|migrations?|transactions?)$/],
];
const wordsOfPath = (file) => toPosix(file).replace(/\.[^./]+$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/);
export const highImpactOf = (file) => { const words = wordsOfPath(file); return HIGH_IMPACT.find(([, re]) => words.some((w) => re.test(w)))?.[0] ?? null; };
const guardsOrCrosses = (file) => highImpactOf(file) !== null || wordsOfPath(file).some((w) => /^(?:integration|e2e|acceptance|system|smoke)$/.test(w));
export function triggerFor(file) {
  for (const [re, why] of TRIGGERS) if (re.test(file)) return why;
  return null;
}
// UKit-generated outputs that are never test inputs. Explicit list: anything else unknown stays conservative.
// `.ukit/storage/config.json` is deliberately NOT generated: it configures runtime behaviour.
export const GENERATED_PATHS = Object.freeze([/^docs\/memory\/topics\//, /^\.cache\//, /^\.ukit\/storage\/(?!config\.json$)/, CONFIG_COPY_RE]);
export const isGeneratedPath = (f) => GENERATED_PATHS.some((re) => re.test(toPosix(f)));

export function envFingerprint() {
  return { node: process.version.split('.')[0], modules: process.versions.modules, platform: process.platform, arch: process.arch };
}

/** How a relation between two files was found, and how far that can be trusted. Only imports are read off the code itself. */
export const EDGE_SOURCES = Object.freeze({
  import: 'verified', 'workspace package': 'verified', 'runtime coverage': 'observed', 'model proposal': 'proposed',
  ...Object.fromEntries(RELATION_KINDS.map((k) => [`declared ${k}`, 'declared'])), 'names a generated file': 'heuristic',
  'tests map': 'heuristic', 'failure history': 'heuristic', 'text reference': 'heuristic', 'child process': 'heuristic', 'directory listing': 'heuristic', 'computed load': 'heuristic', 'made code': 'heuristic', 'unknown specifier': 'heuristic', 'unresolved import': 'heuristic',
});
export const edge = (from, to, source) => ({ from, to, source, confidence: EDGE_SOURCES[source] });
/** Every relation the graph holds, each with its source: files that import files, files that name a package of this project, and names that lead nowhere known. */
export function* graphEdges(g) {
  for (const [from, to] of g.fwd) for (const t of to) yield edge(from, t, 'import');
  for (const [dir, users] of g.links) for (const u of users) yield edge(u, dir || '.', 'workspace package');
  for (const [from, spec] of g.aliases) yield edge(from, spec, 'unknown specifier');
  for (const [from, specs] of g.unresolved) for (const x of specs) yield edge(from, x, 'unresolved import');
}

/**
 * Relations that no import shows: the declared ones, and code that names a generated file without importing it, which may be
 * what writes that file. `next(file)` gives what a change in `file` reaches through them, with the source of each.
 */
function hiddenRelations(root, graph, text, facts) {
  const { rules, problems } = declaredRelations(root); const code = [...graph.nodes].filter((n) => CODE_EXT.has(path.extname(n)));
  const marked = code.filter((n) => GENERATED_RE.test(n) || facts(n).gen); const isOutput = (n) => rules.some((r) => r.kind === 'generator' && inPaths(r.to, n));
  const writers = new Map(); // file -> generated files it names
  for (const g of marked) { const base = path.posix.basename(g); for (const n of code) if (n !== g && !graph.fwd.get(n)?.has(g) && !isTestPath(n) && text(n).includes(base)) writers.set(n, [...(writers.get(n) ?? []), g]); }
  const targets = rules.map((r) => [...graph.nodes].filter((n) => inPaths(r.to, n)));
  const known = new Set([...writers.values()].flat());
  return {
    problems, count: rules.map((r, i) => [`declared ${r.kind}`, r.from.length * targets[i].length]),
    generated: code.filter((n) => marked.includes(n) || isOutput(n)).sort().map((file) => ({ file, generator: isOutput(file) ? 'declared' : known.has(file) ? 'named in code' : 'unknown' })),
    next: (f) => [...rules.flatMap((r, i) => (inPaths(r.from, f) ? targets[i].map((n) => [n, `declared ${r.kind}`]) : [])), ...(writers.get(f) ?? []).map((n) => [n, 'names a generated file'])],
  };
}
const MIGRATION_RE = /(^|\/)migrations?\//i; // applied by a tool that lists the directory

// Setup files and plugins the configuration names by an expression: nobody can say which file that is, so nothing is known about it.
const SETUP_VALUE_RE = /\b(setupFiles|setupFilesAfterEnv|globalSetup|globalTeardown)\b\s*(?::\s*(\[[^\]]*\]|(?:[^,\n}()]|\((?:[^()]|\([^()]*\))*\))+)|(?=[,}]))/g;
const FIXED_PATH_RE = /\b(?:path\.)?(?:resolve|join|fileURLToPath)\s*\(\s*(?:(?:__dirname|import\.meta\.dirname|process\.cwd\(\))\s*,\s*)?(?=['"`]|new URL)|\bnew\s+URL\s*\(|\bimport\.meta\.url\b/g;
export function computedRunnerFiles(configs, textOf) {
  const out = {};
  for (const f of configs) {
    if (!JS_FROM.test(f)) continue;
    const t = textOf(f) ?? '';
    if (hasNonLiteralLoad(t)) { out[f] = 'loads a module by a computed name'; continue; }
    for (const m of t.matchAll(SETUP_VALUE_RE)) if (m[2] === undefined || m[2].replace(FIXED_PATH_RE, '').replace(/(['"])[^'"\n]*\1|`[^`$]*`/g, '').replace(/[[\](),\s]/g, '')) { out[f] = `${m[1]} is computed`; break; }
  }
  return out;
}

// ---------------------------------------------------------------- hashing / evidence keys

// Files git ignores (generated modules): an import finds them, no change list names them. Installed dependencies and
// build output are left out. null: too much to compare, so nothing is skipped or reused.
function ignoredFiles(root, keep, under = '.', max = 20000) {
  const out = []; let seen = 0;
  const walk = (rel) => {
    if (/(^|\/)(node_modules|site-packages|__pycache__|target|\.[^/]+)\/$/.test(rel) || fs.existsSync(path.join(root, rel, 'pyvenv.cfg'))) return true;
    let entries = []; try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return true; }
    return entries.every((e) => (++seen > max ? false : e.isDirectory() ? walk(`${rel}${e.name}/`) : (add(`${rel}${e.name}`), true)));
  };
  const add = (f) => { if (keep.test(f)) out.push(f); };
  for (const f of git(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '--', under]) ?? []) { if (!f.endsWith('/')) add(f); else if (!walk(f)) return null; }
  return out.sort();
}

export function createHasher(root) {
  const memo = new Map();
  const file = (rel) => {
    if (memo.has(rel)) return memo.get(rel);
    let h = null;
    try { h = sha256(fs.readFileSync(path.join(root, rel))); } catch { /* missing */ }
    memo.set(rel, h);
    return h;
  };
  const tree = (rel) => {
    const parts = [];
    const walk = (r) => {
      let ents = [];
      try { ents = fs.readdirSync(path.join(root, r), { withFileTypes: true }); } catch { return; }
      for (const e of ents.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const c = `${r}/${e.name}`;
        if (e.isDirectory()) walk(c); else if (e.isFile()) parts.push(c);
      }
    };
    walk(rel);
    return parts;
  };
  const dir = (rel) => { const key = `dir:${rel}`; if (!memo.has(key)) memo.set(key, sha256(tree(rel).map((c) => `${c}:${file(c)}`).join('\n'))); return memo.get(key); };
  const texts = new Map();
  const text = (rel) => { if (!texts.has(rel)) texts.set(rel, readText(path.join(root, rel))); return texts.get(rel); };
  let files = null;
  const list = () => (files ??= projectFiles(root));
  let unseen;
  const ignored = () => (unseen === undefined ? (unseen = ignoredFiles(root, /\.(py|rs)$/)) : unseen);
  return { root, file, dir, tree, text, list, ignored };
}

export function sharedInputs(root, hasher, runner = {}) {
  const common = commonInputs(root, hasher, runner);
  return {
    schema: UVE_SCHEMA, common, computed: computedRunnerFiles(Object.keys(common.config), (f) => hasher.text(f)), target: prebuildKey(), contracts: evidenceContracts(root), needs: declaredNeeds(root).needs, runner: `${runner.name ?? 'vitest'}@${runner.version ?? 'unknown'}`,
    ...(fileAccessKey(root) ? { fileAccess: fileAccessKey(root) } : {}), // a pass with open files says nothing about a restricted run
    env: envFingerprint(), envNames: ENV_ALLOWLIST.filter((n) => process.env[n] !== undefined).sort(),
    // Value HASHES (never raw values: NODE_OPTIONS may carry secrets): NODE_ENV test->production must change the key.
    envValues: Object.fromEntries(ENV_ALLOWLIST.filter((n) => process.env[n] !== undefined).sort().map((n) => [n, sha256(String(process.env[n])).slice(0, 16)])),
  };
}

const identityPath = (root) => path.join(root, '.ukit', 'storage', 'uve', 'project.json');
const readIdentity = (root) => { const v = stateDirSafe(root, path.dirname(identityPath(root))) ? readJson(identityPath(root)) : null; return v?.schema === 1 && /^[0-9a-f]{24}$/.test(v.id) && typeof v.path === 'string' ? v : null; };

// Where git keeps the repository of `root`, read without starting git: { common, main, rel, linked }, or null outside a repository.
// `main` is the directory of this project in the main checkout (null for a bare repository), `rel` its place below the checkout.
function repositoryOf(root) {
  const real = realOf(root);
  for (let top = real; ; top = path.dirname(top)) {
    let entry = null; try { entry = fs.lstatSync(path.join(top, '.git')); } catch { /* look further up */ }
    if (entry) {
      const rel = path.relative(top, real); if (entry.isDirectory()) return { common: path.join(top, '.git'), main: real, rel, linked: false };
      const at = /^gitdir:\s*(.+?)\s*$/m.exec(readText(path.join(top, '.git')) ?? '')?.[1]; const gitDir = at && path.resolve(top, at);
      const up = gitDir && path.basename(path.dirname(gitDir)) === 'worktrees' ? readText(path.join(gitDir, 'commondir'))?.trim() : null; if (!up) return null; // a submodule is a repository of its own
      const common = realOf(path.resolve(gitDir, up)); return { common, main: path.basename(common) === '.git' ? path.join(path.dirname(common), rel) : null, rel, linked: true };
    }
    if (path.dirname(top) === top) return null;
  }
}

/** The same project in the other worktrees of its repository. What was proven there for identical inputs is proven here. */
export function otherWorktrees(root, max = 16) {
  const repo = repositoryOf(root); if (!repo) return [];
  let names = []; try { names = fs.readdirSync(path.join(repo.common, 'worktrees')).sort(); } catch { /* none */ }
  const tops = names.map((n) => readText(path.join(repo.common, 'worktrees', n, 'gitdir'))?.trim()).filter((f) => f && path.isAbsolute(f)).map((f) => path.join(path.dirname(f), repo.rel));
  const self = realOf(root); return [...new Set([...(repo.main ? [repo.main] : []), ...tops].map(realOf))].filter((dir) => dir !== self && fs.existsSync(evidenceDir(dir))).slice(0, max);
}

/**
 * The project's identity. It starts as a digest of where the project is, and is kept with its state (keepProjectId), so moving the
 * project keeps its evidence and checkpoint. A copy is another project: while the original still has the id, the copy gets its own.
 * A linked worktree has the identity of its repository, wherever it is and however often it is created again.
 */
export function projectId(root) {
  const repo = repositoryOf(root);
  if (repo?.linked) return repo.main ? projectId(repo.main) : sha256(`${toPosix(repo.common)}\0${toPosix(repo.rel)}`).slice(0, 24);
  const real = realOf(root); const kept = readIdentity(root);
  if (kept && (kept.path === toPosix(real) || readIdentity(kept.path)?.id !== kept.id)) return kept.id;
  return sha256(`${toPosix(real)}\0${readJson(path.join(root, 'package.json'))?.name ?? ''}`).slice(0, 24);
}

/** Store the identity next to the state it belongs to. Best effort: without it the id follows the path. */
export function keepProjectId(root) {
  const id = projectId(root); const at = toPosix(realOf(root)); const kept = readIdentity(root);
  if (kept?.id === id && kept.path === at) return id;
  try {
    const dir = path.dirname(identityPath(root));
    if (stateDirSafe(root, dir)) { fs.mkdirSync(dir, { recursive: true }); writeAtomic(identityPath(root), `${JSON.stringify({ schema: 1, id, path: at })}\n`); }
  } catch { /* the id follows the path */ }
  return id;
}

/** What the test runner loads for every test, as evidence inputs: { files, env, reason }. */
function runnerInputs(graph, hasher) {
  const out = { files: {}, env: [], reason: null };
  for (const n of [...(graph.support ?? [])].sort()) {
    if (graph.unresolved.has(n)) out.reason ??= `unresolved import in ${n}: ${[...graph.unresolved.get(n)][0]}`;
    const h = out.files[n] = hasher.file(n) ?? 'absent';
    if (graph.indexedSha?.get(n) && graph.indexedSha.get(n) !== h) out.reason ??= `${n} changed after it was indexed`;
    if (factsIn(graph, hasher, n).load) out.reason ??= `non-literal dynamic load in ${n}`;
    const r = graph.reader(n);
    if (r?.opaque) out.reason ??= `the test runner loads ${n}, which uses "${r.opaque}" on files its text does not name`;
    for (const f of r?.reads ?? []) out.files[`read:${f}`] = hasher.file(f) ?? 'absent';
    out.env.push(...externalStateOf(n, factsIn(graph, hasher, n)).envNames);
  }
  return out;
}

// What all tests of a run have in common is worked out once per plan: the suite with its configuration, fixtures, tools and platform.
const SETUPS = new WeakMap();
export function setupOf(shared, run = null) {
  const had = SETUPS.get(shared); if (had && had.run === run) return had.node;
  const { common = {}, schema, runner, fileAccess = null, target, env } = shared;
  const node = computation('setup', keyOf('suite', runner), {
    [keyOf('suite', runner.replace(/@[^@]*$/, ''))]: digestOf({ schema, runner, fileAccess }), ...keyed('module', run?.files), ...keyed('config', common.config), ...keyed('manifest', common.manifests),
    ...keyed('fixture', common.fixtures), ...keyed('data', common.generated), ...keyed('toolchain', common.toolchain), [keyOf('platform', 'host')]: digestOf([common.platform, target, env]), [keyOf('policy', 'uve')]: common.policy ?? null,
  });
  SETUPS.set(shared, { run, node }); return node;
}
// Every external contract has a key of its own; what else a declaration says belongs to the test it is for.
function contractInputs(test, contract) {
  if (contract == null) return {};
  const { externals, ...rest } = contract; const named = externals && typeof externals === 'object' && !Array.isArray(externals);
  return { ...(named ? keyed('contract', externals) : {}), [keyOf('contract', test)]: digestOf(named ? [rest, externals[test] ?? null] : contract) };
}
// The closure and what it reads: a file that is only read is another input than the same file loaded as code.
const sourceInputs = (sources) => Object.fromEntries(Object.entries(sources).map(([f, h]) => (f.startsWith('read:') ? [keyOf('file', f.slice(5)), h] : [keyOf('module', f), h])));

/**
 * The exact fingerprint of one test: { key, reason, parts }. A non-null reason means its passes are never reused: the closure
 * cannot be hashed completely (then key is null too), or the test depends on state no fingerprint covers. parts holds digests only (environment values as keyed digests), to explain hits and misses.
 */
export function evidenceFingerprint(testFile, graph, hasher, shared) {
  const none = (reason) => ({ key: null, reason, parts: null });
  if (!graph.nodes.has(testFile) && !hasher.file(testFile)) return none('the test file cannot be read');
  const closure = forwardClosure(graph, testFile); if (!closure || graph.support?.incomplete) return none('native-unavailable: nothing followed its imports');
  const files = {};
  let reason = null;
  for (const n of closure) {
    if (graph.unresolved.has(n)) return none(`unresolved import in ${n}: ${[...graph.unresolved.get(n)][0]}`);
    const h = hasher.file(n);
    if (h == null) return none(`${n} cannot be read`);
    // Edges came from the indexed text: a file edited since then may import something the closure does not know about.
    if (graph.indexedSha?.get(n) && graph.indexedSha.get(n) !== h) reason ??= `${n} changed after it was indexed`;
    const loose = once(hasher, nodeId('loading', keyOf('module', n)), () => { const { load, made } = factsIn(graph, hasher, n); return load ? `non-literal dynamic load in ${n}` : made && `${made} in ${n}`; });
    if (loose) reason ??= loose;
    files[n] = h;
    for (const f of graph.reader?.(n)?.reads ?? []) files[`read:${f}`] = hasher.file(f) ?? 'absent';
  }
  const own = hasher.file(testFile);
  if (own == null) return none('the test file cannot be read');
  for (const [f, why] of Object.entries(shared.computed ?? {})) reason ??= `runner configuration ${f}: ${why}`;
  const run = hasher.runner ??= runnerInputs(graph, hasher); // the same for every test of one plan
  if (run.reason) reason ??= run.reason;
  if (/^playwright@/.test(shared.runner)) reason ??= 'a browser test reaches the program through its address, not through an import';
  const contract = shared.contracts?.[testFile] ?? null;
  const ext = externalInputs(hasher.root, testFile, closure, { hasher, packages: graph.packages, reader: graph.reader, contract, facts: (f) => factsIn(graph, hasher, f) });
  if (!ext.ok) reason ??= ext.reason;
  const needed = needsOf(shared.needs ?? [], testFile); const loose = needed.find((n) => !n.version); // a named version is the project's word that the same version gives the same answer
  if (loose) reason ??= `needs ${loose.kind} "${loose.name}", whose version is not declared`;
  const env = Object.fromEntries([...new Set([...Object.keys(shared.envValues ?? {}), ...ext.env, ...run.env, ...dotenvNames(testFile)])].sort().map((n) => [n, valueDigest(n, hasher)]));
  const inputs = { ...keyed('file', ext.inputs), ...sourceInputs({ ...ext.sources, ...files, [testFile]: own }), ...keyed('package', ext.packages), ...contractInputs(testFile, contract), ...keyed('service', Object.fromEntries(needed.map(({ kind, name }) => [`${kind} ${name}`, digestOf(needed.filter((n) => n.kind === kind && n.name === name))]))) };
  const setup = setupOf(shared, run); const { digest: key } = computation('pass', keyOf('test', testFile), { ...inputs, ...keyed('environment', env), [keyOf('suite', shared.runner)]: setup.digest });
  const secret = readIntegrityKey(); const short = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, digestOf(v).slice(0, 16)]));
  setup.short ??= short(setup.inputs);
  const parts = { ...setup.short, ...short(inputs), ...(secret ? keyed('environment', Object.fromEntries(Object.keys(env).map((n) => [n, keyedValue(secret, n, hasher) ?? 'unset']))) : {}) };
  return { key, reason, parts, env: secret ? Object.fromEntries(Object.keys(env).map((n) => [n, keyedValue(secret, n, hasher)])) : null };
}
// The `.env*` files of the folders a test lives under: git names no change of an ignored one. Each folder is one more name of the
// environment (no variable name holds a colon), there also without such a file, so that a new one counts.
const DOTENV = 'dotenv:';
const dotenvNames = (testFile) => ['', ...testFile.split('/').slice(0, -1)].map((_, i, dirs) => DOTENV + dirs.slice(1, i + 1).join('/'));
function dotenvValue(dir) {
  let names; try { names = fs.readdirSync(dir).filter((n) => /^\.env(\..*)?$/.test(n) && !/\.(?:example|sample|template|sw[a-p])$/.test(n)).sort(); } catch { return undefined; }
  return names.length ? JSON.stringify(names.map((n) => { try { return [n, sha256(fs.readFileSync(path.join(dir, n)))]; } catch { return [n, null]; } })) : undefined;
}
// Once per hasher: every test of a folder names the same folders, and the next hasher reads them again to see a change.
const valueDigest = (name, hasher) => once(hasher, nodeId('value', name), () => {
  const value = name.startsWith(DOTENV) ? dotenvValue(path.join(hasher.root, name.slice(DOTENV.length))) : process.env[name];
  return value === undefined ? null : sha256(`${name}\0${value}`);
});
const keyedValue = (secret, name, hasher) => { const v = valueDigest(name, hasher); return v && crypto.createHmac('sha256', secret).update(v).digest('hex').slice(0, 16); };
export const evidenceKey = (testFile, graph, hasher, shared) => evidenceFingerprint(testFile, graph, hasher, shared).key;

// ---------------------------------------------------------------- content-addressed evidence store

export const evidenceDir = (root) => path.join(root, '.ukit', 'storage', 'uve', 'evidence');
const bodyOf = (rec) => { const { integrity, ...body } = rec; return body; }; // eslint-disable-line no-unused-vars
// Keyed integrity: HMAC-SHA256 under a per-install secret that lives OUTSIDE the project/evidence store (user layer,
// ~/.ukit/uve-integrity.key, 0600 where supported). A writer that only reaches the store cannot re-forge a record.
// Legacy unkeyed records (bare 64-hex sha256) never verify: they are re-run, never re-signed. See docs/release/uve-threat-model.md.
const INTEGRITY_PREFIX = 'hmac1:';
export const integrityKeyPath = () => path.join(os.homedir(), '.ukit', 'uve-integrity.key');
function readIntegrityKey() {
  const t = readText(integrityKeyPath());
  return t && /^[0-9a-f]{64}$/.test(t.trim()) ? t.trim() : null;
}
function ensureIntegrityKey() {
  const have = readIntegrityKey();
  if (have) return have;
  const file = integrityKeyPath();
  const key = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, `${key}\n`, { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch { /* chmod unsupported (Windows): best effort */ }
  try { fs.linkSync(tmp, file); } catch { /* lost a creation race (or no hardlinks): adopt whoever won */ if (!readIntegrityKey()) fs.renameSync(tmp, file); }
  try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
  return readIntegrityKey() ?? key;
}
const mac = (key, rec) => `${INTEGRITY_PREFIX}${crypto.createHmac('sha256', key).update(canonical(bodyOf(rec))).digest('hex')}`;
export const integrityOf = (rec) => mac(ensureIntegrityKey(), rec); // signing: creates the key on first use
export function integrityValid(rec) { // verifying: never creates a key; a missing/unreadable key proves nothing
  const key = readIntegrityKey();
  if (!key || typeof rec?.integrity !== 'string' || !rec.integrity.startsWith(INTEGRITY_PREFIX)) return false;
  const a = Buffer.from(rec.integrity); const b = Buffer.from(mac(key, rec));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Trust boundary: a record key becomes a file name and the store must live inside the project. A key that is not a
// plain token (`..`, separators, absolute) or a store/state dir that is a symlink or resolves outside root is refused.
const KEY_RE = /^[A-Za-z0-9_-]{1,128}$/;
export function stateDirSafe(root, dir) {
  try {
    const rootAbs = path.resolve(root);
    const rel = path.relative(rootAbs, path.resolve(dir));
    if (!rel || /^\.\.(?=$|[\\/])/.test(rel) || path.isAbsolute(rel)) return false;
    let cur = rootAbs;
    for (const seg of rel.split(path.sep)) { // every existing component must be a real directory, never a link
      cur = path.join(cur, seg);
      let st; try { st = fs.lstatSync(cur); } catch { break; }
      if (st.isSymbolicLink() || !st.isDirectory()) return false;
    }
    return true;
  } catch { return false; }
}

// Last recorded pass per test file. Explains a miss ("these inputs changed"); it is never a reason to reuse anything.
const latestDir = (root) => path.join(root, '.ukit', 'storage', 'uve', 'latest');
const latestPath = (root, testFile) => path.join(latestDir(root), `${sha256(testFile).slice(0, 32)}.json`);
// The environment of the last pass of every test, whether or not that pass can be used again: the native op compares files only.
// One signed file, tests with equal environments in one group. A name in it stands with a keyed digest of its value.
const environmentsPath = (root) => path.join(latestDir(root), 'environments.json');
const contractOf = (shared, f) => sha256(canonical(shared.contracts?.[f] ?? null)).slice(0, 16);
function readEnvironments(root, shared) {
  const text = stateDirSafe(root, latestDir(root)) ? readText(environmentsPath(root)) : null; const cut = text?.indexOf('\n') ?? -1; if (cut < 0) return null;
  const body = text.slice(cut + 1); if (!integrityValid({ environments: sha256(body), integrity: text.slice(0, cut) })) return null;
  try { const kept = JSON.parse(body); return kept.policy === (shared.common?.policy ?? null) ? kept : null; } catch { return null; }
}
// Where a linked (npm link, workspace) package really is, from the project root; null: an ordinary installed one.
function linkedTo(root, spec) {
  if (isBuiltin(spec)) return null;
  try {
    const real = fs.realpathSync(path.join(root, 'node_modules', packageNameOf(spec)));
    return real.split(path.sep).includes('node_modules') ? null : toPosix(path.relative(fs.realpathSync(root), real));
  } catch { return null; }
}
// What git may not report of the linked packages behind `specs` and the ones they depend on. null: one is outside the project.
function linkedIgnored(root, specs) {
  const files = []; const seen = new Set();
  for (const queue = [...specs]; queue.length;) {
    const dir = linkedTo(root, queue.pop());
    if (dir === null || seen.has(dir)) continue;
    seen.add(dir);
    const ignored = dir === '..' || dir.startsWith('../') || path.isAbsolute(dir) ? null : ignoredFiles(root, /./, dir || '.');
    if (!ignored) return null;
    files.push(...ignored);
    const pkg = readJson(path.join(root, dir, 'package.json')) ?? {};
    queue.push(...Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies }));
  }
  return files;
}
/**
 * test -> digest of what it loads and git may report no change of: files of its import graph the index does not list
 * (git-ignored generated modules), ignored files of linked packages and, for Python and Rust whose imports are no file
 * edges, every ignored source. null: unknowable, so the test is not skipped.
 */
function unlistedOf(root, graph, hasher, tests) {
  followImports(graph, tests);
  return (test) => {
    const closure = forwardClosure(graph, test); const lang = langOf(test);
    const ignored = lang === 'py' || lang === 'rs' ? hasher.ignored() : [];
    if (!closure || !ignored) return null;
    const files = new Set(ignored.filter((f) => langOf(f) === lang));
    const specs = new Set();
    for (const n of closure) {
      for (const spec of graph.packages.get(n) ?? []) {
        specs.add(spec);
        const nearer = nearerPackages(root, hasher, n, spec); if (!nearer) return null;
        for (const [dir, id] of nearer) files.add(`${dir} = ${id}`);
      }
      for (const f of [n, ...(graph.reader(n)?.reads ?? [])]) if (!graph.known.has(f)) files.add(f);
    }
    const names = [...specs].sort();
    const linked = once(hasher, nodeId('linked', ...names.map((s) => keyOf('package', s))), () => linkedIgnored(root, names));
    if (!linked) return null;
    for (const f of linked) files.add(f);
    return digestOf([...files].sort().map((f) => [f, hasher.file(f) ?? 'absent']));
  };
}
/** (test) => the recorded environment of its last pass is the present one. `names`: variables that count for every test now. */
function sameEnvironment(root, shared, names, hasher, unlisted) {
  const kept = readEnvironments(root, shared); const secret = readIntegrityKey(); if (!kept || !secret) return () => false;
  const now = kept.groups.map((g) => names.every((n) => n in g.env) && Object.entries(g.env).every(([n, v]) => keyedValue(secret, n, hasher) === v));
  return (f) => { const g = Object.hasOwn(kept.tests, f) ? kept.tests[f] : -1; return now[g] === true && kept.groups[g].contract === contractOf(shared, f) && typeof kept.groups[g].unlisted === 'string' && kept.groups[g].unlisted === unlisted(f); };
}
/** Notes `envs` (test -> environment; none: its old note goes). False: it could not be stored, and no state may be called verified. */
function keepEnvironments(root, shared, envs, unlisted, keys = new Map()) {
  const dir = latestDir(root); if (!envs.size) return true; if (!stateDirSafe(root, dir)) return false;
  let lock = null;
  try {
    fs.mkdirSync(dir, { recursive: true }); lock = acquireOwnerLock(path.join(dir, 'environments.lock')); if (!lock) return false;
    const had = readEnvironments(root, shared); const groups = []; const ids = new Map(); const tests = {}; const made = {}; // test -> [evidence key, runner, version]
    const put = (f, g) => { const k = canonical(g); if (!ids.has(k)) ids.set(k, groups.push(g) - 1); tests[f] = ids.get(k); };
    for (const [f, g] of Object.entries(had?.tests ?? {})) if (!envs.has(f)) { put(f, had.groups[g]); if (had.made?.[f]) made[f] = had.made[f]; }
    for (const [f, env] of envs) if (env) { put(f, { contract: contractOf(shared, f), unlisted: unlisted(f), env }); if (keys.get(f)) made[f] = keys.get(f); }
    const body = JSON.stringify({ policy: shared.common?.policy ?? null, groups, tests, made });
    writeAtomic(environmentsPath(root), `${integrityOf({ environments: sha256(body) })}\n${body}`); return true;
  } catch { return false; } finally { if (lock) releaseLock(lock.lp, lock.body); }
}
// The present environment of these tests, ready to be noted. null: it cannot be worked out. A test without a fingerprint has none.
function environmentsOf(root, files, runner, index) {
  if (!index.ok) return null;
  const graph = buildGraph(root, index); const hasher = createHasher(root); const shared = sharedInputs(root, hasher, runner); try { ensureIntegrityKey(); } catch { return null; }
  followImports(graph, files); const prints = new Map(files.map((f) => [f, evidenceFingerprint(f, graph, hasher, shared)]));
  const envs = new Map(files.map((f) => [f, prints.get(f).env])); const keys = new Map(files.map((f) => { const { key, reason } = prints.get(f); return [f, key && !reason ? [key, runner.name ?? null, runner.version ?? null] : null]; }));
  const unlisted = unlistedOf(root, graph, hasher, files); const digests = new Map(files.map((f) => [f, unlisted(f)]));
  return { shared, envs, keys, unlisted: (f) => digests.get(f) };
}
// Of the noted tests a plan does not cover (a filter after `--`, another framework): those whose inputs are no longer what their note
// was made on, or where that cannot be told. Each is looked at with the runner that made its note.
function movedSince(root, made, files, index) {
  const runners = new Map(); const moved = [];
  for (const f of files) { const [key, name, version] = made?.[f] ?? []; if (!key) { moved.push(f); continue; } const id = canonical([name, version]); if (!runners.has(id)) runners.set(id, { runner: { name: name ?? undefined, version: version ?? undefined }, tests: [] }); runners.get(id).tests.push([f, key]); }
  if (!runners.size) return moved;
  const graph = buildGraph(root, index); const hasher = createHasher(root);
  for (const { runner, tests } of runners.values()) {
    const shared = sharedInputs(root, hasher, runner); followImports(graph, tests.map(([f]) => f));
    for (const [f, key] of tests) { const now = evidenceFingerprint(f, graph, hasher, shared); if (now.reason || now.key !== key) moved.push(f); }
  }
  return moved;
}
/** Note the present environment as that of the last pass of these tests: a pass used again belongs to it too. False: not all could be noted. */
export function recordEnvironment(root, files, { runner = {}, index = loadIndex(root) } = {}) {
  if (!files.length) return true;
  const now = environmentsOf(root, files, runner, index);
  return Boolean(now) && keepEnvironments(root, now.shared, now.envs, now.unlisted, now.keys) && [...now.envs.values()].every(Boolean); // a test without a fingerprint costs only itself
}
/**
 * Commit the checkpoint of a verified run together with its environment notes; nothing else writes them for a run. First the notes of
 * the tests that `ran` (or whose pass was used again) go, and those of tests the plan does not cover whose inputs moved: they would
 * describe the older checkpoint. Then the checkpoint, then the new notes of the `passed` ones. A stop in between leaves notes missing: those tests run.
 */
export async function commitVerified(root, plan, ran, passed, { runner = {}, index = loadIndex(root), nativeImpactImpl, options } = {}) {
  if (!canCheckpoint(plan)) return { committed: false, reason: 'no-native-plan' };
  const no = (reason) => ({ committed: false, reason });
  const now = environmentsOf(root, passed, runner, index); if (!now) return no('the environment of the passes could not be worked out');
  const dir = latestDir(root); if (!stateDirSafe(root, dir)) return no('the store of the environment notes is not safe');
  let lock = null;
  try {
    fs.mkdirSync(dir, { recursive: true }); lock = acquireOwnerLock(path.join(dir, 'verified.lock')); if (!lock) return no('another run is marking the state verified');
    // Another run's checkpoint since this one was planned: the notes left out of this run may be of that one.
    if (readText(environmentsPath(root)) !== plan.notes) return no('another run moved the verified state');
    const kept = readEnvironments(root, now.shared);
    const old = [...ran, ...movedSince(root, kept?.made, Object.keys(kept?.tests ?? {}).filter((f) => !Object.hasOwn(plan.files, f)), index)];
    if (!keepEnvironments(root, now.shared, new Map(old.map((f) => [f, null])), () => null)) return no('the old environment notes could not be removed');
    const done = await commitImpactCheckpoint(plan, { nativeImpactImpl, options });
    if (done.committed) keepEnvironments(root, now.shared, now.envs, now.unlisted, now.keys);
    return done;
  } catch (e) { return no(String(e?.message ?? e)); } finally { if (lock) releaseLock(lock.lp, lock.body); }
}

/** Why a test has no reusable evidence: the inputs that changed since its last recorded pass, or what is wrong with the evidence. */
export function explainMiss(root, testFile, fingerprint, reason = 'absent') {
  if (!fingerprint?.key || fingerprint.reason) return `not reusable: ${fingerprint?.reason ?? 'its inputs cannot be fingerprinted'}`;
  if (reason === 'expired') return `evidence expired: older than ${Math.round(EVIDENCE_MAX_AGE_MS / 86_400_000)} days`;
  if (reason !== 'absent') return `evidence rejected: ${reason}`;
  const last = stateDirSafe(root, latestDir(root)) ? readJson(latestPath(root, testFile)) : null;
  if (last?.testFile !== testFile || !last.parts || typeof last.parts !== 'object') return 'no evidence: no earlier pass of this test is recorded';
  if (last.key === fingerprint.key) return `evidence missing: the record of run ${last.runId} was deleted or pruned`;
  const names = [...new Set([...Object.keys(last.parts), ...Object.keys(fingerprint.parts)])].filter((k) => last.parts[k] !== fingerprint.parts[k]).sort();
  return `inputs changed since run ${last.runId}: ${names.slice(0, 8).map(sayKey).join(', ') || 'unlisted input'}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`;
}

/** The exact match and every validity requirement the reused record met. */
export function explainHit(record, parts) {
  const kinds = {}; for (const k of Object.keys(parts ?? {})) { const c = kindOf(k) ?? k; kinds[c] = (kinds[c] ?? 0) + 1; }
  return `fingerprint ${record.key} matches run ${record.receipt.runId} (${record.receipt.resultCount} result(s), recorded ${record.createdAt}) on ${Object.entries(kinds).map(([k, n]) => `${n > 1 ? `${n} x ` : ''}${KEY_KINDS[k] ?? k}`).join(', ')}; valid: signed by this install, schema ${record.schema}, this project, passing complete receipt, exit 0, not older than ${Math.round(EVIDENCE_MAX_AGE_MS / 86_400_000)} days`;
}

export function writeEvidence(root, rec) {
  const dir = evidenceDir(root);
  if (!KEY_RE.test(String(rec?.key ?? '')) || !stateDirSafe(root, dir)) throw new Error('uve evidence: unsafe key or store location');
  fs.mkdirSync(dir, { recursive: true });
  const full = { ...rec, integrity: integrityOf(rec) };
  writeAtomic(path.join(dir, `${rec.key}.json`), `${JSON.stringify(full)}\n`);
  return full;
}

// Cache identity (key match) is NOT result authority: the record must carry a receipt UVE itself wrote.
export function readEvidence(root, key, { log = null } = {}) {
  const reject = (reason) => { log?.push({ key, reason }); return { ok: false, reason }; };
  if (!KEY_RE.test(String(key ?? ''))) return reject('unsafe-key');
  if (!stateDirSafe(root, evidenceDir(root))) return reject('unsafe-store');
  const file = path.join(evidenceDir(root), `${key}.json`);
  const text = readText(file);
  if (text == null) return { ok: false, reason: 'absent' };
  let rec;
  try { rec = JSON.parse(text); } catch { return reject('unparseable'); }
  if (!rec || typeof rec !== 'object') return reject('unparseable');
  if (rec.schema !== UVE_SCHEMA) return reject('schema-mismatch');
  if (!integrityValid(rec)) return reject(/^[0-9a-f]{64}$/.test(String(rec.integrity)) ? 'legacy-integrity' : 'integrity-mismatch');
  if (rec.key !== key) return reject('key-mismatch');
  if (rec.result !== 'pass') return reject('not-pass');
  const r = rec.receipt;
  if (!r || typeof r !== 'object' || !r.runId || r.exitCode !== 0 || !(r.resultCount >= 1) || r.partial === true) return reject('receipt-missing-or-partial');
  if (r.projectId !== projectId(root)) return reject('other-project');
  if (!(Date.now() - Date.parse(rec.createdAt) <= EVIDENCE_MAX_AGE_MS)) return reject('expired'); // also a date nobody can read
  try { const now = new Date(); fs.utimesSync(file, now, now); } catch { /* LRU touch is best effort */ }
  return { ok: true, record: rec };
}

export function pruneEvidence(root, max = DEFAULT_EVIDENCE_MAX) {
  const dir = evidenceDir(root);
  if (!stateDirSafe(root, dir)) return 0;
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  // Temp files of writers that died mid-write; a live writer renames its own within moments.
  for (const n of names) if (n.endsWith('.tmp')) { try { if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > 3_600_000) fs.unlinkSync(path.join(dir, n)); } catch { /* gone */ } }
  // Only records this store wrote count, and only they are removed: a file someone else put here stays.
  names = names.filter((n) => { const key = n.slice(0, -5); return n.endsWith('.json') && KEY_RE.test(key) && (/^[0-9a-f]{64}$/.test(key) || readJson(path.join(dir, n))?.key === key); });
  if (names.length <= max) return 0;
  const aged = names.map((n) => { let m = 0; try { m = fs.statSync(path.join(dir, n)).mtimeMs; } catch { /* gone */ } return [n, m]; }).sort((a, b) => a[1] - b[1]);
  const drop = aged.slice(0, names.length - max);
  for (const [n] of drop) { try { fs.unlinkSync(path.join(dir, n)); } catch { /* gone */ } }
  return drop.length;
}

// ---------------------------------------------------------------- persistent verification metadata (.ukit/storage/uve)
// env.json is the persistent "last verified environment" metadata. Schema 0 = legacy bare env
// fingerprint (unversioned); schema 1 = { schema, env }. A supported update migrates schema 0
// in place (versioned, idempotent, values preserved); a newer/unknown schema is NEVER rewritten
// or destroyed - the reader treats it as an environment change and forces a full run (fail closed).
export const UVE_STATE_SCHEMA = 1;
export const uveStatePath = (root) => path.join(root, '.ukit', 'storage', 'uve', 'env.json');

/** Env fingerprint from disk: current shape -> `.env`; legacy shape -> the object itself;
 *  unknown/newer schema -> the raw record (never silently reused: it cannot equal the live fingerprint);
 *  absent/unparseable/not-an-object -> null. */
export function readUveState(root) {
  const raw = readJson(uveStatePath(root));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.schema === undefined) return raw; // legacy schema 0: the bare env fingerprint
  if (raw.schema === UVE_STATE_SCHEMA && raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env)) return raw.env;
  return raw; // unknown/newer schema: kept on disk, never silently reused
}

/** Migrate persistent verification metadata to the current schema version. Idempotent: a current
 *  record is a byte-level no-op; a newer/unknown schema is never rewritten. Returns {migrated, ...}. */
export function migrateUveState(root, { now = new Date().toISOString() } = {}) {
  const dir = path.join(root, '.ukit', 'storage', 'uve');
  const file = uveStatePath(root);
  if (!stateDirSafe(root, dir)) return { migrated: false, reason: 'unsafe-store' };
  if (!fs.existsSync(file)) return { migrated: false, reason: 'absent' };
  // One migration at a time, and each decides on what the one before it left: an older product never undoes a newer one.
  const lock = acquireOwnerLock(`${file}.lock`);
  if (!lock) return { migrated: false, reason: 'another process is migrating it' };
  try { return migrateLocked(dir, file, now); } finally { releaseLock(lock.lp, lock.body); }
}

function migrateLocked(dir, file, now) {
  const raw = readJson(file);
  if (raw === null || raw === undefined) return { migrated: false, reason: 'absent' };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { migrated: false, reason: 'unreadable' };
  if (raw.schema === UVE_STATE_SCHEMA) return { migrated: false, reason: 'current' };
  if (raw.schema !== undefined) return { migrated: false, reason: 'unknown-schema' };
  const migrated = { schema: UVE_STATE_SCHEMA, env: raw, migratedFrom: 0, migratedAt: now };
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(migrated)}\n`);
    fs.renameSync(tmp, file);
  } catch (e) { return { migrated: false, reason: String(e?.message ?? e).slice(0, 120) }; }
  return { migrated: true, from: 0, to: UVE_STATE_SCHEMA };
}

// ---------------------------------------------------------------- gate (selection may skip only with zero missed seeded faults)
// The gate opens ONLY for daily/targeted `run --changed`. Release verification always runs the full suite (gateForPurpose).
// It is produced by `evaluateGate` from the shadow evidence ledger (docs/release/uve-evidence/shadow-*.json), never by hand.

// A repo that keeps a committed ledger uses it; every other project keeps its own under the UKit state dir (ignored by git and
// by the changed set), so calibrating never adds files to the user's tree.
export const ledgerDir = (root) => { const own = path.join(root, 'docs', 'release', 'uve-evidence'); return fs.existsSync(own) ? own : path.join(root, '.ukit', 'storage', 'uve', 'shadow'); };
export const gatePath = (root) => path.join(ledgerDir(root), 'gate.json');
/** A ledger directory inside the project that is reached through a link: nothing is written there and nothing there opens the gate. */
export const ledgerLinked = (root, dir = ledgerDir(root)) => { const rel = path.relative(path.resolve(root), path.resolve(dir)); return Boolean(rel) && !/^\.\.(?=$|[\\/])/.test(rel) && !path.isAbsolute(rel) && !stateDirSafe(root, dir); };
export const LINKED_LEDGER = 'the calibration directory is a link or leaves the project; use a real directory inside the project';
/** Writes next to the target and renames, so a link planted at the target is replaced, never followed. */
export function writeLedgerFile(root, file, rec) {
  if (ledgerLinked(root, path.dirname(file))) throw new Error(`uve ledger: ${LINKED_LEDGER}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, `${JSON.stringify(rec, null, 2)}\n`, { flag: 'wx' }); fs.renameSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
}
export const GATE_CRITERIA = Object.freeze({
  minComparisons: 20,        // shadow comparisons on immutable snapshots (each: selection vs. real failing files)
  minDetected: 5,            // comparisons where a real test failed and the plan really chose - otherwise recall is unproven
  maxConfirmedMisses: 0,     // failing test file outside the selection
  requiredKinds: Object.freeze(['shared-core', 'contract', 'fixture', 'test-discovery-config']),
  requireTrustedInventory: true, // every comparison: universe non-empty and status accounting == universe
  requireNativeAuthority: true,  // plan authority native-impact in every non-forced comparison (a forced full suite cannot miss) AND a live native impact probe
});
const SHADOW_SCHEMA = 2;
// Miss-confirmation rule the shadow harness (scripts/bench/uve-shadow-confirm.mjs) must have used for evidence to count.
// v3 interleaves baseline/mutated isolation reruns; v1/v2 ran them as two time blocks, so time-correlated runner noise
// could read as a mutation effect. Evidence under an older rule neither opens nor closes the gate: re-run uve-shadow.
export const SHADOW_MISS_RULE = 'isolation-rerun-v3';
const idOfFile = (f) => sha256(fs.readFileSync(f));

/** Shadow evidence files in the ledger directory (schema 2 only: legacy files lack snapshot/rules provenance and cannot count). */
export function readLedger(root, dir = ledgerDir(root)) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => /^shadow-.*\.json$/.test(n)).sort(); } catch { return []; }
  return names.map((n) => { const f = path.join(dir, n); const rec = readJson(f); return rec && rec.kind === 'uve-shadow' ? { name: n, id: idOfFile(f), rec } : null; }).filter(Boolean);
}
const hasSnapshot = (rec) => rec.schema === SHADOW_SCHEMA && /^[0-9a-f]{40}$/.test(rec.snapshot?.head ?? '') && /^[0-9a-f]{40}$/.test(rec.snapshot?.tree ?? '') && rec.snapshot?.clean === true;
const countedFor = (entries, rules) => entries.filter((e) => hasSnapshot(e.rec) && e.rec.rulesHash === rules && e.rec.missRule === SHADOW_MISS_RULE);

const platformOf = (rec) => (typeof rec.platform === 'string' && rec.platform ? rec.platform : 'unknown');

// ---------------------------------------------------------------- miss supersession (rule fixed-and-cleared-v1)
// A confirmed miss is never deleted from the ledger. It stops closing the gate ONLY when ALL of these hold:
//  1. a declaration docs/release/uve-evidence/supersede-*.json (kind uve-supersede, rule SUPERSEDE_RULE) names its platform,
//     the miss evidence file id (sha256 of the file: editing it voids the match), the mutation id and every missed test file,
//     the fix commit (40-hex) and a non-empty cause;
//  2. git proves the miss snapshot is a strict ancestor of the fix commit (the miss predates the fix);
//  3. a DIFFERENT counted evidence file on the SAME platform, whose snapshot contains the fix commit, re-ran the IDENTICAL
//     mutation (same id, file, category, kind and mutationDigest = sha256 of what it changes, recorded by uve-shadow.mjs,
//     which is outside rulesHash) without error and with 0 false negatives.
// Anything unprovable (no git, unknown commit, malformed declaration, missing digest, repeated id in one evidence file) keeps
// the miss counted: fail closed. Ancestry needs git, so readGate spawns it on the daily path only while a miss exists.
export const SUPERSEDE_RULE = 'fixed-and-cleared-v1';
const HEX40 = /^[0-9a-f]{40}$/;

export function readSupersessions(root, dir = ledgerDir(root)) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => /^supersede-.*\.json$/.test(n)).sort(); } catch { return []; }
  return names.map((n) => { const f = path.join(dir, n); const rec = readJson(f); return rec?.kind === 'uve-supersede' ? { name: n, id: idOfFile(f), rec } : null; }).filter(Boolean);
}

/** git-backed ancestry check (a is an ancestor of b, or equal); false when either commit is unknown or git is unavailable. */
export const gitIsAncestor = (root) => (a, b) => HEX40.test(a ?? '') && HEX40.test(b ?? '')
  && spawnSync('git', ['merge-base', '--is-ancestor', a, b], { cwd: root, timeout: 20000 }).status === 0;

/** Key of one comparison inside one evidence file (mutation id + mutated file). */
export const missKey = (evidenceId, r) => `${evidenceId}#${r.id}#${r.file}`;
const DIGEST = /^[0-9a-f]{64}$/;
const sameMutation = (a, b) => a.id === b.id && a.file === b.file && a.category === b.category && a.kind === b.kind
  && DIGEST.test(a.mutationDigest ?? '') && a.mutationDigest === b.mutationDigest;

/** missKey()s of counted misses retired under SUPERSEDE_RULE, with the proof for each. Pure given isAncestor. */
export function supersededMisses(counted, supersessions = [], isAncestor = () => false) {
  const keys = new Set(); const proof = [];
  const decls = supersessions.map((s) => ({ ...s.rec, declId: s.id })).filter((d) => d.rule === SUPERSEDE_RULE && HEX40.test(d.fixCommit ?? '')
    && typeof d.platform === 'string' && typeof d.cause === 'string' && d.cause.trim() && Array.isArray(d.misses));
  for (const e of counted) {
    const results = e.rec.results ?? [];
    for (const r of results) {
      const fn = r.error ? [] : (r.falseNegatives ?? []);
      if (!fn.length) continue;
      if (results.filter((x) => x.id === r.id).length !== 1) continue; // ambiguous id within one evidence file (even if a twin errored): no proof, stricter by design
      const plat = platformOf(e.rec); const head = e.rec.snapshot.head;
      for (const d of decls) {
        if (d.platform !== plat) continue;
        const m = d.misses.find((x) => x?.evidence === e.id && x.id === r.id && Array.isArray(x.tests) && fn.every((t) => x.tests.includes(t)));
        if (!m || head === d.fixCommit || !isAncestor(head, d.fixCommit)) continue;
        const clear = counted.find((c) => c.id !== e.id && platformOf(c.rec) === plat && isAncestor(d.fixCommit, c.rec.snapshot.head)
          && (c.rec.results ?? []).some((cr) => sameMutation(cr, r) && !cr.error && (cr.falseNegatives ?? []).length === 0));
        if (!clear) continue;
        keys.add(missKey(e.id, r));
        proof.push({ platform: plat, evidence: e.id, mutation: r.id, tests: fn, fixCommit: d.fixCommit, declaration: d.declId, clearedBy: clear.id });
        break;
      }
    }
  }
  return { keys, proof };
}

/** Criteria for ONE platform group of counted entries. `live` = the live native probe applies (current platform only). */
function checkGroup(mine, { nativeOk, live, criteria, superseded = new Set() }) {
  const reasons = [];
  const results = mine.flatMap((e) => (e.rec.results ?? []).map((r) => ({ ...r, evidence: e.id })));
  const ok = results.filter((r) => !r.error);
  const misses = ok.reduce((a, r) => a + (superseded.has(missKey(r.evidence, r)) ? 0 : (r.falseNegatives?.length ?? 0)), 0);
  const detected = ok.filter((r) => r.detected).length;
  // A comparison whose plan was forced to run everything cannot miss a test, so it says nothing about recall.
  const forcedFull = (r) => Array.isArray(r.forcedAll) && r.forcedAll.length > 0 && r.selected === r.universe;
  const proving = ok.filter((r) => r.detected && !forcedFull(r)).length;
  const kinds = new Set(ok.map((r) => r.category).filter(Boolean));
  const stats = { evidenceFiles: mine.length, comparisons: ok.length, errored: results.length - ok.length, detected, misses, kinds: [...kinds].sort() };
  if (misses > criteria.maxConfirmedMisses) reasons.push(`${misses} confirmed miss(es): a failing test file was outside the selection`);
  if (ok.length < criteria.minComparisons) reasons.push(`only ${ok.length} comparison(s) on immutable snapshots for the current rules (need >= ${criteria.minComparisons})`);
  if (results.length > ok.length) reasons.push(`${results.length - ok.length} comparison(s) errored`);
  if (proving < criteria.minDetected) reasons.push(`only ${proving} comparison(s) where a test failed${proving < detected ? ' and the plan chose tests instead of running all of them' : ''} (need >= ${criteria.minDetected}); recall unproven`);
  for (const k of criteria.requiredKinds) if (!kinds.has(k)) reasons.push(`no comparison of kind ${k}`);
  if (criteria.requireTrustedInventory && (!ok.length || ok.some((r) => !(r.universe > 0) || r.accountingEqual !== true))) reasons.push('inventory not trusted (status accounting differs from the test universe)');
  if (criteria.requireNativeAuthority) {
    // A forced full-suite comparison (forcedAll: config / unindexed change) selects every test and cannot miss one, so its
    // authority label does not matter; every comparison that actually narrowed the selection must be native-impact.
    if (!ok.length || ok.some((r) => !forcedFull(r) && r.authority !== 'native-impact')) reasons.push('a comparison was not planned under native impact authority');
    if (live && !nativeOk) reasons.push('native impact authority unavailable now (protocol v2 impact op)');
  }
  return { open: reasons.length === 0, reasons, stats, evidence: mine.map((e) => e.id), snapshots: [...new Set(mine.map((e) => `${e.rec.snapshot.head}:${e.rec.snapshot.tree}`))], misses };
}

/**
 * Pure criteria check over ledger entries, evaluated per platform (rec.platform = prebuildKey() of the shadow run).
 * Entries without a platform are grouped as 'unknown' and never open anything. A confirmed miss on ANY platform closes all.
 * Returns the current platform's { open, reasons, stats, evidence, snapshots } plus `platforms` { key: { open, reasons, stats, evidenceIds } }.
 */
export function checkCriteria(entries, { rules = rulesHash(), nativeOk = false, criteria = GATE_CRITERIA, platform = prebuildKey(), supersessions = [], isAncestor = () => false } = {}) {
  const mine = countedFor(entries, rules);
  const sup = supersededMisses(mine, supersessions, isAncestor);
  const groups = new Map([[platform, []]]);
  for (const e of mine) { const k = platformOf(e.rec); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  const checked = new Map([...groups].map(([k, g]) => [k, checkGroup(g, { nativeOk, live: k === platform, criteria, superseded: sup.keys })]));
  const totalMisses = [...checked.values()].reduce((a, c) => a + c.misses, 0);
  const platforms = {};
  for (const [k, c] of checked) {
    const reasons = [...c.reasons];
    if (k === 'unknown') reasons.unshift('evidence without a platform cannot open any platform (rerun uve-shadow)');
    if (totalMisses > c.misses) reasons.unshift(`${totalMisses - c.misses} confirmed miss(es) on other platform(s) close the gate everywhere`);
    platforms[k] = { open: reasons.length === 0, reasons, stats: c.stats, evidenceIds: c.evidence, snapshotIds: c.snapshots };
  }
  const cur = platforms[platform]; const c = checked.get(platform);
  return { open: cur.open, reasons: cur.reasons, stats: cur.stats, evidence: c.evidence, snapshots: c.snapshots, platform, platforms, totalMisses, superseded: sup.proof };
}

/** Prebuild key as in prebuilds/manifest.json (src/native/prebuilds.js NATIVE_TARGETS): linux keys carry the libc. */
export function prebuildKey({ platform = process.platform, arch = process.arch, report } = {}) {
  if (platform !== 'linux') return `${platform}-${arch}`;
  let libc = 'gnu';
  try { libc = (report ?? process.report?.getReport?.())?.header?.glibcVersionRuntime ? 'gnu' : 'musl'; } catch { /* default gnu */ }
  return `linux-${arch}-${libc}`;
}

/** Repo-shipped prebuilt (prebuilds/<prebuildKey()>/, e.g. darwin-arm64 or linux-x64-gnu) verified against prebuilds/manifest.json sha256; null when absent or mismatched. */
export function repoPrebuiltBin(root) {
  const key = prebuildKey();
  const bin = path.join(root, 'prebuilds', key, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  const want = readJson(path.join(root, 'prebuilds', 'manifest.json'))?.targets?.[key]?.sha256;
  try { return want && sha256(fs.readFileSync(bin)) === want ? bin : null; } catch { return null; }
}

export async function probeNativeImpact(options = {}) {
  try {
    const { getNativeCapabilities, negotiateNativeProtocol, NATIVE_PROTOCOL_V2 } = await import('./lib/native.mjs');
    const caps = await getNativeCapabilities(options);
    if (!caps.includes('impact')) return false;
    return (await negotiateNativeProtocol(options)).version === NATIVE_PROTOCOL_V2;
  } catch { return false; }
}

function producingVersion(root) {
  const pkg = readJson(path.join(root, 'package.json'));
  return pkg?.name === '@ngockhoale/ukit' ? pkg.version : null;
}

export function writeGate(root, { seeded = 0, missed = 0, extra = {} }, file = gatePath(root)) {
  const rec = { schema: UVE_SCHEMA, kind: 'uve-gate', seeded, missed, recall: seeded ? (seeded - missed) / seeded : null, rulesHash: rulesHash(), createdAt: new Date().toISOString(), ...extra };
  rec.integrity = integrityOf(rec);
  writeLedgerFile(root, file, rec);
  return rec;
}

/**
 * Evaluate the ledger and write gate.json. Criteria hold -> open gate with provenance; any confirmed miss (or unmet criterion) ->
 * a CLOSED record is written (missed > 0 when a miss exists) so a previously open gate cannot survive.
 */
const PACKAGE_ROOT = path.resolve(path.dirname(SELF), '..', '..', '..', '..'); // UKit's own checkout or package; in an installed project there is no such folder
const nativeEnv = (root) => { const bin = process.env.UKIT_NATIVE_BIN ? null : repoPrebuiltBin(root) ?? (resolveNativeBackend().ok ? null : repoPrebuiltBin(PACKAGE_ROOT)); return bin ? { ...process.env, UKIT_NATIVE_BIN: bin } : process.env; };
export async function evaluateGate(root, { nativeProbe = () => probeNativeImpact({ env: nativeEnv(root) }), file = gatePath(root), dir = ledgerDir(root), now = new Date() } = {}) {
  if (ledgerLinked(root, dir) || ledgerLinked(root, path.dirname(file))) return { open: false, reasons: [LINKED_LEDGER], stats: null, file, record: null };
  const entries = readLedger(root, dir);
  const check = checkCriteria(entries, { nativeOk: await nativeProbe(), supersessions: readSupersessions(root, dir), isAncestor: gitIsAncestor(root) });
  const s = check.stats;
  const rec = writeGate(root, {
    seeded: check.open ? s.comparisons : 0, missed: check.totalMisses,
    extra: { open: check.open, platform: check.platform, platforms: check.platforms, criteria: GATE_CRITERIA, stats: s, reasons: check.reasons, evidenceIds: check.evidence, snapshotIds: check.snapshots, superseded: check.superseded, supersedeRule: SUPERSEDE_RULE, producingVersion: producingVersion(root), evaluatedAt: now.toISOString() },
  }, file);
  return { open: check.open, reasons: check.reasons, stats: s, file, record: rec };
}

export function readGate(root, file = gatePath(root), dir = ledgerDir(root)) {
  if (ledgerLinked(root, dir) || ledgerLinked(root, path.dirname(file))) return { open: false, reason: LINKED_LEDGER };
  const rec = readJson(file);
  if (!rec) return { open: false, reason: 'no gate file (calibrate once: test-batches.mjs uve shadow)' };
  if (rec.kind !== 'uve-gate' || rec.schema !== UVE_SCHEMA || !integrityValid(rec)) return { open: false, reason: 'gate file invalid (schema/integrity)' };
  const key = prebuildKey();
  if (!rec.platforms || typeof rec.platforms !== 'object') return { open: false, reason: 'gate record has no platform evidence (re-evaluate)' };
  const plat = rec.platforms[key];
  if (plat?.open !== true) return { open: false, reason: `gate closed for platform ${key}: ${plat?.reasons?.[0] ?? 'no shadow evidence for this platform'}` };
  if (rec.open !== true || !(rec.seeded >= GATE_CRITERIA.minComparisons) || !Array.isArray(plat.evidenceIds) || !plat.evidenceIds.length || !Array.isArray(rec.snapshotIds) || !rec.snapshotIds.length) return { open: false, reason: `gate closed for platform ${key}: ${(rec.reasons ?? ['not produced by gate --evaluate'])[0]}` };
  if (rec.missed !== 0) return { open: false, reason: `gate recorded ${rec.missed} missed seeded fault(s)` };
  if (rec.rulesHash !== rulesHash()) return { open: false, reason: 'gate was recorded against different selection rules (rerun uve-shadow and gate --evaluate)' };
  // Re-read the ledger: a missing/changed evidence file or ANY later confirmed miss closes the gate without re-evaluation.
  const entries = readLedger(root, dir);
  const have = new Set(entries.map((e) => e.id));
  if (plat.evidenceIds.some((id) => !have.has(id))) return { open: false, reason: 'gate evidence missing or modified (re-evaluate)' };
  const counted = countedFor(entries, rec.rulesHash);
  const sup = counted.some((e) => (e.rec.results ?? []).some((r) => r.falseNegatives?.length)) ? supersededMisses(counted, readSupersessions(root, dir), gitIsAncestor(root)).keys : new Set();
  const misses = counted.reduce((a, e) => a + (e.rec.results ?? []).reduce((b, r) => b + (sup.has(missKey(e.id, r)) ? 0 : (r.falseNegatives?.length ?? 0)), 0), 0);
  if (misses > 0) return { open: false, reason: `gate closed: ${misses} confirmed miss(es) in the shadow ledger` };
  return { open: true, reason: `gate open (${key}): ${rec.seeded} shadow comparisons, 0 confirmed misses; a miss in a change unlike these stays possible`, seeded: rec.seeded };
}

/** Release verification must always run the full suite: the gate is never honoured for purpose 'release'. */
export function gateForPurpose(gate, purpose = 'daily') {
  return purpose === 'release' ? { open: false, reason: 'release verification runs the full suite (gate ignored)' } : gate;
}
export const purposeFromEnv = (env = process.env) => (env.UKIT_RELEASE_VERIFY === '1' || env.UKIT_VERIFY_PROGRESS_FILE ? 'release' : 'daily');

// ---------------------------------------------------------------- per-file results from runner batches

/** Per file, over every batch it ran in: a divided file is complete only when all its parts are (`notRun` = files of batches that never started). */
export function fileResultsOf(batchResults, notRun = []) {
  const out = {};
  for (const b of batchResults) {
    for (const f of b.files) {
      const mine = (b.results ?? []).filter((r) => r.file === f); const had = out[f]; const ms = b.fileMs?.[f] ?? null;
      out[f] = {
        count: mine.length + (had?.count ?? 0), passed: mine.filter((r) => r.outcome === 'passed').length + (had?.passed ?? 0),
        failed: mine.filter((r) => r.outcome === 'failed' || r.outcome === 'error').length + (had?.failed ?? 0),
        collectionError: (b.fileErrors ?? []).some((e) => e.file === f) || had?.collectionError === true, batchComplete: b.complete === true && had?.batchComplete !== false,
        batchExit: had && had.batchExit !== 0 ? had.batchExit : b.exitCode ?? null, durationMs: had?.durationMs == null ? ms : had.durationMs + (ms ?? 0),
      };
    }
  }
  for (const f of notRun) if (out[f]) out[f].batchComplete = false;
  return out;
}
export const fileOk = (r) => Boolean(r && r.count >= 1 && r.passed >= 1 && r.failed === 0 && !r.collectionError && r.batchComplete && r.batchExit === 0);

// ---------------------------------------------------------------- the plan

function forceAll(universe, reasons) {
  const files = {};
  for (const f of universe) files[f] = { status: 'required', reasons: [...reasons] };
  return files;
}

export function countStatuses(files) {
  const c = { executed: 0, cached: 0, unaffected: 0, required: 0 };
  for (const v of Object.values(files)) c[v.status] += 1;
  return c;
}

// Throws when the accounting is broken - a file dropped, duplicated, unknown or without a valid status.
export function assertInvariant(universe, files) {
  const u = new Set(universe);
  const keys = Object.keys(files);
  const bad = keys.filter((k) => !u.has(k) || !STATUSES.includes(files[k].status));
  const missing = [...u].filter((f) => !files[f]);
  const c = countStatuses(files);
  const sum = c.executed + c.cached + c.unaffected + c.required;
  if (bad.length || missing.length || sum !== u.size || keys.length !== u.size) {
    throw new Error(`UVE invariant broken: universe=${u.size} sum=${sum} missing=${missing.slice(0, 3)} bad=${bad.slice(0, 3)}`);
  }
  return c;
}

/**
 * buildPlan({ root, universe, changed, ... }) - pure with respect to the repo (reads files, writes nothing).
 * universe: test file paths from the runner's own listing (closed inventory). changed: repo-relative paths.
 */
export function buildPlan({ root, universe, changed, base = 'HEAD', head = null, runner = {}, index = undefined, lastEnv = undefined, evidenceLog = [], impact = null, history = null, now = Date.now() }) {
  universe = [...new Set(universe.map(toPosix))].sort();
  const allChanged = [...new Set(changed.map(toPosix))].sort();
  changed = allChanged.filter((f) => !isGeneratedPath(f));
  const ignoredGenerated = allChanged.filter(isGeneratedPath);
  const U = new Set(universe);
  const hasher = createHasher(root);
  const candidate = sha256(canonical({ head, base, changed: changed.map((f) => [f, hasher.file(f)]) })).slice(0, 16);
  const auth = classifyImpact(impact, changed);
  const plan = { schema: UVE_SCHEMA, candidate, head, base, changed, ignoredGenerated, universe: universe.length, forcedAll: null, index: null, files: {}, counts: null, ranker: { added: [], ignoredRemovals: [] },
    authority: auth.native && !auth.uncertain ? 'native-impact' : 'conservative-fallback',
    native: { producerVersion: auth.producerVersion, backend: auth.backend, protocol: auth.protocol, uncertain: auth.uncertain, why: auth.why, reasons: auth.reasons, changes: changeKinds(impact), metrics: impact?.metrics ?? null, state: impact?.state ?? null }, semantic: { status: 'skipped', reason: 'not-run' }, orderedBy: RANK_MODEL, order: [] };
  // The native request is kept for the post-run checkpoint commit, but never serialised into plan JSON.
  if (impact?.request) Object.defineProperty(plan, 'impactRequest', { value: impact.request, enumerable: false });
  // The environment notes this plan was made with: commitVerified refuses when another run has changed them since.
  Object.defineProperty(plan, 'notes', { value: readText(environmentsPath(root)), enumerable: false });
  // True when the stored checkpoint is not this tree: there is none, or a file moved since.
  Object.defineProperty(plan, 'checkpointBehind', { value: Boolean(impact?.cold) || Object.values(impact?.changes ?? {}).some((v) => v?.length > 0), enumerable: false });
  const cost = { analysisMs: 0, cachingMs: 0, modelMs: 0, rankingMs: 0 }; Object.defineProperty(plan, 'cost', { value: cost, enumerable: false }); // where planning time went; not part of the answer
  let planIdx = null; let planGraph = null;
  let sharedOnce = null; let indexed = new Set(); let environmentSame = null;
  // The native `select` op decides what happens to each test; this function collects the facts and applies the answer.
  // Without an answer nothing may be skipped or reused: every test runs.
  const decide = ({ seeds = [], relations = [], support = [], guards = () => false, edited = () => false, hidden = [], links = [] }) => {
    const t0 = performance.now(); const shared = sharedOnce ??= sharedInputs(root, hasher, runner);
    const certain = auth.native && !auth.uncertain; const env = nativeEnv(root);
    const store = { root: path.resolve(root), others: otherWorktrees(root), keyFile: integrityKeyPath(), schema: UVE_SCHEMA, projectId: projectId(root), now: Date.now(), maxAgeMs: EVIDENCE_MAX_AGE_MS };
    const prints = new Map(); const printOf = (f) => { if (!prints.has(f)) prints.set(f, evidenceFingerprint(f, planGraph, hasher, shared)); return prints.get(f); };
    const ask = (asked, kept) => {
      followImports(planGraph, asked.filter((f) => indexed.has(f) && !edited(f) && !prints.has(f))); const names = []; const at = new Map(); const id = (f) => { let i = at.get(f); if (i === undefined) { i = names.length; at.set(f, i); names.push(f); } return i; };
      const tests = asked.map((f) => {
        const indexedTest = indexed.has(f); const own = edited(f); const print = indexedTest && !own ? printOf(f) : null;
        return { node: id(f), indexed: indexedTest, edited: own, guard: guards(f), key: print?.key ?? null, reusable: Boolean(print?.key && !print.reason) };
      });
      const edges = []; if (!kept) for (const [to, froms] of planGraph.rev) for (const from of froms) edges.push([id(from), id(to)]);
      const request = { names, ...(kept ? { kept } : { edges }), links: links.map(([dir, users]) => [dir, [...users].map(id)]), hidden: hidden.map(([from, to, r]) => [id(from), id(to), r]), relations,
        seeds: seeds.map((s) => ({ node: id(s.file), changed: s.changed, covered: s.covered })), support: support.map(id), tests, certain, proven: asked.filter((f) => auth.proven.has(f)).map(id), store };
      const { now: asOf, ...where } = store; // the moment differs between two sessions, the question does not
      const { value: r, joined } = nativeIsOurs({ env }) ? askTogetherSync(together(root, 'select', { env }, { ...request, store: { ...where, rules: rulesHash() } }, [where.keyFile, ...[root, ...where.others].map(evidenceDir)].map((f) => [f, ['.']])), () => runNativeOpSync('select', { ...request, store: { ...where, now: asOf } }, { timeoutMs: 20_000, env })) : { value: { ok: false, reason: NOT_OURS } };
      return { r, joined, asked, names: r.value?.names ?? names };
    };
    // With the kept graph only the tests without a proof and those the change reaches are asked about; the op says which those are.
    // Everything else keeps the proof of the impact op, exactly as it would in the answer to the whole list.
    let answer = null; const graphKept = planGraph.overrides && KEPT.get(planIdx);
    if (graphKept && nativeIsOurs({ env })) {
      const kept = { ...graphKept, overrides: [...planGraph.overrides] }; const open = new Set(universe.filter((f) => !certain || !auth.proven.has(f) || !indexed.has(f) || edited(f) || guards(f)));
      const usable = (a) => a.r.ok && Array.isArray(a.r.value.names) && Array.isArray(a.r.value.reached); // an older program does not know the kept graph
      answer = ask([...open], kept);
      if (usable(answer) && answer.r.value.runner == null) { const more = answer.r.value.reached.map((n) => answer.names[n]).filter((f) => U.has(f) && !open.has(f)); if (more.length) answer = ask([...open, ...more], kept); }
      if (!usable(answer)) { if (!answer.r.ok) dropGraph(graphKept.dir); answer = null; }
    }
    answer ??= ask(universe, null); const { r, joined, names } = answer;
    plan.selector = r.ok ? { backend: 'native', reason: null, ...(joined ? { sharedWith: 'another session' } : {}) } : { backend: null, reason: r.reason };
    Object.defineProperty(plan, 'asked', { value: { tests: answer.asked.length, shardsRead: r.value?.shardsRead ?? null }, configurable: true, enumerable: false });
    cost.cachingMs += performance.now() - t0;
    if (!r.ok) return null;
    environmentSame ??= sameEnvironment(root, shared, [DOTENV, ...Object.keys(shared.envValues ?? {}), ...(hasher.runner ??= runnerInputs(planGraph, hasher)).env], hasher, unlistedOf(root, planGraph, hasher, universe.filter((f) => indexed.has(f))));
    const rows = new Map(universe.map((f) => [f, { class: 'unaffected', why: 'proven' }]));
    for (const [i, f] of answer.asked.entries()) {
      const row = r.value.tests[i]; const print = prints.get(f);
      if (row.evidence && row.evidence !== 'absent') evidenceLog.push({ key: print.key, reason: row.evidence });
      if (row.class === 'cached' && !row.run.store) { const file = path.join(evidenceDir(root), `${print.key}.json`); try { const now = new Date(); fs.utimesSync(file, now, now); } catch { /* LRU touch is best effort */ } }
      rows.set(f, { ...row, print, chain: row.chain?.map((n) => names[n]), at: row.at == null ? null : names[row.at], from: row.from == null ? null : names[row.from] });
    }
    return { rows, runner: r.value.runner == null ? null : names[r.value.runner], via: new Map(r.value.via.map(([n, relation]) => [names[n], relation])) };
  };
  const NOT_INDEXED = 'not-in-index (discovered by runner, unknown to the index)';
  const noSelector = (why) => ({ status: 'required', reasons: ['native-unavailable', `no native selection (${plan.selector.reason}): nothing is skipped or reused`, why] });
  const hit = (row, why) => ({ status: 'cached', reasons: [`valid evidence ${row.print.key.slice(0, 12)} (run ${row.run.runId}${row.run.store ? ', recorded in another worktree of this repository' : ''})`, why], key: row.print.key, evidence: explainHit({ key: row.print.key, receipt: row.run, createdAt: row.run.createdAt, schema: row.run.schema }, row.print.parts) });
  // Tests the change does not reach. Only the native impact op may prove one unaffected.
  const outside = (f, row, why) => {
    if (row.class === 'cached') return hit(row, why);
    if (row.class === 'unaffected' && !environmentSame(f)) return { status: 'required', reasons: ['environment-changed', 'no pass of it is recorded with the present environment variables and git-ignored files it loads', why], jsHint: 'unaffected', ...(row.print ? { key: row.print.key } : {}) };
    if (row.class === 'unaffected') return { status: 'unaffected', reasons: [`native-impact proven unaffected (producer ${auth.producerVersion ?? 'unknown'})`, why], jsHint: 'unaffected', evidence: `nothing it depends on differs from checkpoint revision ${impact?.state?.graphRevision ?? 'unknown'}, stored after a complete passing run` };
    return { status: 'required', reasons: [auth.why === 'native-unavailable' ? 'native-unavailable' : 'uncertain', row.why === 'not-proven' ? 'not proven unaffected by native-impact' : (auth.detail ?? 'native impact cannot prove it'), why], jsHint: 'unaffected', ...(row.print ? { key: row.print.key } : {}) };
  };
  const finish = (files, forced = null) => {
    const t0 = performance.now();
    // Freeze the evidence key of everything that may run: recordEvidence hashes again and compares. A test proven unaffected gets its
    // key when it is chosen to run after all (selectExecution).
    let frozen = null;
    const freeze = (list) => { if (!planIdx?.ok || !list.length) return; frozen ??= [planGraph ?? (planGraph = buildGraph(root, planIdx)), createHasher(root)]; const with_ = sharedInputs(root, frozen[1], runner); const open = list.filter((f) => files[f].key === undefined); followImports(frozen[0], open); for (const f of open) files[f].key = evidenceKey(f, ...frozen, with_); };
    freeze(Object.keys(files).filter((f) => files[f].status !== 'unaffected'));
    Object.defineProperty(plan, 'freezeKeys', { value: (list) => { frozen = null; freeze(list.filter((f) => files[f] && files[f].key === undefined)); }, enumerable: false });
    cost.cachingMs += performance.now() - t0; plan.keysFrozen = Boolean(planIdx?.ok);
    const { needs } = declaredNeeds(root); for (const f of Object.keys(files)) { const n = needsOf(needs, f); if (n.length) files[f].needs = n.map((x) => `${x.kind} ${x.name}`); }
    plan.files = files; plan.forcedAll = forced; plan.counts = assertInvariant(universe, files);
    const g = planIdx?.ok ? (planGraph ?? (planGraph = buildGraph(root, planIdx))) : null; const t1 = performance.now();
    orderRequired(plan, g, history, now); cost.rankingMs = performance.now() - t1;
    return plan;
  };
  const all = (...reasons) => finish(forceAll(universe, reasons), reasons);

  const idx = index === undefined ? loadIndex(root) : index;
  plan.index = idx.ok ? { generatedAt: idx.meta.generatedAt, files: idx.files.length, edges: idx.imports.length } : { ok: false, reason: idx.reason };
  if (!idx.ok) return all(`index-unavailable: ${idx.reason}`);
  planIdx = idx;

  // Node version / platform change since the last UVE run invalidates every assumption.
  const env = envFingerprint();
  if (lastEnv === undefined) lastEnv = readUveState(root);
  if (lastEnv && canonical(lastEnv) !== canonical(env)) return all(`environment-changed: ${canonical(lastEnv)} -> ${canonical(env)}`);

  const graph = planGraph = buildGraph(root, idx);
  plan.index.relations = {};
  for (const e of graphEdges(graph)) (plan.index.relations[e.source] ??= { confidence: e.confidence, count: 0 }).count += 1;
  indexed = new Set(idx.files.map((f) => f.filePath)); // closed inventory: a test the runner lists but the index never saw can only be required
  const indexSha = new Map(idx.files.map((f) => [f.filePath, f.sha256]));
  const inReg = (f) => U.has(f);

  // The native op compares with the last checkpoint, so it also sees edits that were committed since. They get the same
  // text, alias and listing rules as uncommitted ones: it cannot see those links itself.
  const moved = impact?.changes ?? {};
  const since = auth.native && !auth.uncertain ? [...(moved.new ?? []), ...(moved.modified ?? []), ...(moved.deleted ?? []), ...(moved.renamed ?? []).flatMap((m) => [m.from, m.to])].map(toPosix).filter((f) => !isGeneratedPath(f)) : [];
  const examined = [...new Set([...changed, ...since])].sort();
  // Files came or went, or nobody can tell: every directory listing may have a new answer.
  const membership = !auth.native || auth.uncertain || Boolean(moved.new?.length || moved.deleted?.length || moved.renamed?.length);
  if (!examined.length) {
    const files = {}; const answer = decide({}); const why = 'no changed files';
    for (const f of universe) files[f] = !indexed.has(f) ? { status: 'required', reasons: [NOT_INDEXED] } : answer ? outside(f, answer.rows.get(f), why) : noSelector(why);
    return finish(files);
  }

  const texts = new Map();
  const text = (f) => { if (!texts.has(f)) texts.set(f, readText(path.join(root, f)) ?? ''); return texts.get(f); };
  const facts = (f) => factsIn(graph, hasher, f);
  const hidden = hiddenRelations(root, graph, text, facts); plan.index.generated = hidden.generated;
  for (const [source, count] of hidden.count) (plan.index.relations[source] ??= { confidence: EDGE_SOURCES[source], count: 0 }).count += count;

  // The files of a package use each other without an import in Go and on the JVM, and a browser test reaches the program through
  // its address: no edge says what a change reaches.
  const noEdges = universe.some((f) => f.endsWith('.go')) ? 'go-package-relations-not-indexed' : universe.some(isJvmFile) ? 'jvm-class-relations-not-indexed' : runner.name === 'playwright' ? 'browser-tests-name-no-source' : null;
  if (noEdges) return all(`${noEdges}: ${examined[0]}`);
  // Django loads its apps for every test, from a settings module nothing here names.
  if (graph.support.unknownSettings && universe.some((f) => f.endsWith('.py')) && examined.some((f) => !isTestPath(f))) return all(`django-settings-module-unknown: ${examined[0]}`);

  // Changed-file classification.
  const seedsReal = [];
  const directTests = new Map();
  let highImpact = null;
  const editedTests = examined.filter(inReg); const users = editedTests.length ? follow(graph, editedTests.map((f) => [f]), { back: true })?.files : null;
  const leaves = new Set(editedTests.filter((_, i) => users?.[i].length === 1));
  for (const f of examined) {
    const trig = triggerFor(f); if (!trig && (graph.support.incomplete || (editedTests.length && !users))) return all('native-unavailable: nothing followed the imports, so every test runs');
    if (trig) return all(`shared-input-changed: ${f} (${trig})`);
    if (graph.support.has(f)) return all(`shared-input-changed: ${f} (loaded by the test runner for every test)`);
    const exists = fs.existsSync(path.join(root, f));
    const incoming = graph.rev.get(f)?.size ?? 0;
    // A leaf test (nothing depends on it) only affects itself: it needs no index freshness. A deleted one leaves nothing to run.
    if (leaves.has(f)) { if (exists) directTests.set(f, 'test file changed'); continue; }
    if (!graph.nodes.has(f) || !CODE_EXT.has(path.extname(f)) && !graph.rev.has(f)) return all(`changed-not-in-import-graph: ${f}`);
    if (!exists) return all(`changed-file-deleted-index-stale: ${f}`);
    const st = fs.statSync(path.join(root, f));
    if (st.mtimeMs > idx.generatedAtMs) return all(`index-older-than-change: ${f} (refresh the index)`);
    const sha = indexSha.get(f);
    if (sha && sha !== hasher.file(f)) return all(`index-content-mismatch: ${f} (refresh the index)`);
    const risk = incoming > 1 && !isTestPath(f) ? highImpactOf(f) : null;
    if (!incoming && !isTestPath(f) && MIGRATION_RE.test(f)) return all(`database-migration-changed: ${f} (no import says who depends on the schema)`);
    if (risk) highImpact ??= `high-impact-change: ${f} (${risk}, used by ${incoming} files)`;
    seedsReal.push(f);
  }
  if (seedsReal.length && hidden.problems.length) return all(`relation-declaration-invalid: ${hidden.problems.join('; ')}`);
  const seeds = new Map(); // seed file -> why
  const found = new Map(); // seed file -> the relation that made it one
  const seed = (n, why, source, to = null) => { seeds.set(n, why); found.set(n, edge(n, to, source)); };
  let bases = new Map();
  for (const f of seedsReal) seeds.set(f, `changed ${f}`);

  // Non-literal dynamic import / require in a changed file: it may load anything.
  for (const f of seedsReal) if (facts(f).load) return all(`non-literal-dynamic-load-in-changed-file: ${f}`);

  if (seeds.size) {
    // Nodes the edge model cannot fully see: they may load a changed file without an edge, so their dependents are not provable.
    const codeNodes = [...graph.nodes].filter((n) => CODE_EXT.has(path.extname(n)));
    bases = new Map(seedsReal.map((f) => [f, path.posix.basename(f)]));
    for (const n of codeNodes) {
      if (seeds.has(n)) continue;
      const { load, made, glob, list } = facts(n);
      if (load) { seed(n, `non-literal dynamic load in ${n}`, 'computed load'); continue; }
      if (made) { seed(n, `${made} in ${n}`, 'made code'); continue; }
      if (graph.aliases.has(n)) { seed(n, `import "${graph.aliases.get(n)}" in ${n} is no known file or package`, 'unknown specifier', graph.aliases.get(n)); continue; }
      if (glob || ((membership || isTestPath(n)) && list)) { seed(n, `lists a directory in ${n}`, 'directory listing'); continue; }
      if (graph.unresolved.has(n)) { seed(n, `unresolved import in ${n}: ${[...graph.unresolved.get(n)][0]}`, 'unresolved import', [...graph.unresolved.get(n)][0]); continue; }
      const t = text(n); for (const [cf, b] of bases) if (t.includes(b) && !(graph.support.has(n) && namesOnlyOthers(root, n, t, cf))) { seed(n, `references "${b}" as text (${cf}) in ${n}`, 'text reference', cf); break; }
    }
    // A test file that starts a child process (or worker) can load any changed file through it: no import edge shows it
    // (same rule as the native op's spawn-scoped owners).
    for (const e of idx.imports) if (SPAWN_SPECS.has(e.to) && isTestPath(e.from) && !seeds.has(e.from)) seed(e.from, `starts a child process (${e.to}) in ${e.from}`, 'child process');
    for (const m of idx.testsMap) if (seedsReal.includes(m.sourceFile)) for (const t of m.tests ?? []) if (inReg(t) && !seeds.has(t)) seed(t, `tests-map lists it for ${m.sourceFile}`, 'tests map', m.sourceFile);
  }

  sharedOnce ??= sharedInputs(root, hasher, runner);
  for (const [f, why] of seedsReal.length ? Object.entries(sharedOnce.computed) : []) return all(`runner-configuration-unknown: ${f}: ${why}`);
  // A key hashes only the import closure: a link through text, a computed load, an unresolved import or the tests map is invisible
  // to it. A basename seen only inside import specifiers is a plain closure edge.
  const stripSpec = (t) => t.replace(/(from\s*|import\s*\(?\s*|require\s*\(\s*)(['"`])[^'"`\n]*\2/g, '');
  const covered = (n) => { if (!seeds.get(n).startsWith('references "')) return false; const t = stripSpec(text(n)); return ![...bases.values()].some((b) => t.includes(b)); };
  const direct = new Set(seedsReal); const relations = []; const hiddenRows = [];
  for (const n of new Set([...graph.nodes, ...seeds.keys()])) for (const [to, source] of hidden.next(n)) { let r = relations.indexOf(source); if (r < 0) r = relations.push(source) - 1; hiddenRows.push([n, to, r]); }
  const answer = decide({ seeds: [...seeds.keys()].map((n) => ({ file: n, changed: direct.has(n), covered: !direct.has(n) && covered(n) })), relations, hidden: hiddenRows, links: [...graph.links], support: [...graph.support],
    edited: (f) => directTests.has(f), guards: (f) => Boolean(highImpact) && guardsOrCrosses(f) });
  // A runner file that may load the change without naming it puts every test in doubt.
  if (answer?.runner) return all(`shared-input-uncertain: the test runner loads ${answer.runner} for every test, and it may load the change`);
  const via = answer?.via ?? new Map(); // reached by something else than an import

  // The relations that lead from a test to what changed, each with where it was found and its confidence.
  const linksOf = (chain) => { const l = chain.slice(1).map((to, i) => edge(chain[i], to, via.get(chain[i]) ?? 'import')); const last = found.get(chain.at(-1));
    return !last ? l : [...l, last.source === 'text reference' && graph.fwd.get(last.from)?.has(last.to) ? edge(last.from, last.to, 'import') : last]; }; // the text found may be the import itself

  const files = {}; const noPath = `no import path to changed file(s) ${seedsReal.join(', ') || '(only leaf tests changed)'}; no text/dynamic/unresolved link`;
  for (const f of universe) {
    if (!indexed.has(f)) { files[f] = { status: 'required', reasons: [NOT_INDEXED], evidence: 'not reusable: its imports are unknown until the index covers it' }; continue; }
    if (directTests.has(f)) { files[f] = { status: 'required', reasons: [directTests.get(f)], evidence: `not reusable: ${directTests.get(f)}` }; continue; }
    if (!answer) { files[f] = noSelector('what the change reaches is not known'); continue; }
    const row = answer.rows.get(f);
    if (row.why === 'guards-wide-change') { files[f] = { status: 'required', reasons: [highImpact], evidence: `not reusable: ${highImpact}` }; continue; }
    if (!row.chain) { files[f] = outside(f, row, noPath); continue; }
    const { chain, print } = row; const { key } = print; const start = chain[chain.length - 1]; const links = linksOf(chain);
    const why = chain.length === 1 ? `is itself: ${seeds.get(start)}` : `${chain.some((n) => via.has(n)) ? 'depends on' : 'imports (transitively)'} ${start}: ${chain.join(' -> ')}; ${seeds.get(start)}`;
    if (row.why === 'link-not-in-key') files[f] = { status: 'required', reasons: [`${why}; not cacheable: linked via non-import-closure seed (${seeds.get(row.at)})`], links, key, evidence: `not reusable: ${seeds.get(row.at)}` };
    else if (row.why === 'relation-not-in-key') { const link = `${row.relation}: ${row.from} -> ${row.at}`; files[f] = { status: 'required', reasons: [`${why}; not cacheable: ${link}`], links, key, evidence: `not reusable: ${link}` }; }
    else files[f] = row.class === 'cached' ? { ...hit(row, why), links } : { status: 'required', reasons: [why], links, key, evidence: explainMiss(root, f, print, row.evidence) };
  }
  return finish(files);
}

// ---------------------------------------------------------------- selection authority (native impact op)

/** What moved since the checkpoint. The op reports one kind for a file that kept its content under a new path; a new directory is a move. */
function changeKinds(impact) {
  const c = impact?.changes; if (!c) return null;
  const same = (m) => path.posix.dirname(m.from) === path.posix.dirname(m.to);
  return { new: c.new ?? [], modified: c.modified ?? [], deleted: c.deleted ?? [], renamed: (c.renamed ?? []).filter(same), moved: (c.renamed ?? []).filter((m) => !same(m)) };
}

// Only a native-authority, certain answer may prove a test unaffected. Everything else is conservative.
function classifyImpact(impact, changed) {
  const base = { native: false, uncertain: true, proven: new Set(), producerVersion: null, backend: impact?.backend ?? null, protocol: null, why: 'native-unavailable', detail: null, reasons: [] };
  if (!impact) return { ...base, detail: 'no native impact result supplied' };
  const info = { producerVersion: impact.producerVersion ?? null, backend: impact.backend ?? null, protocol: impact.protocol ?? null };
  if (impact.ok === false || impact.backend !== 'native' || impact.authority !== 'native') {
    return { ...base, ...info, detail: impact.reason ?? impact.error?.message ?? (impact.authority ?? 'js-fallback-conservative') };
  }
  const reasons = Array.isArray(impact.reasons) ? impact.reasons : [];
  if (impact.uncertain !== false || impact.plan?.fullRequired !== false) {
    return { ...base, ...info, native: true, why: 'uncertain', detail: `native impact uncertain: ${reasons.slice(0, 3).join(', ') || 'fullRequired'}`, reasons };
  }
  return { ...base, ...info, native: true, uncertain: false, why: null, proven: new Set(Array.isArray(impact.provenUnaffected) ? impact.provenUnaffected : []), reasons };
}

// Reorders only: the required set is never changed by ranking. Inputs: import distance, recorded failures, recorded duration.
// The first places keep the numbers behind them (null = nothing recorded); whole days keep the order the same within a day.
const RANK_EXPLAINED = 20; const DAY_MS = 86_400_000;
function orderRequired(plan, graph, history, now) {
  const required = Object.keys(plan.files).filter((f) => plan.files[f].status === 'required').sort();
  const items = [];
  for (const [from, tos] of graph?.fwd ?? []) for (const to of tos) items.push({ from, to });
  const failures = {};
  for (const f of required) { const at = history?.files?.[f]?.failedAt; if (Array.isArray(at)) failures[f] = at.map((t) => Date.parse(t)).filter(Number.isFinite); }
  try {
    const r = rank(required, { changed: plan.changed, imports: { items }, history: history ?? {}, failures, now: Math.ceil(now / DAY_MS) * DAY_MS });
    plan.order = r.order;
    plan.orderReasons = Object.fromEntries(r.order.slice(0, RANK_EXPLAINED).map((f) => { const { depth, hist, ms, startMs, score } = r.explain[f]; return [f, { score, importDistance: depth, failureWeight: hist, failures: failures[f]?.length ?? 0, ms, startMs }]; }));
  } catch { plan.order = required; plan.orderReasons = {}; }
}

// UKIT_NATIVE_BIN may choose the binary, but whoever sets a variable must not be able to say which tests need no run: only a
// binary this engine was delivered with, or that its own source tree built, may prove that, select tests or judge a run.
export const NOT_OURS = 'UKIT_NATIVE_BIN names a binary that was not delivered with this engine';
const nativeTrust = new Map();
export function nativeIsOurs(options = {}) {
  const b = resolveNativeBackend(options); if (!b.ok || b.source !== 'override') return true;
  if (nativeTrust.has(b.bin)) return nativeTrust.get(b.bin);
  const dir = path.dirname(SELF); const homes = [path.resolve(dir, '../../..'), path.resolve(dir, '../../../..')];
  const known = [readJson(path.join(dir, '..', 'native', 'manifest.json'))?.sha256, ...homes.flatMap((h) => Object.values(readJson(path.join(h, 'prebuilds', 'manifest.json'))?.targets ?? {}).map((t) => t.sha256))].filter(Boolean);
  let ours = false; try { const bin = fs.realpathSync(b.bin); ours = homes.some((h) => bin.startsWith(path.join(realOf(h), 'native', 'target') + path.sep)) || known.includes(sha256(fs.readFileSync(bin))); } catch { /* unreadable: not ours */ }
  nativeTrust.set(b.bin, ours); return ours;
}

// Equivalent questions of sessions that run at the same time are asked once (uve-inflight.mjs). `reads`: what the answer depends on
// besides the request.
function together(root, op, options, request, reads) {
  const dir = path.join(root, '.ukit', 'storage', 'uve', 'inflight'); const b = resolveNativeBackend(options);
  return { dir, waitMs: Math.min(WAIT_MS, (options.timeoutMs ?? 30_000) / 2), key: b.ok && !options.signal && stateDirSafe(root, dir) ? questionKey(op, b.bin, request) : null, sign: integrityOf, valid: integrityValid,
    share: (r) => (op === 'impact' ? r?.backend === 'native' && r.ok !== false : r?.ok === true),
    untouched: (since) => (typeof reads === 'function' ? reads() : reads).every(([base, files]) => untouchedSince(realOf(base), files, since)) };
}
// The files the impact op hashes, those of its checkpoint included, and the checkpoint itself.
function impactReads(q) {
  const pointer = path.join(q.stateDir, 'cache', `checkpoint-${q.projectId}.json`);
  const stored = readJson(path.join(q.stateDir, 'cache', 'segments', `${readJson(pointer)?.segmentSha256}.json`))?.entries ?? {};
  const files = new Set([...q.files, ...q.changed, ...(q.edges ?? []).map((e) => e.from), ...(q.testsMap ?? []).flatMap((t) => [t.sourceFile, ...(t.tests ?? [])]), ...Object.keys(stored).map((k) => k.slice(q.projectId.length + 1))]);
  return [[q.root, [...files]], [path.dirname(pointer), [path.basename(pointer)]]];
}

// index -> its kept graph (uve-graph-store.mjs) as the native ops read it; null when it cannot be kept. Set by resolveImpact.
const KEPT = new WeakMap();
export const KEPT_RULE = { minImports: 1500 }; // below it the whole list is sent as fast (docs/release/evidence/v5-b48-l2-kept-rule.json)
function keptGraph(root, index) {
  if (KEPT.has(index)) return KEPT.get(index);
  let kept = null; const dir = path.join(root, '.ukit', 'storage', 'uve', 'graph');
  if (index.imports.length >= KEPT_RULE.minImports && stateDirSafe(root, dir)) try { const { shards, dynamic, spawn } = keepGraph(dir, index); kept = { dir, shards, dynamic, spawn }; } catch { /* the whole list is sent */ }
  KEPT.set(index, kept); return kept;
}
/** The impact question with the kept graph in place of the edges and the tests map. `files` has to name every file they name. */
function keptRequest(kept, index, { edges, testsMap, ...rest }) {
  const mapped = index.testsMap.flatMap((m) => m.tests ?? []); const declared = testsMap.slice(index.testsMap.length);
  const files = new Set([...rest.files, ...declared.map((d) => d.sourceFile), ...index.testsMap.map((m) => m.sourceFile), ...mapped]); for (const e of edges) files.add(e.from);
  return { ...rest, files: [...files], testsMap: declared.filter((d) => !isTestPath(d.sourceFile)), oddTests: [...new Set(mapped)].filter((f) => !isTestPath(f)), kept };
}
/** The tests the kept form of the answer proves: it names only those that are affected or gone. */
function provenOf(r, testsMap) {
  if (r.uncertain !== false || r.plan?.fullRequired !== false) return [];
  const not = new Set([...(r.affectedTests ?? []), ...(r.absent ?? [])]); return [...new Set(testsMap.flatMap((m) => m.tests ?? []))].filter((f) => !not.has(f)).sort();
}

/** Ask the native impact op (protocol v2). Never throws; resolves a classifyImpact-compatible object. */
export async function resolveImpact({ root, changed, index, universe = [], nativeImpactImpl = nativeImpact, options = {}, persist = false }) {
  if (!index?.ok) return null;
  if (!stateDirSafe(root, path.join(root, '.ukit', 'storage', 'uve', 'impact'))) return { ok: false, backend: null, reason: 'state-dir-unsafe' };
  if (nativeImpactImpl === nativeImpact && !nativeIsOurs(options)) return { ok: false, backend: null, reason: NOT_OURS };
  try {
    // The native op only judges files it knows as tests. The tests map lists a test under the source it is named after, so
    // every other indexed test the runner discovered is declared here; otherwise it could never be proven unaffected.
    const mapped = new Set(index.testsMap.flatMap((m) => m.tests ?? [])); const indexed = new Set(index.files.map((f) => f.filePath));
    const testsMap = [...index.testsMap, ...universe.map(toPosix).filter((f) => indexed.has(f) && !mapped.has(f)).map((f) => ({ sourceFile: f, tests: [f] }))];
    const request = { root, projectId: projectId(root), stateDir: path.join(root, '.ukit', 'storage', 'uve', 'impact'), changed, edges: index.imports, testsMap, files: index.files.map((f) => f.filePath).filter((f) => !isGeneratedPath(f)), persist, snapshotId: index.meta.generatedAt,
      parserVersion: `index-${index.meta.schemaVersion}`, policyVersion: rulesHash().slice(0, 16) };
    const kept = nativeImpactImpl === nativeImpact ? keptGraph(root, index) : null; const sent = kept ? keptRequest(kept, index, request) : request;
    const ask = async () => {
      let r = await nativeImpactImpl(sent, { candidateId: 'uve-plan', ...options });
      // Anything but a plain answer from the kept graph (an older program ignores it): ask with the whole lists.
      if (kept && !['cancelled', 'timeout'].includes(r?.status) && !(r?.backend === 'native' && r.ok !== false && typeof r.shardsRead === 'number' && r.provenUnaffected === null)) {
        if (r?.reason === 'graph') dropGraph(kept.dir); KEPT.set(index, null); r = await nativeImpactImpl(request, { candidateId: 'uve-plan', ...options });
      }
      if (r?.backend !== 'native' || r.ok === false) return r;
      const { runNativeOp } = await import('./lib/native.mjs');
      const hs = await runNativeOp('handshake', {}, { timeoutMs: 5_000, ...options });
      return { ...r, producerVersion: hs?.value?.version ?? null, protocol: 2 };
    };
    if (nativeImpactImpl !== nativeImpact || persist) return { ...await ask(), request }; // storing a checkpoint is an act, not a question
    const { value, joined } = await askTogether(together(root, 'impact', options, sent, () => impactReads(sent)), ask);
    if (typeof value?.shardsRead === 'number') { value.provenUnaffected = provenOf(value, testsMap); Object.defineProperty(request, 'inKeptForm', { value: sent, enumerable: false }); }
    return { ...value, request, ...(joined ? { joined: true } : {}) };
  } catch (e) { return { ok: false, backend: null, reason: String(e?.message ?? e) }; }
}

/** True when every changed file still hashes to what the plan saw (candidate id is a hash of those). */
export function planStillCurrent(root, plan) {
  const hasher = createHasher(root);
  return sha256(canonical({ head: plan.head, base: plan.base, changed: plan.changed.map((f) => [f, hasher.file(f)]) })).slice(0, 16) === plan.candidate;
}

const canCheckpoint = (plan) => Boolean(plan?.impactRequest) && plan.native.backend === 'native';
/**
 * The answer to the kernel's impact plan: persist its checkpoint (the "last verified state"). Call only after a fully passing,
 * unmodified run. It goes out under the candidate the batches ran for, and an answer for another candidate does not count.
 */
export async function commitImpactCheckpoint(plan, { nativeImpactImpl = nativeImpact, options = {} } = {}) {
  const request = plan?.impactRequest;
  if (!canCheckpoint(plan)) return { committed: false, reason: 'no-native-plan' };
  const store = (q) => nativeImpactImpl({ ...q, persist: true, gc: true }, { candidateId: plan.candidate, ...options });
  try { let r = request.inKeptForm ? await store(request.inKeptForm) : null; if (!r?.persisted && !['cancelled', 'timeout'].includes(r?.status) && typeof r?.shardsRead !== 'number') r = await store(request); return { committed: Boolean(r?.persisted), reason: r?.commit ?? r?.reason ?? null }; } catch (e) { return { committed: false, reason: String(e?.message ?? e) }; }
}

/**
 * The ONE canonical selection entry point: native impact -> buildPlan -> optional semantic add-only lane.
 * Async wrapper around the pure buildPlan; every caller (test-batches, verification-plan, post-edit-verify) uses it.
 */
export async function planWithUve({ root, universe, changed, base, head, runner, index, lastEnv, evidenceLog, impact, nativeImpactImpl, nativeOptions, decide, semanticEnabled, config, semanticChange = {}, now } = {}) {
  const t0 = performance.now();
  const idx = index === undefined ? loadIndex(root) : index;
  const clean = [...new Set((changed ?? []).map(toPosix))].filter((f) => !isGeneratedPath(f));
  const imp = impact !== undefined ? impact : await resolveImpact({ root, changed: clean, index: idx, universe, nativeImpactImpl, options: nativeOptions });
  // Files that moved since the last verified run although git does not list them (committed or reverted without a test run):
  // every rule of the plan has to see them, not only the native closure.
  const c = imp?.backend === 'native' && imp.cold === false ? imp.changes : null; const listed = new Set(clean);
  const unverified = [...new Set([...(c?.modified ?? []), ...(c?.new ?? []), ...(c?.deleted ?? []), ...(c?.renamed ?? []).flatMap((x) => (Array.isArray(x) ? x : [x.from, x.to]))])].filter((f) => typeof f === 'string' && !listed.has(f) && !isGeneratedPath(f)).sort();
  const plan = buildPlan({ root, universe, changed: [...(changed ?? []), ...unverified], base, head, runner, index: idx, lastEnv, evidenceLog, impact: imp, history: readJson(path.join(root, '.ukit', 'storage', 'test-batches', 'history.json')) });
  plan.unverified = unverified;
  plan.cost.analysisMs = performance.now() - t0 - plan.cost.rankingMs - plan.cost.cachingMs; const t1 = performance.now();
  await applySemanticLane(plan, { root, universe, decide, enabled: semanticEnabled, config, change: semanticChange, now, index: idx });
  plan.cost.modelMs = performance.now() - t1;
  return plan;
}

export function semanticEnabledIn(root) {
  const cfg = readJson(path.join(root, '.ukit', 'storage', 'config.json'));
  return cfg?.uve?.semantic?.enabled === true;
}

// Default OFF. Add-only: output goes through applyRanker; unavailable/timeout/error leaves the deterministic plan unchanged.
export async function applySemanticLane(plan, { root, universe, decide, enabled, config, change = {}, now, index = null } = {}) {
  const on = enabled === undefined ? semanticEnabledIn(root) : enabled;
  if (!on) { plan.semantic = { status: 'skipped', reason: 'disabled' }; return plan; }
  try {
    const sem = await import('./uve-semantic.mjs');
    const ch = { paths: plan.changed, evidenceComplete: !plan.forcedAll, uncertainEdges: plan.authority !== 'native-impact', ...change };
    const gate = sem.shouldInvokeSemantic(ch);
    if (!gate.invoke) { plan.semantic = { status: 'skipped', reason: 'no-trigger' }; return plan; }
    // Only a test the plan would not run can be added, so only those are shown, each with bounded code evidence.
    const open = Object.keys(plan.files).filter((f) => !['required', 'executed'].includes(plan.files[f].status));
    if (!open.length) { plan.semantic = { status: 'skipped', reason: 'all-required', reasons: gate.reasons }; return plan; }
    const idx = index ?? loadIndex(root); const graph = idx.ok === false ? null : buildGraph(root, idx);
    const ev = sem.collectEvidence({ root, changed: plan.changed, base: plan.base, candidates: open, imports: (f) => graph?.fwd.get(f) ?? [] });
    const calls = [];
    const store = path.join(root, '.ukit', 'storage', 'uve'); const kept = (name) => (stateDirSafe(root, store) ? path.join(store, name) : null);
    let dec = decide; let requestBatch = null; let options = null;
    if (!dec) {
      ({ requestBatch } = await import('./unic-decision.mjs'));
      const cfg = config ?? readJson(path.join(root, '.ukit', 'storage', 'config.json')) ?? {};
      const stateTokens = Number(cfg?.uve?.semantic?.maxStateTokens) > 0 ? Number(cfg.uve.semantic.maxStateTokens) : sem.SEMANTIC_LIMITS.stateTokens;
      options = { projectRoot: root, homeDir: os.homedir(),
        config: { ...cfg, decisionPlane: { ...cfg.decisionPlane, maxStateTokens: { english: stateTokens, multilingual: stateTokens } } } };
      dec = sem.createContractDecide(requestBatch, options, { batches: sem.SEMANTIC_LIMITS.batches, stateTokens, onCall: (c) => calls.push(c) });
    }
    const r = await sem.suggestAdditionalTests({ change: ch, universe, asked: ev.asked, snippets: ev.snippets, testSnippets: ev.testSnippets, maxSnippet: sem.SEMANTIC_LIMITS.changedChars,
      contentKey: plan.candidate, storePath: kept('semantic.json'), decide: dec, root, ...(now ? { now } : {}),
      provenUnaffected: Object.keys(plan.files).filter((f) => plan.files[f].status === 'unaffected'),
      selected: Object.keys(plan.files).filter((f) => plan.files[f].status === 'required') });
    const meta = { maturity: sem.recordedReadiness(root).maturity, modelId: r.modelId ?? null, contextDigest: r.contextDigest ?? null, reasons: gate.reasons, cached: r.cached === true, asked: ev.asked, candidates: ev.candidates, calls };
    if (r.status !== 'ok') { plan.semantic = { status: r.status === 'skipped' ? 'skipped' : 'unavailable', ...meta }; return plan; }
    applyRanker(plan, { add: r.added, source: 'model proposal' });
    const added = r.added.filter((f) => plan.ranker.added.includes(f));
    // The terms shared with the change let a reader check the suggestion; an addition without any stays added but is marked.
    const links = Object.fromEntries(added.map((f) => [f, ev.links[f] ?? []]));
    plan.semantic = { status: 'applied', added, links, unexplained: added.filter((f) => !links[f].length), ...meta };
    if (requestBatch && index?.ok) plan.semantic.impact = await applyImpactOpinion(plan, sem, { root, index, requestBatch, options, storePath: kept('semantic-impact.json') });
  } catch (e) { plan.semantic = { status: 'unavailable', error: String(e?.message ?? e).slice(0, 200) }; }
  return plan;
}

// What the model thinks the change touches beyond the graph. A file it names becomes a proposed link, and the tests that reach
// that file run; a risk it sees runs the tests named after that risk. Nothing it says takes a test away.
async function applyImpactOpinion(plan, sem, { root, index, requestBatch, options, storePath }) {
  const graph = buildGraph(root, index); const back = (from) => { const via = new Map(from.map((f) => [f, null])); for (const f of via.keys()) for (const p of graph.rev.get(f) ?? []) if (!via.has(p)) via.set(p, f); return via; };
  const open = () => Object.keys(plan.files).filter((f) => ['unaffected', 'cached'].includes(plan.files[f].status)); const tests = Object.keys(plan.files);
  const context = sem.impactContext({ root, files: projectFiles(root), changed: plan.changed, tests, reached: [...back(plan.changed).keys()], linked: plan.changed.flatMap((f) => [...(graph.fwd.get(f) ?? []), ...(graph.rev.get(f) ?? [])]) });
  const said = await sem.askImpact({ context, tests: tests.filter((f) => plan.files[f].status === 'required'), requestBatch, options, storePath, contentKey: plan.candidate });
  if (said.status !== 'ok') return said;
  const to = plan.changed.length === 1 ? plan.changed[0] : null; const before = plan.ranker.added.length;
  for (const c of said.consumers) {
    const via = back([c]);
    const links = (f) => { const l = []; for (let n = f; via.get(n); n = via.get(n)) l.push(edge(n, via.get(n), 'import')); return [...l, edge(c, to, 'model proposal')]; };
    applyRanker(plan, { add: open().filter((f) => via.has(f)), links });
  }
  applyRanker(plan, { add: sem.testsForRisks(said, plan.changed, open()), source: 'model proposal' });
  return { ...said, missingLinks: said.consumers.map((c) => edge(c, to, 'model proposal')), added: plan.ranker.added.slice(before) };
}

// A ranker/LLM may only ADD tests to `required`. Removals and unknown files are ignored and recorded.
export function applyRanker(plan, { add = [], remove = [], source = null, links = source ? (f) => [edge(f, null, source)] : null } = {}) {
  for (const f of add) {
    const e = plan.files[f];
    if (!e || e.status === 'required' || e.status === 'executed') continue;
    plan.files[f] = { ...e, status: 'required', reasons: [`ranker added (was ${e.status})`, ...e.reasons], ...(links ? { links: [...(e.links ?? []), ...links(f)] } : {}) };
    plan.ranker.added.push(f);
  }
  plan.ranker.ignoredRemovals.push(...remove);
  plan.counts = assertInvariant(Object.keys(plan.files), plan.files);
  plan.order = [...(plan.order ?? []).filter((f) => plan.files[f]?.status === 'required'), ...Object.keys(plan.files).filter((f) => plan.files[f].status === 'required' && !(plan.order ?? []).includes(f)).sort()];
  return plan;
}

// ---------------------------------------------------------------- selection (gate) + run receipt

export function selectExecution(plan, gate) {
  const reqSet = new Set(Object.keys(plan.files).filter((f) => plan.files[f].status === 'required'));
  const required = [...(plan.order ?? []).filter((f) => reqSet.has(f)), ...[...reqSet].filter((f) => !(plan.order ?? []).includes(f)).sort()]; // dependency-distance order (rank): reorder only
  const unaffected = Object.keys(plan.files).filter((f) => plan.files[f].status === 'unaffected');
  const cached = Object.keys(plan.files).filter((f) => plan.files[f].status === 'cached');
  // Gate closed (default): the full set runs (required + cached + unaffected); the plan only reports what it WOULD have skipped.
  const execute = gate.open ? required : [...required, ...[...cached, ...unaffected].sort()];
  plan.freezeKeys?.(execute);
  return { execute, wouldSkip: unaffected, cached, gateOpen: gate.open, gateReason: gate.reason, skipped: gate.open ? unaffected : [] };
}

const RECEIPT_EXIT = Object.freeze({ PASS: 0, FAIL: 1, INCOMPLETE: 2, UNSAFE: 3 });
// Closed receipt: every file we planned to run must come back with a passing result, no failure and a complete batch with exit 0.
// Collection failure / crashed batch / too few results => never PASS.
export function reconcileReceipt(expected, summary) {
  const judged = summary.judge?.receipt; // the native verdict covers exactly the files this run was asked for
  if (judged && canonical(judged.expected) === canonical(expected)) return { verdict: judged.verdict, problems: judged.problems, passed: judged.passed, exitCode: RECEIPT_EXIT[judged.verdict] ?? 2 };
  const fr = summary.fileResults ?? {};
  const problems = [];
  const passed = [];
  for (const f of expected) {
    const r = fr[f];
    if (!r || r.count < 1) { problems.push({ file: f, kind: 'missing-results' }); continue; }
    if (r.failed > 0) { problems.push({ file: f, kind: 'failed' }); continue; }
    if (r.collectionError) { problems.push({ file: f, kind: 'collection-error' }); continue; }
    if (!r.batchComplete) { problems.push({ file: f, kind: 'incomplete-batch' }); continue; }
    if (!fileOk(r)) {
      problems.push({ file: f, kind: r.batchExit !== 0 ? 'invalid-batch-exit' : 'no-passing-results' });
      continue;
    }
    passed.push(f);
  }
  let verdict = summary.verdict;
  if (problems.length && verdict === 'PASS') verdict = 'INCOMPLETE';
  if (!problems.length && verdict !== 'PASS' && verdict !== 'FAIL') verdict = summary.verdict;
  return { verdict, problems, passed, exitCode: RECEIPT_EXIT[verdict] ?? 2 };
}

export function recordEvidence(root, plan, summary, passedFiles, { runner = {}, max = DEFAULT_EVIDENCE_MAX, index = undefined } = {}) {
  const idx = index === undefined ? loadIndex(root) : index;
  if (!idx.ok) return { written: 0, skipped: passedFiles.length, reason: idx.reason };
  const graph = buildGraph(root, idx);
  const hasher = createHasher(root);
  const shared = sharedInputs(root, hasher, runner);
  const pid = keepProjectId(root);
  try { ensureIntegrityKey(); } catch { /* an unwritable home records nothing below */ }
  let written = 0; followImports(graph, passedFiles);
  const invalidated = []; const passes = []; // the environment notes are not written here: they change only with the checkpoint (commitVerified)
  for (const f of passedFiles) {
    const fr = summary.fileResults?.[f];
    if (!(summary.judge?.evidence ? summary.judge.evidence.has(f) : fileOk(fr))) continue; // only a complete, passing, non-empty result is ever evidence
    const { key, parts, reason } = evidenceFingerprint(f, graph, hasher, shared);
    if (!key) continue;
    // Mid-run invalidation: inputs re-hashed now must equal the plan-time key, else the tree moved under the run.
    const planned = plan?.files?.[f]?.key;
    if (planned !== undefined && planned !== key) { invalidated.push(f); continue; }
    if (plan?.keysFrozen && planned === undefined && plan.files?.[f]) { invalidated.push(f); continue; }
    passes.push({ f, fr, key, parts, reason });
  }
  for (const { f, fr, key, parts, reason } of passes) {
    if (reason) continue; // a pass that proves nothing about the next run is not evidence
    try {
      writeEvidence(root, { schema: UVE_SCHEMA, key, testFile: f, result: 'pass', durationMs: fr.durationMs ?? null, candidate: plan?.candidate ?? null, createdAt: new Date().toISOString(),
      receipt: { runId: summary.runId, exitCode: fr.batchExit, resultCount: fr.count, projectId: pid, partial: false } });
      if (stateDirSafe(root, latestDir(root))) { fs.mkdirSync(latestDir(root), { recursive: true }); writeAtomic(latestPath(root, f), `${JSON.stringify({ testFile: f, key, runId: summary.runId, parts })}\n`); }
    } catch { continue; } // unsafe store: record nothing, the file simply stays un-cached
    written += 1;
  }
  pruneEvidence(root, max);
  try {
    const dir = path.join(root, '.ukit', 'storage', 'uve');
    if (!stateDirSafe(root, dir)) throw new Error('unsafe');
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(path.join(dir, 'env.json'), `${JSON.stringify({ schema: UVE_STATE_SCHEMA, env: envFingerprint() })}\n`);
  } catch { /* best effort */ }
  return { written, skipped: passedFiles.length - written, invalidated };
}

// ---------------------------------------------------------------- explain / render

export function explainFile(plan, file) {
  const e = plan.files[file];
  if (!e) return `${file}: NOT in the discovered universe (${plan.universe} test files)`;
  return [`${file}: ${e.status}`, ...e.reasons.map((r) => `  - ${r}`), ...(e.evidence ? [`  - evidence: ${e.evidence}`] : [])].join('\n');
}

/** The model's opinion in one line, or null when there is nothing to say. */
function opinionLine({ status, modelId, workflows, consumers, data, security, coverage } = {}) {
  if (status !== 'ok') return null;
  const said = [workflows.length && `may affect ${workflows.map((w) => `"${w.heading}" (${w.file})`).join(', ')}`, consumers.length && `may depend on it unseen: ${consumers.join(', ')}`,
    data && data !== 'none' && (data === 'migration' ? 'stored data may need a migration' : 'data written before may be misread'), security && security !== 'none' && `may weaken ${security}`, coverage === 'missing' && 'the chosen tests may not notice a mistake: consider adding one'].filter(Boolean);
  return said.length ? `Model opinion, not proof (${modelId}): ${said.join('; ')}` : null;
}

const VERDICTS = { interface: ' (its interface changed)', implementation: ' (only its implementation changed)' };
function renderStructure({ files, renamed, relocated }) {
  const list = (d) => [...d.added.map((x) => `+${x}`), ...d.removed.map((x) => `-${x}`), ...d.changed.map((x) => `~${x}`)].join(' ');
  const line = (f) => {
    if (!f.parsed) return `not parsed (${f.reason})`;
    const parts = [['symbols', f.symbols], ['dependency edges', f.edges], ['contracts', f.contracts], ['calls and inheritance', f.relations]].filter(([, d]) => list(d)).map(([n, d]) => `${n} ${list(d)}`);
    const used = Object.entries(f.usedBy ?? {}).filter(([, u]) => u.length).map(([n, u]) => `; ${n} is used by ${u.join(', ')}`).join('');
    return `${parts.join('; ') || (f.verdict === 'implementation' ? 'code outside any symbol' : 'no structural difference')}${VERDICTS[f.verdict] ?? ''}${used}`;
  };
  return [...files.map((f) => `  ${f.file}: ${line(f)}`), ...renamed.map((m) => `  renamed: ${m.from} is now ${m.to}`), ...relocated.map((m) => `  moved: ${m.from} is now ${m.to}`)];
}

export function renderPlan(plan, selection = null, { explain = null } = {}) {
  const c = plan.counts;
  const unknownRequired = Object.values(plan.files).filter((v) => v.status === 'required' && v.reasons.some((r) => /^(index-unavailable|environment-changed|shared-input|high-impact|runner-configuration|changed-not-in|non-literal|not-in-index|changed-file-deleted|index-)/.test(r))).length;
  const L = [];
  L.push(`Verification candidate: ${plan.candidate}${plan.head ? ` (HEAD ${plan.head.slice(0, 9)}, ${plan.changed.length} changed file(s) vs ${plan.base})` : ''}`);
  if (plan.semantic?.status === 'applied') L.push(`Model suggestions (${plan.semantic.maturity}): ${plan.semantic.added.length} test(s) added`);
  const opinion = opinionLine(plan.semantic?.impact); if (opinion) L.push(opinion);
  L.push(`Discovered tests: ${plan.universe}`);
  L.push(`Required fresh execution: ${c.required + c.executed}`);
  L.push(`Valid reusable evidence: ${c.cached}`);
  L.push(`Proven unaffected: ${c.unaffected}`);
  L.push('Unknown: 0 (unprovable files are counted as required)');
  if (plan.forcedAll) { L.push(`Mode: conservative - ALL tests required (${unknownRequired}/${plan.universe} unknown-impact)`); for (const r of plan.forcedAll) L.push(`  reason: ${r}`); } else L.push('Mode: targeted by import closure');
  if (selection) {
    L.push(`Gate: ${selection.gateReason}`);
    L.push(selection.gateOpen ? `Skipping ${selection.skipped.length} proven-unaffected test(s)` : `Gate closed: running the full set; would have skipped ${selection.wouldSkip.length} unaffected test(s)`);
    if (selection.gateOpen && selection.skipped.length) L.push('Limit of that proof: installed packages are compared by version only. After a hand edit in node_modules or a virtualenv with no lockfile change, run the full set.');
  }
  if (plan.mandatory?.promoted.length) L.push(`Mandatory by project policy: ${plan.mandatory.promoted.length} test(s) added`);
  for (const g of plan.mandatory?.unmatched ?? []) L.push(`Warning: mandatory pattern "${g}" matches no test`);
  if (plan.ranker.added.length) L.push(`Ranker added ${plan.ranker.added.length} test(s)`);
  if (explain && plan.structure) L.push('', 'Structural changes:', ...renderStructure(plan.structure));
  if (explain && explain !== true) L.push('', explainFile(plan, explain));
  else if (explain === true) { L.push('', 'Per-file reasons (required/cached):'); for (const [f, v] of Object.entries(plan.files)) if (v.status !== 'unaffected') L.push(`  ${v.status} ${f}: ${v.reasons[v.reasons.length - 1]}${v.evidence ? ` [${v.evidence}]` : ''}`); }
  return L.join('\n');
}
