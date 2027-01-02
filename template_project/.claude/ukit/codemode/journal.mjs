// Code Mode operation journal: per-session, append-only JSONL, one atomic write per line (O_APPEND), torn-tail tolerant.
// It records ONLY ids, states, classes, tool names, relative targets or sha256 digests and short redacted evidence — never
// payloads or program source. An operation whose outcome is UNKNOWN is never turned into success without probe evidence,
// and reconcile never replays anything.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { OP_CLASSES, OP_STATES } from './contracts.mjs';
import { storageDir } from './policy.mjs';
import { ownIdentity, ownerState, withFileLock } from './filelock.mjs';
import { redactText } from '../runtime/sensitive-value-scanner.mjs';

export const JOURNAL_SEGMENT_BYTES = 1024 * 1024;
const STATES = new Set(Object.values(OP_STATES));
const CLASSES = new Set(Object.values(OP_CLASSES));
const UNRESOLVED = new Set(['NOT_STARTED', 'AUTHORIZED', 'DISPATCHED', 'UNKNOWN']);
const DURABLE = new Set(['AUTHORIZED', 'DISPATCHED', 'UNKNOWN']); // fsync before an effect can start
const NO_EFFECT = new Set(['pure', 'read-only']);

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');

/** Session ids become file names: no traversal, no separators, stable and collision-free (a hash marks any rewrite). */
export function safeSessionId(sessionId) {
  const raw = String(sessionId ?? '');
  let s = raw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_').slice(0, 64);
  if (!s || s !== raw || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = `${s || 'session'}-${sha(raw).slice(0, 10)}`;
  return s;
}
export const journalDir = (projectRoot) => path.join(storageDir(projectRoot), 'journal');
export const journalFile = (projectRoot, sessionId) => path.join(journalDir(projectRoot), `${safeSessionId(sessionId)}.jsonl`);

function cleanTarget(t) {
  if (t == null) return {};
  const v = String(t);
  if (/^(?:sha256:)?[a-f0-9]{16,64}$/.test(v)) return { digest: v.replace(/^sha256:/, '') };
  const rel = v.replace(/\\/g, '/');
  if (rel.length <= 260 && !path.isAbsolute(v) && !/^[A-Za-z]:/.test(rel) && !rel.split('/').includes('..') && !/[\0\r\n]/.test(rel) && !redactText(rel).redacted) return { target: rel };
  return { digest: sha(v).slice(0, 32) };
}
function cleanEvidence(e) {
  if (e == null) return undefined;
  if (typeof e === 'string') return redactText(e.slice(0, 120)).text.replace(/\bBearer\s+[A-Za-z0-9._~+\/=-]{8,}/gi, 'Bearer <redacted>').replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]*)?/g, '<jwt-redacted>');
  return `sha256:${sha(JSON.stringify(e)).slice(0, 16)}`;
}

function parseLines(raw) {
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && typeof r === 'object' && typeof r.op === 'string' && STATES.has(r.state)) out.push(r); } catch { /* torn or corrupt line */ }
  }
  return out;
}
/** Latest record per op (file order wins: the journal is append-only). Insertion order = first appearance. */
function fold(records) {
  const ops = new Map();
  for (const r of records) {
    const prev = ops.get(r.op);
    ops.set(r.op, prev ? { ...prev, ...r, first: prev.first ?? prev.t } : { ...r, first: r.t });
  }
  return ops;
}
function readFolded(file) {
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { /* absent */ }
  return fold(parseLines(raw));
}

// Regression guard: resolved states do not go back to earlier ones (except SUCCEEDED -> VERIFIED, and UNKNOWN -> resolved).
function legal(from, to) {
  if (!from || from === to) return true;
  if (UNRESOLVED.has(from)) return from !== 'DISPATCHED' || to !== 'NOT_STARTED' && to !== 'AUTHORIZED';
  return from === 'SUCCEEDED' && to === 'VERIFIED';
}

function appendLine(file, obj, durable) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'a+');
  try {
    const { size } = fs.fstatSync(fd);
    let lead = '';
    if (size > 0) { const b = Buffer.alloc(1); if (fs.readSync(fd, b, 0, 1, size - 1) === 1 && b[0] !== 0x0a) lead = '\n'; } // torn tail: keep the new record on its own line
    const buf = Buffer.from(`${lead}${JSON.stringify(obj)}\n`);
    fs.writeSync(fd, buf);
    if (durable) fs.fsyncSync(fd);
    return { before: size, after: size + buf.length };
  } finally { fs.closeSync(fd); }
}

/**
 * Rewrite keeping one (latest) line per op: every unresolved op always survives; the newest resolved ones fill the rest.
 * Runs under the same per-file lock every append takes, so a concurrent append can neither be lost to the rename nor interleave.
 */
export function compactJournal(file, { cap = JOURNAL_SEGMENT_BYTES } = {}) {
  return withFileLock(file, () => compactLocked(file, cap));
}
function compactLocked(file, cap) {
  const ops = [...readFolded(file).values()];
  const line = (o) => { const { first, ...r } = o; return JSON.stringify(r); };
  const keep = ops.filter((o) => UNRESOLVED.has(o.state));
  let size = keep.reduce((n, o) => n + line(o).length + 1, 0);
  const resolved = ops.filter((o) => !UNRESOLVED.has(o.state)).reverse();
  const kept = new Set(keep.map((o) => o.op));
  for (const o of resolved) { const n = line(o).length + 1; if (size + n > cap / 2) break; size += n; kept.add(o.op); }
  const body = ops.filter((o) => kept.has(o.op)).map((o) => `${line(o)}\n`).join('');
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, body); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
  return { kept: kept.size, dropped: ops.length - kept.size };
}

export function openJournal({ projectRoot, sessionId, executionId = null, trackOwner = false, segmentBytes = JOURNAL_SEGMENT_BYTES, now = () => Date.now() }) {
  const file = journalFile(projectRoot, sessionId);
  let view = null; let stamp = '';
  const sig = () => { try { const s = fs.statSync(file); return `${s.size}:${s.mtimeMs}`; } catch { return ''; } };
  const current = () => { const s = sig(); if (!view || s !== stamp) { view = readFolded(file); stamp = s; } return view; };
  let closed = false;
  const own = trackOwner ? (() => { const i = ownIdentity(); return { pid: i.pid, start: i.start ?? null }; })() : null; // who runs this execution, so reconcile can prove it dead

  return {
    file,
    record(opId, { state, class: opClass = 'external', tool = null, targetDigest = null, evidence, dependsOn } = {}) {
      if (closed) return { ok: false, reason: 'closed' };
      if (typeof opId !== 'string' || !opId || opId.length > 128) throw new TypeError('journal: bad opId');
      if (!STATES.has(state)) throw new TypeError(`journal: bad state ${state}`);
      const prev = current().get(opId);
      if (!legal(prev?.state, state)) return { ok: false, reason: 'regress', from: prev.state };
      const rec = {
        v: 1, t: now(), exec: executionId, ...(own ? { own } : {}), op: opId, state, class: CLASSES.has(opClass) ? opClass : 'external',
        ...(tool ? { tool: String(tool).slice(0, 80) } : {}), ...cleanTarget(targetDigest),
        ...(evidence !== undefined ? { evidence: cleanEvidence(evidence) } : {}),
        ...(Array.isArray(dependsOn) && dependsOn.length ? { deps: dependsOn.slice(0, 16).map(String) } : {}),
      };
      let wrote;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        wrote = withFileLock(file, () => {
          if (fs.existsSync(file) && fs.statSync(file).size >= segmentBytes) compactLocked(file, segmentBytes);
          const stampBefore = sig();
          return { stampBefore, ...appendLine(file, rec, DURABLE.has(state) && rec.class !== 'read-only' && rec.class !== 'pure') }; // a read has no effect to recover: no fsync
        });
      } catch (e) { return { ok: false, reason: 'io', error: e?.code || 'io' }; }
      // Keep the folded view when the file grew by exactly our record (nobody else wrote): re-reading it per record is quadratic.
      const grown = sig();
      if (view && stamp === wrote.stampBefore && grown.startsWith(`${wrote.after}:`)) {
        const prev = view.get(opId);
        view.set(opId, prev ? { ...prev, ...rec, first: prev.first ?? prev.t } : { ...rec, first: rec.t });
        stamp = grown;
      } else view = null;
      return { ok: true, record: rec };
    },
    get(opId) { const o = current().get(opId); return o ? { ...o } : null; },
    unresolved() { return [...current().values()].filter((o) => UNRESOLVED.has(o.state)).map((o) => ({ ...o })); },
    list() { return [...current().values()].map((o) => ({ ...o })); },
    close() { closed = true; view = null; },
  };
}

/**
 * Settle operations a crashed run left behind. `probe(op)` (sync or async) -> 'SUCCEEDED' | 'FAILED_BEFORE_EFFECT' | 'UNKNOWN'.
 * `requireDeadOwner` (what a run uses): settle only ops whose recorded owner process (pid + start identity) is provably gone (records without an owner, written outside a run, are settled as before).
 * Nothing is ever replayed. Without probe evidence a DISPATCHED op becomes UNKNOWN, never SUCCEEDED.
 * An op that never reached DISPATCHED cannot have had an effect (the record precedes the effect) and is CANCELLED.
 */
export async function reconcileSession({ projectRoot, sessionId, probe = null, exceptExecutionId = null, requireDeadOwner = false, ownerProbe = null }) {
  const j = openJournal({ projectRoot, sessionId, executionId: null });
  const result = { resolved: [], unknown: [], untouched: 0, blocked: [] };
  const settle = async (op) => {
    let next; let evidence;
    if (op.state === 'NOT_STARTED' || op.state === 'AUTHORIZED') { next = 'CANCELLED'; evidence = 'crash-before-dispatch'; }
    else if (NO_EFFECT.has(op.class)) { next = 'FAILED_BEFORE_EFFECT'; evidence = 'no-effect-class'; }
    else if (typeof probe === 'function') {
      let verdict = 'UNKNOWN';
      try { verdict = await probe({ ...op }); } catch { verdict = 'UNKNOWN'; }
      next = verdict === 'SUCCEEDED' || verdict === 'FAILED_BEFORE_EFFECT' ? verdict : 'UNKNOWN';
      evidence = `probe:${next}`;
    } else { next = 'UNKNOWN'; evidence = 'no-probe'; }
    if (next === op.state) { result.unknown.push(op.op); return false; }
    const r = j.record(op.op, { state: next, class: op.class, tool: op.tool, targetDigest: op.target ?? op.digest, evidence });
    if (!r.ok) { result.untouched += 1; return false; }
    (next === 'UNKNOWN' ? result.unknown : result.resolved).push(next === 'UNKNOWN' ? op.op : { op: op.op, state: next });
    return next !== 'UNKNOWN';
  };
  // An operation that depends on one still unresolved is never settled on its own: its premise is unverified, so it stays
  // unresolved (reported in `blocked`) until the dependency is resolved by evidence. Dependencies settle first (fixpoint).
  const mine = [];
  for (const op of j.unresolved()) {
    if (exceptExecutionId && op.exec === exceptExecutionId) { result.untouched += 1; continue; }
    // Concurrent runs of one session share this journal: an op belongs to a live run unless its owner is provably dead (or unknown = not provable).
    if (requireDeadOwner && op.own) { const st = ownerState(op.own, ownerProbe); if (st !== 'dead' && st !== 'reused') { result.untouched += 1; continue; } } // no `own` = written outside a run (legacy/tooling): not attributable to a live run
    mine.push(op);
  }
  const open = new Set(j.unresolved().map((o) => o.op));
  let queue = mine;
  for (let progress = true; progress && queue.length;) {
    progress = false;
    const later = [];
    for (const op of queue) {
      if (Array.isArray(op.deps) && op.deps.some((d) => d !== op.op && open.has(d))) { later.push(op); continue; }
      progress = true;
      if (await settle(op)) open.delete(op.op);
    }
    queue = later;
  }
  for (const op of queue) { result.blocked.push(op.op); result.untouched += 1; }
  j.close();
  return result;
}

const MAX_PROBE_BYTES = 8 * 1024 * 1024;
/**
 * Real filesystem probe for reconcileSession: what state is a write target in now? Looks only at the target the journal recorded
 * (a project-relative path; absolute/`..` targets were never journaled) with stat + sha256, and compares it with the digests the
 * broker journaled before dispatching (`write;content=<sha16>;expect=<sha16|none>`). Reads never reach a probe (no-effect class).
 * -> 'SUCCEEDED' (target holds the intended content) | 'FAILED_BEFORE_EFFECT' (target is still as it was before) | 'UNKNOWN'.
 */
export function createFsProbe(projectRoot) {
  return (op) => {
    try {
      const m = /^write;content=([0-9a-f]{16});expect=([0-9a-f]{16}|none)(?:;.*)?$/.exec(String(op.evidence ?? ''));
      if (!m || !op.target) return 'UNKNOWN';
      if (op.class && op.class !== 'idempotent-write') return 'UNKNOWN'; // the file is evidence only for a write whose whole effect is that file
      const abs = path.resolve(projectRoot, op.target);
      const rel = path.relative(path.resolve(projectRoot), abs);
      if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return 'UNKNOWN';
      let st;
      try { st = fs.lstatSync(abs); } catch (e) { return e?.code === 'ENOENT' && m[2] === 'none' ? 'FAILED_BEFORE_EFFECT' : 'UNKNOWN'; }
      if (!st.isFile() || st.size > MAX_PROBE_BYTES) return 'UNKNOWN'; // a symlink, directory or huge file is never trusted
      const digest = createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 16);
      if (digest === m[1]) return 'SUCCEEDED';
      if (m[2] !== 'none' && digest === m[2]) return 'FAILED_BEFORE_EFFECT';
      return 'UNKNOWN'; // someone else changed it: we cannot tell whether our write ran
    } catch { return 'UNKNOWN'; }
  };
}
