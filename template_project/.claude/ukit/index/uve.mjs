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
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rank } from './uve-rank.mjs';
import { nativeImpact } from './lib/native.mjs';
import { SPAWN_SPECS, isTestPath } from './lib/impact.mjs';

export const UVE_SCHEMA = 1;
export const STATUSES = Object.freeze(['executed', 'cached', 'unaffected', 'required']);
const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.py', '.rs']);
const RESOLVE_EXT = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json'];
// Env NAMES (never values) that may influence a test result; only allow-listed names that are set enter the key.
export const ENV_ALLOWLIST = Object.freeze(['CI', 'NODE_ENV', 'NODE_OPTIONS', 'TZ', 'LANG', 'LC_ALL', 'UKIT_BLOCK_BREAKER']);
export const DEFAULT_EVIDENCE_MAX = 20000;
const SELF = fileURLToPath(import.meta.url);

const toPosix = (p) => String(p).split(path.sep).join('/').replace(/\\/g, '/');
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
export const rulesHash = () => sha256(fs.readFileSync(SELF));

// quotepath=false: otherwise a changed "src/chấm công.js" arrives as an octal-escaped name no index knows, and every test runs.
function git(root, args) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: root, encoding: 'utf8', timeout: 20000, maxBuffer: 64 * 1024 * 1024 });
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
  return { ok: true, base, head, files: [...new Set([...diff, ...untracked].map(toPosix))].sort() };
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
  const generatedAtMs = Date.parse(meta.generatedAt);
  if (!Number.isFinite(generatedAtMs)) return { ok: false, reason: 'index generatedAt unreadable' };
  return { ok: true, meta, generatedAtMs, imports: imports.items, files: files.items, testsMap: testsMap?.items ?? [] };
}

// Modules that let code read project files or run programs without an import edge that says which.
const READS_FILES = new Set(['fs', 'fs/promises', 'child_process', 'worker_threads', 'vm', 'bun', 'fs-extra', 'graceful-fs', 'glob', 'globby', 'fast-glob', 'tinyglobby', 'chokidar', 'execa', 'jiti', 'cosmiconfig', 'eslint', 'typescript', 'vite', 'esbuild', 'rollup', 'webpack', 'sass', 'postcss']);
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
    if (parts.some((x) => x.startsWith('/')) || rel.startsWith('..')) bad = true;
    reads.add(rel);
    return '';
  });
  if (bad || names.some((n) => new RegExp(`(?<![\\w$])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(rest))) return null;
  return [...reads].sort();
}

export function buildGraph(root, index) {
  const known = new Set(index.files.map((f) => f.filePath));
  const isFile = (rel) => known.has(rel) || (() => { try { return fs.statSync(path.join(root, rel)).isFile(); } catch { return false; } })();
  const fwd = new Map();
  const rev = new Map();
  const unresolved = new Map();
  const nodes = new Set();
  const add = (m, k, v) => { let s = m.get(k); if (!s) m.set(k, s = new Set()); s.add(v); };
  const memo = new Map();
  const resolve = (from, spec) => {
    const key = `${path.posix.dirname(from)}\0${spec}`;
    if (memo.has(key)) return memo.get(key);
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    let hit = null;
    if (!base.startsWith('..')) {
      for (const c of [base, ...RESOLVE_EXT.map((e) => base + e), ...RESOLVE_EXT.map((e) => `${base}/index${e}`)]) if (isFile(c)) { hit = c; break; }
    }
    memo.set(key, hit);
    return hit;
  };
  for (const e of index.imports) {
    nodes.add(e.from);
    if (typeof e.to !== 'string' || !e.to.startsWith('.')) continue; // builtins / packages: covered by lockfile + node-version inputs
    const to = resolve(e.from, e.to);
    if (!to) { add(unresolved, e.from, e.to); continue; }
    nodes.add(to);
    add(fwd, e.from, to);
    add(rev, to, e.from);
  }
  for (const f of index.files) if (CODE_EXT.has(path.extname(f.filePath))) nodes.add(f.filePath);
  const loads = new Map();
  for (const e of index.imports) if (typeof e.to === 'string' && READS_FILES.has(e.to.replace(/^node:/, ''))) add(loads, e.from, e.to);
  const readers = new Map();
  // null: reads no file. { reads }: reads exactly these. { opaque }: can read files its text does not name.
  const reader = (f) => {
    if (!loads.has(f)) return null;
    if (readers.has(f)) return readers.get(f);
    const all = [...loads.get(f)].sort();
    let reads = null;
    if (all.every((m) => /^(node:)?fs$/.test(m))) try { reads = literalReads(fs.readFileSync(path.join(root, f), 'utf8'), f); } catch { /* opaque */ }
    if (reads?.some((r) => { try { return !fs.statSync(path.join(root, r)).isFile(); } catch { return false; } })) reads = null; // a directory
    const r = reads ? { reads } : { opaque: all.find((m) => !/^(node:)?fs$/.test(m)) ?? all[0] };
    readers.set(f, r);
    return r;
  };
  const mapped = new Set((index.testsMap ?? []).flatMap((m) => m.tests ?? [])); // tied to their sources by the tests map
  const graph = { fwd, rev, unresolved, nodes, known, reader, mapped };
  let support = null;
  Object.defineProperty(graph, 'support', { enumerable: false, get: () => (support ??= runnerSupport(root, graph, resolve)) });
  return graph;
}

// Files the test runner loads by itself: its configuration, the plugins and setup files that names, and what those import.
// No test imports them, so no edge leads from a test to them, yet every test runs under them.
const RUNNER_CONFIG = /(^|\/)((vitest|vite|jest|playwright|babel|ava)\.(config|workspace|setup)\b[^/]*|\.(mocharc|babelrc|swcrc)[^/]*|conftest\.py)$/;
function runnerSupport(root, graph, resolve) {
  let top = [];
  try { top = fs.readdirSync(root); } catch { /* unreadable root: only the indexed files */ }
  const seen = new Set([...graph.known, ...graph.nodes, ...top].filter((f) => RUNNER_CONFIG.test(f)));
  const named = (from, text) => {
    for (const m of text.matchAll(/(['"`])((?:<rootDir>\/)?[\w@.][\w@./-]*)\1/g)) {
      const spec = m[2].replace('<rootDir>/', '');
      if (!/[./]/.test(spec.replace(/^\.+\//, '/'))) continue; // a plain word is not a path
      const hit = resolve(from, spec) ?? resolve('package.json', spec);
      if (hit && !/\.(test|spec)\./.test(hit) && !/^package\.json$/.test(hit)) seen.add(hit);
    }
  };
  const pkg = readJson(path.join(root, 'package.json'));
  for (const k of ['vitest', 'jest', 'mocha', 'ava', 'babel']) if (pkg?.[k]) named('package.json', JSON.stringify(pkg[k]));
  for (const f of seen) { // grows while it is walked
    for (const n of graph.fwd.get(f) ?? []) seen.add(n);
    if (/\.([cm]?[jt]s|json|ya?ml)$|rc$/.test(f)) named(f, readText(path.join(root, f)) ?? '');
  }
  return seen;
}

export function forwardClosure(graph, start) {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) for (const n of graph.fwd.get(stack.pop()) ?? []) if (!seen.has(n)) { seen.add(n); stack.push(n); }
  return seen;
}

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
export function triggerFor(file) {
  for (const [re, why] of TRIGGERS) if (re.test(file)) return why;
  return null;
}
// UKit-generated outputs that are never test inputs. Explicit list: anything else unknown stays conservative.
// `.ukit/storage/config.json` is deliberately NOT generated: it configures runtime behaviour.
export const GENERATED_PATHS = Object.freeze([/^docs\/memory\/topics\//, /^\.cache\//, /^\.ukit\/storage\/(?!config\.json$)/]);
export const isGeneratedPath = (f) => GENERATED_PATHS.some((re) => re.test(toPosix(f)));
const DYN_RE = /\bimport\s*\(\s*(?!(['"])[^'"`$]*\1\s*\))/;
const REQ_RE = /(?<![.\w$])require\s*\(\s*(?!(['"])[^'"`$]*\1\s*\))/;
const PY_DYN_RE = /\b__import__\s*\(|\bimportlib\.import_module\s*\(/;
export const hasNonLiteralLoad = (text) => DYN_RE.test(text) || REQ_RE.test(text) || PY_DYN_RE.test(text);

export function envFingerprint() {
  return { node: process.version.split('.')[0], modules: process.versions.modules, platform: process.platform, arch: process.arch };
}

// ---------------------------------------------------------------- hashing / evidence keys

export function createHasher(root) {
  const memo = new Map();
  const file = (rel) => {
    if (memo.has(rel)) return memo.get(rel);
    let h = null;
    try { h = sha256(fs.readFileSync(path.join(root, rel))); } catch { /* missing */ }
    memo.set(rel, h);
    return h;
  };
  const dir = (rel) => {
    const key = `dir:${rel}`;
    if (memo.has(key)) return memo.get(key);
    const parts = [];
    const walk = (r) => {
      let ents = [];
      try { ents = fs.readdirSync(path.join(root, r), { withFileTypes: true }); } catch { return; }
      for (const e of ents.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const c = `${r}/${e.name}`;
        if (e.isDirectory()) walk(c); else if (e.isFile()) parts.push(`${c}:${file(c)}`);
      }
    };
    walk(rel);
    const h = sha256(parts.join('\n'));
    memo.set(key, h);
    return h;
  };
  return { file, dir };
}

export function sharedInputs(root, hasher, runner = {}) {
  const cfg = ['vitest.config.js', 'vitest.config.mjs', 'vitest.config.ts', 'jest.config.js'].map((f) => `${f}:${hasher.file(f)}`);
  const lock = ['yarn.lock', 'package-lock.json', 'pnpm-lock.yaml'].map((f) => `${f}:${hasher.file(f)}`);
  const pkg = readJson(path.join(root, 'package.json'));
  return {
    schema: UVE_SCHEMA, runner: `${runner.name ?? 'vitest'}@${runner.version ?? 'unknown'}`,
    config: sha256(cfg.join('|')), lockfile: sha256(lock.join('|')), packageJson: hasher.file('package.json'), packageName: pkg?.name ?? null,
    fixtures: sha256([hasher.dir('tests/fixtures'), hasher.dir('tests/helpers'), hasher.file('tests/helpers.js')].join('|')),
    env: envFingerprint(), envNames: ENV_ALLOWLIST.filter((n) => process.env[n] !== undefined).sort(),
    // Value HASHES (never raw values: NODE_OPTIONS may carry secrets): NODE_ENV test->production must change the key.
    envValues: Object.fromEntries(ENV_ALLOWLIST.filter((n) => process.env[n] !== undefined).sort().map((n) => [n, sha256(String(process.env[n])).slice(0, 16)])),
  };
}

export function projectId(root) {
  let real = root;
  try { real = fs.realpathSync(root); } catch { /* keep */ }
  return sha256(`${toPosix(real)}\0${readJson(path.join(root, 'package.json'))?.name ?? ''}`).slice(0, 24);
}

// Null when the test's closure cannot be hashed completely (unresolved import or unreadable file): never cached.
export function evidenceKey(testFile, graph, hasher, shared) {
  if (!graph.nodes.has(testFile) && !hasher.file(testFile)) return null;
  const closure = forwardClosure(graph, testFile);
  const hashes = [];
  for (const n of closure) {
    if (graph.unresolved.has(n)) return null;
    const h = hasher.file(n);
    if (h == null) return null;
    hashes.push([n === testFile ? '' : n, h]); // with its path: two files that trade their contents are a different input
    for (const f of graph.reader?.(n)?.reads ?? []) hashes.push([`read:${f}`, hasher.file(f) ?? 'absent']);
  }
  if (!closure.has(testFile)) hashes.push(['', hasher.file(testFile) ?? '']);
  const own = hasher.file(testFile);
  if (own == null) return null;
  for (const n of graph.support ?? []) {
    if (graph.unresolved.has(n)) return null;
    hashes.push([`runner:${n}`, hasher.file(n) ?? 'absent']);
    for (const f of graph.reader?.(n)?.reads ?? []) hashes.push([`runner-read:${f}`, hasher.file(f) ?? 'absent']);
  }
  return sha256(canonical({ test: own, closure: hashes.sort((a, b) => (a[0] < b[0] ? -1 : 1)), shared }));
}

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
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    let cur = rootAbs;
    for (const seg of rel.split(path.sep)) { // every existing component must be a real directory, never a link
      cur = path.join(cur, seg);
      let st; try { st = fs.lstatSync(cur); } catch { break; }
      if (st.isSymbolicLink() || !st.isDirectory()) return false;
    }
    return true;
  } catch { return false; }
}

export function writeEvidence(root, rec) {
  const dir = evidenceDir(root);
  if (!KEY_RE.test(String(rec?.key ?? '')) || !stateDirSafe(root, dir)) throw new Error('uve evidence: unsafe key or store location');
  fs.mkdirSync(dir, { recursive: true });
  const full = { ...rec, integrity: integrityOf(rec) };
  const target = path.join(dir, `${rec.key}.json`);
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(full)}\n`);
  fs.renameSync(tmp, target);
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
  try { const now = new Date(); fs.utimesSync(file, now, now); } catch { /* LRU touch is best effort */ }
  return { ok: true, record: rec };
}

export function pruneEvidence(root, max = DEFAULT_EVIDENCE_MAX) {
  const dir = evidenceDir(root);
  if (!stateDirSafe(root, dir)) return 0;
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return 0; }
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
export const ledgerLinked = (root, dir = ledgerDir(root)) => { const rel = path.relative(path.resolve(root), path.resolve(dir)); return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel) && !stateDirSafe(root, dir); };
export const LINKED_LEDGER = 'the calibration directory is a link or not a directory; use a real directory inside the project';
/** Writes next to the target and renames, so a link planted at the target is replaced, never followed. */
export function writeLedgerFile(root, file, rec) {
  if (ledgerLinked(root, path.dirname(file))) throw new Error(`uve ledger: ${LINKED_LEDGER}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, `${JSON.stringify(rec, null, 2)}\n`, { flag: 'wx' }); fs.renameSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
}
export const GATE_CRITERIA = Object.freeze({
  minComparisons: 20,        // shadow comparisons on immutable snapshots (each: selection vs. real failing files)
  minDetected: 5,            // comparisons where a real test failed - otherwise recall is unproven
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
  const kinds = new Set(ok.map((r) => r.category).filter(Boolean));
  const stats = { evidenceFiles: mine.length, comparisons: ok.length, errored: results.length - ok.length, detected, misses, kinds: [...kinds].sort() };
  if (misses > criteria.maxConfirmedMisses) reasons.push(`${misses} confirmed miss(es): a failing test file was outside the selection`);
  if (ok.length < criteria.minComparisons) reasons.push(`only ${ok.length} comparison(s) on immutable snapshots for the current rules (need >= ${criteria.minComparisons})`);
  if (results.length > ok.length) reasons.push(`${results.length - ok.length} comparison(s) errored`);
  if (detected < criteria.minDetected) reasons.push(`only ${detected} comparison(s) where a test failed (need >= ${criteria.minDetected}); recall unproven`);
  for (const k of criteria.requiredKinds) if (!kinds.has(k)) reasons.push(`no comparison of kind ${k}`);
  if (criteria.requireTrustedInventory && (!ok.length || ok.some((r) => !(r.universe > 0) || r.accountingEqual !== true))) reasons.push('inventory not trusted (status accounting differs from the test universe)');
  if (criteria.requireNativeAuthority) {
    // A forced full-suite comparison (forcedAll: config / unindexed change) selects every test and cannot miss one, so its
    // authority label does not matter; every comparison that actually narrowed the selection must be native-impact.
    const forcedFull = (r) => Array.isArray(r.forcedAll) && r.forcedAll.length > 0 && r.selected === r.universe;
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
const nativeEnv = (root) => { const bin = process.env.UKIT_NATIVE_BIN ? null : repoPrebuiltBin(root); return bin ? { ...process.env, UKIT_NATIVE_BIN: bin } : process.env; };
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
  return { open: true, reason: `gate open (${key}): ${rec.seeded} shadow comparisons, 0 confirmed misses`, seeded: rec.seeded };
}

/** Release verification must always run the full suite: the gate is never honoured for purpose 'release'. */
export function gateForPurpose(gate, purpose = 'daily') {
  return purpose === 'release' ? { open: false, reason: 'release verification runs the full suite (gate ignored)' } : gate;
}
export const purposeFromEnv = (env = process.env) => (env.UKIT_RELEASE_VERIFY === '1' || env.UKIT_VERIFY_PROGRESS_FILE ? 'release' : 'daily');

// ---------------------------------------------------------------- per-file results from runner batches

export function fileResultsOf(batchResults) {
  const out = {};
  for (const b of batchResults) {
    for (const f of b.files) {
      const mine = (b.results ?? []).filter((r) => r.file === f);
      out[f] = {
        count: mine.length, passed: mine.filter((r) => r.outcome === 'passed').length,
        failed: mine.filter((r) => r.outcome === 'failed' || r.outcome === 'error').length,
        collectionError: (b.fileErrors ?? []).some((e) => e.file === f), batchComplete: b.complete === true,
        batchExit: b.exitCode ?? null, durationMs: b.fileMs?.[f] ?? null,
      };
    }
  }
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
export function buildPlan({ root, universe, changed, base = 'HEAD', head = null, runner = {}, index = undefined, lastEnv = undefined, evidenceLog = [], impact = null }) {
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
    native: { producerVersion: auth.producerVersion, backend: auth.backend, protocol: auth.protocol, uncertain: auth.uncertain, why: auth.why, reasons: auth.reasons }, semantic: { status: 'skipped', reason: 'not-run' }, order: [] };
  // The native request is kept for the post-run checkpoint commit, but never serialised into plan JSON.
  if (impact?.request) Object.defineProperty(plan, 'impactRequest', { value: impact.request, enumerable: false });
  let planIdx = null; let planGraph = null;
  // Only the native op may prove a test unaffected. The JS closure result is kept as an advisory jsHint.
  const unaffected = (f, why) => (auth.native && !auth.uncertain && auth.proven.has(f)
    ? { status: 'unaffected', reasons: [`native-impact proven unaffected (producer ${auth.producerVersion ?? 'unknown'})`, why], jsHint: 'unaffected' }
    : { status: 'required', reasons: [auth.why === 'native-unavailable' ? 'native-unavailable' : 'uncertain', auth.native && !auth.uncertain ? 'not proven unaffected by native-impact' : (auth.detail ?? 'native impact cannot prove it'), why], jsHint: 'unaffected' });
  const finish = (files, forced = null) => {
    if (planIdx?.ok) {
      // Freeze the planned evidence key of everything that may run: recordEvidence re-hashes at record time and compares.
      const hasher2 = createHasher(root);
      const shared2 = sharedInputs(root, hasher2, runner);
      for (const f of Object.keys(files)) if (files[f].key === undefined) files[f].key = evidenceKey(f, planGraph ?? (planGraph = buildGraph(root, planIdx)), hasher2, shared2);
    }
    plan.keysFrozen = Boolean(planIdx?.ok);
    plan.files = files; plan.forcedAll = forced; plan.counts = assertInvariant(universe, files);
    plan.order = orderRequired(plan, planIdx?.ok ? (planGraph ?? (planGraph = buildGraph(root, planIdx))) : null);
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
  const indexed = new Set(idx.files.map((f) => f.filePath));
  const indexSha = new Map(idx.files.map((f) => [f.filePath, f.sha256]));
  const inReg = (f) => U.has(f);

  // Closed inventory: a test the runner lists but the index never saw can only be required.
  const unindexed = universe.filter((f) => !indexed.has(f));

  if (!changed.length) {
    const files = {};
    for (const f of universe) files[f] = unindexed.includes(f) ? { status: 'required', reasons: ['not-in-index (discovered by runner, unknown to the index)'] } : unaffected(f, 'no changed files');
    return finish(files);
  }

  // Changed-file classification.
  const seedsReal = [];
  const directTests = new Map();
  for (const f of changed) {
    const trig = triggerFor(f);
    if (trig) return all(`shared-input-changed: ${f} (${trig})`);
    if (graph.support.has(f)) return all(`shared-input-changed: ${f} (loaded by the test runner for every test)`);
    const exists = fs.existsSync(path.join(root, f));
    const incoming = graph.rev.get(f)?.size ?? 0;
    // A leaf test (nobody imports it) only affects itself: it needs no index freshness.
    if (inReg(f) && incoming === 0 && exists) { directTests.set(f, 'test file changed'); continue; }
    if (inReg(f) && !exists) continue; // deleted leaf test: nothing left to run
    if (!graph.nodes.has(f) || !CODE_EXT.has(path.extname(f)) && !graph.rev.has(f)) return all(`changed-not-in-import-graph: ${f}`);
    if (!exists) return all(`changed-file-deleted-index-stale: ${f}`);
    const st = fs.statSync(path.join(root, f));
    if (st.mtimeMs > idx.generatedAtMs) return all(`index-older-than-change: ${f} (refresh the index)`);
    const sha = indexSha.get(f);
    if (sha && sha !== hasher.file(f)) return all(`index-content-mismatch: ${f} (refresh the index)`);
    seedsReal.push(f);
  }
  const seeds = new Map(); // seed file -> why
  let bases = new Map();
  for (const f of seedsReal) seeds.set(f, `changed ${f}`);

  // Non-literal dynamic import / require in a changed file: it may load anything.
  const texts = new Map();
  const text = (f) => { if (!texts.has(f)) texts.set(f, readText(path.join(root, f)) ?? ''); return texts.get(f); };
  for (const f of seedsReal) if (hasNonLiteralLoad(text(f))) return all(`non-literal-dynamic-load-in-changed-file: ${f}`);

  if (seeds.size) {
    // Nodes the edge model cannot fully see: they may load a changed file without an edge, so their dependents are not provable.
    const codeNodes = [...graph.nodes].filter((n) => CODE_EXT.has(path.extname(n)));
    bases = new Map(seedsReal.map((f) => [f, path.posix.basename(f)]));
    for (const n of codeNodes) {
      if (seeds.has(n)) continue;
      const t = text(n);
      if (hasNonLiteralLoad(t)) { seeds.set(n, `non-literal dynamic load in ${n}`); continue; }
      if (graph.unresolved.has(n)) { seeds.set(n, `unresolved import in ${n}: ${[...graph.unresolved.get(n)][0]}`); continue; }
      for (const [cf, b] of bases) if (t.includes(b)) { seeds.set(n, `references "${b}" as text (${cf}) in ${n}`); break; }
    }
    // A test file that starts a child process (or worker) can load any changed file through it: no import edge shows it
    // (same rule as the native op's spawn-scoped owners).
    for (const e of idx.imports) if (SPAWN_SPECS.has(e.to) && isTestPath(e.from) && !seeds.has(e.from)) seeds.set(e.from, `starts a child process (${e.to}) in ${e.from}`);
    for (const m of idx.testsMap) if (seedsReal.includes(m.sourceFile)) for (const t of m.tests ?? []) if (inReg(t) && !seeds.has(t)) seeds.set(t, `tests-map lists it for ${m.sourceFile}`);
  }

  // Reverse closure with parent pointers (for --explain).
  const parent = new Map();
  const queue = [];
  for (const s of seeds.keys()) { parent.set(s, null); queue.push(s); }
  for (let i = 0; i < queue.length; i += 1) {
    for (const p of graph.rev.get(queue[i]) ?? []) if (!parent.has(p)) { parent.set(p, queue[i]); queue.push(p); }
  }
  // A runner file that may load the change without naming it puts every test in doubt.
  const viaRunner = [...graph.support].find((f) => parent.has(f));
  if (viaRunner) return all(`shared-input-uncertain: the test runner loads ${viaRunner} for every test, and it may load the change`);
  const runnerReads = [...graph.support].find((f) => graph.reader(f)?.opaque || hasNonLiteralLoad(text(f)));
  const chainOf = (f) => { const c = [f]; let cur = parent.get(f); while (cur != null) { c.push(cur); cur = parent.get(cur); } return c; };

  const shared = sharedInputs(root, hasher, runner);
  const files = {};
  for (const f of universe) {
    if (!indexed.has(f)) { files[f] = { status: 'required', reasons: ['not-in-index (discovered by runner, unknown to the index)'] }; continue; }
    if (directTests.has(f)) { files[f] = { status: 'required', reasons: [directTests.get(f)] }; continue; }
    if (parent.has(f)) {
      const chain = chainOf(f);
      const seed = chain[chain.length - 1];
      const why = chain.length === 1 ? `is itself: ${seeds.get(seed)}` : `imports (transitively) ${seed}: ${chain.join(' -> ')}; ${seeds.get(seed)}`;
      const key = evidenceKey(f, graph, hasher, shared);
      // The evidence key hashes only the import closure: a link through text/dynamic/unresolved/tests-map seeds is invisible to it.
      const stripSpec = (t) => t.replace(/(from\s*|import\s*\(?\s*|require\s*\(\s*)(['"`])[^'"`\n]*\2/g, '');
      const nonClosure = [...forwardClosure(graph, f)].find((n) => seeds.has(n) && !seedsReal.includes(n)
        && !(seeds.get(n).startsWith('references "') && ![...bases.values()].some((b) => stripSpec(text(n)).includes(b)))); // a basename seen only inside import specifiers is a plain closure edge
      if (nonClosure) { files[f] = { status: 'required', reasons: [`${why}; not cacheable: linked via non-import-closure seed (${seeds.get(nonClosure)})`], key }; continue; }
      const opaque = graph.mapped.has(f) ? null : [...forwardClosure(graph, f)].find((n) => graph.reader(n)?.opaque);
      if (opaque) { files[f] = { status: 'required', reasons: [`${why}; not cacheable: ${opaque} uses "${graph.reader(opaque).opaque}" on files its text does not name`], key }; continue; }
      if (runnerReads) { files[f] = { status: 'required', reasons: [`${why}; not cacheable: the test runner loads ${runnerReads}, which can read files its text does not name`], key }; continue; }
      const ev = key ? readEvidence(root, key, { log: evidenceLog }) : { ok: false };
      files[f] = ev.ok ? { status: 'cached', reasons: [`valid evidence ${key.slice(0, 12)} (run ${ev.record.receipt.runId})`, why], key } : { status: 'required', reasons: [why], key };
      continue;
    }
    files[f] = unaffected(f, `no import path to changed file(s) ${seedsReal.join(', ') || '(only leaf tests changed)'}; no text/dynamic/unresolved link`);
  }
  return finish(files);
}

// ---------------------------------------------------------------- selection authority (native impact op)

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

// Reorders only: the required set is never changed by ranking.
function orderRequired(plan, graph) {
  const required = Object.keys(plan.files).filter((f) => plan.files[f].status === 'required').sort();
  const items = [];
  for (const [from, tos] of graph?.fwd ?? []) for (const to of tos) items.push({ from, to });
  try { return rank(required, { changed: plan.changed, imports: { items } }).order; } catch { return required; }
}

/** Ask the native impact op (protocol v2). Never throws; resolves a classifyImpact-compatible object. */
export async function resolveImpact({ root, changed, index, universe = [], nativeImpactImpl = nativeImpact, options = {}, persist = false }) {
  if (!index?.ok) return null;
  if (!stateDirSafe(root, path.join(root, '.ukit', 'storage', 'uve', 'impact'))) return { ok: false, backend: null, reason: 'state-dir-unsafe' };
  try {
    // The native op only judges files it knows as tests. The tests map lists a test under the source it is named after, so
    // every other indexed test the runner discovered is declared here; otherwise it could never be proven unaffected.
    const mapped = new Set(index.testsMap.flatMap((m) => m.tests ?? [])); const indexed = new Set(index.files.map((f) => f.filePath));
    const testsMap = [...index.testsMap, ...universe.map(toPosix).filter((f) => indexed.has(f) && !mapped.has(f)).map((f) => ({ sourceFile: f, tests: [f] }))];
    const request = { root, projectId: projectId(root), stateDir: path.join(root, '.ukit', 'storage', 'uve', 'impact'), changed, edges: index.imports, testsMap, files: index.files.map((f) => f.filePath).filter((f) => !isGeneratedPath(f)), persist, snapshotId: index.meta.generatedAt };
    const r = await nativeImpactImpl(request, { candidateId: 'uve-plan', ...options });
    if (r?.backend === 'native' && r.ok !== false) {
      const { runNativeOp } = await import('./lib/native.mjs');
      const hs = await runNativeOp('handshake', {}, { timeoutMs: 5_000, ...options });
      return { ...r, producerVersion: hs?.value?.version ?? null, protocol: 2, request };
    }
    return { ...r, request };
  } catch (e) { return { ok: false, backend: null, reason: String(e?.message ?? e) }; }
}

/** True when every changed file still hashes to what the plan saw (candidate id is a hash of those). */
export function planStillCurrent(root, plan) {
  const hasher = createHasher(root);
  return sha256(canonical({ head: plan.head, base: plan.base, changed: plan.changed.map((f) => [f, hasher.file(f)]) })).slice(0, 16) === plan.candidate;
}

/** Persist the native checkpoint (the "last verified state") - call only after a fully passing, unmodified run. */
export async function commitImpactCheckpoint(plan, { nativeImpactImpl = nativeImpact, options = {} } = {}) {
  const request = plan?.impactRequest;
  if (!request || plan.native.backend !== 'native') return { committed: false, reason: 'no-native-plan' };
  try { const r = await nativeImpactImpl({ ...request, persist: true }, { candidateId: 'uve-commit', ...options }); return { committed: Boolean(r?.persisted), reason: r?.commit ?? r?.reason ?? null }; } catch (e) { return { committed: false, reason: String(e?.message ?? e) }; }
}

/**
 * The ONE canonical selection entry point: native impact -> buildPlan -> optional semantic add-only lane.
 * Async wrapper around the pure buildPlan; every caller (test-batches, verification-plan, post-edit-verify) uses it.
 */
export async function planWithUve({ root, universe, changed, base, head, runner, index, lastEnv, evidenceLog, impact, nativeImpactImpl, nativeOptions, decide, semanticEnabled, config, semanticChange = {}, now } = {}) {
  const idx = index === undefined ? loadIndex(root) : index;
  const clean = [...new Set((changed ?? []).map(toPosix))].filter((f) => !isGeneratedPath(f));
  const imp = impact !== undefined ? impact : await resolveImpact({ root, changed: clean, index: idx, universe, nativeImpactImpl, options: nativeOptions });
  // Files that moved since the last verified run although git does not list them (committed or reverted without a test run):
  // every rule of the plan has to see them, not only the native closure.
  const c = imp?.backend === 'native' && imp.cold === false ? imp.changes : null; const listed = new Set(clean);
  const unverified = [...new Set([...(c?.modified ?? []), ...(c?.new ?? []), ...(c?.deleted ?? []), ...(c?.renamed ?? []).flatMap((x) => (Array.isArray(x) ? x : [x.from, x.to]))])].filter((f) => typeof f === 'string' && !listed.has(f) && !isGeneratedPath(f)).sort();
  const plan = buildPlan({ root, universe, changed: [...(changed ?? []), ...unverified], base, head, runner, index: idx, lastEnv, evidenceLog, impact: imp });
  plan.unverified = unverified;
  await applySemanticLane(plan, { root, universe, decide, enabled: semanticEnabled, config, change: semanticChange, now });
  return plan;
}

export function semanticEnabledIn(root) {
  const cfg = readJson(path.join(root, '.ukit', 'storage', 'config.json'));
  return cfg?.uve?.semantic?.enabled === true;
}

// Default OFF. Add-only: output goes through applyRanker; unavailable/timeout/error leaves the deterministic plan unchanged.
export async function applySemanticLane(plan, { root, universe, decide, enabled, config, change = {}, now } = {}) {
  const on = enabled === undefined ? semanticEnabledIn(root) : enabled;
  if (!on) { plan.semantic = { status: 'skipped', reason: 'disabled' }; return plan; }
  try {
    const sem = await import('./uve-semantic.mjs');
    const ch = { paths: plan.changed, evidenceComplete: !plan.forcedAll, uncertainEdges: plan.authority !== 'native-impact', ...change };
    const gate = sem.shouldInvokeSemantic(ch);
    if (!gate.invoke) { plan.semantic = { status: 'skipped', reason: 'no-trigger' }; return plan; }
    // Only a test the plan would not run can be added, so only those are shown, each with bounded code evidence.
    const open = Object.keys(plan.files).filter((f) => !['required', 'executed'].includes(plan.files[f].status));
    if (!open.length) { plan.semantic = { status: 'skipped', reason: 'nothing-to-add', reasons: gate.reasons }; return plan; }
    const ev = sem.collectEvidence({ root, changed: plan.changed, base: plan.base, candidates: open });
    const calls = [];
    let dec = decide;
    if (!dec) {
      const { requestBatch } = await import('./unic-decision.mjs');
      const cfg = config ?? readJson(path.join(root, '.ukit', 'storage', 'config.json')) ?? {};
      const stateTokens = Number(cfg?.uve?.semantic?.maxStateTokens) > 0 ? Number(cfg.uve.semantic.maxStateTokens) : sem.SEMANTIC_LIMITS.stateTokens;
      dec = sem.createContractDecide(requestBatch, { projectRoot: root, homeDir: os.homedir(),
        config: { ...cfg, decisionPlane: { ...cfg.decisionPlane, maxStateTokens: { english: stateTokens, multilingual: stateTokens } } } },
      { batches: sem.SEMANTIC_LIMITS.batches, stateTokens, onCall: (c) => calls.push(c) });
    }
    const r = await sem.suggestAdditionalTests({ change: ch, universe, asked: ev.asked, snippets: ev.snippets, testSnippets: ev.testSnippets, maxSnippet: sem.SEMANTIC_LIMITS.changedChars,
      storePath: path.join(root, '.ukit', 'storage', 'uve', 'semantic.json'), decide: dec, root, ...(now ? { now } : {}),
      provenUnaffected: Object.keys(plan.files).filter((f) => plan.files[f].status === 'unaffected'),
      selected: Object.keys(plan.files).filter((f) => plan.files[f].status === 'required') });
    const meta = { modelId: r.modelId ?? null, contextDigest: r.contextDigest ?? null, reasons: gate.reasons, cached: r.cached === true, asked: ev.asked.length, candidates: ev.candidates, calls };
    if (r.status !== 'ok') { plan.semantic = { status: r.status === 'skipped' ? 'skipped' : 'unavailable', ...meta }; return plan; }
    applyRanker(plan, { add: r.added });
    const added = r.added.filter((f) => plan.ranker.added.includes(f));
    // The terms shared with the change let a reader check the suggestion; an addition without any stays added but is marked.
    const links = Object.fromEntries(added.map((f) => [f, ev.links[f] ?? []]));
    plan.semantic = { status: 'applied', added, links, unexplained: added.filter((f) => !links[f].length), ...meta };
  } catch (e) { plan.semantic = { status: 'unavailable', error: String(e?.message ?? e).slice(0, 200) }; }
  return plan;
}

// A ranker/LLM may only ADD tests to `required`. Removals and unknown files are ignored and recorded.
export function applyRanker(plan, { add = [], remove = [] } = {}) {
  for (const f of add) {
    const e = plan.files[f];
    if (!e || e.status === 'required' || e.status === 'executed') continue;
    plan.files[f] = { ...e, status: 'required', reasons: [`ranker added (was ${e.status})`, ...e.reasons] };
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
  return { execute, wouldSkip: unaffected, cached, gateOpen: gate.open, gateReason: gate.reason, skipped: gate.open ? unaffected : [] };
}

// Closed receipt: every file we planned to run must come back with a passing result, no failure and a complete batch with exit 0.
// Collection failure / crashed batch / too few results => never PASS.
export function reconcileReceipt(expected, summary) {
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
  return { verdict, problems, passed, exitCode: verdict === 'PASS' ? 0 : verdict === 'FAIL' ? 1 : verdict === 'UNSAFE' ? 3 : 2 };
}

export function recordEvidence(root, plan, summary, passedFiles, { runner = {}, max = DEFAULT_EVIDENCE_MAX, index = undefined } = {}) {
  const idx = index === undefined ? loadIndex(root) : index;
  if (!idx.ok) return { written: 0, skipped: passedFiles.length, reason: idx.reason };
  const graph = buildGraph(root, idx);
  const hasher = createHasher(root);
  const shared = sharedInputs(root, hasher, runner);
  const pid = projectId(root);
  let written = 0;
  const invalidated = [];
  for (const f of passedFiles) {
    const fr = summary.fileResults?.[f];
    if (!fileOk(fr)) continue; // only a complete, passing, non-empty result is ever evidence
    const key = evidenceKey(f, graph, hasher, shared);
    if (!key) continue;
    // Mid-run invalidation: inputs re-hashed now must equal the plan-time key, else the tree moved under the run.
    const planned = plan?.files?.[f]?.key;
    if (planned !== undefined && planned !== key) { invalidated.push(f); continue; }
    if (plan?.keysFrozen && planned === undefined && plan.files?.[f]) { invalidated.push(f); continue; }
    try {
      writeEvidence(root, { schema: UVE_SCHEMA, key, testFile: f, result: 'pass', durationMs: fr.durationMs ?? null, candidate: plan?.candidate ?? null, createdAt: new Date().toISOString(),
      receipt: { runId: summary.runId, exitCode: fr.batchExit, resultCount: fr.count, projectId: pid, partial: false } });
    } catch { continue; } // unsafe store: record nothing, the file simply stays un-cached
    written += 1;
  }
  pruneEvidence(root, max);
  try {
    const dir = path.join(root, '.ukit', 'storage', 'uve');
    if (!stateDirSafe(root, dir)) throw new Error('unsafe');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'env.json'), `${JSON.stringify({ schema: UVE_STATE_SCHEMA, env: envFingerprint() })}\n`);
  } catch { /* best effort */ }
  return { written, skipped: passedFiles.length - written, invalidated };
}

// ---------------------------------------------------------------- explain / render

export function explainFile(plan, file) {
  const e = plan.files[file];
  if (!e) return `${file}: NOT in the discovered universe (${plan.universe} test files)`;
  return [`${file}: ${e.status}`, ...e.reasons.map((r) => `  - ${r}`)].join('\n');
}

export function renderPlan(plan, selection = null, { explain = null } = {}) {
  const c = plan.counts;
  const unknownRequired = Object.values(plan.files).filter((v) => v.status === 'required' && v.reasons.some((r) => /^(index-unavailable|environment-changed|shared-input|changed-not-in|non-literal|not-in-index|changed-file-deleted|index-)/.test(r))).length;
  const L = [];
  L.push(`Verification candidate: ${plan.candidate}${plan.head ? ` (HEAD ${plan.head.slice(0, 9)}, ${plan.changed.length} changed file(s) vs ${plan.base})` : ''}`);
  L.push(`Discovered tests: ${plan.universe}`);
  L.push(`Required fresh execution: ${c.required + c.executed}`);
  L.push(`Valid reusable evidence: ${c.cached}`);
  L.push(`Proven unaffected: ${c.unaffected}`);
  L.push('Unknown: 0 (unprovable files are counted as required)');
  if (plan.forcedAll) { L.push(`Mode: conservative - ALL tests required (${unknownRequired}/${plan.universe} unknown-impact)`); for (const r of plan.forcedAll) L.push(`  reason: ${r}`); } else L.push('Mode: targeted by import closure');
  if (selection) {
    L.push(`Gate: ${selection.gateReason}`);
    L.push(selection.gateOpen ? `Skipping ${selection.skipped.length} proven-unaffected test(s)` : `Gate closed: running the full set; would have skipped ${selection.wouldSkip.length} unaffected test(s)`);
  }
  if (plan.mandatory?.promoted.length) L.push(`Mandatory by project policy: ${plan.mandatory.promoted.length} test(s) added`);
  for (const g of plan.mandatory?.unmatched ?? []) L.push(`Warning: mandatory pattern "${g}" matches no test`);
  if (plan.ranker.added.length) L.push(`Ranker added ${plan.ranker.added.length} test(s)`);
  if (explain && plan.structure) L.push('', 'Structural changes:', ...plan.structure.files.map((f) => `  ${f.file}: ${f.parsed ? [['symbols', f.symbols], ['dependency edges', f.edges], ['contracts', f.contracts]].filter(([, d]) => d.added.length + d.removed.length + d.changed.length).map(([n, d]) => `${n} ${[...d.added.map((x) => `+${x}`), ...d.removed.map((x) => `-${x}`), ...d.changed.map((x) => `~${x}`)].join(' ')}`).join('; ') || 'no structural difference' : `not parsed (${f.reason})`}`));
  if (explain && explain !== true) L.push('', explainFile(plan, explain));
  else if (explain === true) { L.push('', 'Per-file reasons (required/cached):'); for (const [f, v] of Object.entries(plan.files)) if (v.status !== 'unaffected') L.push(`  ${v.status} ${f}: ${v.reasons[v.reasons.length - 1]}`); }
  return L.join('\n');
}
