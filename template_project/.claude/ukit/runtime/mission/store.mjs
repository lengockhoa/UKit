// Mission store (WP1). Contract, for other workers:
//   Root: <projectRoot>/.ukit/storage/mission/ ; per mission: <mid>/{journal*.jsonl,events*.jsonl,
//   graph.json,meta.json,pending.jsonl,claims/}. Journal/event segments are append-only and NEVER deleted.
//   Every function fails safe (returns null/false/[]/{ok:false}) and never throws.
//
//   missionRoot(projectRoot) / missionDir(projectRoot, mid)
//   ensureMission({projectRoot, sessionKey}) -> {missionId, created} | null      (active.json selection)
//   readActive(projectRoot) -> object
//   appendJsonlSync(base, obj, {maxBytes}) -> bool          append+fsync, rotates base.jsonl -> base.NNNN.jsonl at 4 MiB
//   readJsonl(base) -> object[]                             all segments in order; torn/corrupt lines skipped
//   rechunkOversizedSegments(base,{maxBytes}) / maintainMissionLocked(root,mid) / needsRechunk(base)  split pre-cap huge segments
//   repairTornTail(base) -> bool                            truncates a partial last line of the live segment
//   claimPromptId(projectRoot, mid) -> "P-n"                lock-free, unique (O_EXCL claim files)
//   withMissionLock(projectRoot, mid, fn, {deadlineMs=600}) -> {ok, value} | {ok:false, reason}
//   appendEvent(projectRoot, mid, {kind, dedupeKey, ref, data, sessionKey, engine, hostTs}, {locked}) -> {ok, event, duplicate}
//        seq assigned under the lock; id=sha1(kind|dedupeKey); dedupe ring of 512 ids; on lock timeout the event
//        goes to pending.jsonl (cap 500, oldest dropped) and {ok:false, spooled:true} is returned.
//   drainSpool(projectRoot, mid) -> number of events applied (call under no lock; takes it itself)
//   readEvents(projectRoot, mid, sinceSeq=0) -> events with seq > sinceSeq, sorted by seq, de-duplicated by id
//   readEventsTail(projectRoot, mid, sinceSeq) -> {events, anchorSeq, anchorId}   cheap tail read for incremental folds
//   readSnapshot(projectRoot, mid) / writeSnapshot(projectRoot, mid, obj) -> graph.json (atomic tmp+rename)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { withAsyncLock } from '../async-lock.mjs';

export const SEGMENT_MAX_BYTES = 4 * 1024 * 1024;
export const DEDUPE_RING = 512;
export const SPOOL_CAP = 500;

export function missionRoot(projectRoot) {
  return path.join(String(projectRoot || process.cwd()), '.ukit', 'storage', 'mission');
}
export function missionDir(projectRoot, mid) {
  return path.join(missionRoot(projectRoot), String(mid).replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^\.+$/, '_'));
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJsonAtomic(file, obj, { sync = true } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, JSON.stringify(obj)); if (sync) fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

// Session keys are host-derived and stored RAW. Per-session maps are null-prototype objects so
// 'constructor' / '__proto__' are ordinary own keys (legacy files with raw keys read back unchanged).
export const reservedSafe = (k) => k;
export const nullMap = (o) => Object.assign(Object.create(null), o && typeof o === 'object' && !Array.isArray(o) ? o : {});

export function readActive(projectRoot) {
  const a = readJson(path.join(missionRoot(projectRoot), 'active.json'), { v: 1, activeMissionId: null, sessions: {} });
  if (a && typeof a === 'object') a.sessions = nullMap(a.sessions);
  return a;
}

// V5-09: the requirement and prompt a session works for, kept next to the mission so that other stores (execution ledger,
// Stop continuation) can carry the reference without loading the graph.
const scopeFile = (projectRoot, missionId, sessionKey) => path.join(missionDir(projectRoot, missionId), `scope-${reservedSafe(sessionKey || 'default')}.json`);
export function writeScopeRef(projectRoot, { missionId, sessionKey, promptId, requirements = [], tasks = [] }) {
  try { writeJsonAtomic(scopeFile(projectRoot, missionId, sessionKey), { missionId, promptId, requirements: requirements.slice(0, 20), tasks: tasks.slice(0, 20) }); } catch { /* advisory */ }
}
/** `{ missionId, promptId, requirements, tasks }` of the session's latest work order, or null. Never throws. */
export function readScopeRef(projectRoot, sessionKey) {
  try {
    const mid = readActive(projectRoot).sessions[reservedSafe(sessionKey || 'default')]?.missionId;
    const s = mid ? readJson(scopeFile(projectRoot, mid, sessionKey), null) : null;
    return s?.missionId === mid && s.promptId ? s : null;
  } catch { return null; }
}

/** What governs the session's current work: `{ playbook, taskType, mode, policy }`, each only when known. Never throws. */
export function readGoverning(projectRoot, missionId, sessionKey) {
  const out = {};
  const put = (k, v) => { if (typeof v === 'string' && v) out[k] = v.slice(0, 60); };
  put('playbook', readJson(path.join(missionDir(projectRoot, missionId), 'playbook-active.json'), null)?.id);
  const side = `${String(sessionKey || 'default').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`;
  const route = readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', side), null)?.routeSummary;
  put('taskType', route?.executionContract?.taskKind); put('mode', route?.executionMode); put('policy', route?.executionContract?.verificationPolicy);
  return out;
}

// active.json is one file shared by every session: its read-modify-write is serialized across processes. A holder that
// died is taken over after 10s; a lock that cannot be had within 2s does not block the caller, and one that cannot be
// made at all (read-only or missing store) is not waited for. `optional`: a write the caller can do without waits a moment
// and is dropped when the lock stays busy.
const OPTIONAL_LOCK_MS = 150;
function withActiveLock(projectRoot, fn, { optional = false } = {}) {
  const lock = path.join(missionRoot(projectRoot), 'active.lock');
  const nap = new Int32Array(new SharedArrayBuffer(4));
  let held = false;
  try { fs.mkdirSync(path.dirname(lock), { recursive: true }); } catch { /* the write below reports it */ }
  for (const until = Date.now() + (optional ? OPTIONAL_LOCK_MS : 2000); !held && Date.now() < until;) {
    try { fs.mkdirSync(lock); held = true; } catch (e) {
      // Windows answers EPERM/EACCES/EBUSY for a folder that is just being removed: only there is it worth another try.
      if (e?.code !== 'EEXIST' && !(process.platform === 'win32' && /^(?:EPERM|EACCES|EBUSY)$/.test(e?.code))) break;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10_000) fs.rmdirSync(lock); } catch { /* just released */ }
      Atomics.wait(nap, 0, 0, 5);
    }
  }
  if (optional && !held) return null;
  try { return fn(); } finally { if (held) { try { fs.rmdirSync(lock); } catch { /* taken over */ } } }
}

/** Apply `change(active)` to active.json as it is now and write it unless `change` returns false. */
export function updateActive(projectRoot, change, options) {
  return withActiveLock(projectRoot, () => {
    const active = readActive(projectRoot);
    active.v = 1;
    active.sessions = nullMap(active.sessions);
    if (change(active) !== false) writeJsonAtomic(path.join(missionRoot(projectRoot), 'active.json'), active);
    return active;
  }, options);
}

export function ensureMission({ projectRoot, sessionKey } = {}) {
  try {
    const key = reservedSafe(sessionKey || 'default');
    // V5-08: a session already bound to a mission keeps it, so its prompts (an owner STOP above all) are journaled in the
    // same mission the session map and the STOP gate read; only an unbound session joins the active mission.
    const bound = readActive(projectRoot).sessions[key]?.missionId;
    if (bound && fs.existsSync(missionDir(projectRoot, bound))) return { missionId: bound, created: false };
    let mid = null;
    let created = false;
    updateActive(projectRoot, (active) => {
      if (!active.activeMissionId) {
        active.activeMissionId = `M-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
        created = true;
        // V5-08 #198: the mission records the project root it was created in, so restore in a copied/relocated tree (or a
        // store reused by another project) reports "repository root differs" before any write. Older stores have none: no check.
        try { active.repoRoot = fs.realpathSync(projectRoot); } catch { active.repoRoot = path.resolve(String(projectRoot)); }
      }
      const own = active.sessions[key]?.missionId;
      mid = own && fs.existsSync(missionDir(projectRoot, own)) ? own : active.activeMissionId;
      fs.mkdirSync(missionDir(projectRoot, mid), { recursive: true });
      if (!created && own === mid) return false;
      active.sessions[key] = { ...(active.sessions[key] || {}), missionId: mid, lastSeq: active.sessions[key]?.lastSeq || 0 };
      return true;
    });
    return { missionId: mid, created };
  } catch { return null; }
}

function segmentFiles(base) {
  const dir = path.dirname(base);
  const stem = path.basename(base);
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const rotated = names.filter((n) => n.startsWith(`${stem}.`) && /\.\d{4}\.jsonl$/.test(n)).sort();
  const out = rotated.map((n) => path.join(dir, n));
  if (names.includes(`${stem}.jsonl`)) out.push(`${base}.jsonl`);
  return out;
}

function rotate(base) {
  const live = `${base}.jsonl`;
  for (let i = segmentFiles(base).length; i < 100000; i += 1) {
    const target = `${base}.${String(i).padStart(4, '0')}.jsonl`;
    try { fs.linkSync(live, target); fs.unlinkSync(live); return; } catch (e) {
      if (e.code === 'EEXIST') continue;
      // No hard links here (exFAT, FAT, some network mounts): take the name with an exclusive create, then rename over our
      // own empty file, so two writers can never put their segments under one name.
      try { fs.closeSync(fs.openSync(target, 'wx')); } catch (claim) { if (claim.code === 'EEXIST') continue; return; }
      try { fs.renameSync(live, target); } catch { try { fs.unlinkSync(target); } catch { /* an empty segment reads as nothing */ } }
      return;
    }
  }
}

// True when a crash left the last line unterminated: a record appended straight after it is glued to it and lost.
function tornTail(fd) {
  const { size } = fs.fstatSync(fd); const last = Buffer.alloc(1);
  return size > 0 && fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 0x0a;
}

export function appendJsonlSync(base, obj, { maxBytes = SEGMENT_MAX_BYTES, raw = false } = {}) {
  try {
    fs.mkdirSync(path.dirname(base), { recursive: true });
    const live = `${base}.jsonl`;
    try { if (fs.statSync(live).size >= maxBytes) rotate(base); } catch { /* absent */ }
    const fd = fs.openSync(live, 'a+');
    try { fs.writeSync(fd, `${tornTail(fd) ? '\n' : ''}${raw ? obj : JSON.stringify(obj)}\n`); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    return true;
  } catch { return false; }
}

// ---- Re-chunking of oversized EXISTING segments (written before the 4 MiB cap existed) ----
// Numbering: segments are base.NNNN.jsonl sorted by name and `rotate` takes index = count, so the set must stay
// contiguous. Splitting segment i into k chunks therefore shifts every later rotated segment up by k-1 (renames only).
// Crash safety: (1) chunks are streamed to `base.rechunk-N.tmp` and fsynced (invisible to readers: not *.NNNN.jsonl);
// (2) an intent marker `base.rechunk.json` listing every rename {from,to} is written atomically; (3) the renames run in
// DESCENDING target order (a target is never an unmoved source), each idempotent (missing `from` = already done);
// (4) marker removed. Any later call finishes a leftover marker (roll-forward) or drops orphan tmps (no marker =
// nothing was swapped; originals untouched). Callers hold the mission lock that serialises mission writers; a segment
// whose size/mtime changed between split and swap aborts the run before the marker is written.
const segName = (base, i) => `${base}.${String(i).padStart(4, '0')}.jsonl`;
const markerFile = (base) => `${base}.rechunk.json`;
const tmpNames = (base) => { try { return fs.readdirSync(path.dirname(base)).filter((n) => n.startsWith(`${path.basename(base)}.rechunk-`) && n.endsWith('.tmp')).map((n) => path.join(path.dirname(base), n)); } catch { return []; } };

function fsyncDir(dir) { try { const fd = fs.openSync(dir, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch { /* best effort (Windows) */ } }

function writeMarker(base, ops) {
  const mf = markerFile(base); const tmp = `${mf}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, JSON.stringify({ v: 1, ops })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, mf);
}

function finishSwap(base) {
  const mf = markerFile(base);
  let m; try { m = JSON.parse(fs.readFileSync(mf, 'utf8')); } catch { return false; }
  // Ops run in descending target order, so done ops form a prefix. The marker is rewritten (atomic) with the remaining
  // ops after EACH rename: re-running a done op could otherwise move a later op's freshly written target again.
  const ops = m.ops || [];
  for (let i = 0; i < ops.length; i += 1) {
    const from = path.join(path.dirname(base), ops[i].from); const to = path.join(path.dirname(base), ops[i].to);
    if (from !== to && fs.existsSync(from)) fs.renameSync(from, to);
    if (i + 1 < ops.length) writeMarker(base, ops.slice(i + 1));
  }
  fsyncDir(path.dirname(base));
  fs.unlinkSync(mf);
  return true;
}

// Stat-only: is there anything to do for this base (leftover marker/tmps, or a segment above the cap)?
export function needsRechunk(base, { maxBytes = SEGMENT_MAX_BYTES } = {}) {
  try {
    if (fs.existsSync(markerFile(base)) || tmpNames(base).length) return true;
    return segmentFiles(base).some((f) => fs.statSync(f).size > maxBytes);
  } catch { return false; }
}

// Splits one file into chunk files (line boundaries, byte-exact, a line larger than maxBytes stays alone).
function splitToTmp(file, base, maxBytes, counter) {
  const chunks = []; const fd = fs.openSync(file, 'r');
  let out = null; let outSize = 0; let carry = Buffer.alloc(0);
  const open = () => { const name = `${base}.rechunk-${counter.n++}.tmp`; out = { name, fd: fs.openSync(name, 'w') }; outSize = 0; chunks.push(name); };
  const close = () => { if (out) { fs.fsyncSync(out.fd); fs.closeSync(out.fd); out = null; } };
  const put = (buf) => { if (out && outSize > 0 && outSize + buf.length > maxBytes) close(); if (!out) open(); fs.writeSync(out.fd, buf); outSize += buf.length; };
  try {
    const block = Buffer.alloc(1024 * 1024); let n;
    while ((n = fs.readSync(fd, block, 0, block.length, null)) > 0) {
      let buf = carry.length ? Buffer.concat([carry, block.subarray(0, n)]) : Buffer.from(block.subarray(0, n));
      let start = 0; let nl;
      while ((nl = buf.indexOf(0x0a, start)) >= 0) { put(buf.subarray(start, nl + 1)); start = nl + 1; }
      carry = buf.subarray(start);
    }
    if (carry.length) put(carry); // torn tail without newline, kept as-is
  } finally { fs.closeSync(fd); close(); }
  return chunks;
}

export function rechunkOversizedSegments(base, { maxBytes = SEGMENT_MAX_BYTES } = {}) {
  const res = { changed: false, split: 0, recovered: false };
  try {
    if (fs.existsSync(markerFile(base))) { finishSwap(base); res.recovered = true; res.changed = true; }
    else for (const t of tmpNames(base)) { try { fs.unlinkSync(t); res.recovered = true; } catch { /* ignore */ } }
    if (!Number.isFinite(maxBytes) || maxBytes < 1) return res;
    const live = `${base}.jsonl`;
    try { if (fs.statSync(live).size > maxBytes) { rotate(base); res.changed = true; } } catch { /* no live */ }
    const dir = path.dirname(base);
    const segs = segmentFiles(base).filter((f) => f !== live);
    const stats = segs.map((f) => fs.statSync(f));
    if (!stats.some((st) => st.size > maxBytes)) return res;
    const counter = { n: 0 }; const plan = []; // plan[i] = old name or array of tmp chunk names
    let total = 0;
    for (let i = 0; i < segs.length; i += 1) {
      if (stats[i].size > maxBytes) { const ch = splitToTmp(segs[i], base, maxBytes, counter); plan.push(ch); total += ch.length; res.split += 1; } else { plan.push(segs[i]); total += 1; }
    }
    if (total > 9999) { for (const t of tmpNames(base)) fs.unlinkSync(t); res.split = 0; return res; }
    fsyncDir(dir);
    // Changed underneath us (an unlocked writer appended to a rotated file): abandon, originals untouched.
    for (let i = 0; i < segs.length; i += 1) { const st = fs.statSync(segs[i]); if (st.size !== stats[i].size || st.mtimeMs !== stats[i].mtimeMs) { for (const t of tmpNames(base)) fs.unlinkSync(t); res.split = 0; return res; } }
    const ops = []; let k = 0;
    for (const item of plan) for (const from of (Array.isArray(item) ? item : [item])) { ops.push({ from: path.basename(from), to: path.basename(segName(base, k)) }); k += 1; }
    ops.reverse(); // descending target order
    writeMarker(base, ops); fsyncDir(dir);
    finishSwap(base);
    res.changed = true;
  } catch { /* fail safe: a leftover marker/tmps is resolved by the next call */ }
  return res;
}

const MAINT_BASES = ['events', 'journal', 'graph-archive'];
// Sync, caller holds the mission lock. Stat-only when nothing is oversized.
export function maintainMissionLocked(projectRoot, mid, opts = {}) {
  const out = [];
  try {
    const dir = missionDir(projectRoot, mid);
    for (const b of MAINT_BASES) {
      const base = path.join(dir, b);
      if (needsRechunk(base, opts)) { const r = rechunkOversizedSegments(base, opts); if (r.changed || r.split) out.push({ base: b, ...r }); }
    }
  } catch { /* fail safe */ }
  return out;
}

export function readJsonl(base) {
  const out = [];
  for (const f of segmentFiles(base)) {
    let raw = '';
    try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch { /* torn or corrupt line: skip */ }
    }
  }
  return out;
}

export function repairTornTail(base) {
  try {
    const live = `${base}.jsonl`;
    // One byte decides; the whole segment (up to 4 MiB) is read only when there is something to cut.
    const fd = fs.openSync(live, 'r');
    try { if (!tornTail(fd)) return false; } finally { fs.closeSync(fd); }
    const buf = fs.readFileSync(live);
    const cut = buf.lastIndexOf(0x0a) + 1;
    fs.truncateSync(live, cut);
    return true;
  } catch { return false; }
}

// Highest P-n recorded in the journal. Prompt ids grow with journal order, so only the newest non-empty segment is
// read (bounded by SEGMENT_MAX_BYTES); used once, when the claims directory holds no marker.
function lastJournalPromptNum(projectRoot, mid) {
  const files = segmentFiles(path.join(missionDir(projectRoot, mid), 'journal'));
  for (let i = files.length - 1; i >= 0; i -= 1) {
    let raw = '';
    try { raw = fs.readFileSync(files[i], 'utf8'); } catch { continue; }
    let max = 0;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try { const p = JSON.parse(line); max = Math.max(max, Number(String(p?.promptId ?? '').replace(/\D/g, '')) || 0); } catch { /* torn line */ }
    }
    if (max > 0) return max;
  }
  return 0;
}

export function claimPromptId(projectRoot, mid) {
  const dir = path.join(missionDir(projectRoot, mid), 'claims');
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  try { for (const f of fs.readdirSync(dir)) n = Math.max(n, Number(f.replace(/\D/g, '')) || 0); } catch { /* */ }
  // V5-11 #102: mission state carried over without its claim markers (a predecessor store copied or restored
  // without the empty claims/ files) must not restart at P-1 and reuse an id the journal already holds.
  if (n === 0) n = lastJournalPromptNum(projectRoot, mid);
  for (let i = 0; i < 10000; i += 1) {
    n += 1;
    try { fs.closeSync(fs.openSync(path.join(dir, String(n)), 'wx')); return `P-${n}`; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('claim exhausted');
}

export async function withMissionLock(projectRoot, mid, fn, { deadlineMs = 600 } = {}) {
  try {
    const dir = missionDir(projectRoot, mid);
    fs.mkdirSync(dir, { recursive: true });
    const r = await withAsyncLock(path.join(dir, 'mission'), { deadlineMs }, fn);
    return r.ok ? { ok: true, value: r.value } : { ok: false, reason: r.reason };
  } catch (e) { return { ok: false, reason: 'error', error: String(e?.message || e) }; }
}

function eventId(kind, dedupeKey) {
  return crypto.createHash('sha1').update(`${kind}|${dedupeKey}`).digest('hex');
}

// A crash between the event append and the meta.json write leaves meta one batch behind the log: the next event would
// reuse a seq, and a graph save would not see the batch (meta.seq is its conflict check). Meta is caught up only from
// lines that follow the last event it knows. The usual case ends at the last line of a 64 KiB window; a longer batch, or a
// rotation in between, is found in the whole live segment and then in the one before it.
function readMeta(dir) {
  const meta = readJson(path.join(dir, 'meta.json'), { seq: 0, ring: [] });
  const known = meta.ring?.at(-1);
  if (!known) return meta;
  const after = [];
  // Newest line first; true once the last known event is reached.
  const reached = (text) => {
    const lines = text.split('\n');
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      let e; try { e = JSON.parse(lines[i]); } catch { continue; }
      if (e?.id === known && e.seq === meta.seq) return true;
      if (Number.isSafeInteger(e?.seq) && typeof e.id === 'string') after.push(e);
    }
    return false;
  };
  const base = path.join(dir, 'events');
  try {
    let found = false;
    let whole = false;
    try {
      const fd = fs.openSync(`${base}.jsonl`, 'r');
      try {
        const { size } = fs.fstatSync(fd); const tail = Buffer.alloc(Math.min(size, 64 * 1024));
        fs.readSync(fd, tail, 0, tail.length, size - tail.length);
        found = reached(tail.toString('utf8')); whole = tail.length === size;
      } finally { fs.closeSync(fd); }
      if (!found && !whole) { after.length = 0; found = reached(fs.readFileSync(`${base}.jsonl`, 'utf8')); }
    } catch (e) { if (e?.code !== 'ENOENT') throw e; }
    if (!found) { const previous = segmentFiles(base).filter((f) => f !== `${base}.jsonl`).at(-1); found = Boolean(previous) && reached(fs.readFileSync(previous, 'utf8')); }
    if (found) for (const x of after.reverse()) { meta.seq = Math.max(meta.seq, x.seq); meta.ring.push(x.id); }
  } catch { /* unreadable segment: meta stands */ }
  return meta;
}

function applyEventLocked(projectRoot, mid, input) {
  const dir = missionDir(projectRoot, mid);
  const metaFile = path.join(dir, 'meta.json');
  repairTornTail(path.join(dir, 'events'));
  const meta = readMeta(dir);
  const id = eventId(input.kind, input.dedupeKey ?? JSON.stringify(input.data ?? null));
  if (meta.ring.includes(id)) return { ok: true, duplicate: true, event: null };
  const seq = meta.seq + 1;
  const event = {
    v: 1, seq, id, ts: Date.now(), hostTs: input.hostTs ?? null, missionId: mid,
    sessionKey: input.sessionKey ?? null, engine: input.engine ?? null,
    kind: input.kind, ref: input.ref ?? {}, data: input.data ?? {},
    // A drained spool entry keeps the time it was spooled (ts is the time it reached the journal).
    ...(Number.isFinite(input.spooledAt) ? { spooledAt: input.spooledAt } : {}),
  };
  if (!appendJsonlSync(path.join(dir, 'events'), event)) return { ok: false, reason: 'write' };
  meta.seq = seq;
  meta.ring = [...meta.ring, id].slice(-DEDUPE_RING);
  writeJsonAtomic(metaFile, meta);
  return { ok: true, duplicate: false, event };
}

// Several events in ONE already-held lock: a single append+fsync and a single meta write (applyEventLocked pays both
// per event). Same ids/dedupe/seq semantics; returns one {ok, duplicate, event} per input, in order.
export function appendEventsLocked(projectRoot, mid, inputs) {
  const dir = missionDir(projectRoot, mid);
  const metaFile = path.join(dir, 'meta.json');
  repairTornTail(path.join(dir, 'events'));
  const meta = readMeta(dir);
  const ring = new Set(meta.ring); const lines = []; const results = [];
  for (const input of inputs) {
    const id = eventId(input.kind, input.dedupeKey ?? JSON.stringify(input.data ?? null));
    if (ring.has(id)) { results.push({ ok: true, duplicate: true, event: null }); continue; }
    ring.add(id); meta.ring.push(id); meta.seq += 1;
    const event = {
      v: 1, seq: meta.seq, id, ts: Date.now(), hostTs: input.hostTs ?? null, missionId: mid,
      sessionKey: input.sessionKey ?? null, engine: input.engine ?? null,
      kind: input.kind, ref: input.ref ?? {}, data: input.data ?? {},
    };
    lines.push(JSON.stringify(event)); results.push({ ok: true, duplicate: false, event });
  }
  if (!lines.length) return results;
  if (!appendJsonlSync(path.join(dir, 'events'), lines.join('\n'), { raw: true })) return inputs.map(() => ({ ok: false, reason: 'write' }));
  meta.ring = meta.ring.slice(-DEDUPE_RING);
  writeJsonAtomic(metaFile, meta);
  return results;
}

// Read-modify-write under its own short lock (never the mission lock), so two spooling processes cannot overwrite each
// other. A lock that cannot be had still spools, into a file of its own: rewriting the shared one unlocked loses the
// entries of the other writers. One wait per held lock: after a timeout, later events of this process
// try once and spool, until the lock is had again (a batch of events must not wait 500 ms each).
const heldSpools = new Set();
async function spool(projectRoot, mid, input) {
  const file = path.join(missionDir(projectRoot, mid), 'pending.jsonl');
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { return false; }
  const r = await withAsyncLock(file, { deadlineMs: heldSpools.has(file) ? 0 : 500 }, () => writeSpool(file, input)).catch(() => null);
  if (r?.ok) heldSpools.delete(file); else if (r?.reason === 'busy') heldSpools.add(file);
  return r?.ok ? r.value : spoolAlone(file, input);
}

let aloneCount = 0;
function spoolAlone(file, input) {
  try {
    const dir = path.dirname(file);
    const name = `pending.draining-${Date.now()}-${process.pid}-${String(++aloneCount).padStart(6, '0')}.jsonl`;
    const tmpFile = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, `${JSON.stringify({ ...input, spooledAt: Date.now() })}\n`);
    fs.renameSync(tmpFile, path.join(dir, name));
    // The same cap as the shared spool, oldest dropped.
    for (const old of fs.readdirSync(dir).filter((n) => ALONE_SPOOL.test(n)).sort().slice(0, -SPOOL_CAP)) fs.rmSync(path.join(dir, old), { force: true });
    return true;
  } catch { return false; }
}

function writeSpool(file, input) {
  try {
    const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
    lines.push(JSON.stringify({ ...input, spooledAt: Date.now() }));
    const kept = lines.slice(-SPOOL_CAP);
    // Write-then-rename: a drain renaming pending.jsonl never claims a truncated or half-written file. If the drain
    // claimed the old file between our read and this rename, the re-written lines are replayed and deduped by id.
    const tmpFile = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, `${kept.join('\n')}\n`);
    fs.renameSync(tmpFile, file);
    return true;
  } catch { return false; }
}

// One full wait per held mission lock, as for the spool: after a timeout, later events of this process wait only
// briefly and spool, until the lock is had again. Not zero: a waiter with no budget never reclaims the lock of a dead
// holder before the full stale age. A caller that names its own deadline always gets it.
const heldMissions = new Set();
export async function appendEvent(projectRoot, mid, input, { locked = false, deadlineMs } = {}) {
  try {
    if (!input || !input.kind) return { ok: false, reason: 'invalid' };
    if (locked) return applyEventLocked(projectRoot, mid, input);
    const held = missionDir(projectRoot, mid);
    const wait = deadlineMs ?? (heldMissions.has(held) ? 20 : 600);
    const r = await withMissionLock(projectRoot, mid, () => applyEventLocked(projectRoot, mid, input), { deadlineMs: wait });
    if (r.ok) { heldMissions.delete(held); return r.value; }
    if (r.reason === 'busy') heldMissions.add(held);
    return { ok: false, spooled: await spool(projectRoot, mid, input), reason: r.reason };
  } catch { return { ok: false, reason: 'error' }; }
}

// Batched appendEvent: one lock, one meta write, one fsync for many events (a long master yields thousands of
// graph events; per-event lock+fsync took ~10 ms each and blew the hook deadline). Same ids/dedupe/seq semantics.
const CONFLICT = Symbol('graph-conflict');
export async function appendEvents(projectRoot, mid, inputs, { deadlineMs = 600, expectGraphSeq, conflictKinds } = {}) {
  const list = (inputs || []).filter((i) => i && i.kind);
  if (!list.length) return { ok: true, events: [], spooled: 0 };
  try {
    const r = await withMissionLock(projectRoot, mid, () => {
      const dir = missionDir(projectRoot, mid);
      const metaFile = path.join(dir, 'meta.json');
      const base = path.join(dir, 'events');
      repairTornTail(base);
      const meta = readMeta(dir);
      // Optimistic concurrency: refuse the batch when a conflicting-kind event landed after the caller's snapshot.
      if (Number.isFinite(expectGraphSeq) && conflictKinds && meta.seq > expectGraphSeq
        && readEventsTail(projectRoot, mid, expectGraphSeq).events.some((e) => conflictKinds.has(e.kind))) return CONFLICT;
      const ring = new Set(meta.ring); const events = []; const lines = [];
      for (const input of list) {
        const id = eventId(input.kind, input.dedupeKey ?? JSON.stringify(input.data ?? null));
        if (ring.has(id)) continue;
        ring.add(id); meta.ring.push(id); meta.seq += 1;
        const event = {
          v: 1, seq: meta.seq, id, ts: Date.now(), hostTs: input.hostTs ?? null, missionId: mid,
          sessionKey: input.sessionKey ?? null, engine: input.engine ?? null,
          kind: input.kind, ref: input.ref ?? {}, data: input.data ?? {},
        };
        events.push(event); lines.push(JSON.stringify(event));
      }
      if (lines.length) {
        fs.mkdirSync(dir, { recursive: true });
        const live = `${base}.jsonl`;
        // Honour the segment cap inside a batch too: one fan-out batch once produced 400 MB segments, which made
        // every reader slow and risked the V8 string limit. Chunks rotate as they fill; seq order is preserved.
        let size = 0;
        try { size = fs.statSync(live).size; } catch { /* absent */ }
        for (let i = 0; i < lines.length;) {
          if (size >= SEGMENT_MAX_BYTES) { rotate(base); size = 0; }
          const chunk = [];
          let bytes = 0;
          while (i < lines.length && (chunk.length === 0 || size + bytes + Buffer.byteLength(lines[i]) + 1 <= SEGMENT_MAX_BYTES)) { bytes += Buffer.byteLength(lines[i]) + 1; chunk.push(lines[i]); i += 1; }
          const fd = fs.openSync(live, 'a');
          try { fs.writeSync(fd, `${chunk.join('\n')}\n`); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
          size += bytes;
        }
        meta.ring = meta.ring.slice(-DEDUPE_RING);
        writeJsonAtomic(metaFile, meta);
      }
      return events;
    }, { deadlineMs });
    if (r.ok && r.value === CONFLICT) return { ok: false, conflict: true, events: [], spooled: 0 };
    if (r.ok) return { ok: true, events: r.value, spooled: 0 };
    let spooled = 0; for (const input of list) if (await spool(projectRoot, mid, input)) spooled += 1;
    return { ok: false, events: [], spooled, reason: r.reason };
  } catch { return { ok: false, events: [], spooled: 0, reason: 'error' }; }
}

// spool() writes without the lock, so the drain claims pending.jsonl by renaming it under the lock (an atomic move):
// an entry spooled after the rename starts a fresh pending.jsonl instead of being deleted unread. A claimed file left
// by a crashed drain is applied on the next drain (the dedupe ring drops repeats).
const CLAIMED_SPOOL = /^pending\.draining-\d+-\d+(-\d+)?\.jsonl$/;
const ALONE_SPOOL = /^pending\.draining-\d+-\d+-\d+\.jsonl$/;
const STALE_SPOOL_TMP = /^pending\.jsonl\.\d+\.\d+\.tmp$/;
export async function drainSpool(projectRoot, mid, { deadlineMs = 600 } = {}) {
  try {
    const dir = missionDir(projectRoot, mid);
    const file = path.join(dir, 'pending.jsonl');
    const leftover = () => fs.readdirSync(dir).filter((n) => CLAIMED_SPOOL.test(n));
    if (!fs.existsSync(file) && !leftover().length) return 0;
    const r = await withMissionLock(projectRoot, mid, async () => {
      const claim = () => { if (fs.existsSync(file)) fs.renameSync(file, path.join(dir, `pending.draining-${Date.now()}-${process.pid}.jsonl`)); };
      // Busy: a writer is mid-spool. Claim all the same, so its older entries are not applied after newer ones; the
      // entries it writes back are dropped as repeats.
      if (!(await withAsyncLock(file, { deadlineMs: 500 }, claim)).ok) claim();
      const names = leftover().sort();
      const items = [];
      for (const name of names) {
        let raw = ''; try { raw = fs.readFileSync(path.join(dir, name), 'utf8'); } catch { continue; } // capped away
        for (const l of raw.split('\n')) {
          if (!l) continue;
          try { const it = JSON.parse(l); if (it) items.push(it); } catch { /* torn line */ }
        }
      }
      // Oldest first across all files (stable), so an older STOP is never applied after a newer resume.
      items.sort((a, b) => (a.spooledAt || 0) - (b.spooledAt || 0));
      let n = 0;
      for (const it of items) if (applyEventLocked(projectRoot, mid, it).ok) n += 1;
      for (const name of names) fs.rmSync(path.join(dir, name), { force: true });
      // A spool that crashed between write and rename leaves pending.jsonl.<pid>.<ms>.tmp behind; a live writer
      // renames within milliseconds, so only temp files older than a minute are removed.
      for (const name of fs.readdirSync(dir).filter((x) => STALE_SPOOL_TMP.test(x))) {
        const p = path.join(dir, name);
        try { if (Date.now() - fs.statSync(p).mtimeMs > 60_000) fs.unlinkSync(p); } catch { /* raced */ }
      }
      return n;
    }, { deadlineMs });
    return r.ok ? r.value : 0;
  } catch { return 0; }
}

export function readEvents(projectRoot, mid, sinceSeq = 0) {
  try {
    const seen = new Set();
    return readJsonl(path.join(missionDir(projectRoot, mid), 'events'))
      .filter((e) => e && Number.isFinite(e.seq) && e.seq > sinceSeq && !seen.has(e.id) && seen.add(e.id))
      .sort((a, b) => a.seq - b.seq);
  } catch { return []; }
}

// Cheap incremental read for cached folds: parses segments newest-first and each segment from its end, stopping at the
// first event with seq <= sinceSeq. Returns {events (seq > sinceSeq, ascending, de-duplicated by id), anchorSeq, anchorId}
// where anchor* describe the newest event with seq <= sinceSeq that was seen (null when none: start of the log reached).
// A caller holding a snapshot at sinceSeq verifies anchorSeq === sinceSeq && anchorId === snapshot id, else rebuilds.
export function readEventsTail(projectRoot, mid, sinceSeq = 0) {
  const out = { events: [], anchorSeq: null, anchorId: null };
  try {
    const seen = new Set();
    const files = segmentFiles(path.join(missionDir(projectRoot, mid), 'events')).reverse();
    for (const f of files) {
      let raw = '';
      try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; }
      const lines = raw.split('\n');
      let stop = false;
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        if (!lines[i].trim()) continue;
        let e; try { e = JSON.parse(lines[i]); } catch { continue; }
        if (!e || !Number.isFinite(e.seq)) continue;
        if (e.seq <= sinceSeq) { out.anchorSeq = e.seq; out.anchorId = e.id ?? null; stop = true; break; }
        if (!seen.has(e.id)) { seen.add(e.id); out.events.push(e); }
      }
      if (stop) break;
    }
    out.events.sort((a, b) => a.seq - b.seq);
  } catch { /* fail safe */ }
  return out;
}

// Lines of a segment containing any needle: only matching lines are decoded, so memory tracks the matches (not the
// segment). One indexOf pass per needle made a kind-filtered read cost (needles x journal bytes), so several needles
// share one regex pass over a latin1 view (one char per byte: same offsets). An oversized legacy segment stays on the
// raw buffer and never hits the V8 string-length limit. This shortens the scan, it does not bound it: with a 240 MB journal
// a restore still misses its 3 s hook deadline.
const LATIN1_VIEW_MAX_BYTES = 64 * 1024 * 1024;
function matchingLines(file, needles) {
  let buf;
  try { buf = fs.readFileSync(file); } catch { return []; }
  const starts = new Map();
  const view = needles.length > 1 && buf.length <= LATIN1_VIEW_MAX_BYTES ? buf.toString('latin1') : null;
  if (view !== null) {
    const any = new RegExp(needles.map((n) => Buffer.from(n).toString('latin1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    for (let m = any.exec(view); m; m = any.exec(view)) {
      const start = m.index === 0 ? 0 : view.lastIndexOf('\n', m.index - 1) + 1;
      let end = view.indexOf('\n', m.index);
      if (end < 0) end = view.length;
      starts.set(start, end);
      any.lastIndex = end;
    }
  } else for (const n of needles) {
    const nb = Buffer.from(n);
    for (let at = buf.indexOf(nb); at >= 0; at = buf.indexOf(nb, at + nb.length)) {
      const start = at === 0 ? 0 : buf.lastIndexOf(0x0a, at - 1) + 1;
      if (starts.has(start)) continue;
      let end = buf.indexOf(0x0a, at);
      if (end < 0) end = buf.length;
      starts.set(start, end);
      at = end - nb.length;
    }
  }
  return [...starts.entries()].sort((a, b) => a[0] - b[0]).map(([a, b]) => buf.toString('utf8', a, b));
}

// Bounded keyed lookup: events whose data[field] matches `value` (exact, or prefix when `prefix`), newest segment first.
// Only lines containing the JSON-quoted key are parsed. With `open` set, the scan stops after the segment holding
// the opening event; without `open` (or in prefix mode, where one prefix can open many keys) every segment is read. A multi-GB journal no longer OOMs the notification/PostToolUse path —
// that crash left dispatch.end unwritten and leaked the subagent slot.
export function readKeyedEvents(projectRoot, mid, value, { field = 'toolUseId', kinds = null, open = null, prefix = false } = {}) {
  const out = [];
  try {
    const key = String(value ?? '');
    if (!key) return out;
    const needle = prefix ? JSON.stringify(key).slice(0, -1) : JSON.stringify(key);
    const match = (v) => typeof v === 'string' && (prefix ? v.startsWith(key) : v === key);
    const seen = new Set();
    const files = segmentFiles(path.join(missionDir(projectRoot, mid), 'events')).reverse();
    for (const f of files) {
      let opened = false;
      for (const line of matchingLines(f, [needle])) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        if (!e || !Number.isFinite(e.seq) || !match(e.data?.[field]) || seen.has(e.id)) continue;
        if (kinds && !kinds.test(e.kind)) continue;
        seen.add(e.id); out.push(e);
        if (open && e.kind === open) opened = true;
      }
      if (opened) break;
    }
    out.sort((a, b) => a.seq - b.seq);
  } catch { /* fail safe */ }
  return out;
}

// Kind-filtered read: same result as readEvents(...).filter(kind in kinds), but only lines carrying one of the
// serialized `"kind":"<k>"` markers are parsed and segments are read one at a time, so memory scales with the
// matching events, not with the whole (possibly multi-GB) journal.
export function readEventsOfKinds(projectRoot, mid, kinds = [], sinceSeq = 0) {
  try {
    const want = new Set(kinds);
    if (!want.size) return [];
    const needles = [...want].map((k) => `"kind":${JSON.stringify(k)}`);
    const seen = new Set(); const out = [];
    for (const f of segmentFiles(path.join(missionDir(projectRoot, mid), 'events'))) {
      for (const line of matchingLines(f, needles)) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        if (!e || !Number.isFinite(e.seq) || e.seq <= sinceSeq || !want.has(e.kind) || seen.has(e.id)) continue;
        seen.add(e.id); out.push(e);
      }
    }
    return out.sort((a, b) => a.seq - b.seq);
  } catch { return []; }
}

export function readSnapshot(projectRoot, mid) {
  return readJson(path.join(missionDir(projectRoot, mid), 'graph.json'), null);
}
export function writeSnapshot(projectRoot, mid, obj) {
  try { writeJsonAtomic(path.join(missionDir(projectRoot, mid), 'graph.json'), obj); return true; } catch { return false; }
}

// Additive (WP3): shared JSON helpers for working/checkpoint/recall/restore/metrics.
export function readJsonFile(file, fallback = null) { return readJson(file, fallback); }
// sync:false only for a file that is rebuilt from the event log when it is missing, torn or stale.
export function writeJsonAtomicFile(file, obj, opts) { writeJsonAtomic(file, obj, opts); }
