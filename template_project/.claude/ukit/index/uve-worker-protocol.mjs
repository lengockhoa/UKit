// UVE worker protocol v1 — thin supervisor around the existing test-batches adapters. node: builtins only.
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
// Control frames travel on a DEDICATED channel: a JSONL file whose path the worker gets in UKIT_UVE_CONTROL.
// Test stdout/stderr go to a separate log and are never parsed for frames, so a test that prints something
// shaped like a frame cannot forge a verdict. The only way to PASS (`ok`) is a validated final frame (or, in
// adapter mode, a parsed framework report plus a clean process exit) that echoes this request's ids.
// Anything uncertain (crash, broken pipe, missing final frame, oversize, mismatched echo) is `infra-failure`.
// A failed attempt is never retried silently: a retry needs an explicit policy and always gets a new attemptId.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { ADAPTERS, adapterManifest } from './test-batches-adapters.mjs';
import { killProcessTree } from './uve-worker-hygiene.mjs';

export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_BYTES = 256 * 1024; // one frame / request; larger payloads must be chunked
export const MAX_TESTS = 5000;
export const STATUSES = Object.freeze(['ok', 'test-failure', 'infra-failure', 'cancelled', 'timeout']);
export const CONTROL_ENV = 'UKIT_UVE_CONTROL';
const RECEIPT_FIELDS = ['requestId', 'attemptId', 'actionId', 'snapshotId', 'candidateId'];
const ID_FIELDS = ['requestId', 'attemptId', 'actionId', 'projectId', 'snapshotId', 'candidateId'];
const ID_RE = /^[\w.:@/+-]{1,200}$/;
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const OUTCOMES = new Set(['passed', 'failed', 'error', 'skipped', 'xfailed', 'xpassed']);

export const newId = (prefix = 'id') => `${prefix}-${crypto.randomBytes(8).toString('hex')}`;

// ------------------------------------------------------------------ schema

export function validateRequest(req) {
  const errors = [];
  if (!req || typeof req !== 'object' || Array.isArray(req)) return { ok: false, errors: ['request must be an object'] };
  if (req.protocol !== PROTOCOL_VERSION) errors.push(`unsupported protocol ${JSON.stringify(req.protocol)} (expected ${PROTOCOL_VERSION})`);
  for (const f of ID_FIELDS) if (typeof req[f] !== 'string' || !ID_RE.test(req[f])) errors.push(`${f} must be a short id string`);
  if (typeof req.adapter !== 'string' || !adapterManifest(req.adapter)) errors.push(`unknown adapter ${JSON.stringify(req.adapter)}`);
  if (!Array.isArray(req.tests) || req.tests.length === 0 || req.tests.length > MAX_TESTS || req.tests.some((t) => typeof t !== 'string' || !t)) errors.push(`tests must be 1..${MAX_TESTS} non-empty strings`);
  if (req.inputs != null && (typeof req.inputs !== 'object' || Array.isArray(req.inputs))) errors.push('inputs must be an object');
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

// KEEP (test-only export): only coverage of the max-frame-size protocol contract (uveWorkerProtocol.test.js).
export function encodeFrame(frame) {
  const line = JSON.stringify(frame);
  if (Buffer.byteLength(line) > MAX_MESSAGE_BYTES) throw new Error(`frame exceeds ${MAX_MESSAGE_BYTES} bytes — chunk it`);
  return `${line}\n`;
}

// KEEP (test-only export): only coverage of the gapless chunking contract (uveWorkerProtocol.test.js).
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
    if (f.type !== 'chunk' && f.type !== 'final' && f.type !== 'progress') { rejected.push({ line: i + 1, reason: `unknown frame type ${JSON.stringify(f.type)}` }); return; }
    frames.push(f);
  });
  return { frames, rejected, truncatedTail };
}

// Assemble the response from frames. Requires exactly one final frame; chunk seq must be gapless and match final.chunks.
export function assembleResponse(req, text) {
  const { frames, rejected, truncatedTail } = readFrames(text, req);
  const base = receiptBase(req);
  const infra = (reason) => ({ ...base, status: 'infra-failure', error: reason, rejectedFrames: rejected.length ? rejected : undefined });
  const finals = frames.filter((f) => f.type === 'final');
  if (finals.length === 0) return infra(truncatedTail ? 'control channel ended mid-frame (no final frame)' : 'no final frame received');
  if (finals.length > 1) return infra('more than one final frame');
  const fin = finals[0];
  if (!STATUSES.includes(fin.status) || fin.status === 'cancelled' || fin.status === 'timeout') return infra(`invalid final status ${JSON.stringify(fin.status)}`);
  const chunks = frames.filter((f) => f.type === 'chunk').sort((a, b) => a.seq - b.seq);
  const expected = Number.isInteger(fin.chunks) ? fin.chunks : 0;
  if (chunks.length !== expected || chunks.some((c, i) => c.seq !== i)) return infra(`result chunks incomplete (got ${chunks.length}, final declares ${expected})`);
  const results = chunks.flatMap((c) => c.results ?? []);
  // Executed scope: the exact requested test ids. Fewer (partial), more, or undeclared = incomplete, never pass.
  if (!sameSet(fin.executed, req.tests)) {
    const got = Array.isArray(fin.executed) ? fin.executed.length : 0;
    return { ...infra(`incomplete scope: final frame executed ${got} of ${req.tests.length} requested test ids (or a different set)`), incomplete: true };
  }
  const res = { ...base, status: fin.status, executed: fin.executed, results, ...(fin.error ? { error: String(fin.error) } : {}), ...(rejected.length ? { rejectedFrames: rejected } : {}) };
  const v = validateResponse(res, req);
  if (!v.ok) return infra(`invalid response: ${v.errors.join('; ')}`);
  // A green verdict must not hide a failing case.
  if (res.status === 'ok' && results.some((r) => r.outcome === 'failed' || r.outcome === 'error')) return infra('final status ok contradicts failing results');
  return res;
}

// ------------------------------------------------------------------ execution

const SAFE_ENV = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'SystemRoot', 'USERPROFILE', 'LANG', 'NODE_OPTIONS'];
export function buildEnv(req, base = process.env) {
  const env = {};
  for (const k of SAFE_ENV) if (base[k] != null) env[k] = base[k];
  return { ...env, ...(req.env ?? {}) }; // allow-list: only the baseline + env the request names
}

// Run one process with a dedicated control file; supports timeout and AbortSignal cancel (process-tree kill).
// Resolves { code, signal, error, timedOut, cancelled, controlText }.
export function runProcess({ cmd, args, env, cwd, timeoutMs, signal, controlFile, logFile, kill = killProcessTree, isGone = processTreeGone, onAck = null, confirmTries = 40 }) {
  return new Promise((resolve) => {
    const log = fs.openSync(logFile, 'w');
    let child;
    try { child = spawn(cmd, args, { cwd, env: { ...env, ...(controlFile ? { [CONTROL_ENV]: controlFile } : {}) }, stdio: ['ignore', log, log], detached: process.platform !== 'win32', windowsHide: true }); } catch (e) { fs.closeSync(log); resolve({ code: null, signal: null, error: e.message, timedOut: false, cancelled: false }); return; }
    let timedOut = false; let cancelled = false; let done = false;
    const acks = [];
    const ack = (a) => { acks.push(a); try { onAck?.(a); } catch { /* observer must not break the supervisor */ } };
    const stop = () => { ack('cancel-received'); kill(child.pid); };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    const onAbort = () => { cancelled = true; stop(); };
    if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
    const finish = (r) => {
      if (done) return; done = true;
      clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort);
      try { fs.closeSync(log); } catch { /* closed */ }
      kill(child.pid); // reap leftovers of the process group
      // Second ack only when the whole tree is confirmed gone (polled), not merely when the kill was issued.
      confirmGone(child.pid, isGone, { tries: confirmTries }).then((gone) => {
        if (gone) ack('tree-cleaned');
        resolve({ ...r, timedOut, cancelled, acks, treeCleaned: gone });
      });
    };
    child.on('error', (e) => finish({ code: null, signal: null, error: e.message }));
    child.on('close', (code, sig) => finish({ code, signal: sig, error: null }));
  });
}

// POSIX: signal 0 to the process group throws ESRCH once every member is gone. Windows: taskkill /T already
// waited for the tree; a process that cannot be signalled is treated as gone only on ESRCH.
export function processTreeGone(pid, { kill = process.kill.bind(process), platform = process.platform } = {}) {
  if (platform === 'win32') { try { kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } }
  try { kill(-pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}
async function confirmGone(pid, isGone, { tries = 40, delayMs = 50 } = {}) {
  for (let i = 0; i < tries; i += 1) { if (isGone(pid)) return true; await new Promise((r) => setTimeout(r, delayMs)); }
  return false;
}

const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const tail = (f, n = 1500) => String(readText(f) ?? '').slice(-n);

// Execute one request. `worker` = { cmd, args } of a process that speaks control frames; without it the
// existing adapter command runs and the supervisor derives the response from the framework report + exit status.
// `ctx` is the test-batches context (root, extra, workers, ...).
export async function executeRequest(req, { ctx, worker = null, signal, kill, dir, isGone, onAck, confirmTries } = {}) {
  const base = receiptBase(req);
  const v = validateRequest(req);
  if (!v.ok) return { ...base, status: 'infra-failure', error: `invalid request: ${v.errors.join('; ')}` };
  const work = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'uve-req-'));
  fs.mkdirSync(work, { recursive: true });
  const controlFile = path.join(work, 'control.jsonl');
  const logFile = path.join(work, 'output.log');
  const report = path.join(work, 'report.json');
  fs.writeFileSync(controlFile, '');
  const adapter = ADAPTERS[req.adapter];
  let command;
  if (worker) command = { cmd: worker.cmd, args: worker.args ?? [], env: worker.env ?? {} };
  else if (!adapter) return { ...base, status: 'infra-failure', error: `adapter ${req.adapter} has no runner` };
  else command = adapter.batchCommand({ ...ctx, tmpDir: work }, req.tests, report);
  const proc = await runProcess({ ...command, env: { ...buildEnv(req), ...command.env }, cwd: ctx?.root ?? process.cwd(), timeoutMs: req.timeoutMs, signal, controlFile, logFile, kill, isGone, onAck, confirmTries });
  const ackInfo = { acks: proc.acks ?? [], resourcesReleasable: proc.treeCleaned === true };
  if (proc.cancelled) return { ...base, status: 'cancelled', error: 'cancelled by caller', ...ackInfo };
  if (proc.timedOut) return { ...base, status: 'timeout', error: `timed out after ${req.timeoutMs} ms`, ...ackInfo };
  if (proc.error) return { ...base, status: 'infra-failure', error: proc.error };
  if (proc.signal) return { ...base, status: 'infra-failure', error: `process killed by ${proc.signal}`, logTail: tail(logFile) };
  if (worker) {
    const res = assembleResponse(req, readText(controlFile));
    if (res.status === 'ok' && proc.code !== 0) return { ...base, status: 'infra-failure', error: `worker exited ${proc.code} after an ok final frame`, logTail: tail(logFile) };
    return res.status === 'infra-failure' ? { ...res, logTail: tail(logFile) } : res;
  }
  // Adapter mode: same completeness rule as runBatch — exit 0/1 (pytest 5 = none collected) plus a parsable report.
  const parsed = adapter.parseReport({ ...ctx, tmpDir: work }, req.tests, report);
  const crashed = !parsed.ok || proc.code == null || (proc.code > 1 && proc.code !== 5);
  if (crashed) return { ...base, status: 'infra-failure', error: parsed.error ?? `exit ${proc.code}`, logTail: tail(logFile) };
  const results = parsed.results ?? [];
  const failing = results.some((r) => r.outcome === 'failed' || r.outcome === 'error') || (parsed.fileErrors ?? []).length > 0 || proc.code === 1;
  if (!failing && results.length === 0 && req.tests.length > 0) return { ...base, status: 'infra-failure', error: 'process exited 0 but reported no results', logTail: tail(logFile) };
  // Adapter mode: the framework report must account for every requested file/id (reports name files, not ids).
  const covered = new Set([...results.map((r) => r.file), ...(parsed.fileErrors ?? []).map((e) => e.file)]);
  const wanted = req.tests.filter((t) => !t.includes(' > ') && !t.includes('::'));
  const missing = wanted.filter((t) => !covered.has(t));
  if (missing.length && !failing) return { ...base, status: 'infra-failure', incomplete: true, error: `incomplete scope: no result for ${missing.length} of ${req.tests.length} requested tests`, logTail: tail(logFile) };
  return { ...base, status: failing ? 'test-failure' : 'ok', executed: req.tests, results: results.map((r) => ({ id: r.id, outcome: r.outcome })), fileErrors: parsed.fileErrors ?? [] };
}

// Explicit retry policy: { maxAttempts, retryOn:['infra-failure'] }. Default (no policy) = exactly one attempt.
// `timeout`/`cancelled` are uncertain actions and are retried only when listed. Each retry gets a NEW attemptId;
// every attempt's response is kept in `attempts`.
// KEEP (test-only export): only coverage of the no-silent-retry/new-attemptId contract (uveWorkerProtocol.test.js).
export async function executeWithPolicy(req, opts = {}, policy = null) {
  const max = policy && Number.isInteger(policy.maxAttempts) && policy.maxAttempts > 1 ? policy.maxAttempts : 1;
  const retryOn = new Set(policy?.retryOn ?? []);
  const attempts = [];
  let cur = req;
  for (let i = 0; i < max; i += 1) {
    const res = await executeRequest(cur, opts);
    attempts.push(res);
    if (res.status === 'ok' || res.status === 'test-failure' || !retryOn.has(res.status) || i === max - 1) break;
    cur = { ...req, attemptId: newId('attempt') };
  }
  return { final: attempts[attempts.length - 1], attempts };
}

// KEEP (test-only export): request constructor used by uveWorkerProtocol/Receipts/uveTrust tests.
export function makeRequest(fields) {
  return { protocol: PROTOCOL_VERSION, requestId: newId('req'), attemptId: newId('attempt'), actionId: newId('act'), projectId: 'local', snapshotId: 'snap-local', candidateId: newId('cand'), inputs: {}, env: {}, timeoutMs: 600_000, ...fields };
}
