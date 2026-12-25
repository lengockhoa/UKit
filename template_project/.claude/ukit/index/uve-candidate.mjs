// UVE verification candidate: an immutable manifest of WHAT a run verified, and an isolated snapshot to run it in.
// node: builtins only, engine-neutral (Claude Code, Codex and omp all reach it through test-batches.mjs).
//
// manifest = { schema, candidateId, source, inputs, discovery, generated, toolchain, env, unreadable }
//   source     exact commit + tree, and every staged/unstaged/untracked/deleted path with its content hash. A changed tree is
//              origin 'working-tree', never presented as the clean commit it started from.
//   inputs     lockfiles and package manifests; discovery: runner config and fixture files; generated: known generated inputs
//   toolchain  interpreter, compiler and runner versions; env: names + presence only for secret-looking names, digests otherwise
// candidateId is the SHA-256 of the canonical manifest: same inputs, same id; any change, another id.
//
// Snapshots live OUTSIDE the project (snapshotsDir), one directory per run with an owner record. Sweep removes a snapshot only
// when its owner is provably gone (dead pid / reused pid on this host); a live or foreign owner is never touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { ownerGone, procStartTime } from './uve-slots.mjs';
import { sha256 as sha } from './lib/kit.mjs';

export const CANDIDATE_SCHEMA = 1;
const posix = (p) => p.split(path.sep).join('/');
const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));
const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };

const git = (root, args) => { try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const nul = (s) => (s ?? '').split('\0').filter(Boolean);

const MANIFEST_NAMES = new Set(['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'bun.lockb', 'bun.lock', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain', 'rust-toolchain.toml', 'pyproject.toml', 'poetry.lock', 'uv.lock', 'Pipfile', 'Pipfile.lock', 'setup.py', 'setup.cfg', 'go.mod', 'go.sum']);
export const DISCOVERY_RE = /(?:^|\/)(?:(?:vitest|vite|jest|playwright)\.config\.[cm]?[jt]s|vitest\.workspace\.[cm]?[jt]s|jest\.config\.json|pytest\.ini|tox\.ini|conftest\.py|tsconfig[^/]*\.json|\.mocharc\.[a-z]+|nextest\.toml)$/;
export const FIXTURE_RE = /(?:^|\/)(?:__fixtures__|fixtures|testdata|__snapshots__)\//;
const REQUIREMENTS_RE = /(?:^|\/)requirements[^/]*\.txt$/;
export const isManifestPath = (f) => MANIFEST_NAMES.has(f.slice(f.lastIndexOf('/') + 1)) || REQUIREMENTS_RE.test(f);
export const GENERATED_RE = /(?:^|\/)(?:generated|__generated__|gen)\/|\.(?:generated|gen|pb)\.[a-z]+$|(?:_pb2|_pb2_grpc)\.py$/;
/** The copy of its configuration that Vite writes next to it, loads and deletes within the same second. Never an input of its own. */
export const CONFIG_COPY_RE = /\.[cm]?[jt]s\.timestamp-\d{13}-[0-9a-f]+\.mjs$/;
// Runtime state UKit itself writes while verifying: outputs, never inputs of the candidate.
const OUTPUT_RE = new RegExp(`${/^(?:\.ukit\/|\.cache\/|node_modules\/|coverage\/|\.git\/)|(?:^|\/)target\/(?:debug|release|doc|tmp|CACHEDIR\.TAG|\.rustc_info\.json)/.source}|${CONFIG_COPY_RE.source}`);
const SECRET_RE = /(?:TOKEN|SECRET|PASS(?:WORD|WD)?|KEY|CREDENTIAL|AUTH|COOKIE|DSN|_URL$|CONNECTION)/i;
const ENV_CONTRACT = ['CI', 'NODE_ENV', 'NODE_OPTIONS', 'TZ', 'LANG', 'LC_ALL', 'PYTHONPATH', 'PYTHONHASHSEED', 'RUSTFLAGS'];

// One path, never followed outside the project: a link is identified by its target text, and one that resolves outside the
// project (directly or through a linked parent directory) is reported as an escape whose content is not read.
// `capture` keeps the very bytes that were hashed (bounded), so a snapshot copies those instead of reading a moving file again.
const CAPTURE_BYTES = 64 * 1024 * 1024;
function keep(capture, rel, bytes) {
  if (!capture || (capture.total ?? 0) + bytes.length > CAPTURE_BYTES) return bytes;
  capture.total = (capture.total ?? 0) + bytes.length; capture.set(rel, bytes);
  return bytes;
}
export function hashInput(root, rel, capture = null) {
  const real = fs.realpathSync(root);
  const abs = path.join(real, rel);
  const inside = (p) => p === real || p.startsWith(real + path.sep);
  if (!inside(path.resolve(abs))) return { state: 'escape' };
  let st;
  try { st = fs.lstatSync(abs); } catch { return { state: 'missing' }; }
  let target;
  try { target = fs.realpathSync(abs); } catch { return st.isSymbolicLink() ? { state: 'broken-link', link: fs.readlinkSync(abs) } : { state: 'unreadable' }; }
  if (!inside(target)) return { state: 'escape', ...(st.isSymbolicLink() ? { link: fs.readlinkSync(abs) } : {}) };
  if (st.isDirectory() || fs.statSync(target).isDirectory()) return { state: 'directory', ...(st.isSymbolicLink() ? { link: fs.readlinkSync(abs) } : {}) };
  try { return { state: 'file', sha256: sha(keep(capture, rel, fs.readFileSync(abs))), ...(st.isSymbolicLink() ? { link: fs.readlinkSync(abs) } : {}), ...(st.mode & 0o111 && process.platform !== 'win32' ? { exec: true } : {}) }; } catch { return { state: 'unreadable' }; }
}

function versionOf(cmd, args, cwd) {
  try { return execFileSync(cmd, args, { cwd, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim().split('\n')[0]; } catch { return null; }
}
const toolMemo = new Map();
export function toolchainOf(root, runner) {
  const memo = (k, f) => { const id = `${root}\0${k}`; if (!toolMemo.has(id)) toolMemo.set(id, f()); return toolMemo.get(id); };
  const has = (f) => fs.existsSync(path.join(root, f));
  const python = runner?.name === 'pytest' || has('pyproject.toml') || has('pytest.ini');
  const rust = runner?.name === 'cargo' || has('Cargo.toml');
  return {
    platform: process.platform, arch: process.arch, node: process.versions.node, v8: process.versions.v8,
    runner: runner ? { name: runner.name, version: runner.version ?? null } : null,
    ...(python ? { python: memo('py', () => versionOf(process.platform === 'win32' ? 'python' : 'python3', ['--version'], root)) } : {}),
    ...(rust ? { rustc: memo('rs', () => versionOf('rustc', ['--version'], root)) } : {}),
  };
}

// Presence only for anything that looks like a secret; other declared values as a digest. No value is ever stored.
export function envContract(names = [], env = process.env) {
  const out = {};
  for (const n of [...new Set([...ENV_CONTRACT, ...names])].sort()) {
    const present = env[n] != null;
    out[n] = SECRET_RE.test(n) ? { present, secret: true } : { present, ...(present ? { digest: sha(`ukit-env\0${n}\0${env[n]}`).slice(0, 16) } : {}) };
  }
  return out;
}

function changedPaths(root) {
  const staged = new Set(nul(git(root, ['diff', '--cached', '--name-only', '--no-renames', '-z'])));
  const unstaged = new Set(nul(git(root, ['diff', '--name-only', '--no-renames', '-z'])));
  const untracked = new Set(nul(git(root, ['ls-files', '--others', '--exclude-standard', '-z'])));
  return [...new Set([...staged, ...unstaged, ...untracked])].filter((f) => !OUTPUT_RE.test(f)).sort().map((f) => ({ path: f, staged: staged.has(f), unstaged: unstaged.has(f), untracked: untracked.has(f) }));
}

const pickState = ({ path: _p, staged: _s, unstaged: _u, untracked: _n, ...h }) => h;

/** Build the immutable manifest of the tree at `root` as it is now. `extraInputs` / `envNames` come from project config. */
export function candidateManifest(root, { runner = null, envNames = [], extraInputs = [], env = process.env, capture = null } = {}) {
  const top = (git(root, ['rev-parse', '--show-toplevel']) ?? '').trim();
  const isRepo = Boolean(top) && fs.realpathSync(top) === fs.realpathSync(root);
  const commit = isRepo ? (git(root, ['rev-parse', '--verify', 'HEAD']) ?? '').trim() || null : null;
  const dirty = isRepo ? changedPaths(root).map((c) => ({ ...c, ...hashInput(root, c.path, capture) })) : [];
  const listed = isRepo ? nul(git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])) : listFiles(root);
  const files = [...new Set(listed)].filter((f) => !OUTPUT_RE.test(f)).sort();
  const pick = (test) => Object.fromEntries(files.filter(test).map((f) => [f, hashInput(root, f)]));
  const base = (f) => f.slice(f.lastIndexOf('/') + 1);
  // Generated inputs are usually git-ignored, so git status alone would miss them.
  const ignored = isRepo ? nul(git(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', ':(exclude)node_modules', ':(exclude).cache', ':(exclude).ukit'])) : [];
  const extra = extraInputs.map(posix).flatMap((f) => (hashInput(root, f).state === 'directory' ? listFiles(root, f) : [f]));
  const generated = Object.fromEntries([...new Set([...files, ...ignored].filter((f) => !OUTPUT_RE.test(f) && !f.includes('node_modules/') && GENERATED_RE.test(f)).concat(['.ukit/storage/test-batches.json', '.ukit/storage/config.json'], extra))].sort().map((f) => [f, dirty.some((d) => d.path === f) ? pickState(dirty.find((d) => d.path === f)) : hashInput(root, f, capture)]).filter(([f, h]) => h.state !== 'missing' || extra.includes(f)));
  const body = {
    schema: CANDIDATE_SCHEMA,
    source: {
      origin: !isRepo ? 'files' : !commit || dirty.length ? 'working-tree' : 'commit',
      commit, tree: commit ? (git(root, ['rev-parse', 'HEAD^{tree}']) ?? '').trim() : null, dirty,
      ...(isRepo && commit ? {} : { files: Object.fromEntries(files.map((f) => [f, hashInput(root, f)])) }),
    },
    inputs: pick(isManifestPath),
    discovery: { config: pick((f) => DISCOVERY_RE.test(f)), fixtures: sha(canonical(pick((f) => FIXTURE_RE.test(f)))), fixtureFiles: files.filter((f) => FIXTURE_RE.test(f)).length, fixtureRoots: [...new Set(files.filter((f) => FIXTURE_RE.test(f)).map((f) => f.match(/^.*?(?:^|\/)(?:__fixtures__|fixtures|testdata|__snapshots__)(?=\/)/)[0]))].sort() },
    generated,
    toolchain: toolchainOf(root, runner),
    env: envContract(envNames, env),
  };
  body.escapes = [...new Set([...dirty, ...Object.entries({ ...body.inputs, ...body.discovery.config, ...generated }).map(([p, h]) => ({ path: p, ...h }))].filter((x) => x.state === 'escape').map((x) => x.path))].sort();
  return deepFreeze({ ...body, candidateId: sha(canonical(body)).slice(0, 32) });
}

function listFiles(root, from = '') {
  const out = [];
  const walk = (rel) => {
    let ents = []; try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of ents) { const c = rel ? `${rel}/${e.name}` : e.name; if ((!from && (OUTPUT_RE.test(`${c}/`) || OUTPUT_RE.test(c))) || out.length >= 100_000) continue; if (e.isDirectory()) walk(c); else out.push(c); } // links are listed, never entered
  };
  walk(from);
  return out;
}

/** Every project file that can be an input: tracked, untracked, and ignored generated data; never UKit's own runtime output. */
export function projectFiles(root) {
  const listed = nul(git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']));
  const ignored = listed.length ? nul(git(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', ':(exclude)node_modules', ':(exclude).cache', ':(exclude).ukit'])).filter((f) => GENERATED_RE.test(f)) : [];
  return [...new Set(listed.length ? [...listed, ...ignored] : listFiles(root))].filter((f) => !OUTPUT_RE.test(f) && !f.includes('node_modules/')).sort();
}

export function writeCandidate(file, manifest) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o444, flag: 'wx' }); // never rewritten
  return file;
}

/** True when the stored manifest still hashes to its own id (tampering or truncation makes it untrusted). */
export function candidateIntact(manifest) {
  if (!manifest || manifest.schema !== CANDIDATE_SCHEMA) return false;
  const { candidateId, ...body } = manifest;
  return sha(canonical(body)).slice(0, 32) === candidateId;
}

/** Paths and sections that differ between two manifests of the same project. Empty = the candidate did not move. */
export function candidateDrift(before, after) {
  if (before.candidateId === after.candidateId) return { moved: false, paths: [], sections: [] };
  const flat = (m) => new Map([...m.source.dirty, ...Object.entries({ ...m.source.files, ...m.inputs, ...m.discovery.config, ...m.generated }).map(([p, h]) => ({ path: p, ...h }))].map((x) => [x.path, `${x.state}:${x.sha256 ?? x.link ?? ''}`]));
  const a = flat(before); const b = flat(after);
  const paths = [...new Set([...a.keys(), ...b.keys()])].filter((p) => a.get(p) !== b.get(p)).sort();
  const sections = ['source', 'inputs', 'discovery', 'generated', 'toolchain', 'env'].filter((k) => canonical(before[k]) !== canonical(after[k]));
  return { moved: true, paths, sections, commitMoved: before.source.commit !== after.source.commit };
}

// ---------------------------------------------------------------- isolated snapshots

export function snapshotsDir(env = process.env) { return env.UKIT_UVE_SNAPSHOTS_DIR || path.join(os.tmpdir(), 'ukit-uve-snapshots'); }
const OWNER = 'owner.json';
const readOwner = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, OWNER), 'utf8')); } catch { return null; } };

function dropSnapshot(dir, project) {
  if (project && fs.existsSync(project)) git(project, ['worktree', 'remove', '--force', path.join(dir, 'tree')]);
  fs.rmSync(dir, { recursive: true, force: true });
  if (project && fs.existsSync(project)) git(project, ['worktree', 'prune']);
}

/** Remove snapshots whose owner is provably gone. Live, foreign-host and unreadable-but-recent ones are kept. */
export function sweepSnapshots({ env = process.env, graceMs = 3_600_000, now = Date.now(), startOf = procStartTime } = {}) {
  const base = snapshotsDir(env);
  const removed = []; const kept = [];
  let names = []; try { names = fs.readdirSync(base); } catch { return { removed, kept }; }
  for (const n of names) {
    const dir = path.join(base, n);
    if (!/^snap-[0-9a-f]+-[0-9a-f]+$/.test(n) || !fs.lstatSync(dir).isDirectory()) continue;
    const owner = readOwner(dir);
    // No owner record = its creator died before writing one; only age can tell that from a creation in progress.
    const gone = owner ? ownerGone(owner, { startOf }) : now - fs.statSync(dir).mtimeMs > graceMs;
    if (!gone) { kept.push(n); continue; }
    try { dropSnapshot(dir, owner?.project); removed.push(n); } catch { kept.push(n); }
  }
  return { removed, kept };
}

// Where a candidate path lies in the snapshot. The commit may hold a link where the project now has a real directory; writing
// through that link would leave the snapshot, so a link in a parent folder is removed first (only the snapshot's own link).
function inTree(tree, rel) {
  const to = path.resolve(tree, rel);
  if (path.isAbsolute(rel) || !to.startsWith(tree + path.sep)) throw new Error(`path leaves the snapshot: ${rel}`);
  let cur = tree;
  for (const seg of path.relative(tree, path.dirname(to)).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    let st; try { st = fs.lstatSync(cur); } catch { break; }
    if (st.isSymbolicLink()) { fs.rmSync(cur, { force: true }); break; }
  }
  return to;
}

/**
 * Materialize the candidate in its own detached git worktree plus the exact staged/unstaged/untracked content, so edits made
 * in the project afterwards (another AI session, an editor) cannot reach the files being verified. Installed dependencies are
 * linked, not copied. `verify()` re-hashes the snapshot against the manifest: a mutation inside it is reported too.
 */
export function createSnapshot(root, manifest, { env = process.env, capture = null } = {}) {
  if (!manifest.source.commit) return { ok: false, reason: 'snapshot needs a git commit to start from' };
  if (manifest.escapes.length) return { ok: false, reason: `candidate input leaves the project: ${manifest.escapes.join(', ')}` };
  const base = snapshotsDir(env);
  fs.mkdirSync(base, { recursive: true });
  sweepSnapshots({ env });
  const dir = path.join(base, `snap-${manifest.candidateId.slice(0, 16)}-${crypto.randomBytes(6).toString('hex')}`);
  fs.mkdirSync(dir);
  const project = fs.realpathSync(root);
  fs.writeFileSync(path.join(dir, OWNER), `${JSON.stringify({ pid: process.pid, host: os.hostname(), procStart: procStartTime(process.pid), project, candidateId: manifest.candidateId, createdAt: new Date().toISOString() })}\n`);
  const tree = path.join(dir, 'tree');
  const release = () => { try { dropSnapshot(dir, project); } catch { /* the next sweep takes it once this process is gone */ } };
  try {
    if (git(root, ['-c', 'core.longpaths=true', 'worktree', 'add', '--detach', '--force', tree, manifest.source.commit]) == null) throw new Error('git worktree add failed');
    for (const d of [...manifest.source.dirty, ...Object.entries(manifest.generated).map(([p, h]) => ({ path: p, ...h }))]) {
      const to = inTree(tree, d.path);
      if (d.state === 'missing') { fs.rmSync(to, { force: true }); continue; }
      if (d.state === 'directory') continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.rmSync(to, { force: true });
      if (d.link != null) { fs.symlinkSync(d.link, to); continue; }
      const bytes = capture?.get(d.path) ?? fs.readFileSync(path.join(root, d.path));
      if (sha(bytes) !== d.sha256) throw Object.assign(new Error(`${d.path} changed while the snapshot was being taken`), { moving: true });
      fs.writeFileSync(to, bytes, { mode: d.exec ? 0o755 : 0o644 });
    }
    const nm = path.join(project, 'node_modules');
    if (fs.existsSync(nm) && !fs.existsSync(path.join(tree, 'node_modules'))) fs.symlinkSync(nm, path.join(tree, 'node_modules'), 'junction');
    const verify = () => {
      const paths = [];
      const head = (git(tree, ['rev-parse', 'HEAD']) ?? '').trim();
      const want = new Map(manifest.source.dirty.map((d) => [d.path, d]));
      const now = new Map(changedPaths(tree).filter((c) => c.path !== 'node_modules').map((c) => [c.path, hashInput(tree, c.path)]));
      for (const [p, h] of now) if (!want.has(p) || want.get(p).state !== h.state || want.get(p).sha256 !== h.sha256) paths.push(p);
      for (const [p, d] of want) if (!now.has(p) && !paths.includes(p)) { const h = hashInput(tree, p); if (h.state !== d.state || h.sha256 !== d.sha256) paths.push(p); }
      for (const [p, d] of Object.entries(manifest.generated)) { const h = hashInput(tree, p); if (h.state !== d.state || h.sha256 !== d.sha256) paths.push(p); }
      return { ok: head === manifest.source.commit && paths.length === 0, head, paths: [...new Set(paths)].sort() };
    };
    const first = verify();
    if (!first.ok) throw Object.assign(new Error(`snapshot does not match its candidate: ${first.paths.join(', ')}`), { moving: true });
    return { ok: true, dir, tree, candidateId: manifest.candidateId, verify, release };
  } catch (e) { release(); return { ok: false, reason: e.message, ...(e.moving || e.code === 'ENOENT' ? { moving: true } : {}) }; }
}
