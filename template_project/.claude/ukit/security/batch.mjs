// batch.mjs — approved remediation batches: propose -> approve (hash-bound) -> start (baseline) -> checkWrite (PRE)
// -> validate (POST) -> complete | rollback. Everything is enforced against a baseline snapshot, never trusted from the agent.
// Storage: .ukit/storage/security/batches/<id>.json (+ <id>/baseline/files/*), marker .ukit/storage/security/active-batch.json.
// Limits: bash/script writes cannot be pre-checked — validateBatch catches them by diffing content hashes. Dependency
// package.json: declared name + approved version only, non-dependency fields frozen; lockfile content is not parsed (lockfile edits need a declared depOp).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { loadRegistry, classifyDetail, extractSignatures, addedSuppressions, normalizeRel, isTestLike, isRequirementsFile } from './protect.mjs';

export const MAX_FILES = 50000;
const snapBytes = () => Number(process.env.UKIT_SECURITY_SNAPSHOT_BYTES) || 2 * 1024 * 1024 * 1024; // total bytes hashed per snapshot
const STORE = ['.ukit', 'storage', 'security'];
const ID_RE = /^[A-Za-z0-9][\w.-]{0,80}$/;
const CLOSED = new Set(['verified', 'false-positive', 'not-applicable', 'not-affected', 'fixed']);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const canon = (v) => (Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
/** sha256 of canonical JSON of the batch without `hash`, `approval` and advisory `fixes` — approval is bound to this. */
export function batchHash(batch) {
  // `fixes` is advisory guidance (with line numbers that shift on unrelated edits) and is not part of what is approved
  const { hash, approval, fixes, ...rest } = batch || {};
  return sha(JSON.stringify(canon(rest)));
}

// ── storage helpers
const dirs = (root) => ({ sec: path.join(root, ...STORE), batches: path.join(root, ...STORE, 'batches'), marker: path.join(root, ...STORE, 'active-batch.json') });
function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const writeJson = (f, o) => atomicWrite(f, `${JSON.stringify(o, null, 2)}\n`);
function checkId(id) { if (!ID_RE.test(String(id))) throw new Error(`invalid batch id: ${id}`); return String(id); }
const recFile = (root, id) => path.join(dirs(root).batches, `${checkId(id)}.json`);
const loadRecord = (root, id) => readJson(recFile(root, id));
const saveRecord = (root, id, rec) => writeJson(recFile(root, id), rec);

// ── proposal
const majorOf = (v) => { const m = /(\d+)/.exec(String(v ?? '').replace(/^[^\d]*/, '')); return m ? Number(m[1]) : null; };
export const isMajorUpgrade = (op) => { const a = majorOf(op.from); const b = majorOf(op.to); return a != null && b != null && b > a; };
const manifestFilesOf = (f) => (Array.isArray(f.depFiles) ? f.depFiles : []);
const coreTask = (f, why, cls) => ({
  findingId: f.id, file: f.file || null, reason: why, classification: cls,
  requirements: f.requirement || `Remediate "${f.title || f.id}" without changing protected behaviour`,
  protectedInvariants: ['public signatures unchanged', 'existing behaviour (incl. known defects) unchanged outside the security fix'],
  compat: f.compat || 'owner must confirm compatibility impact',
  verification: ['characterization tests before/after', 'security regression test that fails before the fix'],
  ...(f.remediation ? { suggestedFix: f.remediation } : {}),
});

/** findings -> {batches, classes:{A..E}, coreSecurityTasks, nonSecurity, unverified}. Never writes. */
export function proposeBatches(findings, { root, registry } = {}) {
  const reg = registry === undefined ? (root ? loadRegistry(root) : null) : registry;
  const classes = { A: [], B: [], C: [], D: [], E: [] };
  const coreSecurityTasks = []; const nonSecurity = []; const unverified = [];
  for (const f of findings || []) {
    if (!f || CLOSED.has(f.status)) continue;
    if (f.kind === 'non-security' || f.nonSecurity) { classes.D.push(f.id); nonSecurity.push({ id: f.id, title: f.title || null, section: 'NON_SECURITY_FINDINGS — NOT MODIFIED' }); continue; }
    if (f.status === 'unverified' || f.coverage === 'unverified' || f.coverage === 'unavailable') { classes.E.push(f.id); unverified.push(f.id); continue; }
    if (f.dep && f.dep.name) { classes.B.push(f); continue; }
    const rel = normalizeRel(f.file);
    if (!rel) { classes.E.push(f.id); unverified.push(f.id); continue; }
    const c = classifyDetail(rel, reg, { root });
    if (c.class === 'unprotected') classes.A.push(f);
    else { classes.C.push(f.id); coreSecurityTasks.push(coreTask(f, c.reason, c.class)); }
  }
  const make = (cls, list) => {
    const modify = new Set(); const create = new Set(); const depOps = []; const bc = { previouslyAccepted: [], newlyRejected: [], unchanged: [], compat: [] };
    for (const f of list) {
      if (f.file && !f.dep) modify.add(normalizeRel(f.file));
      for (const m of manifestFilesOf(f)) modify.add(normalizeRel(m));
      if (f.testFile) create.add(normalizeRel(f.testFile));
      if (f.dep) depOps.push({ ecosystem: f.dep.ecosystem || null, name: f.dep.name, from: f.dep.from ?? null, to: f.dep.to ?? null });
      for (const k of Object.keys(bc)) if (Array.isArray(f.behavior?.[k])) bc[k].push(...f.behavior[k]);
    }
    const ids = list.map((f) => f.id).sort();
    // per-finding source-level recipe (fixes.mjs) carried to the edit step; guidance only, adapted to the project
    const fixes = list.filter((f) => f.remediation).map((f) => ({ id: f.id, file: f.file ? normalizeRel(f.file) : null, line: f.line ?? null, fix: String(f.remediation) })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const b = {
      id: `batch-${cls}-${sha(ids.join('|')).slice(0, 8)}`, findingIds: ids, class: cls,
      files: { modify: [...modify].filter(Boolean).sort(), create: [...create].filter(Boolean).sort() },
      depOps, ...(fixes.length ? { fixes } : {}), allowMajor: false, majorBlocked: depOps.filter(isMajorUpgrade).map((o) => o.name),
      behaviorChanges: bc,
      verification: ['re-run the detecting scanner on the changed files (no suppression)', 'security regression test + characterization tests', 'validateBatch ok'],
      rollback: 'rollbackBatch restores only batch-owned files from baseline copies',
      remaining: [],
      ownerBrief: { resolves: ids, featuresKept: 'all (no feature removal allowed)', coreUnchanged: true, businessLogicUnchanged: true, integrationsCompatible: 'verify', enforcementChanges: [], risks: depOps.length ? depOps.map((o) => `dependency ${o.name} ${o.from ?? '?'} -> ${o.to ?? '?'}`) : [], verification: ['security: rescan + regression test', 'function: characterization/functional tests'] },
    };
    b.hash = batchHash(b);
    return b;
  };
  const batches = [];
  if (classes.A.length) batches.push(make('A', classes.A));
  if (classes.B.length) batches.push(make('B', classes.B));
  const idsOf = (l) => l.map((x) => (typeof x === 'string' ? x : x.id)).sort();
  return { batches, classes: Object.fromEntries(Object.entries(classes).map(([k, v]) => [k, idsOf(v)])), coreSecurityTasks, nonSecurity, unverified };
}

// ── approval
/** Persist a proposal. A changed batch under the same id gets a new hash and loses any prior approval. */
export function saveBatch(root, batch) {
  const b = { ...batch }; b.hash = batchHash(b);
  const old = loadRecord(root, b.id);
  const keep = old && old.batch?.hash === b.hash ? old : null;
  saveRecord(root, b.id, { batch: b, approval: keep?.approval || null, state: keep?.state || 'proposed', sealed: keep?.sealed || null });
  return b;
}
export function approveBatch(root, id, { by, hash } = {}) {
  const rec = loadRecord(root, id);
  if (!rec) return { ok: false, reason: 'unknown-batch' };
  const cur = batchHash(rec.batch);
  if (!hash || hash !== cur) return { ok: false, reason: 'hash-mismatch', currentHash: cur };
  if (!by) return { ok: false, reason: 'approver-required' };
  rec.approval = { by, hash: cur, at: new Date().toISOString() };
  saveRecord(root, id, rec);
  return { ok: true, hash: cur };
}
/** True when the stored approval matches the CURRENT batch hash — an approved batch is never re-asked. */
export function isApproved(root, id) {
  try { const rec = loadRecord(root, id); return Boolean(rec?.approval && rec.approval.hash === batchHash(rec.batch)); } catch { return false; }
}
export const getBatch = (root, id) => loadRecord(root, id)?.batch || null;

// ── snapshot
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, timeout: 60_000 });
  return r.status === 0 ? r.stdout : null;
}
const SKIP_PREFIX = '.ukit/storage/';
function listFiles(root) {
  const out = git(root, ['ls-files', '-co', '--exclude-standard', '-z']);
  let list;
  if (out) list = out.toString('utf8').split('\0').filter(Boolean);
  else {
    list = [];
    const walk = (d, rel) => {
      let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (list.length > MAX_FILES) return;
        if (['.git', 'node_modules'].includes(e.name)) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(path.join(d, e.name), r); else list.push(r);
      }
    };
    walk(root, '');
  }
  list = [...new Set(list)].filter((r) => !r.startsWith(SKIP_PREFIX));
  return { files: list.slice(0, MAX_FILES), truncated: list.length > MAX_FILES };
}
function hashFile(abs) {
  try {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) return `link:${fs.readlinkSync(abs)}`;
    if (!st.isFile()) return null;
    const h = crypto.createHash('sha256'); const buf = Buffer.allocUnsafe(1 << 20); const fd = fs.openSync(abs, 'r');
    try { let n; while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n)); } finally { fs.closeSync(fd); }
    return h.digest('hex');
  } catch { return null; } // missing (tracked but deleted) = absent
}
function snapshot(root) {
  const { files, truncated } = listFiles(root);
  const hashes = {}; let bytes = 0; let over = false;
  // bounded: a total byte budget (streamed per file); exceeding it marks the snapshot truncated -> never certified
  for (const r of files) { try { bytes += fs.lstatSync(path.join(root, r)).size; } catch { /* absent */ } if (bytes > snapBytes()) { over = true; break; } const h = hashFile(path.join(root, r)); if (h) hashes[r] = h; }
  const head = git(root, ['rev-parse', 'HEAD']);
  const st = git(root, ['status', '--porcelain', '-z']);
  return { hashes, truncated: truncated || over, head: head ? head.toString().trim() : null, dirty: st ? st.toString('utf8').split('\0').filter(Boolean).map((l) => l.slice(3)).sort() : [] };
}
const allow = (b) => [...new Set([...(b.files?.modify || []), ...(b.files?.create || [])])];
const baseDir = (root, id) => path.join(dirs(root).batches, id, 'baseline');
const readText = (abs) => { try { return fs.readFileSync(abs, 'utf8'); } catch { return ''; } };

export function startBatch(root, id) {
  const rec = loadRecord(root, id);
  if (!rec) return { ok: false, reason: 'unknown-batch' };
  if (!isApproved(root, id)) return { ok: false, reason: 'not-approved' };
  const cur = readJson(dirs(root).marker);
  if (!cur && fs.existsSync(dirs(root).marker)) return { ok: false, reason: 'active-marker-unreadable' }; // never overwrite an unreadable marker
  const bf = rec.batch?.files;
  if (!bf || !Array.isArray(bf.modify) || !Array.isArray(bf.create)) return { ok: false, reason: 'invalid-batch-files' };
  if ([...bf.modify, ...bf.create].some((r) => typeof r !== 'string' || normalizeRel(r) !== r)) return { ok: false, reason: 'invalid-batch-path' };
  if (cur && cur.id !== id) return { ok: false, reason: 'another-batch-active', active: cur.id };
  if (cur) return { ok: false, reason: 'already-active' }; // re-start would overwrite the original baseline
  const snap = snapshot(root);
  if (snap.truncated) return { ok: false, reason: 'snapshot-truncated' }; // an unbounded repo is never certified, so do not start
  const b = rec.batch; const sigs = {}; const present = {};
  for (const rel of b.files.modify) {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs) && fs.lstatSync(abs).isFile()) {
      const dest = path.join(baseDir(root, id), 'files', rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      fs.copyFileSync(abs, dest); fs.chmodSync(dest, 0o600);
      sigs[rel] = extractSignatures(rel, readText(abs)); present[rel] = true;
    } else present[rel] = false;
  }
  for (const rel of b.files.create) present[rel] = fs.existsSync(path.join(root, rel));
  writeJson(path.join(baseDir(root, id), 'snapshot.json'), { ...snap, signatures: sigs, present, startedAt: new Date().toISOString() });
  rec.state = 'active'; rec.sealed = null; saveRecord(root, id, rec);
  writeJson(dirs(root).marker, { id, hash: b.hash, startedAt: new Date().toISOString() });
  return { ok: true, files: Object.keys(snap.hashes).length, truncated: snap.truncated, head: snap.head };
}

// real path of a (possibly not yet existing) target: resolve the deepest existing ancestor, so a root reached through a
// symlink (macOS /var -> /private/var) and a symlinked target dir both compare against realpath(root)
function realTarget(abs) {
  let dir = abs; const rest = [];
  for (;;) {
    try { return path.join(fs.realpathSync(dir), ...rest.reverse()); } catch { /* not there yet */ }
    const up = path.dirname(dir); if (up === dir) return abs;
    rest.push(path.basename(dir)); dir = up;
  }
}

/** PRE-write gate. No active batch -> allowed (normal development unaffected). Unreadable state -> fail closed. */
export function checkWrite(root, target) {
  const m = dirs(root).marker;
  if (!fs.existsSync(m)) return { allowed: true, reason: 'no-active-batch' };
  const marker = readJson(m);
  const rec = marker && ID_RE.test(String(marker.id)) ? loadRecord(root, marker.id) : null;
  if (!rec || !rec.batch || typeof rec.batch !== 'object') return { allowed: false, reason: 'active-batch-unreadable' };
  // an active batch whose stored content no longer matches its approval (re-saved/edited) authorizes nothing
  if (!rec.approval || rec.approval.hash !== batchHash(rec.batch)) return { allowed: false, reason: 'active-batch-not-approved' };
  const rel = normalizeRel(path.relative(fs.realpathSync(root), realTarget(path.resolve(root, String(target)))).split(path.sep).join('/'));
  if (!rel) return { allowed: false, reason: 'outside-root' };
  const b = rec.batch;
  if (!allow(b).includes(rel)) return { allowed: false, reason: 'not-in-batch-allowlist' };
  const c = classifyDetail(rel, loadRegistry(root), { root, depOps: b.depOps, createTests: b.files?.create });
  if (c.class !== 'unprotected') return { allowed: false, reason: `${c.class}:${c.reason}` };
  return { allowed: true, reason: 'in-batch-allowlist' };
}

function loadBaseline(root, id) { return readJson(path.join(baseDir(root, id), 'snapshot.json')); }
function nonDeps(text) { try { const j = JSON.parse(text.replace(/^\uFEFF/, '')); for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) delete j[k]; return j; } catch { return null; } }
function depNames(text) {
  try { const j = JSON.parse(text.replace(/^\uFEFF/, '')); const o = {}; for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) Object.assign(o, Object.fromEntries(Object.entries(j[k] || {}).map(([n, v]) => [`${k}:${n}`, v]))); return o; } catch { return null; }
}

// npm lockfile: direct packages may move only per an approved op; nothing may be removed or gain install scripts.
// Transitive moves are allowed (an approved op legitimately re-resolves them); other lockfile formats are not parsed.
function lockChecks(rel, before, after, ops) {
  const parse = (t) => { try { return JSON.parse(t)?.packages ?? null; } catch { return null; } };
  const a = parse(before); const z = parse(after); const v = [];
  if (a && !z) return [{ type: 'undeclared-dep-change', file: rel, detail: 'lockfile no longer parses' }];
  if (!a || !z) return v;
  const approved = new Map(ops.map((o) => [o.name, String(o.to ?? '')]));
  const direct = new Set(Object.keys({ ...a['']?.dependencies, ...a['']?.devDependencies, ...a['']?.optionalDependencies }));
  for (const [k, pa] of Object.entries(a)) {
    if (!k.startsWith('node_modules/')) continue;
    const name = k.slice(13); const pz = z[k];
    if (!pz) { if (direct.has(name)) v.push({ type: 'integration-removed', file: rel, detail: `lock:${name}` }); continue; }
    if (pa?.version !== pz?.version && direct.has(name) && approved.get(name) !== String(pz?.version)) v.push({ type: 'undeclared-dep-change', file: rel, detail: `lock:${name} ${pa?.version} -> ${pz?.version}` });
  }
  for (const [k, pz] of Object.entries(z)) if (pz?.hasInstallScript && !a[k]?.hasInstallScript) v.push({ type: 'undeclared-dep-change', file: rel, detail: `lock:${k.slice(13)} adds an install script` });
  return v;
}

const COMMENT = /^\s*(?:\/\/|#|\*|\/\*|<!--)/;
const ROUTE = /\b(?:app|router|server)\.(get|post|put|patch|delete|all)\(\s*['"`]([^'"`]+)|@app\.route\(\s*['"]([^'"]+)|\bRoute::(get|post|put|patch|delete)\(\s*['"]([^'"]+)|@(Get|Post|Put|Patch|Delete)Mapping\(\s*(?:value\s*=\s*)?\{?\s*['"]?([^'")}\s]*)/;
const routeKey = (m) => `${(m[1] || m[4] || m[6] || 'any').toLowerCase()} ${m[2] || m[3] || m[5] || m[7] || ''}`;
const routesOf = (t) => { const live = new Set(); const off = new Set(); for (const l of String(t).split('\n')) { const m = ROUTE.exec(l.replace(/^\s*(?:\/\/|#)\s*/, '')); if (m) (COMMENT.test(l) && /^\s*(?:\/\/|#)/.test(l) ? off : live).add(routeKey(m)); } return { live, off }; };
const DISABLED = /\bif\s*\(\s*false\s*\)|\b(?:enabled|enable\w*|\w*feature\w*|\w*flag\w*)["']?\s*[:=]\s*false\b|\bdisabled["']?\s*[:=]\s*true\b/i;
const EARLY = /(?:\bfunction\b[^{\n]*\{|=>\s*\{|\)\s*\{)\s*return\s*;|\bdef\s+\w+\([^)]*\)[^:\n]*:\s*\n\s+return(?:\s+None)?\s*(?:\n|$)/g;
const nameOf = (s) => s.replace(/\(.*$/s, '').replace(/^(?:fn|def|func|function|method|class|type|var|cjs|export|reexport)\s+(?:default\s+)?/, '').trim() || s;
const ASSERT = /\b(?:expect|assert\w*|should)\b\s*[.(]|\bself\.assert\w+\(/g;
const SKIP = /\.skip\b|\bxit\b|\bxdescribe\b|@pytest\.mark\.skip|\bit\.todo\b|\bt\.skip\b/g;
const count = (re, t) => (String(t).match(re) || []).length;
const reqNames = (t) => Object.fromEntries(String(t).split('\n').map((l) => /^\s*([A-Za-z0-9][\w.-]*)/.exec(l)).filter((m) => m && !/^(?:#|-)/.test(m[0].trim())).map((m) => [`requirements:${m[1].toLowerCase()}`, 1]));
/** Deterministic feature-removal heuristics for one modified file -> violations. */
function integrityChecks(rel, before, after, sa, sb) {
  const v = []; const add = (type, extra = {}) => v.push({ type, file: rel, ...extra });
  const gone = (sb || []).filter((s) => !(sa || []).includes(s));
  const names = new Set((sa || []).map(nameOf)); const rem = gone.filter((s) => !names.has(nameOf(s)));
  if (rem.length) add('feature-removed', { removed: rem });
  const rb = routesOf(before); const ra = routesOf(after);
  const lost = [...rb.live].filter((r) => !ra.live.has(r));
  const off = lost.filter((r) => ra.off.has(r)); const del = lost.filter((r) => !ra.off.has(r));
  if (del.length) add('endpoint-removed', { removed: del });
  const bl = new Set(String(before).split('\n').map((l) => l.trim()));
  const added = String(after).split('\n').filter((l) => !bl.has(l.trim()));
  if (off.length || count(EARLY, after) > count(EARLY, before) || added.some((l) => !COMMENT.test(l) && DISABLED.test(l))) add('feature-disabled', off.length ? { routes: off } : {});
  return v;
}

/** POST-write validation by diffing the working tree against the baseline. -> {ok, violations[]} */
export function validateBatch(root, id) {
  const rec = loadRecord(root, id); const base = rec && loadBaseline(root, id);
  if (!rec || !base) return { ok: false, violations: [{ type: 'no-baseline', file: null }] };
  const b = rec.batch; const v = []; const reg = loadRegistry(root);
  const cur = snapshot(root); const al = new Set(allow(b));
  if (base.truncated || cur.truncated) v.push({ type: 'snapshot-truncated', file: null });
  if (base.head !== cur.head) v.push({ type: 'head-changed', file: null });
  for (const op of b.depOps || []) if (isMajorUpgrade(op) && !b.allowMajor) v.push({ type: 'major-upgrade', file: null, detail: `${op.name} ${op.from} -> ${op.to}` });
  const names = new Set([...Object.keys(base.hashes), ...Object.keys(cur.hashes)]);
  const baseDirty = new Set(base.dirty);
  const sealed = {};
  for (const rel of [...names].sort()) {
    const was = base.hashes[rel]; const now = cur.hashes[rel];
    if (was === now) continue;
    const kind = was === undefined ? 'created' : now === undefined ? 'deleted' : 'modified';
    if (!al.has(rel)) { v.push({ type: baseDirty.has(rel) ? 'user-modification-touched' : 'outside-allowlist', file: rel, change: kind }); continue; }
    sealed[rel] = now ?? null;
    if (kind === 'modified' && isTestLike(rel) && base.present[rel]) {
      const tb = readText(path.join(baseDir(root, id), 'files', rel)); const ta = readText(path.join(root, rel));
      if (count(ASSERT, ta) < count(ASSERT, tb) || count(SKIP, ta) > count(SKIP, tb)) v.push({ type: 'test-weakened', file: rel });
    }
    if (kind === 'deleted') { v.push({ type: 'deleted-file', file: rel }); continue; }
    const c = classifyDetail(rel, reg, { root, depOps: b.depOps, createTests: kind === 'created' ? b.files.create : [] });
    // an allowlisted existing test file is protected; an allowlisted new test file passes via createTests
    if (c.class !== 'unprotected' && !(kind === 'created' && c.reason === 'existing-test-file')) { v.push({ type: 'protected-write', file: rel, class: c.class, reason: c.reason }); continue; }
    const abs = path.join(root, rel);
    const bp = path.join(baseDir(root, id), 'files', rel);
    const before = base.present[rel] ? readText(bp) : '';
    const after = readText(abs);
    if (kind === 'modified' && base.signatures[rel]) {
      const sb = base.signatures[rel]; const sa = extractSignatures(rel, after);
      v.push(...integrityChecks(rel, before, after, sa, sb));
      if (JSON.stringify(sb) !== JSON.stringify(sa)) v.push({ type: 'signature-changed', file: rel, removed: sb.filter((s) => !sa.includes(s)), added: sa.filter((s) => !sb.includes(s)) });
    }
    const sup = addedSuppressions(before, after);
    if (sup.length) v.push({ type: 'suppression-added', file: rel, markers: sup });
    if (path.basename(rel).toLowerCase() === 'package.json' && kind === 'modified') {
      const a = depNames(before); const z = depNames(after);
      if (a && !z) v.push({ type: 'undeclared-dep-change', file: rel, detail: 'package.json no longer parses' });
      if (a && z) {
        const ops = new Map((b.depOps || []).map((o) => [o.name, o]));
        // a declared dep op authorizes exactly its declared version change, never a removal (A5: no feature/integration removal)
        for (const k of new Set([...Object.keys(a), ...Object.keys(z)])) if (a[k] !== z[k]) {
          const op = ops.get(k.split(':').slice(1).join(':'));
          if (k in a && !(k in z)) v.push({ type: 'integration-removed', file: rel, detail: k });
          else if (!op) v.push({ type: 'undeclared-dep-change', file: rel, detail: k });
          else if (op.to && String(z[k]).replace(/^(?:\^|~|=|>=|npm:[^@]+@)/, '') !== String(op.to)) v.push({ type: 'undeclared-dep-change', file: rel, detail: `${k} -> ${z[k]} (approved ${op.to})` });
        }
        // anything outside the dependency maps (scripts incl. lifecycle hooks, bin, exports, main) is not a dep op
        if (JSON.stringify(nonDeps(before)) !== JSON.stringify(nonDeps(after))) v.push({ type: 'undeclared-dep-change', file: rel, detail: 'non-dependency fields changed (scripts/exports/...)' });
      }
    }
    if (/(^|\/)(package-lock\.json|npm-shrinkwrap\.json)$/i.test(rel) && kind === 'modified') v.push(...lockChecks(rel, before, after, b.depOps || []));
    if (kind === 'modified' && isRequirementsFile(rel, root)) {
      const a = reqNames(before); const z = reqNames(after);
      for (const k of Object.keys(a)) if (!(k in z)) v.push({ type: 'integration-removed', file: rel, detail: k });
    }
  }
  rec.sealed = sealed; rec.validation = { ok: v.length === 0, violations: v }; saveRecord(root, id, rec); // later rollback detects concurrent edits made after this point
  return { ok: v.length === 0, violations: v };
}

function clearMarker(root, id) {
  const m = readJson(dirs(root).marker);
  if (!m || m.id === id) fs.rmSync(dirs(root).marker, { force: true });
}

/** Restore ONLY batch-owned files. Refuses (restores nothing) when a file changed after the last validation, or when no validation sealed the batch's own edits (needs-validate). */
export function rollbackBatch(root, id) {
  const rec = loadRecord(root, id); const base = rec && loadBaseline(root, id);
  if (!rec || !base) return { ok: false, reason: 'no-baseline', restored: [], conflicts: [] };
  const b = rec.batch; const conflicts = []; const todo = []; const outside = [];
  for (const rel of allow(b)) {
    const abs = path.join(root, rel); const now = hashFile(abs);
    let was = null; try { if (base.present[rel]) was = sha(fs.readFileSync(path.join(baseDir(root, id), 'files', rel))); } catch { return { ok: false, reason: 'baseline-unreadable', restored: [], conflicts: [] }; }
    if ((now ?? null) === was) continue;
    // sealed batch: any change the last validation did not record (incl. a file it saw unchanged) is someone else's edit
    if (rec.sealed && (!(rel in rec.sealed) || (now ?? null) !== rec.sealed[rel])) { conflicts.push({ file: rel, reason: 'changed-after-batch' }); continue; }
    todo.push({ rel, abs, had: Boolean(base.present[rel]) });
  }
  const cur = snapshot(root); const al = new Set(allow(b));
  for (const rel of Object.keys({ ...base.hashes, ...cur.hashes })) if (!al.has(rel) && base.hashes[rel] !== cur.hashes[rel]) outside.push(rel);
  // no seal => batch edits cannot be told apart from user edits: refuse until `validate` records them
  if (!rec.sealed && todo.length) return { ok: false, reason: 'needs-validate', restored: [], conflicts: todo.map((t) => ({ file: t.rel, reason: 'unsealed-change' })) };
  if (conflicts.length) return { ok: false, reason: 'conflict', restored: [], conflicts, untouchedOutside: outside };
  const restored = []; const errors = []; const saved = path.join(dirs(root).batches, id, 'rollback-saved');
  for (const t of todo) {
    // path-level seals cannot prove who wrote a sealed change: keep the pre-rollback content recoverable, never destroy it
    let ls = null; try { ls = fs.lstatSync(t.abs); } catch (e) { if (e?.code !== 'ENOENT') { errors.push({ file: t.rel, reason: `lstat-failed:${e?.code || 'error'}` }); continue; } }
    if (ls?.isSymbolicLink()) { try { fs.rmSync(t.abs, { force: true }); } catch (e) { errors.push({ file: t.rel, reason: `symlink-remove-failed:${e?.code || 'error'}` }); continue; } } // never write through a link planted at an owned path
    if (fs.existsSync(t.abs)) { const dst = path.join(saved, t.rel); fs.mkdirSync(path.dirname(dst), { recursive: true, mode: 0o700 }); fs.copyFileSync(t.abs, dst); fs.chmodSync(dst, 0o600); }
    if (t.had) { fs.mkdirSync(path.dirname(t.abs), { recursive: true }); fs.copyFileSync(path.join(baseDir(root, id), 'files', t.rel), t.abs); } else fs.rmSync(t.abs, { force: true });
    restored.push(t.rel);
  }
  if (errors.length) return { ok: false, reason: 'rollback-error', restored, conflicts: [], errors, untouchedOutside: outside, ...(restored.length ? { savedCopies: path.relative(root, saved).split(path.sep).join('/') } : {}) };
  rec.state = 'rolled-back'; saveRecord(root, id, rec); clearMarker(root, id);
  return { ok: true, restored, conflicts: [], untouchedOutside: outside, ...(restored.length ? { savedCopies: path.relative(root, saved).split(path.sep).join('/') } : {}) };
}

/** verify: {ok, functionalOk}. Both security and functional evidence are required. A failed batch stays active for rollback (never auto-rolled back). */
export function completeBatch(root, id, { verify } = {}) {
  const st = loadRecord(root, id)?.state;
  if (st === 'rolled-back' || st === 'complete') return { outcome: 'REMEDIATION_BATCH_INVALID', violations: [{ type: 'batch-not-active', file: null, detail: st }] };
  const val = validateBatch(root, id);
  const vf = verify && typeof verify === 'object' ? verify : { ok: verify === true };
  const rec = loadRecord(root, id); if (rec) { rec.verify = { ok: vf.ok === true, functionalOk: vf.functionalOk ?? null }; saveRecord(root, id, rec); }
  if (!val.ok) return { outcome: 'REMEDIATION_BATCH_INVALID', violations: val.violations };
  if (vf.functionalOk === false) return { outcome: 'REMEDIATION_BATCH_INVALID', violations: [{ type: 'functional-regression', file: null }], recommend: 'batch rollback' };
  if (vf.ok !== true) return { outcome: 'REMEDIATION_BATCH_UNVERIFIED', violations: [], reason: 'security-verify-failed' };
  if (vf.functionalOk !== true) return { outcome: 'REMEDIATION_BATCH_UNVERIFIED', violations: [], reason: 'functional-evidence-missing' };
  rec.state = 'complete'; rec.completedAt = new Date().toISOString(); saveRecord(root, id, rec);
  clearMarker(root, id);
  return { outcome: 'REMEDIATION_BATCH_COMPLETE', violations: [] };
}
/** Stored validation/verify evidence of a batch, shaped for the gate. */
export function batchEvidence(root, id) {
  const r = loadRecord(root, id);
  return r && r.state !== 'rolled-back' ? { validation: r.validation, verify: r.verify } : {};
}
