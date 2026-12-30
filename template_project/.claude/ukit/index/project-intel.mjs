#!/usr/bin/env node
// project-intel.mjs — deterministic half of the project-intelligence skill.
// The model writes the prose; this helper produces every fact that can be extracted
// without inference, and enforces snapshot identity, immutability, drift and
// confidentiality rules. It never executes repository content (repo text is data).
//
//   collect     [--root R] [--scope P]... [--out-dir D]          → facts JSON (stdout)
//   snapshot    <draft.md> [--root R] [--out-dir D] [--previous F] [--mode M] [--name N] [--redact]
//   validate    <doc.md> [--root R]                                → findings JSON; exit 1 on errors
//   refresh     <prev-facts.json> [--root R]                       → incremental collect (unchanged components reused)
//   compare     <a.md> <b.md> [more.md...]                         → evolution JSON (docs only)
//   plan-update <doc.md> [--root R]                                → affected sections/components
//
// Exit codes: 0 ok · 1 validation errors · 2 usage/read error · 3 target exists · 4 secret found.
// Writes happen only in `snapshot`, only into the output dir, only with exclusive create.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanText } from '../runtime/sensitive-value-scanner.mjs';
import { redactText } from '../runtime/mission/redact.mjs';
import { STATUS_MODEL_VERSION, normalizeStatus, applyStaleness, statusTransition } from './pi-status-model.mjs';
import { isDirectRun, readJson, readText } from './lib/kit.mjs';

export { STATUS_MODEL_VERSION, normalizeStatus };

export const SCHEMA_VERSION = '1.0';
export const METHODOLOGY_VERSION = 'pi-method-1';
export const DEFAULT_OUT_DIR = path.join('docs', 'project-intelligence');
export const SECTION_IDS = ['PI-01', 'PI-02', 'PI-03', 'PI-04', 'PI-05', 'PI-06', 'PI-07', 'PI-08', 'PI-09', 'PI-10', 'PI-11', 'PI-12', 'PI-A1', 'PI-A2', 'PI-A3'];
export const EVIDENCE_STATUSES = ['observed-runtime', 'test-verified', 'source-confirmed', 'partial-verification', 'partial', 'configured-not-connected', 'documented-only', 'legacy', 'suspected-dead', 'unknown', 'inference', 'hypothesis'];
const COMPAT_SCHEMAS = new Set(['1.0']);
const MAX_HASH_BYTES = 4 * 1024 * 1024;
const IGNORE_DIRS = new Set(['.git', 'node_modules', '.cache', 'dist', 'build', 'target', 'coverage', '.venv', 'venv', '__pycache__', '.next', '.nuxt', 'vendor', '.ukit', '.idea', '.vscode']);
// Never read (not even hashed): credentials and private material. Names are counted only.
const SENSITIVE_RE = /(^|\/)(\.env(\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|credentials(\.[a-z]+)?|secrets?(\.[a-z]+)?|.*\.(pem|key|p12|pfx|keystore|jks|kdbx|tfstate))$/i;
const LANG_BY_EXT = { '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript', '.ts': 'TypeScript', '.tsx': 'TypeScript', '.vue': 'Vue', '.py': 'Python', '.rs': 'Rust', '.go': 'Go', '.java': 'Java', '.kt': 'Kotlin', '.cs': 'C#', '.c': 'C', '.h': 'C', '.cc': 'C++', '.cpp': 'C++', '.hpp': 'C++', '.rb': 'Ruby', '.php': 'PHP', '.swift': 'Swift', '.sh': 'Shell', '.sql': 'SQL', '.dart': 'Dart', '.scala': 'Scala', '.ex': 'Elixir', '.lua': 'Lua' };
const MANIFESTS = ['package.json', 'Cargo.toml', 'pyproject.toml', 'requirements.txt', 'setup.py', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Gemfile', 'composer.json', 'pubspec.yaml', 'CMakeLists.txt', 'Makefile', '*.csproj'];
const TEST_RE = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;
const CI_RE = /^(\.github\/workflows\/|\.gitlab-ci\.yml$|\.circleci\/|azure-pipelines\.yml$|Jenkinsfile$|\.buildkite\/)/;
const DEPLOY_RE = /(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|compose\.ya?ml|k8s\/|helm\/|charts\/|terraform\/|.*\.tf|Procfile|fly\.toml|vercel\.json|netlify\.toml|serverless\.ya?ml)$/i;
const ADR_RE = /(^|\/)(adr|adrs|decisions)\/[^/]+\.md$/i;
const SCHEMA_RE = /(^|\/)(migrations?\/|schema\.(prisma|sql|graphql)|.*\.(sql|graphql|proto|avsc)$|openapi\.(ya?ml|json)$|swagger\.(ya?ml|json)$)/i;
const CONFIG_RE = /(^|\/)([^/]*config[^/]*\.(js|mjs|cjs|ts|json|ya?ml|toml)|tsconfig[^/]*\.json|\.[a-z]+rc(\.json)?|settings\.(json|ya?ml|py))$/i;
const COMPONENT_PARENTS = ['src', 'lib', 'packages', 'apps', 'services', 'crates', 'modules', 'cmd', 'internal', 'pkg', 'app'];

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const toPosix = (p) => p.split(path.sep).join('/');

function git(root, args) {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 }); } catch { return null; }
}

function insideRoot(root, rel) {
  const abs = path.resolve(root, rel);
  const r = path.relative(root, abs);
  return r && !/^\.\.(?=$|[\\/])/.test(r) && !path.isAbsolute(r);
}

// A baseline commit comes from a document that may have been authored elsewhere:
// accept only a hex object id so git can never parse it as an option (e.g. --output=).
export function safeCommit(c) {
  const v = String(c ?? '').trim();
  return /^[0-9a-f]{7,40}$/i.test(v) ? v : null;
}

function realInside(realRoot, abs) {
  let real;
  try { real = fs.realpathSync(abs); } catch { return false; }
  const r = path.relative(realRoot, real);
  return Boolean(r) && !/^\.\.(?=$|[\\/])/.test(r) && !path.isAbsolute(r);
}

// Dependency specs can carry internal URLs, git remotes, local paths or credentials.
// Only plain registry version ranges reach the facts (and thus model context).
const SAFE_SPEC_RE = /^[0-9A-Za-z.\-+^~<>=*|!,\s]{0,64}$/;
export function sanitizeSpec(v) {
  const s = String(v ?? '').trim();
  if (SAFE_SPEC_RE.test(s) || /^workspace:[\^~*]?[0-9A-Za-z.\-+*]*$/.test(s)) return s;
  if (/:\/\/|^git|github:|gitlab:|bitbucket:|@[^@\s]*:/.test(s)) return '[REDACTED:url-spec]';
  return '[REDACTED:non-registry-spec]';
}

// What UKit's install writes at the root and lists in the .gitignore it creates (`/.claude/`, `/AGENTS.md`, ...): a git
// project never lists them, so a project without git must not count UKit's ~500 helper files as its own code either.
// Only what current UKit writes: a leftover opencode.json is a user file (opencode steer spec) and stays counted.
const UKIT_ROOT_ENTRIES = new Set(['.claude', '.codex', '.omp', 'AGENTS.md', 'CLAUDE.md']);
function walk(root) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const dir = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isSymbolicLink()) continue; // never follow links out of the workspace
      if (!dir && UKIT_ROOT_ENTRIES.has(e.name)) continue;
      if (e.isDirectory()) { if (!IGNORE_DIRS.has(e.name)) stack.push(rel); } else if (e.isFile()) out.push(rel);
    }
  }
  return out.sort();
}

// File list: git (tracked + untracked, honoring .gitignore) when available, else a no-symlink walk.
export function listFiles(root, { outDir = DEFAULT_OUT_DIR, scopes = [] } = {}) {
  const raw = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  const isGit = raw !== null;
  let files = isGit ? [...new Set(raw.split('\0').filter(Boolean))].sort() : walk(root);
  const outPrefix = `${toPosix(path.normalize(outDir)).replace(/\/$/, '')}/`;
  const excluded = { sensitive: 0, outputDir: 0, symlink: 0, outsideScope: 0, missing: 0 };
  const kept = [];
  let realRoot;
  try { realRoot = fs.realpathSync(root); } catch { realRoot = path.resolve(root); }
  for (const f of files) {
    if (f.startsWith(outPrefix) || f.startsWith(`${toPosix(DEFAULT_OUT_DIR)}/`)) { excluded.outputDir++; continue; }
    if (scopes.length && !scopes.some((s) => f === s || f.startsWith(`${s.replace(/\/$/, '')}/`))) { excluded.outsideScope++; continue; }
    if (SENSITIVE_RE.test(f)) { excluded.sensitive++; continue; }
    if (!insideRoot(root, f)) { excluded.symlink++; continue; }
    let st;
    try { st = fs.lstatSync(path.join(root, f)); } catch { excluded.missing++; continue; }
    // git lists a submodule or a nested repository as one directory entry; it is not a link.
    if (st.isDirectory()) { excluded.nestedRepo = (excluded.nestedRepo || 0) + 1; continue; }
    if (st.isSymbolicLink() || !st.isFile()) { excluded.symlink++; continue; }
    // A symlinked/junction parent directory can still point outside: compare real paths.
    if (!realInside(realRoot, path.join(root, f))) { excluded.symlink++; continue; }
    kept.push(f);
  }
  return { isGit, files: kept, excluded };
}

export function fingerprintFiles(root, files) {
  const h = createHash('sha256');
  const perFile = {};
  for (const f of files) {
    let digest;
    try {
      const st = fs.statSync(path.join(root, f));
      digest = st.size > MAX_HASH_BYTES ? `size:${st.size}` : sha256(fs.readFileSync(path.join(root, f)));
    } catch { digest = 'unreadable'; }
    perFile[f] = digest;
    h.update(`${f}\0${digest}\n`);
  }
  return { digest: h.digest('hex'), perFile };
}

function gitMeta(root, isGit) {
  if (!isGit) return { commit: null, branch: null, dirty: null };
  const commit = (git(root, ['rev-parse', 'HEAD']) || '').trim() || null;
  const branch = (git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) || '').trim() || null;
  // Porcelain paths start at the work tree top: keep only this folder's and name them like ls-files does.
  const prefix = (git(root, ['rev-parse', '--show-prefix']) || '').replace(/\r?\n$/, '');
  const status = git(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--', '.']) || '';
  const modified = [];
  const untracked = [];
  const parts = status.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2);
    const file = parts[i].slice(3 + prefix.length);
    if (code === '??') untracked.push(file); else modified.push(file);
    if (code[0] === 'R' || code[0] === 'C') i++; // rename source path follows
  }
  const filterOut = (list) => list.filter((f) => !SENSITIVE_RE.test(f) && !f.startsWith(`${toPosix(DEFAULT_OUT_DIR)}/`));
  return { commit, branch, dirty: { modified: filterOut(modified).length, untracked: filterOut(untracked).length, modifiedFiles: filterOut(modified).slice(0, 200), untrackedFiles: filterOut(untracked).slice(0, 200) } };
}

// One TOML value: a basic/literal string ("x" or 'x') up to its closing quote, else the bare value without a
// trailing `# comment`; an inline table keeps only its version.
function tomlValue(raw) {
  const q = /^(["'])(.*?)\1/.exec(raw);
  if (q) return q[2];
  return raw.replace(/\s+#.*$/, '').replace(/^\{.*version\s*=\s*["']([^"']+)["'].*\}$/, '$1');
}

function tomlSection(text, name) {
  const m = new RegExp(`^\\[${name.replace(/[.[\]]/g, '\\$&')}\\]\\s*(?:#.*)?$([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm').exec(text || '');
  if (!m) return {};
  const out = {};
  for (const line of m[1].split('\n')) {
    const kv = /^\s*([A-Za-z0-9_.-]+)\s*=\s*(.+?)\s*$/.exec(line);
    if (kv) out[kv[1]] = tomlValue(kv[2]);
  }
  return out;
}

// Rust crate targets per Cargo's own rules, at any depth (workspace members live in crates/<name>/): explicit
// [lib] path and [[bin]] path entries, else the default src/lib.rs, src/main.rs and src/bin/*.rs that exist.
function cargoTargets(root, files, manifestFiles) {
  const have = new Set(files);
  const out = [];
  for (const m of manifestFiles) {
    if (path.posix.basename(m) !== 'Cargo.toml' || /(^|\/)target\//.test(m)) continue;
    const text = readText(path.join(root, m));
    if (!text || !/^\[package\]\s*(?:#.*)?$/m.test(text)) continue; // a virtual workspace manifest has no targets of its own
    const dir = path.posix.dirname(m) === '.' ? '' : `${path.posix.dirname(m)}/`;
    const add = (kind, rel) => { const p = path.posix.normalize(`${dir}${rel}`); if (have.has(p) && !out.some((e) => e.path === p)) out.push({ kind, path: p }); };
    const pkg = tomlSection(text, 'package');
    const lib = tomlSection(text, 'lib').path;
    if (lib) add('cargo-lib', lib);
    else if (pkg.autolib !== 'false') add('cargo-lib', 'src/lib.rs');
    for (const block of text.split(/^\[\[bin\]\]\s*(?:#.*)?$/m).slice(1)) {
      const p = /^\s*path\s*=\s*(["'])([^"']+)\1/m.exec(block.split(/^\[/m)[0]);
      if (p) add('cargo-bin', p[2]);
    }
    if (pkg.autobins === 'false') continue; // only the explicit [[bin]] targets exist
    add('cargo-bin', 'src/main.rs');
    for (const f of files) if (f.startsWith(`${dir}src/bin/`) && /^[^/]+\.rs$|^[^/]+\/main\.rs$/.test(f.slice(`${dir}src/bin/`.length))) add('cargo-bin', f.slice(dir.length));
  }
  return out;
}

// Strings of `dependencies = [ ... ]`, read in one pass: a regex over comments and quotes backtracks without bound.
// Inline tables and nested arrays are skipped; what was read before a malformed part is kept.
function tomlDependencyStrings(text) {
  const open = /^dependencies\s*=\s*\[/m.exec(text);
  const found = [];
  let depth = open ? 1 : 0;
  for (let i = open ? open.index + open[0].length : 0; depth > 0 && i < text.length; i++) {
    const ch = text[i];
    if (ch === '#') {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch && text[j] !== '\n') j += ch === '"' && text[j] === '\\' ? 2 : 1;
      if (text[j] !== ch) break;
      if (depth === 1) found.push(text.slice(i + 1, j));
      i = j;
    } else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth--;
    else if (ch === '=' && depth === 1) break; // never closed: this is a later key
  }
  return found;
}

export function extractDependencies(root, files) {
  const deps = [];
  const add = (ecosystem, manifest, scope, name, version) => deps.push({ ecosystem, manifest, scope, name, version: sanitizeSpec(version) });
  for (const f of files) {
    const base = path.posix.basename(f);
    if (base === 'package.json' && !f.includes('node_modules/')) {
      const pkg = readJson(path.join(root, f));
      if (!pkg) continue;
      for (const scope of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const [n, v] of Object.entries(pkg[scope] || {})) add('npm', f, scope, n, v);
      }
    } else if (base === 'Cargo.toml') {
      const t = readText(path.join(root, f));
      for (const scope of ['dependencies', 'dev-dependencies', 'build-dependencies']) for (const [n, v] of Object.entries(tomlSection(t, scope))) add('cargo', f, scope, n, v);
    } else if (base === 'requirements.txt') {
      for (const line of (readText(path.join(root, f)) || '').split(/\r?\n/)) {
        const m = /^\s*([A-Za-z0-9_.-]+)\s*(?:\[[^\]]*\])?\s*([<>=!~].*)?$/.exec(line.replace(/#.*/, ''));
        if (m && m[1]) add('pypi', f, 'dependencies', m[1], (m[2] || '').trim());
      }
    } else if (base === 'pyproject.toml') {
      const t = readText(path.join(root, f)) || '';
      for (const entry of tomlDependencyStrings(t)) {
        const m = /^([A-Za-z0-9_.-]+)\s*(?:\[[^\]]*\])?\s*(.*)$/.exec(entry);
        if (m) add('pypi', f, 'dependencies', m[1], m[2]);
      }
      for (const [n, v] of Object.entries(tomlSection(t, 'tool.poetry.dependencies'))) add('pypi', f, 'dependencies', n, v);
    } else if (base === 'go.mod') {
      const t = readText(path.join(root, f)) || '';
      let block = null; // exclude/replace/retract list module paths too, but require nothing
      for (const line of t.split(/\r?\n/)) {
        const open = /^\s*(require|exclude|replace|retract)\s*\(/.exec(line);
        if (open) { block = open[1]; continue; }
        if (block && /^\s*\)/.test(line)) { block = null; continue; }
        const m = /^\s*(require\s+)?([a-z0-9.-]+\.[a-z]+\/[^\s]+)\s+(v[^\s]+)/.exec(line);
        if (m && (block === 'require' || (!block && m[1]))) add('go', f, 'require', m[2], m[3]);
      }
    }
  }
  return deps;
}

function projectIdentity(root, files) {
  const pkg = files.includes('package.json') ? readJson(path.join(root, 'package.json')) : null;
  if (pkg?.name) return { name: pkg.name, version: pkg.version || null, source: 'package.json', workspaces: Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces?.packages || [] };
  const cargo = files.includes('Cargo.toml') ? readText(path.join(root, 'Cargo.toml')) : null;
  const cp = cargo ? tomlSection(cargo, 'package') : {};
  if (cp.name) return { name: cp.name, version: cp.version || null, source: 'Cargo.toml', workspaces: [] };
  const py = files.includes('pyproject.toml') ? readText(path.join(root, 'pyproject.toml')) : null;
  const pp = py ? { ...tomlSection(py, 'tool.poetry'), ...tomlSection(py, 'project') } : {};
  if (pp.name) return { name: pp.name, version: pp.version || null, source: 'pyproject.toml', workspaces: [] };
  const mod = files.includes('go.mod') ? /^module\s+(\S+)/m.exec(readText(path.join(root, 'go.mod')) || '') : null;
  if (mod) return { name: mod[1], version: null, source: 'go.mod', workspaces: [] };
  return { name: path.basename(path.resolve(root)), version: null, source: 'directory', workspaces: [] };
}

// Letters of every script count; NFC so a name read back from macOS (NFD) gives the same id.
export function slugId(rel) { return rel.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'root'; }

// Candidate components: workspace packages, else first-level dirs under conventional parents,
// else top-level source dirs. The ids are proposals; the document's ids are authoritative.
export function deriveComponents(files, identity) {
  const groups = new Map();
  const wsPrefixes = (identity.workspaces || []).map((w) => w.replace(/\/?\*.*$/, '')).filter(Boolean);
  for (const f of files) {
    const parts = f.split('/');
    if (parts.length < 2) continue;
    let key = null;
    const ws = wsPrefixes.find((p) => f.startsWith(`${p}/`));
    if (ws && parts.length > ws.split('/').length + 1) key = parts.slice(0, ws.split('/').length + 1).join('/');
    else if (COMPONENT_PARENTS.includes(parts[0]) && parts.length > 2) key = parts.slice(0, 2).join('/');
    else if (!parts[0].startsWith('.') && LANG_BY_EXT[path.posix.extname(f)]) key = parts[0];
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const found = [...groups.entries()]
    .filter(([, list]) => list.some((f) => LANG_BY_EXT[path.posix.extname(f)] && !TEST_RE.test(f)))
    .map(([p, list]) => ({ id: slugId(p), path: p, files: list.length, sourceFiles: list.filter((f) => LANG_BY_EXT[path.posix.extname(f)] && !TEST_RE.test(f)).length, tests: list.filter((f) => TEST_RE.test(f)).length }))
    .sort((a, b) => a.path.localeCompare(b.path));
  // Ids key the snapshot comparisons, so two directories never share one.
  const uses = new Map();
  for (const c of found) uses.set(c.id, (uses.get(c.id) || 0) + 1);
  return found.map((c) => (uses.get(c.id) > 1 ? { ...c, id: `${c.id}-${createHash('sha256').update(c.path.normalize('NFC')).digest('hex').slice(0, 6)}` } : c));
}

// Components derived from the file inventory carry source evidence: VERIFIED + hash of member file digests.
// Identity helpers (path-independent, so a rename/move is recognizable): contentFingerprint hashes member
// digests keyed by path relative to the component; structureFingerprint hashes only the relative names.
// `prevByPath` (incremental refresh): a component whose evidenceHash is unchanged is reused as-is.
function withEvidence(components, files, perFile, prevByPath = null) {
  const kept = new Set(components.map((c) => prevByPath?.get(c.path)?.id).filter(Boolean));
  return components.map((c) => {
    const members = files.filter((f) => f === c.path || f.startsWith(`${c.path}/`));
    const h = createHash('sha256');
    for (const f of members) h.update(`${f}\0${perFile[f]}\n`);
    const evidenceHash = h.digest('hex');
    const prev = prevByPath?.get(c.path);
    // The document's id stands; a derived one steps aside when another component already holds it.
    const id = prev?.id || (kept.has(c.id) ? `${c.id}-${sha256(c.path.normalize('NFC')).slice(0, 6)}` : c.id);
    if (prev && prev.evidenceHash === evidenceHash) return { ...prev, id };
    const rel = (f) => f.slice(c.path.length + 1);
    const ch = createHash('sha256'); const sh = createHash('sha256');
    for (const f of members) { ch.update(`${rel(f)}\0${perFile[f]}\n`); sh.update(`${rel(f)}\n`); }
    return { ...c, id, status: 'VERIFIED', evidenceHash, contentFingerprint: ch.digest('hex'), structureFingerprint: sh.digest('hex') };
  });
}

export function collect(root, opts = {}) {
  root = path.resolve(root);
  const outDir = opts.outDir || DEFAULT_OUT_DIR;
  const scopes = (opts.scopes || []).map((s) => toPosix(s).replace(/^\.\//, ''));
  const { isGit, files, excluded } = listFiles(root, { outDir, scopes });
  const identity = projectIdentity(root, files);
  const byExt = {};
  const languages = {};
  const topDirs = {};
  for (const f of files) {
    const ext = path.posix.extname(f) || '(none)';
    byExt[ext] = (byExt[ext] || 0) + 1;
    const lang = LANG_BY_EXT[path.posix.extname(f)];
    if (lang) languages[lang] = (languages[lang] || 0) + 1;
    const top = f.includes('/') ? f.split('/')[0] : '(root)';
    topDirs[top] = (topDirs[top] || 0) + 1;
  }
  const manifestFiles = files.filter((f) => MANIFESTS.some((m) => (m.startsWith('*') ? f.endsWith(m.slice(1)) : path.posix.basename(f) === m)) && !f.includes('node_modules/'));
  const pkg = files.includes('package.json') ? readJson(path.join(root, 'package.json')) : null;
  const entryPoints = [];
  if (pkg) {
    if (typeof pkg.bin === 'string') entryPoints.push({ kind: 'bin', name: pkg.name, path: pkg.bin });
    else for (const [n, p] of Object.entries(pkg.bin || {})) entryPoints.push({ kind: 'bin', name: n, path: p });
    if (pkg.main) entryPoints.push({ kind: 'main', path: pkg.main });
    if (pkg.exports && typeof pkg.exports === 'object') entryPoints.push({ kind: 'exports', keys: Object.keys(pkg.exports).slice(0, 50) });
  }
  for (const f of files) if (/(^|\/)(main\.(rs|go|py)|__main__\.py|lib\.rs|Program\.cs|index\.(js|ts)|app\.(js|ts|py)|server\.(js|ts))$/.test(f) && f.split('/').length <= 3) entryPoints.push({ kind: 'conventional', path: f });
  for (const ep of cargoTargets(root, files, manifestFiles)) if (!entryPoints.some((e) => e.path === ep.path)) entryPoints.push(ep);
  const fp = fingerprintFiles(root, files);
  const previous = Array.isArray(opts.previous?.components) ? opts.previous.components : null;
  const idUses = new Map();
  for (const c of previous || []) idUses.set(c.id, (idUses.get(c.id) || 0) + 1);
  // an id the previous document gave to two components identifies neither
  const prevByPath = previous && new Map(previous.filter((c) => c.path && c.evidenceHash).map((c) => [c.path, idUses.get(c.id) > 1 ? { ...c, id: null } : c]));
  const git = gitMeta(root, isGit);
  const indexMeta = readJson(path.join(root, '.cache', 'index', 'meta.json'));
  return {
    schemaVersion: SCHEMA_VERSION,
    statusModelVersion: STATUS_MODEL_VERSION,
    collectedAt: new Date().toISOString(),
    root: { name: path.basename(root), scope: scopes.length ? scopes : ['.'] },
    project: identity,
    vcs: { type: isGit ? 'git' : 'none', ...git },
    sourceFingerprint: fp.digest,
    inventory: { files: files.length, byExt, languages, topDirs, excluded },
    manifests: manifestFiles,
    dependencies: extractDependencies(root, manifestFiles),
    scripts: pkg?.scripts ? Object.keys(pkg.scripts) : [],
    engines: pkg?.engines || null,
    entryPoints,
    components: withEvidence(deriveComponents(files, identity), files, fp.perFile, prevByPath),
    tests: { files: files.filter((f) => TEST_RE.test(f)).length, sample: files.filter((f) => TEST_RE.test(f)).slice(0, 30) },
    ci: files.filter((f) => CI_RE.test(f)),
    deployment: files.filter((f) => DEPLOY_RE.test(f)).slice(0, 100),
    schemas: files.filter((f) => SCHEMA_RE.test(f)).slice(0, 200),
    config: files.filter((f) => CONFIG_RE.test(f) && f.split('/').length <= 3).slice(0, 100),
    docs: { adrs: files.filter((f) => ADR_RE.test(f)), architecture: files.filter((f) => /(^|\/)(ARCHITECTURE|DESIGN|CODE_MAP|PROJECT)\.md$/i.test(f)), readme: files.filter((f) => /(^|\/)README\.md$/i.test(f) && f.split('/').length <= 2) },
    index: indexMeta ? { available: true, generatedAt: indexMeta.generatedAt || null } : { available: false },
    _perFile: opts.includePerFile ? fp.perFile : undefined,
  };
}

// ---------- document parsing ----------
export function parseDoc(raw) {
  // A Windows editor or a core.autocrlf checkout adds CRLF or a BOM; neither is part of the document.
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  const meta = {};
  let body = text;
  if (m) {
    body = text.slice(m[0].length);
    for (const line of m[1].split('\n')) {
      const kv = /^([a-z][a-z0-9_]*):\s*(.*)$/.exec(line);
      if (!kv) continue;
      let v = kv[2].trim();
      if (/^[[{"]/.test(v)) { try { v = JSON.parse(v); } catch { /* keep string */ } }
      else if (v === 'null' || v === '') v = null;
      meta[kv[1]] = v;
    }
  }
  const sections = {};
  const re = /^##\s+(PI-[A-Z0-9]+)\b[^\n]*$/gm;
  const heads = [...body.matchAll(re)];
  heads.forEach((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].index : body.length;
    sections[h[1]] = body.slice(h.index, end);
  });
  const fm = /```pi-facts\n([\s\S]*?)\n```/.exec(body);
  let facts = null;
  if (fm) { try { facts = JSON.parse(fm[1]); } catch { facts = { _parseError: true }; } }
  return { meta, body, sections, facts, hasFrontmatter: Boolean(m) };
}

function emitFrontmatter(meta) {
  const lines = Object.entries(meta).map(([k, v]) => `${k}: ${v === null || v === undefined ? 'null' : typeof v === 'object' ? JSON.stringify(v) : /[:#\n]|^\s|\s$/.test(String(v)) ? JSON.stringify(String(v)) : v}`);
  return `---\n${lines.join('\n')}\n---\n`;
}

// Reference forms: `path/to/file.ext:42` or `path/to/file.ext:42-85` optionally followed by ` — symbol`.
// The path class covers framework file names (`[slug]/page.tsx`, `(group)/`, `+page.svelte`, `posts.$id.tsx`) and non-ASCII.
const REF_RE = /`([\p{L}\p{M}\p{N}_@./()\[\]+$~-]+(?: +[\p{L}\p{M}\p{N}_@./()\[\]+$~-]+)*\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?(?:\s+[—-]+\s+([A-Za-z_$][\w$.#:]*)(?:\(\))?)?`/gu;
// A backticked path with a space can also be a command (`node scripts/x.js:1`): it is a reference only when
// the workspace knows it (the file, its folder, or a change since the snapshot). Its folder alone says nothing about
// `a.js or b.js` or `tool --file b.js`, where one part is already a path or a flag.
const readsAsProse = (file) => {
  const parts = file.split(/ +/);
  return parts.some((p) => p.startsWith('-')) || parts.slice(0, -1).some((p) => /\.[A-Za-z0-9]+$|\/$/.test(p));
};
export function extractRefs(body, { root = null, known = null } = {}) {
  const isPath = (file) => !file.includes(' ') || known?.has(file) || Boolean(root && insideRoot(root, file)
    && (fs.existsSync(path.join(root, file)) || (file.includes('/') && path.dirname(file) !== '.' && !readsAsProse(file) && fs.existsSync(path.join(root, path.dirname(file))))));
  return [...body.matchAll(REF_RE)].filter((m) => isPath(m[1]))
    .map((m) => ({ raw: m[0], file: m[1], start: Number(m[2]), end: Number(m[3] || m[2]), symbol: m[4] || null }));
}

function sectionHashes(sections) {
  const out = {};
  for (const [id, text] of Object.entries(sections)) out[id] = sha256(text.replace(/\s+/g, ' ').trim()).slice(0, 16);
  return out;
}

// ---------- snapshot ----------
export function makeSnapshotId(now = new Date()) {
  const ts = now.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', 't');
  return `pi-${ts}-${randomBytes(4).toString('hex')}`;
}

function localIso(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const local = new Date(d.getTime() + off * 60000).toISOString().replace(/\.\d+Z$/, '');
  return `${local}${sign}${pad(off / 60)}:${pad(off % 60)}`;
}

function generatorVersion(root) {
  const cli = readJson(path.join(root, '.ukit', 'storage', 'cli.json'));
  if (cli?.version) return `ukit@${cli.version}`;
  const own = readJson(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'package.json'));
  return own?.name === '@ngockhoale/ukit' ? `ukit@${own.version}` : 'ukit@unknown';
}

// The out dir (or its nearest existing ancestor, after symlinks) must resolve inside the root.
function outDirContained(root, outDir) {
  let realRoot;
  try { realRoot = fs.realpathSync(root); } catch { realRoot = path.resolve(root); }
  let probe = outDir;
  // lstat, not exists: a dangling symlink must be the probe so realpath fails (refused) instead of
  // being skipped as "missing" and later followed by mkdir.
  const present = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
  while (!present(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
  let real;
  try { real = path.join(fs.realpathSync(probe), path.relative(probe, outDir)); } catch { return false; }
  const r = path.relative(realRoot, real);
  return !/^\.\.(?=$|[\\/])/.test(r) && !path.isAbsolute(r);
}

export function snapshot(draftPath, opts = {}) {
  const root = path.resolve(opts.root || '.');
  const draft = readText(draftPath);
  if (draft === null) return { code: 2, error: `cannot read draft ${draftPath}` };
  const { meta: draftMeta, body: rawBody, facts } = parseDoc(draft);
  const outDir = path.resolve(root, opts.outDir || DEFAULT_OUT_DIR);
  if (!outDirContained(root, outDir)) return { code: 2, error: `--out-dir must stay inside the project root (${opts.outDir})` };
  const relOut = toPosix(path.relative(root, outDir)) || '.';
  const scopes = Array.isArray(draftMeta.scope) ? draftMeta.scope.filter((s) => s !== '.') : [];
  const now = collect(root, { outDir: /^\.\.(?=$|[\\/])/.test(relOut) ? DEFAULT_OUT_DIR : relOut, scopes, includePerFile: true });
  // Confidentiality: fail closed unless the caller asked for redaction.
  let body = rawBody;
  const scan = scanText(body);
  const redactions = [];
  if (scan.hasSecret || /\[REDACTION-FAILED\]/.test(body)) {
    if (!opts.redact) return { code: 4, error: 'secret-like values in draft; rerun with --redact or remove them', labels: scan.labels };
    const r = redactText(body);
    body = r.text;
    redactions.push(...r.redactions);
  } else if (opts.redact) {
    const r = redactText(body);
    body = r.text;
    redactions.push(...r.redactions);
  }
  const collectedFp = draftMeta.source_fingerprint || facts?.sourceFingerprint || null;
  const concurrentChange = Boolean(collectedFp && collectedFp !== now.sourceFingerprint);
  let previous = opts.previous ? parseDoc(readText(opts.previous) || '').meta : null;
  const sections = parseDoc(body).sections;
  const missing = SECTION_IDS.filter((id) => !sections[id]);
  const status = concurrentChange ? 'inconsistent' : missing.length ? 'partial' : (draftMeta.status === 'partial' ? 'partial' : 'complete');
  const id = makeSnapshotId();
  const meta = {
    doc_type: 'project-intelligence',
    schema_version: SCHEMA_VERSION,
    snapshot_id: id,
    project_id: draftMeta.project_id || slugId(now.project.name),
    project: now.project.name,
    project_version: now.project.version,
    generated_at: localIso(),
    evidence_collected_at: draftMeta.evidence_collected_at || facts?.collectedAt || null,
    mode: opts.mode || draftMeta.mode || 'generate',
    commit: now.vcs.commit,
    branch: now.vcs.branch,
    vcs: now.vcs.type,
    dirty: now.vcs.dirty ? { modified: now.vcs.dirty.modified, untracked: now.vcs.dirty.untracked } : null,
    dirty_files: dirtyDigests(root, now),
    source_fingerprint: now.sourceFingerprint,
    collected_fingerprint: collectedFp,
    analyzed_root: now.root.name,
    scope: now.root.scope,
    excluded: now.inventory.excluded,
    generator: generatorVersion(root),
    methodology_version: METHODOLOGY_VERSION,
    status_model_version: STATUS_MODEL_VERSION,
    previous_snapshot: previous?.snapshot_id || draftMeta.previous_snapshot || null,
    status,
    missing_sections: missing,
    redactions: redactions.length ? redactions : null,
    content_sha256: sha256(body),
  };
  const date = meta.generated_at.slice(0, 10).replace(/-/g, '');
  const ver = now.project.version ? `_v${now.project.version}` : '';
  const rev = now.vcs.commit ? `_${now.vcs.commit.slice(0, 7)}` : `_fp${now.sourceFingerprint.slice(0, 7)}`;
  const dirtyTag = now.vcs.dirty && (now.vcs.dirty.modified || now.vcs.dirty.untracked) ? '-dirty' : '';
  const stem = (opts.name || `PROJECT_INTELLIGENCE_${date}${ver}${rev}${dirtyTag}`).replace(/[^A-Za-z0-9_.-]/g, '_');
  fs.mkdirSync(outDir, { recursive: true });
  const content = emitFrontmatter(meta) + body;
  for (let n = 1; n < 1000; n++) {
    const file = path.join(outDir, `${stem}${n > 1 ? `-${n}` : ''}.md`);
    try {
      fs.writeFileSync(file, content, { flag: 'wx' }); // exclusive: history is never overwritten
      return { code: 0, file: toPosix(path.relative(root, file)), snapshot_id: id, status, concurrentChange, missing, redactions };
    } catch (err) {
      if (err.code !== 'EEXIST') return { code: 2, error: `write failed (${err.code})` };
    }
  }
  return { code: 3, error: 'too many snapshots with the same name' };
}

// ---------- validate ----------
export function validate(docPath, opts = {}) {
  const root = path.resolve(opts.root || '.');
  const text = readText(docPath);
  if (text === null) return { code: 2, error: `cannot read ${docPath}` };
  const { meta, body, sections, facts, hasFrontmatter } = parseDoc(text);
  const findings = [];
  const add = (severity, kind, detail) => findings.push({ severity, kind, detail });
  if (!hasFrontmatter || meta.doc_type !== 'project-intelligence') add('error', 'metadata', 'missing project-intelligence frontmatter');
  if (meta.schema_version && !COMPAT_SCHEMAS.has(String(meta.schema_version))) add('warn', 'schema', `unknown schema_version ${meta.schema_version}`);
  if (meta.content_sha256 && meta.content_sha256 !== sha256(body)) add('error', 'integrity', 'body does not match content_sha256 (edited after snapshot)');
  for (const id of SECTION_IDS) if (!sections[id]) add('warn', 'section-missing', id);
  for (const [id, s] of Object.entries(sections)) {
    if (s.replace(/^##[^\n]*\n/, '').trim().length < 20 && !/not-applicable/i.test(s)) add('warn', 'section-empty', `${id} has no content and no not-applicable reason`);
  }
  if (!facts) add('warn', 'facts', 'no pi-facts block — docs-only comparison will be limited');
  else if (facts._parseError) add('error', 'facts', 'pi-facts block is not valid JSON');
  const statusTags = [...body.matchAll(/\b(?:status|evidence):\s*`?([a-z-]+)`?/gi)].map((m) => m[1].toLowerCase());
  for (const t of statusTags) if (!EVIDENCE_STATUSES.includes(t) && !['complete', 'partial', 'inconsistent', 'not-applicable'].includes(t)) add('warn', 'evidence-status', `unknown evidence status "${t}"`);
  const secret = scanText(text);
  if (secret.hasSecret) add('error', 'confidentiality', `secret-like values: ${secret.labels.join(', ')}`);
  if (/(^|[\s`(])(\/Users\/|\/home\/[a-z]|[A-Z]:\\Users\\)/.test(body)) add('warn', 'confidentiality', 'absolute home path found — use repository-relative paths');
  // References: existence, range, symbol presence.
  const known = safeCommit(meta.commit) ? new Set(changedSince(root, safeCommit(meta.commit)) ?? []) : null;
  const refs = extractRefs(body, { root, known });
  const symbols = readJson(path.join(root, '.cache', 'index', 'symbols.json'));
  const symbolNames = symbols?.items ? new Set(symbols.items.map((s) => s.name)) : null;
  const lineCache = new Map();
  let okRefs = 0;
  let realRootV;
  try { realRootV = fs.realpathSync(root); } catch { realRootV = path.resolve(root); }
  let byBase = null; // basename → repo paths, built lazily for unqualified refs like `diffPlan.js:12`
  for (const r of refs) {
    if (!insideRoot(root, r.file) || SENSITIVE_RE.test(r.file)) { add('error', 'reference', `${r.raw}: path outside workspace or sensitive`); continue; }
    if (fs.existsSync(path.join(root, r.file)) && !realInside(realRootV, path.join(root, r.file))) { add('error', 'reference', `${r.raw}: resolves outside the workspace (symlink)`); continue; }
    if (!r.file.includes('/') && !fs.existsSync(path.join(root, r.file))) {
      if (!byBase) {
        byBase = new Map();
        for (const f of listFiles(root).files) { const b = f.split('/').pop(); byBase.set(b, [...(byBase.get(b) || []), f]); }
      }
      const hits = byBase.get(r.file) || [];
      if (hits.length === 1) { add('warn', 'reference-unqualified', `${r.raw}: resolved to ${hits[0]} — use the repository-relative path`); r.file = hits[0]; }
      else if (hits.length > 1) { add('error', 'reference-ambiguous', `${r.raw}: ${hits.length} files share this name — use the repository-relative path`); continue; }
    }
    if (!lineCache.has(r.file)) lineCache.set(r.file, readText(path.join(root, r.file))?.split('\n') ?? null);
    const lines = lineCache.get(r.file);
    if (!lines) { add('error', 'reference-broken', `${r.raw}: file not found`); continue; }
    if (r.start < 1 || r.end > lines.length || r.end < r.start) { add('error', 'reference-range', `${r.raw}: file has ${lines.length} lines`); continue; }
    if (r.symbol) {
      const leaf = r.symbol.split(/[.#:]/).pop();
      const window = lines.slice(Math.max(0, r.start - 3), r.end + 2).join('\n');
      if (!window.includes(leaf)) { add('warn', 'reference-symbol', `${r.raw}: "${leaf}" not found at the cited lines${symbolNames && symbolNames.has(leaf) ? ' (symbol exists elsewhere — moved?)' : ''}`); continue; }
    }
    okRefs++;
  }
  if (refs.length === 0) add('error', 'evidence', 'no source references found');
  // Drift: source changed since the snapshot fingerprint / commit.
  const cur = collect(root, { includePerFile: true, scopes: Array.isArray(meta.scope) ? meta.scope.filter((s) => s !== '.') : [] });
  const drift = { fingerprintChanged: Boolean(meta.source_fingerprint && meta.source_fingerprint !== cur.sourceFingerprint), citedFilesChanged: [], uncitedComponents: [] };
  if (meta.commit && !safeCommit(meta.commit)) add('error', 'metadata', 'commit: not a hex commit id; drift check skipped');
  if (safeCommit(meta.commit) && cur.vcs.type === 'git') {
    const changed = new Set(changedSince(root, safeCommit(meta.commit)) ?? []);
    drift.citedFilesChanged = [...new Set(refs.map((r) => r.file))].filter((f) => changed.has(f));
    if (drift.citedFilesChanged.length) add('warn', 'drift', `${drift.citedFilesChanged.length} cited file(s) changed since ${meta.commit.slice(0, 7)}`);
  }
  if (drift.fingerprintChanged) add('info', 'drift', 'source fingerprint differs from the snapshot (repository changed since generation)');
  const docText = body.toLowerCase();
  const knownIds = new Set((facts?.components || []).map((c) => c.id));
  for (const c of cur.components) {
    if (c.sourceFiles < 3) continue;
    if (!docText.includes(c.path.toLowerCase()) && !knownIds.has(c.id)) drift.uncitedComponents.push(c.path);
  }
  // STALE: component evidence hash recorded in the snapshot differs from the current source.
  // By directory first: a snapshot written by an older release may carry another id for it.
  const curById = new Map(cur.components.map((c) => [c.id, c]));
  const curByPath = new Map(cur.components.map((c) => [c.path, c]));
  const curOf = (c) => curByPath.get(c.path) || curById.get(c.id);
  drift.staleComponents = (facts?.components || []).filter((c) => curOf(c) && applyStaleness(c, curOf(c).evidenceHash) === 'STALE').map((c) => c.id);
  if (drift.staleComponents.length) add('warn', 'stale', `components with changed evidence since snapshot: ${drift.staleComponents.join(', ')}`);
  if (drift.uncitedComponents.length) add('warn', 'coverage', `components not covered: ${drift.uncitedComponents.slice(0, 20).join(', ')}`);
  const errors = findings.filter((f) => f.severity === 'error').length;
  return { code: errors ? 1 : 0, summary: { errors, warnings: findings.filter((f) => f.severity === 'warn').length, references: refs.length, validReferences: okRefs }, drift, findings };
}

// Files git sees as moved since `commit`: changedSince lists both names of each.
function movedSince(root, commit) {
  const out = git(root, ['diff', '--name-status', '-M', '--diff-filter=R', '--relative', '-z', commit]) || '';
  return Math.floor(out.split('\0').filter(Boolean).length / 3);
}

// -z: without it git quotes non-ASCII names ("\\304\\221..."), which then match no file. --relative: a root below the
// work tree gets paths relative to itself, like ls-files. Returns [] for the untracked part on failure, null for diff.
// Content digests of the files that differed from the commit at snapshot time (modified or untracked). Without them a
// snapshot of a dirty tree made plan-update count every one of those files as changed since the snapshot.
function dirtyDigests(root, now) {
  const d = now.vcs.dirty; const per = now._perFile || {};
  if (!d) return null;
  const out = {};
  for (const f of [...(d.modifiedFiles || []), ...(d.untrackedFiles || [])]) {
    if (per[f]) out[f] = String(per[f]).slice(0, 16);
    else if (!fs.existsSync(path.join(root, f)) && (d.modifiedFiles || []).includes(f)) out[f] = 'deleted';
  }
  return Object.keys(out).length ? out : null;
}

// A file dirty at snapshot time is changed only if its content differs now; one reverted to the commit since is a change too.
function settleDirtyBaseline(root, changed, dirtyFiles) {
  if (!dirtyFiles || typeof dirtyFiles !== 'object' || Array.isArray(dirtyFiles)) return changed;
  const keys = Object.keys(dirtyFiles).filter((f) => insideRoot(root, f) && !SENSITIVE_RE.test(f));
  const nowDigest = fingerprintFiles(root, keys.filter((f) => fs.existsSync(path.join(root, f)))).perFile;
  const same = (f) => (dirtyFiles[f] === 'deleted' ? !fs.existsSync(path.join(root, f)) : nowDigest[f] !== undefined && String(nowDigest[f]).slice(0, 16) === String(dirtyFiles[f]));
  const out = new Set(changed.filter((f) => !(f in dirtyFiles) || !same(f)));
  for (const f of keys) if (!same(f)) out.add(f);
  return [...out];
}

function changedSince(root, commit) {
  // --no-renames: with rename detection (git's default) a moved file is listed only under its new name, and the
  // sections that cite the old one look reusable.
  const diff = git(root, ['diff', '--name-only', '--no-renames', '--relative', '-z', commit]);
  if (diff === null) return null;
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']) || '';
  return [...new Set(`${diff}${untracked}`.split('\0').filter(Boolean))];
}

// ---------- compare (documents only; no repository needed) ----------
const jaccard = (a, b) => { const A = new Set(a); const B = new Set(b); const inter = [...A].filter((x) => B.has(x)).length; const uni = new Set([...A, ...B]).size; return uni ? inter / uni : 0; };
const tokens = (c) => [c.id, ...(c.path || '').split(/[/._-]/), ...(c.name || '').toLowerCase().split(/\W+/), ...((c.keyFiles || []).map((f) => path.posix.basename(f)))].filter(Boolean);

export function matchComponents(before = [], after = []) {
  const pairs = [];
  const leftB = new Set(before.map((_, i) => i));
  const leftA = new Set(after.map((_, i) => i));
  const take = (i, j, method, confidence) => { pairs.push({ before: before[i].id, after: after[j].id, method, confidence }); leftB.delete(i); leftA.delete(j); };
  before.forEach((b, i) => { const j = after.findIndex((a, k) => leftA.has(k) && a.id === b.id); if (j >= 0) take(i, j, 'id', 1); });
  for (const i of [...leftB]) { const j = after.findIndex((a, k) => leftA.has(k) && (a.renamedFrom === before[i].id || (a.aliases || []).includes(before[i].id))); if (j >= 0) take(i, j, 'declared-rename', 1); }
  for (const i of [...leftB]) { const j = after.findIndex((a, k) => leftA.has(k) && a.path && a.path === before[i].path); if (j >= 0) take(i, j, 'path', 0.9); }
  const byFp = (key, method, confidence) => {
    for (const i of [...leftB]) {
      if (!before[i][key]) continue;
      const cands = [...leftA].filter((k) => after[k][key] === before[i][key]);
      if (cands.length === 1) take(i, cands[0], method, confidence); // ambiguous (copies) stays unmatched
    }
  };
  byFp('contentFingerprint', 'content', 0.95); // moved/renamed, identical content
  byFp('structureFingerprint', 'structure', 0.8); // moved/renamed and edited, same file layout
  const uncertain = [];
  for (const i of [...leftB]) {
    let best = -1; let score = 0;
    for (const j of leftA) { const s = jaccard(tokens(before[i]), tokens(after[j])); if (s > score) { score = s; best = j; } }
    if (best >= 0 && score >= 0.6) take(i, best, 'similarity', Number(score.toFixed(2)));
    else if (best >= 0 && score >= 0.3) uncertain.push({ before: before[i].id, candidate: after[best].id, score: Number(score.toFixed(2)) });
  }
  // split/merge: one before overlapping several unmatched afters by key files, or vice versa.
  return { pairs, removed: [...leftB].map((i) => before[i].id), added: [...leftA].map((j) => after[j].id), uncertain };
}

function diffDeps(a = [], b = []) {
  const key = (d) => `${d.ecosystem}:${d.name}:${d.scope}`;
  // Several manifests of a monorepo can declare one dependency: compare all its versions, not the last one read.
  const versions = (list) => {
    const byKey = new Map();
    for (const d of list) byKey.set(key(d), (byKey.get(key(d)) || new Set()).add(d.version));
    return new Map([...byKey].map(([k, v]) => [k, [...v].sort().join(', ')]));
  };
  const A = versions(a);
  const B = versions(b);
  return {
    added: [...B.keys()].filter((k) => !A.has(k)),
    removed: [...A.keys()].filter((k) => !B.has(k)),
    changed: [...B.keys()].filter((k) => A.has(k) && A.get(k) !== B.get(k)).map((k) => ({ dep: k, from: A.get(k), to: B.get(k) })),
  };
}

// Deterministic semantic diff of two facts objects (from `collect` or a pi-facts block).
export function semanticDiff(fa = {}, fb = {}) {
  const m = matchComponents(fa.components, fb.components);
  const A = new Map((fa.components || []).map((c) => [c.id, c]));
  const B = new Map((fb.components || []).map((c) => [c.id, c]));
  const moved = []; const changed = [];
  for (const p of m.pairs) {
    const a = A.get(p.before); const b = B.get(p.after);
    if (a.path && b.path && a.path !== b.path) moved.push({ id: p.before, from: a.path, to: b.path, method: p.method });
    if (a.evidenceHash && b.evidenceHash && a.evidenceHash !== b.evidenceHash) changed.push({ id: p.before });
  }
  const epKey = (e) => `${e.kind}:${e.name || ''}:${e.path || (e.keys || []).join(',')}`;
  const ea = new Set((fa.entryPoints || []).map(epKey)); const eb = new Set((fb.entryPoints || []).map(epKey));
  const byId = (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  const d = diffDeps(fa.dependencies, fb.dependencies);
  return {
    components: {
      added: m.added.map((id) => ({ id, path: B.get(id).path })).sort(byId),
      removed: m.removed.map((id) => ({ id, path: A.get(id).path })).sort(byId),
      moved: moved.sort(byId),
      changed: changed.sort(byId),
    },
    dependencies: { added: d.added.sort(), removed: d.removed.sort(), changed: d.changed.sort((x, y) => (x.dep < y.dep ? -1 : 1)) },
    publicSurface: { added: [...eb].filter((k) => !ea.has(k)).sort(), removed: [...ea].filter((k) => !eb.has(k)).sort() },
  };
}

export function compareDocs(paths) {
  if (paths.length < 2) return { code: 2, error: 'compare needs at least two documents' };
  const docs = paths.map((p) => { const t = readText(p); if (t === null) return null; const d = parseDoc(t); return { path: path.basename(p), ...d, hashes: sectionHashes(d.sections) }; });
  if (docs.some((d) => !d)) return { code: 2, error: 'cannot read one of the documents' };
  const steps = [];
  for (let i = 1; i < docs.length; i++) {
    const a = docs[i - 1]; const b = docs[i];
    const compatible = COMPAT_SCHEMAS.has(String(a.meta.schema_version)) && COMPAT_SCHEMAS.has(String(b.meta.schema_version));
    const allIds = [...new Set([...Object.keys(a.hashes), ...Object.keys(b.hashes)])];
    const fa = a.facts && !a.facts._parseError ? a.facts : {};
    const fb = b.facts && !b.facts._parseError ? b.facts : {};
    const metric = (f, k) => k.split('.').reduce((o, p) => (o == null ? o : o[p]), f);
    const metrics = {};
    for (const k of ['inventory.files', 'tests.files', 'components.length', 'dependencies.length']) {
      const va = k.endsWith('.length') ? metric(fa, k.replace('.length', ''))?.length : metric(fa, k);
      const vb = k.endsWith('.length') ? metric(fb, k.replace('.length', ''))?.length : metric(fb, k);
      metrics[k] = va == null || vb == null ? { comparable: false } : { from: va, to: vb, delta: vb - va };
    }
    const scopeChanged = JSON.stringify(a.meta.scope || null) !== JSON.stringify(b.meta.scope || null);
    steps.push({
      from: { file: a.path, snapshot_id: a.meta.snapshot_id || null, commit: a.meta.commit || null, version: a.meta.project_version || null, generator: a.meta.generator || null },
      to: { file: b.path, snapshot_id: b.meta.snapshot_id || null, commit: b.meta.commit || null, version: b.meta.project_version || null, generator: b.meta.generator || null },
      schemaCompatible: compatible,
      sameProject: (a.meta.project_id || a.meta.project) === (b.meta.project_id || b.meta.project),
      scopeChanged,
      methodologyChanged: a.meta.methodology_version !== b.meta.methodology_version,
      linked: b.meta.previous_snapshot === a.meta.snapshot_id,
      sections: {
        unchanged: allIds.filter((id) => a.hashes[id] && a.hashes[id] === b.hashes[id]),
        changed: allIds.filter((id) => a.hashes[id] && b.hashes[id] && a.hashes[id] !== b.hashes[id]),
        added: allIds.filter((id) => !a.hashes[id]),
        removed: allIds.filter((id) => !b.hashes[id]),
      },
      components: (() => {
        const m = matchComponents(fa.components, fb.components);
        const byId = (list) => new Map((list || []).map((c) => [c.id, c]));
        const A = byId(fa.components); const B = byId(fb.components);
        const transitions = [
          ...m.pairs.map((p) => ({ id: p.after, ...(p.before !== p.after ? { renamedFrom: p.before } : {}), ...statusTransition(A.get(p.before), B.get(p.after)), evidenceChanged: Boolean(A.get(p.before)?.evidenceHash && B.get(p.after)?.evidenceHash && A.get(p.before).evidenceHash !== B.get(p.after).evidenceHash) })),
          ...m.removed.map((id) => ({ id, ...statusTransition(A.get(id), null) })),
          ...m.added.map((id) => ({ id, ...statusTransition(null, B.get(id)) })),
        ];
        return { ...m, statusTransitions: transitions };
      })(),
      dependencies: diffDeps(fa.dependencies, fb.dependencies),
      semantic: semanticDiff(fa, fb),
      metrics,
      caveats: [
        ...(compatible ? [] : ['schema versions not both known — structural diff is best-effort']),
        ...(scopeChanged ? ['analysis scope differs — added/removed items may be scope effects, not software changes'] : []),
        ...(a.meta.methodology_version !== b.meta.methodology_version ? ['methodology changed — newly described items may be documentation changes'] : []),
        ...(!a.facts || !b.facts ? ['a document has no pi-facts block — component/dependency diff unavailable'] : []),
      ],
    });
  }
  const trend = {};
  for (const k of ['inventory.files', 'tests.files', 'components.length', 'dependencies.length']) {
    trend[k] = docs.map((d) => { const f = d.facts || {}; const base = k.replace('.length', ''); const v = base.split('.').reduce((o, p) => (o == null ? o : o[p]), f); return k.endsWith('.length') ? v?.length ?? null : v ?? null; });
  }
  return { code: 0, documents: docs.map((d) => d.path), steps, trend };
}

// ---------- plan-update (incremental impact) ----------
export function planUpdate(docPath, opts = {}) {
  const root = path.resolve(opts.root || '.');
  const text = readText(docPath);
  if (text === null) return { code: 2, error: `cannot read ${docPath}` };
  const { meta, body, sections, facts } = parseDoc(text);
  const reasonsFull = [];
  if (meta.doc_type !== 'project-intelligence') reasonsFull.push('baseline is not a project-intelligence document');
  if (!COMPAT_SCHEMAS.has(String(meta.schema_version))) reasonsFull.push('baseline schema incompatible');
  if (meta.content_sha256 && meta.content_sha256 !== sha256(body)) reasonsFull.push('baseline edited after snapshot (integrity mismatch)');
  if (meta.status && meta.status !== 'complete') reasonsFull.push(`baseline status is ${meta.status}`);
  if (meta.methodology_version !== METHODOLOGY_VERSION) reasonsFull.push('methodology version changed');
  const cur = collect(root, { scopes: Array.isArray(meta.scope) ? meta.scope.filter((s) => s !== '.') : [] });
  let changed = [];
  if (meta.commit && !safeCommit(meta.commit)) reasonsFull.push('baseline commit is not a hex commit id');
  else if (meta.commit && cur.vcs.type === 'git') {
    const out = changedSince(root, safeCommit(meta.commit));
    if (out === null) reasonsFull.push(`baseline commit ${String(meta.commit).slice(0, 7)} not reachable`);
    else changed = settleDirtyBaseline(root, out, meta.dirty_files);
  } else reasonsFull.push('no git baseline — cannot compute changed files reliably');
  changed = changed.filter((f) => !SENSITIVE_RE.test(f) && !f.startsWith(`${toPosix(DEFAULT_OUT_DIR)}/`));
  // Global triggers: manifests, lockfiles, build/CI/deploy config change behaviour without touching consumers.
  const globalChanges = changed.filter((f) => MANIFESTS.includes(path.posix.basename(f)) || /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|go\.sum)$/.test(f) || CI_RE.test(f) || DEPLOY_RE.test(f) || (CONFIG_RE.test(f) && f.split('/').length <= 2));
  // Reverse-import closure (depth 2) from the UKit index when available.
  const imports = readJson(path.join(root, '.cache', 'index', 'imports.json'));
  const affected = new Set(changed);
  let impactSource = 'none';
  if (imports?.items) {
    impactSource = 'index-imports';
    const rev = new Map();
    for (const e of imports.items) { if (!rev.has(e.to)) rev.set(e.to, new Set()); rev.get(e.to).add(e.from); }
    let frontier = [...changed];
    for (let depth = 0; depth < 2; depth++) {
      const next = [];
      for (const f of frontier) for (const dep of rev.get(f) || []) if (!affected.has(dep)) { affected.add(dep); next.push(dep); }
      frontier = next;
    }
  } else if (changed.length) reasonsFull.push('no import graph available — dependent impact cannot be established (run refresh-index or do a full analysis)');
  const refs = extractRefs(body, { root, known: new Set(changed) });
  const sectionOf = (idx) => { let cur2 = null; for (const m of body.matchAll(/^##\s+(PI-[A-Z0-9]+)/gm)) { if (m.index > idx) break; cur2 = m[1]; } return cur2; };
  const affectedSections = new Set();
  for (const r of refs) if (affected.has(r.file)) { const at = body.indexOf(r.raw); const s = sectionOf(at); if (s) affectedSections.add(s); }
  if (globalChanges.length) ['PI-02', 'PI-04', 'PI-07', 'PI-08', 'PI-A3'].forEach((s) => affectedSections.add(s));
  const comps = (facts?.components || cur.components);
  const affectedComponents = comps.filter((c) => c.path && [...affected].some((f) => f.startsWith(`${c.path}/`))).map((c) => c.id);
  const newComponents = cur.components.filter((c) => !comps.some((k) => k.id === c.id || k.path === c.path)).map((c) => c.path);
  if (newComponents.length) affectedSections.add('PI-05');
  if (changed.length) affectedSections.add('PI-A1').add('PI-A3');
  // a moved file is one change, though both of its names are listed
  const changedCount = Math.max(0, changed.length - (changed.length ? movedSince(root, safeCommit(meta.commit)) : 0));
  const changedRatio = cur.inventory.files ? changedCount / cur.inventory.files : 0;
  if (changedRatio > 0.4) reasonsFull.push(`${Math.round(changedRatio * 100)}% of files changed — scope changed materially`);
  return {
    code: 0,
    baseline: { snapshot_id: meta.snapshot_id || null, commit: meta.commit || null },
    fullAnalysisRequired: reasonsFull.length > 0,
    reasons: reasonsFull,
    changedFiles: changed.length,
    changedSample: changed.slice(0, 50),
    globalChanges,
    impactSource,
    affectedFiles: affected.size,
    affectedSections: SECTION_IDS.filter((s) => affectedSections.has(s)),
    reusableSections: SECTION_IDS.filter((s) => sections[s] && !affectedSections.has(s)),
    affectedComponents,
    newComponents,
    note: 'Always emit a complete standalone document; mark reused sections "reused from <snapshot_id>" in PI-A1.',
  };
}

// ---------- CLI ----------
function parseArgs(argv) {
  const pos = []; const opt = { scopes: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') opt.root = argv[++i];
    else if (a === '--out-dir') opt.outDir = argv[++i];
    else if (a === '--scope') opt.scopes.push(argv[++i]);
    else if (a === '--previous') opt.previous = argv[++i];
    else if (a === '--mode') opt.mode = argv[++i];
    else if (a === '--name') opt.name = argv[++i];
    else if (a === '--redact') opt.redact = true;
    else pos.push(a);
  }
  return { pos, opt };
}

if (isDirectRun(import.meta.url)) {
  // A reader that stops early (`| head`) closes the pipe: that ends the run, it is not a crash.
  process.stdout.on('error', (error) => {
    if (error.code !== 'EPIPE') throw error;
    process.exit(process.exitCode ?? 0);
  });
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, opt } = parseArgs(rest);
  let res;
  try {
    if (cmd === 'collect') { const r = collect(opt.root || '.', opt); delete r._perFile; res = { code: 0, ...r }; }
    else if (cmd === 'snapshot' && pos[0]) res = snapshot(pos[0], opt);
    else if (cmd === 'validate' && pos[0]) res = validate(pos[0], opt);
    else if (cmd === 'refresh') { const prev = readJson(pos[0] || ''); const r = collect(opt.root || '.', { ...opt, previous: prev }); delete r._perFile; res = { code: 0, ...r }; }
    else if (cmd === 'compare') res = compareDocs(pos);
    else if (cmd === 'plan-update' && pos[0]) res = planUpdate(pos[0], opt);
    else res = { code: 2, error: 'usage: project-intel.mjs collect|snapshot <draft>|validate <doc>|compare <a> <b>...|plan-update <doc> [--root R]' };
  } catch (err) {
    res = { code: 2, error: `project-intel failed: ${err && err.message ? err.message : err}` };
  }
  const { code, ...out } = res;
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  process.exitCode = code;
}
