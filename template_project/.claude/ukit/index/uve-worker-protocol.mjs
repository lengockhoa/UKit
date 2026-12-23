// UVE worker protocol v1 — the request, frames and receipt of one test batch. node: builtins only.
//
// Contract
//   request  { protocol:1, requestId, attemptId, actionId, projectId, snapshotId, candidateId, adapter,
//              tests:[string], inputs:{}, env:{NAME:value}, timeoutMs }
//   response { protocol:1, requestId, attemptId, actionId, snapshotId, candidateId, status, executed:[testId], ... }
//   Receipt binding: a frame/response counts only if requestId, attemptId, actionId, snapshotId and candidateId all
//   equal the request's AND the final frame's `executed` list equals the requested tests exactly. A late frame
//   from a previous attempt, a frame for another action/snapshot, or a partial scope is rejected (never counted).
//   Cancel/timeout carry two acks: `cancel-received` (kill issued) and `tree-cleaned` (process tree confirmed
//   gone). Only `tree-cleaned` (response.resourcesReleasable === true) lets a scheduler release the slot.
//   status   ok | test-failure | infra-failure | cancelled | timeout
//
// This file starts no process: the batch runner (runBatch in test-batches.mjs) is the only place that does. It writes the
// request before the start and, once the framework has ended, turns its report into control frames in <batch>/control.jsonl
// and reads them back under the rules above. Test stdout/stderr go to a separate log and are never read for frames, so a
// test that prints something shaped like a frame cannot forge a verdict.
// Anything uncertain (crash, broken pipe, missing report or final frame, oversize, mismatched echo) is `infra-failure`.
// A failed attempt is never retried here: running a batch again is a new request with a new attemptId and the same actionId.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { adapterManifest } from './test-batches-adapters.mjs';

export const PROTOCOL_VERSION = 1;
export const SUPPORTED_PROTOCOLS = Object.freeze([1]); // every version this supervisor can speak
export const MAX_MESSAGE_BYTES = 256 * 1024; // one frame / request; larger payloads must be chunked
export const MAX_TESTS = 5000;
export const STATUSES = Object.freeze(['ok', 'test-failure', 'infra-failure', 'cancelled', 'timeout']);
const RECEIPT_FIELDS = ['requestId', 'attemptId', 'actionId', 'snapshotId', 'candidateId'];
const ID_FIELDS = ['requestId', 'attemptId', 'actionId', 'projectId', 'snapshotId', 'candidateId'];
const ID_RE = /^[\w.:@/+-]{1,200}$/;
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const OUTCOMES = new Set(['passed', 'failed', 'error', 'skipped', 'xfailed', 'xpassed']);

export const newId = (prefix = 'id') => `${prefix}-${crypto.randomBytes(8).toString('hex')}`;

// Explicit compatibility negotiation: the highest version both sides speak, or a named incompatibility. A worker that
// declares nothing is v1 (the first version); it is never guessed to support a newer one.
export function negotiateProtocol(offered = [1], supported = SUPPORTED_PROTOCOLS) {
  const list = Array.isArray(offered) ? offered.filter(Number.isInteger) : [];
  const common = list.filter((v) => supported.includes(v)).sort((a, b) => b - a);
  return common.length ? { ok: true, version: common[0] } : { ok: false, version: null, error: `no compatible protocol version: worker offers ${JSON.stringify(offered)}, supervisor supports ${JSON.stringify(supported)}` };
}

// ------------------------------------------------------------------ schema

const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x);
// Declared action inputs (all optional): files, fixtures and expectedOutputs are path lists, runtime is a plain object.
function inputErrors(inputs) {
  const errors = ['files', 'fixtures', 'selectors', 'expectedOutputs'].filter((k) => inputs[k] != null && !strings(inputs[k])).map((k) => `inputs.${k} must be a list of paths`);
  if (inputs.runtime != null && (typeof inputs.runtime !== 'object' || Array.isArray(inputs.runtime))) errors.push('inputs.runtime must be an object');
  return errors;
}

export function validateRequest(req) {
  const errors = [];
  if (!req || typeof req !== 'object' || Array.isArray(req)) return { ok: false, errors: ['request must be an object'] };
  if (req.protocol !== PROTOCOL_VERSION) errors.push(`unsupported protocol ${JSON.stringify(req.protocol)} (expected ${PROTOCOL_VERSION})`);
  for (const f of ID_FIELDS) if (typeof req[f] !== 'string' || !ID_RE.test(req[f])) errors.push(`${f} must be a short id string`);
  if (typeof req.adapter !== 'string' || !adapterManifest(req.adapter)) errors.push(`unknown adapter ${JSON.stringify(req.adapter)}`);
  if (!Array.isArray(req.tests) || req.tests.length === 0 || req.tests.length > MAX_TESTS || req.tests.some((t) => typeof t !== 'string' || !t)) errors.push(`tests must be 1..${MAX_TESTS} non-empty strings`);
  if (req.inputs != null && (typeof req.inputs !== 'object' || Array.isArray(req.inputs))) errors.push('inputs must be an object');
  else if (req.inputs) errors.push(...inputErrors(req.inputs));
  if (req.env != null) {
    if (typeof req.env !== 'object' || Array.isArray(req.env)) errors.push('env must be an object');
    else for (const [k, v] of Object.entries(req.env)) if (!ENV_NAME_RE.test(k) || typeof v !== 'string') errors.push(`env ${k} must be a NAME → string entry`);
  }
  if (!Number.isInteger(req.timeoutMs) || req.timeoutMs < 1) errors.push('timeoutMs must be a positive integer');
  if (errors.length === 0 && Buffer.byteLength(JSON.stringify(req)) > MAX_MESSAGE_BYTES) errors.push(`request exceeds ${MAX_MESSAGE_BYTES} bytes`);
  return { ok: errors.length === 0, errors };
}

// The response must answer exactly this request/attempt/candidate. Anything else is rejected (never merged).
const receiptBase = (req) => ({ protocol: PROTOCOL_VERSION, requestId: req?.requestId, attemptId: req?.attemptId, actionId: req?.actionId, snapshotId: req?.snapshotId, candidateId: req?.candidateId });
const sameSet = (a, b) => Array.isArray(a) && a.length === b.length && new Set(a).size === a.length && b.every((x) => a.includes(x));

export function validateResponse(res, req) {
  const errors = [];
  if (!res || typeof res !== 'object' || Array.isArray(res)) return { ok: false, errors: ['response must be an object'] };
  if (res.protocol !== PROTOCOL_VERSION) errors.push(`unsupported protocol ${JSON.stringify(res.protocol)}`);
  if (!STATUSES.includes(res.status)) errors.push(`unknown status ${JSON.stringify(res.status)}`);
  for (const f of RECEIPT_FIELDS) if (res[f] !== req[f]) errors.push(`${f} mismatch: got ${JSON.stringify(res[f])}, expected ${JSON.stringify(req[f])}`);
  if (res.results != null) {
    if (!Array.isArray(res.results) || res.results.some((r) => !r || typeof r.id !== 'string' || !OUTCOMES.has(r.outcome))) errors.push('results must be [{id, outcome}] with a known outcome');
  }
  return { ok: errors.length === 0, errors };
}

// ------------------------------------------------------------------ framing (JSONL on the control channel)

// One frame per line; a frame over the size limit is refused, never truncated.
export function encodeFrame(frame) {
  const line = JSON.stringify(frame);
  if (Buffer.byteLength(line) > MAX_MESSAGE_BYTES) throw new Error(`frame exceeds ${MAX_MESSAGE_BYTES} bytes — chunk it`);
  return `${line}\n`;
}

// Split a large result list into frames that each fit MAX_MESSAGE_BYTES. Final frame carries the status + count.
export function chunkResults(base, results, { maxBytes = MAX_MESSAGE_BYTES } = {}) {
  const frames = [];
  let cur = [];
  let size = 0;
  const flush = () => { if (cur.length) { frames.push({ ...base, type: 'chunk', seq: frames.length, results: cur }); cur = []; size = 0; } };
  const overhead = Buffer.byteLength(JSON.stringify({ ...base, type: 'chunk', seq: 999999, results: [] })) + 16;
  for (const r of results) {
    const n = Buffer.byteLength(JSON.stringify(r)) + 1;
    if (n + overhead > maxBytes) throw new Error('single result exceeds the frame size limit');
    if (size + n + overhead > maxBytes) flush();
    cur.push(r); size += n;
  }
  flush();
  return frames;
}

// Parse control-channel text into frames addressed to `req`. Malformed/oversize lines and frames for another
// request or candidate are counted in `rejected` and never contribute to a verdict.
export function readFrames(text, req) {
  const frames = [];
  const rejected = [];
  let truncatedTail = false;
  const lines = String(text ?? '').split('\n');
  if (lines.length && lines[lines.length - 1] !== '') truncatedTail = true; // last line had no newline: writer died mid-frame
  lines.forEach((line, i) => {
    if (!line.trim() || (i === lines.length - 1 && truncatedTail)) return;
    if (Buffer.byteLength(line) > MAX_MESSAGE_BYTES) { rejected.push({ line: i + 1, reason: 'oversize frame' }); return; }
    let f; try { f = JSON.parse(line); } catch { rejected.push({ line: i + 1, reason: 'malformed JSON' }); return; }
    if (!f || typeof f !== 'object' || Array.isArray(f) || f.protocol !== PROTOCOL_VERSION) { rejected.push({ line: i + 1, reason: 'not a v1 frame' }); return; }
    for (const k of RECEIPT_FIELDS) if (f[k] !== req[k]) { rejected.push({ line: i + 1, reason: `${k} mismatch` }); return; }
    if (f.type !== 'chunk' && f.type !== 'final' && f.type !== 'progress' && f.type !== 'cancel-ack') { rejected.push({ line: i + 1, reason: `unknown frame type ${JSON.stringify(f.type)}` }); return; }
    frames.push(f);
  });
  return { frames, rejected, truncatedTail };
}

// The one reader of a finished batch's frames: it reads the control FILE in blocks and hands each chunk's results to `onResults`
// as it is decoded, so a large batch is never held in memory as a whole; the response carries `resultCount`, not the results.
// Verdict rules: exactly one final frame; gapless chunks in order that match its count; the executed scope is exactly the
// requested tests; an `ok` never hides a failing case.
export function streamResponse(req, file, onResults, { blockBytes = 64 * 1024 } = {}) {
  const base = receiptBase(req);
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(blockBytes);
  const rejected = [];
  let pending = Buffer.alloc(0); let seq = 0; let count = 0; let failing = false; let fin = null; let fault = null; let peak = 0; let skipping = false;
  const line = (text) => {
    if (!text.trim() || fault) return;
    const r = readFrames(`${text}\n`, req);
    rejected.push(...r.rejected);
    for (const f of r.frames) {
      if (f.type === 'final') { if (fin) fault = 'more than one final frame'; fin = f; } else if (f.type === 'chunk') {
        if (f.seq !== seq) { fault = `result chunks incomplete (expected seq ${seq}, got ${f.seq})`; return; }
        const results = Array.isArray(f.results) ? f.results : [];
        const v = validateResponse({ ...base, status: 'ok', results }, req);
        if (!v.ok) { fault = `invalid response: ${v.errors.join('; ')}`; return; }
        if (results.some((x) => x.outcome === 'failed' || x.outcome === 'error')) failing = true;
        seq += 1; count += results.length; onResults(results);
      }
    }
  };
  try {
    for (let n = fs.readSync(fd, buf, 0, blockBytes, null); n > 0; n = fs.readSync(fd, buf, 0, blockBytes, null)) {
      pending = Buffer.concat([pending, buf.subarray(0, n)]);
      peak = Math.max(peak, pending.length);
      for (let i = pending.indexOf(10); i >= 0; i = pending.indexOf(10)) {
        const text = pending.subarray(0, i).toString('utf8'); pending = pending.subarray(i + 1);
        if (skipping) skipping = false; else line(text);
      }
      if (pending.length > MAX_MESSAGE_BYTES) { if (!skipping) rejected.push({ reason: 'oversize frame' }); skipping = true; pending = Buffer.alloc(0); }
    }
  } finally { fs.closeSync(fd); }
  const infra = (error, extra = {}) => ({ ...base, status: 'infra-failure', error, ...extra, ...(rejected.length ? { rejectedFrames: rejected } : {}) });
  if (fault) return infra(fault);
  if (!fin) return infra(pending.length ? 'control channel ended mid-frame (no final frame)' : 'no final frame received');
  if ((Number.isInteger(fin.chunks) ? fin.chunks : 0) !== seq) return infra(`result chunks incomplete (got ${seq}, final declares ${fin.chunks})`);
  if (!['ok', 'test-failure', 'infra-failure'].includes(fin.status)) return infra(`invalid final status ${JSON.stringify(fin.status)}`);
  if (!sameSet(fin.executed, req.tests)) return infra(`incomplete scope: final frame executed ${fin.executed?.length ?? 0} of ${req.tests.length} requested test ids (or a different set)`, { incomplete: true });
  if (fin.status === 'ok' && failing) return infra('final status ok contradicts failing results');
  return { ...base, status: fin.status, executed: fin.executed, resultCount: count, peakBufferedBytes: peak, ...(fin.error ? { error: String(fin.error) } : {}), ...(rejected.length ? { rejectedFrames: rejected } : {}) };
}

// The batch runner's side of the protocol. The request is built and stored (request.json) BEFORE the framework is spawned: it
// names the snapshot and candidate, the test files, the declared input files, fixtures and runtime, and the outputs the action must leave.
export function batchRequest({ framework, files, file, projectId = 'local', snapshotId, candidateId, actionId, timeoutMs, inputs = {} }) {
  // A project with thousands of inputs would outgrow one message: the request then points at the run's candidate manifest.
  const list = inputs.files ?? [];
  const named = JSON.stringify(list).length <= MAX_MESSAGE_BYTES / 4 ? inputs : { ...inputs, files: [], filesRef: { manifest: 'candidate.json', count: list.length, sha256: crypto.createHash('sha256').update(list.join('\0')).digest('hex') } };
  const req = makeRequest({ adapter: framework, tests: files, projectId, snapshotId, candidateId, timeoutMs, inputs: named, ...(actionId ? { actionId } : {}) });
  fs.writeFileSync(file, `${JSON.stringify(req, null, 2)}\n`);
  return req;
}

// Turn the finished framework batch into control frames and return the VALIDATED response. The frames go to `file` (kept beside
// the batch log), results stream back from it, and the scope is the batch's own files: a silent file or an unknown outcome is
// never `ok`. `outputDir` resolves the request's expected outputs. `overheadMs` is what the protocol itself cost.
export function batchReceipt({ req, result, file, outputDir = null }) {
  const t0 = performance.now();
  const files = req.tests;
  const base = receiptBase(req);
  const v = validateRequest(req);
  const receipt = (res) => ({ ...base, projectId: req.projectId, adapter: req.adapter, status: res.status, resultCount: res.resultCount ?? 0, ...(res.error ? { error: res.error } : {}), ...(res.incomplete ? { incomplete: true } : {}), ...(res.unrepresentable ? { unrepresentable: true } : {}), ...(res.acks ? { acks: res.acks, resourcesReleasable: res.acks.includes('tree-cleaned') } : {}), overheadMs: Math.round((performance.now() - t0) * 100) / 100 });
  if (result.cancelled) {
    const acks = result.acks ?? [];
    try { fs.writeFileSync(file, acks.map((ack) => encodeFrame({ ...base, type: 'cancel-ack', ack })).join('')); } catch { /* the receipt below still says cancelled */ }
    return receipt({ status: 'cancelled', error: result.error, acks });
  }
  // Too large for the protocol's bounds (or not expressible in it): the framework report stays the authority, and the receipt says so.
  if (!v.ok) return receipt({ status: 'infra-failure', unrepresentable: true, error: `invalid request: ${v.errors.join('; ')}` });
  if (result.timedOut) return receipt({ status: 'timeout', error: result.error, ...(result.acks ? { acks: result.acks } : {}) });
  if (!result.complete) return receipt({ status: 'infra-failure', error: result.error ?? 'batch did not complete' });
  const silent = new Set(result.silentFiles ?? []);
  const failing = result.fileErrors.length > 0 || result.results.some((r) => r.outcome === 'failed' || r.outcome === 'error');
  let chunks;
  try { chunks = chunkResults(base, result.results.map((r) => ({ id: String(r.id), outcome: r.outcome }))); } catch (e) { return receipt({ status: 'infra-failure', unrepresentable: true, error: e.message }); }
  const fd = fs.openSync(file, 'w');
  try {
    for (const c of chunks) fs.writeSync(fd, encodeFrame(c));
    fs.writeSync(fd, encodeFrame({ ...base, type: 'final', status: failing ? 'test-failure' : 'ok', chunks: chunks.length, executed: files.filter((f) => !silent.has(f)) }));
  } catch (e) { return receipt({ status: 'infra-failure', unrepresentable: true, error: e.message }); } finally { fs.closeSync(fd); }
  const res = streamResponse(req, file, () => {});
  const absent = outputDir && res.status === 'ok' ? (req.inputs.expectedOutputs ?? []).filter((f) => !fs.existsSync(path.join(outputDir, f))) : [];
  return receipt(absent.length ? { status: 'infra-failure', error: `expected outputs missing: ${absent.join(', ')}` } : res);
}

// ------------------------------------------------------------------ process tree and request

// POSIX: signal 0 to the process group throws ESRCH once every member is gone. Windows: taskkill /T already
// waited for the tree; a process that cannot be signalled is treated as gone only on ESRCH.
export function processTreeGone(pid, { kill = process.kill.bind(process), platform = process.platform } = {}) {
  if (platform === 'win32') { try { kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } }
  try { kill(-pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}
export async function confirmGone(pid, isGone, { tries = 40, delayMs = 50 } = {}) {
  for (let i = 0; i < tries; i += 1) { if (isGone(pid)) return true; await new Promise((r) => setTimeout(r, delayMs)); }
  return false;
}

// Request constructor: fresh request, attempt and action ids unless the caller supplies them.
export function makeRequest(fields) {
  return { protocol: PROTOCOL_VERSION, requestId: newId('req'), attemptId: newId('attempt'), actionId: newId('act'), projectId: 'local', snapshotId: 'snap-local', candidateId: newId('cand'), inputs: {}, env: {}, timeoutMs: 600_000, ...fields };
}
