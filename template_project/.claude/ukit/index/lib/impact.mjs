// JS twin of the native `impact` op (ukit-core/src/impact.rs). Same algorithm,
// same checkpoint format (schema 2: pointer -> content-addressed segment), so
// either implementation can read the other's state. Candidate-bound planner:
// it never decides to skip anything — doubt sets uncertain + fullRequired.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

export const CHECKPOINT_SCHEMA = 2;
const PRODUCER = 'ukit-core-impact';
export const KEEP_GENERATIONS = 3;
const LOCK_STALE_MS = 10_000;
const LEASE_TTL_MS = 10 * 60_000;
const GC_GRACE_MS = 60_000;
const EXTS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.json', '.vue', '.svelte'];
const CODE_EXTS = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'mts', 'cts', 'vue', 'svelte', 'py', 'rs', 'go', 'json', 'yml', 'yaml', 'toml', 'sh']);
const CONFIG_NAMES = new Set(['package.json', 'yarn.lock', 'package-lock.json', 'pnpm-lock.yaml', 'npm-shrinkwrap.json', 'Cargo.toml', 'Cargo.lock', 'go.mod', 'go.sum', 'pyproject.toml', 'requirements.txt', 'Pipfile.lock', 'poetry.lock', '.babelrc']);

// Importing one of these lets a file run other project code out of process (twin of SPAWN_SPECS in impact.rs).
export const SPAWN_SPECS = new Set(['child_process', 'node:child_process', 'worker_threads', 'node:worker_threads']);
const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const ext = (b) => (b.includes('.') ? b.slice(b.lastIndexOf('.') + 1) : '');
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sortedArr = (it) => [...it].sort();

function isConfig(p) {
  const b = base(p);
  return CONFIG_NAMES.has(b) || (/^(tsconfig|jsconfig)/.test(b) && b.endsWith('.json'))
    || /^(vitest\.config\.|vite\.config\.|jest\.config\.|babel\.config\.)/.test(b);
}
export function isTestPath(p) {
  const b = base(p);
  const dirs = p.split('/').slice(0, -1);
  const dirHit = dirs.some((s) => s === 'tests' || s === 'test' || s === '__tests__');
  const nameHit = b.includes('.test.') || b.includes('.spec.') || b.startsWith('test_') || b.endsWith('_test.py') || b.endsWith('_test.go');
  return (dirHit || nameHit) && CODE_EXTS.has(ext(b));
}
function normalize(p) {
  const out = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (!out.length) return null; out.pop(); continue; }
    out.push(seg);
  }
  return out.join('/');
}
function candidates(from, spec) {
  const joined = spec.startsWith('/') ? spec.slice(1) : `${from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : ''}/${spec}`;
  const b = normalize(joined);
  if (b === null) return null;
  return [b, ...EXTS.map((e) => b + e), ...EXTS.map((e) => `${b}/index${e}`)];
}
const safeRel = (r) => r && !r.includes('\0') && !r.includes('\\') && r.split('/').every((s) => s && s !== '.' && s !== '..') && !r.startsWith('/');

function cacheDir(d) { return path.join(d, 'cache'); }
const pointerPath = (d, p) => path.join(cacheDir(d), `checkpoint-${p}.json`);
const segmentPath = (d, h) => path.join(cacheDir(d), 'segments', `${h}.json`);

function loadCheckpoint(dir, project, v) {
  let raw;
  try { raw = fs.readFileSync(pointerPath(dir, project)); } catch { return { loaded: null, reason: null }; }
  let p;
  try { p = JSON.parse(raw.toString('utf8')); } catch { return { loaded: null, reason: 'checkpoint-corrupt' }; }
  if (p?.schema !== CHECKPOINT_SCHEMA) return { loaded: null, reason: 'schema-incompatible' };
  if ((p.parserVersion ?? '') !== v.parserVersion || (p.policyVersion ?? '') !== v.policyVersion) return { loaded: null, reason: 'version-changed' };
  const digest = String(p.segmentSha256 ?? '');
  let seg;
  try { seg = fs.readFileSync(segmentPath(dir, digest)); } catch { return { loaded: null, reason: 'segment-missing' }; }
  if (sha(seg) !== digest) return { loaded: null, reason: 'segment-digest-mismatch' };
  let sv;
  try { sv = JSON.parse(seg.toString('utf8')); } catch { return { loaded: null, reason: 'segment-corrupt' }; }
  const entries = new Map();
  const prefix = `${project}:`;
  for (const [k, h] of Object.entries(sv?.entries ?? {})) {
    if (k.startsWith(prefix) && typeof h === 'string') entries.set(k.slice(prefix.length), h);
  }
  return { loaded: { entries, graphRevision: Number(p.graphRevision) || 0 }, reason: null };
}

function writeSynced(file, body) {
  const fd = fs.openSync(file, 'w');
  try { fs.writeSync(fd, body); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
// win32 MoveFileEx fails transiently (EPERM/EBUSY/EACCES) while a concurrent process holds the target open: retry briefly.
const RETRYABLE_RENAME = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function renameRetry(from, to, tries = 5) {
  for (let i = 1; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (i >= tries || !RETRYABLE_RENAME.has(e?.code)) throw e;
      sleepSync(10 * i);
    }
  }
}
function syncDir(d) { try { const fd = fs.openSync(d, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch { /* best effort (win32) */ } }

const ageMs = (p) => { try { return Math.max(0, Date.now() - fs.statSync(p).mtimeMs); } catch { return Infinity; } };
function readGeneration(dir, project) {
  try { return Number(JSON.parse(fs.readFileSync(pointerPath(dir, project), 'utf8')).graphRevision) || 0; } catch { return 0; }
}
/** Process start token (pid-reuse guard). linux: boot id + /proc starttime; darwin/bsd: `ps lstart` under LC_ALL=C TZ=UTC; null when unknowable (win32). */
export function processStartToken(pid) {
  try {
    if (process.platform === 'linux') {
      const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const f = st.slice(st.lastIndexOf(')') + 2).split(' ');
      let boot = ''; try { boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(); } catch { /* */ }
      return `${boot}:${f[19]}`;
    }
    if (process.platform !== 'win32') {
      const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000, env: { ...process.env, LC_ALL: 'C', LANG: 'C', TZ: 'UTC' } }); // fixed locale/TZ: both engines must read identical tokens
      const t = r.status === 0 ? r.stdout.trim() : '';
      return t || null;
    }
  } catch { /* unknowable */ }
  return null;
}
const OWN_TOKEN = () => processStartToken(process.pid);

/**
 * Req 667: a lock is reclaimed at once only when its owner is provably gone: same host, pid gives ESRCH, or the pid is alive
 * but its start token differs from the recorded one (pid reuse). Unknown / alive / other host / legacy (no host) => age timeout.
 */
export function lockOwnerProvablyDead(lp) {
  let raw; try { raw = fs.readFileSync(lp, 'utf8'); } catch { return false; }
  return ownerProvablyDeadFromRaw(raw);
}
function ownerProvablyDeadFromRaw(raw) {
  let rec; try { rec = JSON.parse(raw); } catch { return false; }
  if (!rec || !Number.isInteger(rec.pid) || rec.pid <= 0 || rec.host !== os.hostname()) return false;
  try { process.kill(rec.pid, 0); } catch (e) { return e?.code === 'ESRCH'; }
  if (!rec.token) return false;
  const cur = processStartToken(rec.pid);
  return cur !== null && cur !== rec.token;
}

/**
 * Atomic stale-lock reclaim (no check-then-unlink-by-path race). Decide on a snapshot of the lock, rename the lock to a
 * unique tombstone (pid + creation ms + random, see `tombPath`; only one reclaimer can win the rename), re-read the tombstone and delete it only when it
 * still holds the snapshot we judged dead/stale. Otherwise it is a different (possibly live) owner's lock: link it back
 * when the lock path is free; the tombstone is always removed (crash leftovers are swept on acquire once older than the
 * staleness window). The reclaim failed and the caller retries acquire. The owner releases via `releaseLock` (rename +
 * compare), never unlink-by-path, so a reclaimed-then-reacquired lock of a newer owner survives the old owner's cleanup
 * (residual read-to-rename window narrowed, not closed; the generation CAS still guards writes).
 * `hooks.beforeRename` exists for the interleaving regression test only.
 */
export function reclaimLock(lp, hooks = {}) {
  let snap; try { snap = fs.readFileSync(lp, 'utf8'); } catch { return false; }
  if (!(ageMs(lp) > LOCK_STALE_MS || ownerProvablyDeadFromRaw(snap))) return false;
  hooks.beforeRename?.();
  const tomb = tombPath(lp);
  try { fs.renameSync(lp, tomb); } catch { return false; }
  let now = null; try { now = fs.readFileSync(tomb, 'utf8'); } catch { /* vanished */ }
  if (now === snap) { try { fs.unlinkSync(tomb); } catch { /* swept later */ } return true; }
  handBack(lp, tomb);
  return false;
}

/** Return a tombstoned lock to `lp` when the path is free; the tombstone is always removed (no leak). */
function handBack(lp, tomb) {
  try { fs.linkSync(tomb, lp); } catch { /* lock path taken by a newer owner: the displaced record is dropped */ }
  try { fs.unlinkSync(tomb); } catch { /* swept later */ }
}

/**
 * Tombstone name `<lock>.reclaim.<pid>.<createdMs>.<rand>`. The creation time is in the name because rename keeps the
 * lock's mtime: a just-renamed stale lock would otherwise look old and could be swept while its reclaimer still reads it.
 */
export function tombPath(lp) { return `${lp}.reclaim.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}`; }

/** Age of a tombstone from the creation time in its name; mtime for names without one (older formats) or with a
 * creation time beyond the staleness window in the future (corrupt name or foreign clock: never leak it forever). */
function tombAgeMs(p, name, prefix) {
  const parts = name.slice(prefix.length).split('.');
  if (parts.length >= 3 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
    const created = Number(parts[1]); const now = Date.now();
    if (created <= now + LOCK_STALE_MS) return now - created;
  }
  return ageMs(p);
}

/** Remove `<lock>.reclaim.*` tombstones older than the lock staleness window (leftovers of crashed reclaimers). */
export function sweepTombstones(lp, staleMs = LOCK_STALE_MS) {
  const d = path.dirname(lp); const prefix = `${path.basename(lp)}.reclaim.`;
  let names = []; try { names = fs.readdirSync(d); } catch { return 0; }
  let n = 0;
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const p = path.join(d, name);
    if (tombAgeMs(p, name, prefix) > staleMs) { try { fs.unlinkSync(p); n++; } catch { /* raced */ } }
  }
  return n;
}

/**
 * Owner release without unlink-by-path. A lock that does not hold our record (reclaimed and re-acquired by a newer
 * owner) is left untouched. Otherwise rename it to a tombstone and delete it only when it still holds our record; if a
 * newer owner swapped it in between the read and the rename, hand it back. That residual window is narrowed, not
 * closed; the checkpoint generation CAS is what prevents corrupt writes.
 */
export function releaseLock(lp, body) {
  try { if (fs.readFileSync(lp, 'utf8') !== body) return false; } catch { return false; }
  const tomb = tombPath(lp);
  try { fs.renameSync(lp, tomb); } catch { return false; }
  let now = null; try { now = fs.readFileSync(tomb, 'utf8'); } catch { /* swept */ }
  if (now === body) { try { fs.unlinkSync(tomb); } catch { /* swept later */ } return true; }
  if (now !== null) handBack(lp, tomb); else { try { fs.unlinkSync(tomb); } catch { /* */ } }
  return false;
}

const acquireLock = (dir, project) => acquireOwnerLock(path.join(cacheDir(dir), `checkpoint-${project}.lock`));

/** Exclusive lock at `lp`, waited for up to about a second; a dead owner's lock is taken over. { lp, body } for releaseLock, or null. */
export function acquireOwnerLock(lp) {
  const body = JSON.stringify({ pid: process.pid, host: os.hostname(), token: OWN_TOKEN(), at: Date.now() });
  sweepTombstones(lp);
  for (let i = 0; i < 40; i++) {
    try { const fd = fs.openSync(lp, 'wx'); fs.writeSync(fd, body); fs.closeSync(fd); return { lp, body }; } catch {
      if (!reclaimLock(lp)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  return null;
}

/** Reader pin: GC keeps the pointed-to segment until the lease file is removed or expires. */
export function pinCheckpoint(dir, project) {
  try {
    const p = JSON.parse(fs.readFileSync(pointerPath(dir, project), 'utf8'));
    const ld = path.join(cacheDir(dir), 'leases');
    fs.mkdirSync(ld, { recursive: true });
    const lp = path.join(ld, `${project}.${process.pid}.${Date.now()}.json`);
    fs.writeFileSync(lp, JSON.stringify({ segmentSha256: p.segmentSha256, at: Date.now() }));
    return lp;
  } catch { return null; }
}

// Compare-and-swap commit on the generation under an owner lock; a loser discards its work.
function saveCheckpoint(dir, project, v, baseGen, entries, producerVersion) {
  const segDir = path.join(cacheDir(dir), 'segments');
  fs.mkdirSync(segDir, { recursive: true });
  const keyed = {};
  for (const p of sortedArr(entries.keys())) keyed[`${project}:${p}`] = entries.get(p);
  const seg = Buffer.from(JSON.stringify({ schema: CHECKPOINT_SCHEMA, producer: PRODUCER, producerVersion, entries: keyed }));
  const digest = sha(seg);
  const uniq = `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  const sp = segmentPath(dir, digest);
  let okSeg = false;
  try { okSeg = sha(fs.readFileSync(sp)) === digest; } catch { /* write below */ }
  if (!okSeg) {
    const tmp = path.join(segDir, `${digest}.${uniq}.tmp`);
    writeSynced(tmp, seg);
    try { renameRetry(tmp, sp); } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* */ }
      // Content-addressed: a concurrent writer that already placed identical bytes satisfies this write.
      let same = false;
      try { same = sha(fs.readFileSync(sp)) === digest; } catch { /* absent or unreadable */ }
      if (!same) throw e;
    }
    syncDir(segDir);
  }
  const lock = acquireLock(dir, project);
  if (!lock) return { commit: 'locked' };
  try {
    if (readGeneration(dir, project) !== baseGen) return { commit: 'superseded' };
    let history = [];
    try { history = JSON.parse(fs.readFileSync(pointerPath(dir, project), 'utf8')).segmentHistory ?? []; } catch { /* none */ }
    history = [digest, ...history.filter((d) => d !== digest)].slice(0, KEEP_GENERATIONS);
    const rev = baseGen + 1;
    const pointer = Buffer.from(JSON.stringify({
      schema: CHECKPOINT_SCHEMA, producer: PRODUCER, producerVersion, projectId: project, graphRevision: rev,
      snapshotId: v.snapshotId, parserVersion: v.parserVersion, policyVersion: v.policyVersion,
      segment: `segments/${digest}.json`, segmentSha256: digest, segmentHistory: history,
    }));
    const tmp = path.join(cacheDir(dir), `checkpoint-${project}.${uniq}.tmp`);
    writeSynced(tmp, pointer);
    try { renameRetry(tmp, pointerPath(dir, project)); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* */ } throw e; }
    syncDir(cacheDir(dir));
    return { commit: 'committed', rev };
  } finally { releaseLock(lock.lp, lock.body); }
}

/** Remove unreferenced segments; keeps current + history generations, leased and young ones. Cache dir only.
 * Removal is one idempotent unlink per orphan, so a GC interrupted between steps loses nothing live and the next run
 * finishes it. `hooks.beforeRemove(name)` is the interruption injection point (regression tests only). */
export function gcImpactCache(dir, graceMs = GC_GRACE_MS, hooks = {}) {
  const cd = cacheDir(dir);
  const live = new Set();
  let names = [];
  try { names = fs.readdirSync(cd); } catch { return 0; }
  for (const n of names) {
    if (!n.startsWith('checkpoint-') || !n.endsWith('.json')) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(cd, n), 'utf8'));
      live.add(`${p.segmentSha256}.json`);
      for (const d of p.segmentHistory ?? []) live.add(`${d}.json`);
    } catch { /* */ }
  }
  try {
    for (const n of fs.readdirSync(path.join(cd, 'leases'))) {
      const lp = path.join(cd, 'leases', n);
      if (ageMs(lp) > LEASE_TTL_MS) { try { fs.unlinkSync(lp); } catch { /* */ } continue; }
      try { live.add(`${JSON.parse(fs.readFileSync(lp, 'utf8')).segmentSha256}.json`); } catch { /* */ }
    }
  } catch { /* no leases */ }
  let removed = 0;
  try {
    for (const n of fs.readdirSync(path.join(cd, 'segments'))) {
      const sp = path.join(cd, 'segments', n);
      if (!live.has(n) && ageMs(sp) >= graceMs) { hooks.beforeRemove?.(n); try { fs.unlinkSync(sp); removed += 1; } catch { /* */ } }
    }
  } catch { /* none */ }
  return removed;
}

function readItems(p) {
  const v = JSON.parse(fs.readFileSync(p, 'utf8'));
  return Array.isArray(v) ? v : v.items;
}

export function computeImpact(req, { producerVersion = '0.1.0' } = {}) {
  const started = Date.now();
  const bad = (code, message) => ({ ok: false, error: { code, message } });
  const projectId = String(req.projectId ?? '');
  if (!/^[A-Za-z0-9._-]+$/.test(projectId)) return bad('bad-request', 'projectId must match [A-Za-z0-9._-]+');
  let rootReal;
  try { rootReal = fs.realpathSync(req.root); } catch { return bad('root-unavailable', `cannot resolve root: ${req.root}`); }
  let edges; let testsMap;
  try {
    edges = req.edges ?? (req.edgesPath ? readItems(req.edgesPath) : []);
    testsMap = req.testsMap ?? (req.testsMapPath ? readItems(req.testsMapPath) : []);
  } catch (e) { return bad('graph', String(e.message ?? e)); }
  const versions = { snapshotId: req.snapshotId ?? '', parserVersion: req.parserVersion ?? '', policyVersion: req.policyVersion ?? '' };
  const stateDir = req.stateDir;
  const { loaded, reason: coldReason } = loadCheckpoint(stateDir, projectId, versions);
  const prev = loaded?.entries ?? new Map();
  const baseGen = readGeneration(stateDir, projectId);
  const cold = prev.size === 0;

  const nodes = new Set();
  for (const e of edges) nodes.add(e.from);
  for (const t of testsMap) { nodes.add(t.sourceFile); for (const x of t.tests ?? []) nodes.add(x); }
  for (const c of req.changed ?? []) nodes.add(c);
  for (const f of req.files ?? []) nodes.add(f);
  if (nodes.size > 400_000) return bad('payload-too-large', `too many nodes: ${nodes.size}`);
  const known = new Set([...nodes, ...prev.keys()]);

  const reverse = new Map();
  const addRev = (to, from) => { if (!reverse.has(to)) reverse.set(to, []); reverse.get(to).push(from); };
  const graphNodes = new Set();
  const dynamicFrom = [];
  const unresolved = [];
  const spawnFrom = new Set();
  for (const e of edges) {
    graphNodes.add(e.from);
    if (SPAWN_SPECS.has(String(e.to ?? '')) && isTestPath(e.from)) spawnFrom.add(e.from);
    const to = String(e.to ?? '');
    const literal = to !== '' && !to.includes('${') && !to.includes('*');
    if (e.dynamic || e.kind === 'dynamic' || !literal) { dynamicFrom.push(e.from); continue; }
    if (!(to.startsWith('.') || to.startsWith('/'))) {
      if (known.has(to)) { graphNodes.add(to); addRev(to, e.from); }
      continue;
    }
    const cands = candidates(e.from, to);
    if (!cands) { unresolved.push([e.from, []]); continue; }
    const hit = cands.find((c) => known.has(c));
    if (hit !== undefined) { graphNodes.add(hit); addRev(hit, e.from); } else unresolved.push([e.from, cands]);
  }
  for (const t of testsMap) graphNodes.add(t.sourceFile);

  const toHash = sortedArr(new Set([...nodes, ...prev.keys()]));
  const current = new Map();
  const reasons = new Set();
  for (const p of toHash) {
    if (!safeRel(p)) { reasons.add(`unreadable-path:${p}`); continue; }
    let real;
    try { real = fs.realpathSync(path.join(rootReal, p)); } catch { continue; }
    if (real === rootReal || !(real.startsWith(rootReal + path.sep))) { reasons.add(`unreadable-path:${p}`); continue; }
    try {
      if (!fs.statSync(real).isFile()) continue;
      current.set(p, sha(fs.readFileSync(real)));
    } catch { reasons.add(`unreadable-path:${p}`); }
  }

  let modified = []; let created = []; let deleted = []; let cacheHits = 0;
  if (!cold) {
    for (const [p, h] of current) {
      const old = prev.get(p);
      if (old === h) cacheHits += 1; else if (old === undefined) created.push(p); else modified.push(p);
    }
    for (const p of prev.keys()) if (!current.has(p)) deleted.push(p);
  } else {
    reasons.add('cold-state');
    if (coldReason) reasons.add(`cold-reason:${coldReason}`);
  }
  const delByHash = new Map();
  for (const d of deleted) { const h = prev.get(d); if (!delByHash.has(h)) delByHash.set(h, []); delByHash.get(h).push(d); }
  const renamed = []; const keepNew = [];
  for (const n of created) {
    const list = delByHash.get(current.get(n));
    if (list?.length) renamed.push([list.shift(), n]); else keepNew.push(n);
  }
  const renamedFrom = new Set(renamed.map(([f]) => f));
  deleted = deleted.filter((d) => !renamedFrom.has(d));
  created = keepNew;
  renamed.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1));

  const seeds = new Set([...modified, ...created, ...deleted]);
  for (const [f, t] of renamed) { seeds.add(f); seeds.add(t); }
  for (const s of seeds) if (isConfig(s)) reasons.add(`config-change:${s}`);

  // Scoped uncertainty (mirrors the native op): owners of dynamic edges, and of unresolved edges whose
  // candidates include a changed file, are conservatively affected; no whole-suite escalation.
  const scopedOwners = new Set();
  if (seeds.size) {
    for (const f of dynamicFrom) scopedOwners.add(f);
    // A test that starts a child process (or worker) can load any project file through it with no visible edge.
    for (const f of spawnFrom) scopedOwners.add(f);
    for (const [from, cands] of unresolved) if (cands.some((c) => seeds.has(c))) scopedOwners.add(from);
  }
  const affected = new Set([...seeds, ...scopedOwners]);
  const stack = [...affected];
  while (stack.length) {
    const n = stack.pop();
    for (const p of reverse.get(n) ?? []) if (!affected.has(p)) { affected.add(p); stack.push(p); }
  }

  for (const s of seeds) {
    if (!isTestPath(s) && !graphNodes.has(s) && !reverse.has(s)) reasons.add(`unindexed-change:${s}`);
  }

  const testSet = new Set();
  const direct = new Map();
  for (const t of testsMap) { for (const x of t.tests ?? []) testSet.add(x); direct.set(t.sourceFile, t.tests ?? []); }
  const affectedTests = new Set();
  for (const a of affected) {
    if (current.has(a) && (testSet.has(a) || isTestPath(a))) affectedTests.add(a);
    for (const t of direct.get(a) ?? []) if (current.has(t)) affectedTests.add(t);
  }

  let persisted = false; let graphRevision = baseGen; let commit = 'skipped';
  if (req.persist !== false) {
    try {
      const c = saveCheckpoint(stateDir, projectId, versions, baseGen, current, producerVersion);
      commit = c.commit;
      if (c.commit === 'committed') { persisted = true; graphRevision = c.rev; } else graphRevision = readGeneration(stateDir, projectId);
    } catch { commit = 'error'; reasons.add('state-write-failed'); }
    if (req.gc) gcImpactCache(stateDir);
  }
  // Single selection authority is the native op. The JS fallback never proves anything
  // unaffected: it reports the closure and demands the full run.
  const uncertain = true;
  return {
    ok: true, projectId, cold,
    changes: {
      new: sortedArr(created), deleted: sortedArr(deleted), modified: sortedArr(modified),
      renamed: renamed.map(([from, to]) => ({ from, to })),
    },
    uncertain, reasons: sortedArr([...reasons, ...(reasons.size ? [] : ['js-fallback-no-authority'])]),
    nativeUncertain: reasons.size > 0,
    plan: { kind: 'candidate-plan', fullRequired: true, affectedTests: sortedArr(affectedTests) },
    authority: 'js-fallback-conservative', provenUnaffected: [], evidence: { testResults: null, source: 'graph-state-only' },
    persisted, commit,
    state: { schema: CHECKPOINT_SCHEMA, graphRevision, snapshotId: versions.snapshotId, parserVersion: versions.parserVersion, policyVersion: versions.policyVersion },
    metrics: { cacheHits, recomputed: seeds.size, fanOut: affected.size, ms: Date.now() - started },
  };
}
