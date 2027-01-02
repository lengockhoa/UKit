// UKit native backend loader (protocol v1).
//
// One prebuilt `ukit-native` executable per platform is copied by `ukit install`
// / `ukit update` into `.claude/ukit/native/` next to a `manifest.json` that pins
// its protocol, platform and sha256. This loader:
//   - resolves and verifies that artifact once per process (checksum, platform,
//     protocol) and never compiles anything;
//   - runs one bounded JSON request per batch operation (no daemon, no per-file
//     spawn);
//   - reports every failure with a distinct reason so callers can fall back to
//     the JS implementation and diagnostics can say exactly why.
//
// Overrides (maintainers/tests): UKIT_NATIVE=0 disables the backend, UKIT_NATIVE=1
// uses it at every size; UKIT_NATIVE_BIN=<path> uses an explicit binary (no
// manifest check, every size). Without an override the index commands follow
// NATIVE_SIZE_RULE below.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { computeImpact } from './impact.mjs';

export const NATIVE_PROTOCOL_VERSION = 1;
export const NATIVE_BINARY_NAME = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
export const NATIVE_MANIFEST_NAME = 'manifest.json';
const MAX_RESPONSE_BYTES = 256 * 1024 * 1024;

// Installed layout: `.claude/ukit/index/lib/native.mjs` → `.claude/ukit/native/`.
export const DEFAULT_NATIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'native');

export function nativePlatformKey(platform = process.platform, arch = process.arch) {
  return `${platform}-${arch}`;
}

// Below these sizes the JS path is as fast or faster: starting a process costs more than the batch
// saves. Values are the measured crossover (docs/release/v5-16-native-boundary.md, "Choice by size").
// `strip` and `grep` also need an average file size: many tiny files are mostly request/response text.
export const NATIVE_SIZE_RULE = Object.freeze({
  discover: Object.freeze({ minFiles: 250 }),
  hash: Object.freeze({ minFiles: 250 }),
  strip: Object.freeze({ minBytes: 512 * 1024, minAverageBytes: 4 * 1024 }),
  grep: Object.freeze({ minFiles: 600, minAverageBytes: 8 * 1024 }),
  mentions: Object.freeze({ minBytes: 512 * 1024 }),
});

// Latest choice per op in this process, for the index commands' own output.
const choices = new Map();
export const getNativeChoices = () => Object.fromEntries(choices);

/**
 * Native or JS for one batch of a known (or cheaply estimated) size; starts nothing. An unknown size
 * (`files: null`) keeps native. The answer is the same index either way, so this is a cost choice only.
 * @returns {{native: boolean, reason: string, files: number|null, bytes: number|null}}
 */
export function chooseNativeForSize(op, { files = null, bytes = null } = {}, { env = process.env } = {}) {
  const toggle = String(env.UKIT_NATIVE ?? '').trim().toLowerCase();
  const rule = NATIVE_SIZE_RULE[op] ?? {};
  let native = true;
  let reason = 'large-enough';
  if (['0', 'off', 'false'].includes(toggle)) [native, reason] = [false, 'disabled'];
  else if (['1', 'on', 'true'].includes(toggle) || String(env.UKIT_NATIVE_BIN ?? '').trim()) reason = 'override';
  else if (files === null) reason = 'size-unknown';
  else if (files === 0 || files < (rule.minFiles ?? 0) || (bytes !== null && (bytes < (rule.minBytes ?? 0) || bytes / files < (rule.minAverageBytes ?? 0)))) {
    [native, reason] = [false, 'below-native-size'];
  }
  const choice = { native, reason, files, bytes };
  if (files !== 0) choices.set(op, choice);
  if (!native && files !== 0) lastStatus = { op, backend: 'js', reason, detail: null };
  return choice;
}

/** One line for the index commands: what each batch really ran on, and why. */
export function describeNativeChoices() {
  return [...choices].map(([op, c]) => {
    const ran = c.native && opOutcomes.get(op);
    const size = c.files === null ? '' : ` ${c.files} files${c.bytes === null ? '' : ` ${Math.round(c.bytes / 1024)} KB`}`;
    return c.native && ran?.backend === 'native' ? `${op}=native (${c.reason}${size})` : `${op}=js (${c.native ? ran?.reason ?? 'not-run' : c.reason}${size})`;
  }).join(', ');
}

let resolvedCache = null;
let resolvedCacheKey = null;
// A spawn-level failure (crash, bad response) disables the backend for the rest
// of the process so a broken artifact costs one failed spawn, not one per call.
let processDisabledReason = null;
let lastStatus = null;
const opOutcomes = new Map(); // op -> latest status of a request in this process
let capabilitiesCache = null;

export function resetNativeBackendCache() {
  capabilitiesCache = null;
  resolvedCache = null;
  resolvedCacheKey = null;
  processDisabledReason = null;
  lastStatus = null;
  choices.clear();
  opOutcomes.clear();
}

export function getLastNativeStatus() {
  return lastStatus;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

/**
 * Resolve the native backend without spawning it.
 * @returns {{ok: true, bin: string, source: 'installed'|'override'} | {ok: false, reason: string, detail?: string}}
 */
export function resolveNativeBackend({ env = process.env, nativeDir = DEFAULT_NATIVE_DIR } = {}) {
  const key = `${env.UKIT_NATIVE ?? ''}\0${env.UKIT_NATIVE_BIN ?? ''}\0${nativeDir}`;
  if (resolvedCache && resolvedCacheKey === key) {
    return processDisabledReason ? { ok: false, reason: processDisabledReason } : resolvedCache;
  }
  resolvedCacheKey = key;
  resolvedCache = resolveUncached(env, nativeDir);
  return resolvedCache;
}

function resolveUncached(env, nativeDir) {
  const toggle = String(env.UKIT_NATIVE ?? '').trim().toLowerCase();
  if (toggle === '0' || toggle === 'off' || toggle === 'false') {
    return { ok: false, reason: 'disabled' };
  }
  const override = String(env.UKIT_NATIVE_BIN ?? '').trim();
  if (override) {
    return fs.existsSync(override)
      ? { ok: true, bin: path.resolve(override), source: 'override' }
      : { ok: false, reason: 'not-installed', detail: override };
  }

  const bin = path.join(nativeDir, NATIVE_BINARY_NAME);
  if (!fs.existsSync(bin)) {
    return { ok: false, reason: 'not-installed' };
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(nativeDir, NATIVE_MANIFEST_NAME), 'utf8'));
  } catch {
    return { ok: false, reason: 'manifest-missing' };
  }
  if (Number(manifest?.protocol) !== NATIVE_PROTOCOL_VERSION) {
    return { ok: false, reason: 'protocol-mismatch', detail: `artifact ${manifest?.protocol}, loader ${NATIVE_PROTOCOL_VERSION}` };
  }
  if (manifest?.platform !== nativePlatformKey()) {
    return { ok: false, reason: 'platform-mismatch', detail: `artifact ${manifest?.platform}, host ${nativePlatformKey()}` };
  }
  try {
    if (sha256File(bin) !== manifest?.sha256) {
      return { ok: false, reason: 'checksum-mismatch' };
    }
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  return { ok: true, bin, source: 'installed', version: manifest?.version ?? null };
}

// The program refused this one request; it is still good for the next.
const REQUEST_ERRORS = ['bad-request', 'root-unavailable', 'unknown-op', 'schedule', 'graph', 'payload-too-large'];
// The line end completes the request: on macOS a loaded machine now and then never delivers the end of the pipe
// (seen with /bin/cat as well), and a program that waits for it stalls until the timeout.
// An index refresh runs beside the user's own work. Left alone these operations take every processor and slow an unrelated
// job by 13 %; a quarter of the processors (1 to 4) keeps the speed-up without that. A caller's own `threads` wins.
const BACKGROUND_OPS = ['discover', 'hash', 'strip'];
export const backgroundThreads = (cpus = os.availableParallelism?.() ?? os.cpus().length) => Math.min(4, Math.max(1, Math.floor(cpus / 4)));
const requestText = (op, payload) => `${JSON.stringify({ op, protocol: NATIVE_PROTOCOL_VERSION, ...(BACKGROUND_OPS.includes(op) ? { threads: backgroundThreads() } : {}), ...payload })}\n`;
function readResponse(text) {
  let response;
  try { response = JSON.parse(text); } catch { return { ok: false, reason: 'crashed' }; }
  if (response?.protocol !== NATIVE_PROTOCOL_VERSION) return { ok: false, reason: 'protocol-mismatch', detail: `response ${response?.protocol}` };
  if (response.ok !== true) return { ok: false, reason: String(response?.error?.code ?? 'error'), detail: response?.error?.message ?? null };
  return { ok: true, value: response };
}

/** runNativeOp for a caller that cannot wait for a promise. Same answers, same reasons. */
export function runNativeOpSync(op, payload, { timeoutMs = 30_000, env = process.env, nativeDir = DEFAULT_NATIVE_DIR } = {}) {
  const backend = resolveNativeBackend({ env, nativeDir }); const startedAt = Date.now(); let result;
  if (!backend.ok) result = { ok: false, reason: backend.reason, detail: backend.detail };
  else {
    const r = spawnSync(backend.bin, [], { input: requestText(op, payload), encoding: 'utf8', timeout: Math.max(1, Math.ceil(timeoutMs)), killSignal: 'SIGKILL', maxBuffer: MAX_RESPONSE_BYTES, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const code = r.error?.code;
    result = code === 'ETIMEDOUT' ? { ok: false, reason: 'timeout' } : code === 'ENOBUFS' ? { ok: false, reason: 'bad-response', detail: 'response too large' }
      : code && code !== 'EPIPE' ? { ok: false, reason: 'spawn-failed', detail: code } : readResponse(r.stdout);
    if (!result.ok && result.reason !== 'timeout' && !REQUEST_ERRORS.includes(result.reason)) processDisabledReason = result.reason;
  }
  const ms = Date.now() - startedAt;
  lastStatus = result.ok ? { op, backend: 'native', source: backend.source, ms } : { op, backend: 'js', reason: result.reason, detail: result.detail ?? null, ms };
  opOutcomes.set(op, lastStatus);
  return { ...result, ms };
}

/**
 * Run one native batch operation.
 * Resolves `{ok: true, value, ms}` or `{ok: false, reason, detail?}` — never
 * throws. reason `timeout`/`aborted` means the deadline/signal fired; other
 * reasons mean the backend is unusable and the caller should fall back.
 */
export function runNativeOp(op, payload, { timeoutMs = 30_000, signal = null, env = process.env, nativeDir = DEFAULT_NATIVE_DIR } = {}) {
  const backend = resolveNativeBackend({ env, nativeDir });
  if (!backend.ok) {
    lastStatus = { op, backend: 'js', reason: backend.reason, detail: backend.detail ?? null };
    opOutcomes.set(op, lastStatus);
    return Promise.resolve({ ok: false, reason: backend.reason, detail: backend.detail });
  }
  if (signal?.aborted) {
    return Promise.resolve({ ok: false, reason: 'aborted' });
  }

  const startedAt = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      const ms = Date.now() - startedAt;
      if (!result.ok && !['timeout', 'aborted'].includes(result.reason) && !REQUEST_ERRORS.includes(result.reason)) {
        processDisabledReason = result.reason;
      }
      lastStatus = result.ok
        ? { op, backend: 'native', source: backend.source, ms }
        : { op, backend: 'js', reason: result.reason, detail: result.detail ?? null, ms };
      opOutcomes.set(op, lastStatus);
      resolve({ ...result, ms });
    };

    let child;
    try {
      child = spawn(backend.bin, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } catch (error) {
      finish({ ok: false, reason: 'spawn-failed', detail: error?.code ?? String(error) });
      return;
    }

    const kill = () => {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    };
    const timer = setTimeout(() => {
      kill();
      finish({ ok: false, reason: 'timeout' });
    }, Math.max(1, Math.ceil(timeoutMs)));
    const onAbort = () => {
      kill();
      finish({ ok: false, reason: 'aborted' });
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });

    const chunks = [];
    let total = 0;
    child.stdout.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_RESPONSE_BYTES) {
        kill();
        finish({ ok: false, reason: 'bad-response', detail: 'response too large' });
        return;
      }
      chunks.push(chunk);
    });
    child.on('error', (error) => finish({ ok: false, reason: 'spawn-failed', detail: error?.code ?? String(error) }));
    child.on('close', () => {
      finish(readResponse(Buffer.concat(chunks).toString('utf8')));
    });
    child.stdin.on('error', () => { /* surfaced through close/error */ });
    child.stdin.end(requestText(op, payload));
  });
}

/**
 * Capabilities the resolved backend reports in its handshake (cached per
 * resolved backend; one spawn). Empty list when unusable, so an older binary
 * that predates an op is never sent it.
 */
export async function getNativeCapabilities(options = {}) {
  const backend = resolveNativeBackend(options);
  if (!backend.ok) return [];
  if (capabilitiesCache?.bin === backend.bin) return capabilitiesCache.list;
  const previous = lastStatus;
  const result = await runNativeOp('handshake', {}, { timeoutMs: 5_000, ...options });
  lastStatus = previous ?? lastStatus;
  const list = result.ok && Array.isArray(result.value?.capabilities) ? result.value.capabilities.map(String) : [];
  if (result.ok) capabilitiesCache = { bin: backend.bin, list };
  return list;
}

export const NATIVE_OPS = Object.freeze(['discover', 'hash', 'grep', 'strip', 'impact', 'schedule', 'select', 'judge', 'execute', 'mentions', 'closure', 'codemode']);

/**
 * Sync, spawn-free description of native capability for the ExecutionPlan.
 * Built only from resolveNativeBackend (already cached per process) and the
 * handshake list when one has been cached. `ops` are the native ops usable on
 * this host; empty on js-fallback. `handshake` tells whether the op list was
 * confirmed by the binary or is the manifest-resolved default.
 */
export function describeNativeCapability(options = {}) {
  const backend = resolveNativeBackend(options);
  if (!backend.ok) {
    return { backend: 'js-fallback', reason: backend.reason, ops: [], handshake: false };
  }
  const confirmed = capabilitiesCache?.bin === backend.bin
    ? NATIVE_OPS.filter((op) => capabilitiesCache.list.includes(op)) : null;
  return {
    backend: 'native',
    reason: backend.source,
    ops: confirmed ?? [...NATIVE_OPS],
    handshake: confirmed !== null,
  };
}

/**
 * Hash many files in ONE native request. Resolves a Map of root-relative
 * posix path -> sha256 hex | null for every file whose native answer is
 * authoritative (a digest, or 'too-large' which the JS reference also maps to
 * null). Files with any other reason (missing, not-file, symlink-escape,
 * unreadable, invalid-path) are left out so the caller's JS reference
 * (`hashFileContent`) decides them — one definition of the edge cases.
 * Resolves null when the backend/capability is unavailable or the call fails.
 */
export async function nativeHashFiles(root, relPaths, { maxBytes, timeoutMs = 30_000, signal = null, env = process.env, nativeDir = DEFAULT_NATIVE_DIR } = {}) {
  if (!Array.isArray(relPaths) || relPaths.length === 0) return null;
  const options = { env, nativeDir };
  try {
    if (!(await getNativeCapabilities(options)).includes('hash')) return null;
    const result = await runNativeOp('hash', { root, files: relPaths, maxBytes }, { timeoutMs, signal, ...options });
    const files = result.ok ? result.value?.files : null;
    if (!Array.isArray(files) || files.length !== relPaths.length) return null;
    const out = new Map();
    files.forEach((file, i) => {
      if (file?.path !== relPaths[i]) return;
      if (typeof file.sha256 === 'string' && /^[0-9a-f]{64}$/.test(file.sha256)) out.set(file.path, file.sha256);
      else if (file.reason === 'too-large') out.set(file.path, null);
    });
    return out;
  } catch {
    return null;
  }
}

/**
 * Probe many files for literal needles in ONE native request (the content-lane
 * batch probe). `needles` must already be lower-cased by the caller. Resolves an
 * array aligned with `relPaths`; each slot is `{size, lines}` when native's
 * answer is authoritative (file read, decoded and searched), or `null` when the
 * caller's JS reference must decide that file (missing, unreadable, too-large,
 * symlink-escape, invalid-path, malformed slot). Resolves null when the
 * backend/capability is unavailable or the call fails.
 */
export async function nativeGrepFiles(root, relPaths, needles, { maxBytes, maxMatchesPerFile = 1, timeoutMs = 30_000, signal = null, env = process.env, nativeDir = DEFAULT_NATIVE_DIR } = {}) {
  if (!Array.isArray(relPaths) || relPaths.length === 0 || !Array.isArray(needles) || needles.length === 0) return null;
  const options = { env, nativeDir };
  try {
    if (!(await getNativeCapabilities(options)).includes('grep')) return null;
    const result = await runNativeOp('grep', { root, files: relPaths, needles, maxBytes, maxMatchesPerFile }, { timeoutMs, signal, ...options });
    const files = result.ok ? result.value?.files : null;
    if (!Array.isArray(files) || files.length !== relPaths.length) return null;
    return files.map((file, i) => {
      if (file?.path !== relPaths[i] || file.reason !== undefined) return null;
      if (!Number.isSafeInteger(file.size) || file.size < 0 || !Array.isArray(file.lines)) return null;
      if (!file.lines.every((n) => Number.isSafeInteger(n) && n >= 1)) return null;
      return { size: file.size, lines: file.lines };
    });
  } catch {
    return null;
  }
}

/**
 * Read many files and strip their comments in ONE native request (the import
 * extractor's `stripCommentsStringAware`, ported 1:1). Resolves a Map of
 * root-relative path -> stripped text for every file native answered
 * authoritatively; any other slot (missing, too-large, symlink-escape, ...) is
 * left out so the caller's JS reference decides it. Resolves null when the
 * backend/capability is unavailable or the call fails.
 */
export async function nativeStripFiles(root, relPaths, { maxBytes, timeoutMs = 30_000, signal = null, env = process.env, nativeDir = DEFAULT_NATIVE_DIR } = {}) {
  if (!Array.isArray(relPaths) || relPaths.length === 0) return null;
  const options = { env, nativeDir };
  try {
    if (!(await getNativeCapabilities(options)).includes('strip')) return null;
    const result = await runNativeOp('strip', { root, files: relPaths, maxBytes }, { timeoutMs, signal, ...options });
    const files = result.ok ? result.value?.files : null;
    if (!Array.isArray(files) || files.length !== relPaths.length) return null;
    const out = new Map();
    files.forEach((file, i) => {
      if (file?.path === relPaths[i] && file.reason === undefined && typeof file.stripped === 'string') out.set(file.path, file.stripped);
    });
    return out;
  } catch {
    return null;
  }
}

/**
 * Count whole-token mentions of `words` in many files in ONE native request (edit-graph.mjs `tokenCounts`,
 * lower-cased the same way). Resolves a Map of path -> Map(word -> count) for every file native answered; any
 * other file is left out so the caller's JS reference decides it. Resolves null when the backend/capability
 * is unavailable or the call fails.
 */
export async function nativeMentionCounts(root, relPaths, words, { maxBytes, timeoutMs = 30_000, signal = null, env = process.env, nativeDir = DEFAULT_NATIVE_DIR } = {}) {
  if (!Array.isArray(relPaths) || relPaths.length === 0 || !Array.isArray(words) || words.length === 0) return null;
  const options = { env, nativeDir };
  try {
    if (!(await getNativeCapabilities(options)).includes('mentions')) return null;
    const result = await runNativeOp('mentions', { root, files: relPaths, words, maxBytes }, { timeoutMs, signal, ...options });
    const files = result.ok ? result.value?.files : null;
    if (!Array.isArray(files) || files.length !== relPaths.length) return null;
    const out = new Map();
    files.forEach((file, i) => {
      if (file?.path !== relPaths[i] || file.reason !== undefined || !Array.isArray(file.counts)) return;
      if (!file.counts.every((c) => Array.isArray(c) && words[c[0]] !== undefined && Number.isSafeInteger(c[1]) && c[1] > 0)) return;
      out.set(file.path, new Map(file.counts.map(([word, count]) => [words[word], count])));
    });
    return out;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Protocol v2 (additive; v1 callers above are unchanged).
// Envelope {v:2, requestId, projectId, snapshotId, candidateId, op, payload};
// the binary answers NDJSON: optional {type:"progress"} frames, then one
// {type:"result"} frame echoing requestId + candidateId with a status.
// ---------------------------------------------------------------------------
export const NATIVE_PROTOCOL_V2 = 2;
export const NATIVE_STATUSES = Object.freeze(['ok', 'incomplete', 'infra-failure', 'test-failure', 'cancelled', 'timeout']);
export const NATIVE_ERROR_CODES = Object.freeze(['startup', 'bad-request', 'unknown-op', 'graph', 'schedule', 'worker', 'evidence', 'version-mismatch', 'payload-too-large']);
export const MAX_V2_REQUEST_BYTES = 64 * 1024 * 1024;

function killTree(child) {
  if (!child?.pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
}

/** Negotiate: picks the highest protocol both sides speak (v2 when the binary lists it). */
export async function negotiateNativeProtocol(options = {}) {
  const backend = resolveNativeBackend(options);
  if (!backend.ok) return { ok: false, reason: backend.reason, version: null };
  const r = await runNativeOp('handshake', {}, { timeoutMs: 5_000, ...options });
  if (!r.ok) return { ok: false, reason: r.reason, version: null };
  const list = Array.isArray(r.value?.protocols) ? r.value.protocols.map(Number) : [Number(r.value?.protocol)];
  const version = list.includes(NATIVE_PROTOCOL_V2) ? NATIVE_PROTOCOL_V2 : (list.includes(1) ? 1 : null);
  return { ok: version !== null, version, protocols: list, capabilities: r.value?.capabilities ?? [], reason: version ? undefined : 'version-mismatch' };
}

/**
 * Run one v2 request. Resolves `{ok, status, requestId, candidateId, payload?,
 * error?, progress[], reason?, ms}` and never throws. `status` is one of
 * NATIVE_STATUSES; bridge-level failures use infra-failure/timeout/cancelled
 * with a `reason`. Responses whose requestId/candidateId do not echo the
 * request are rejected (reason `id-mismatch`). Abort -> cancel line, short
 * grace, then the whole process tree is killed.
 */
export function runNativeOpV2(op, payload, { requestId = crypto.randomUUID(), candidateId, projectId = null, snapshotId = null, timeoutMs = 30_000, signal = null, onProgress = null, env = process.env, nativeDir = DEFAULT_NATIVE_DIR, graceMs = 250 } = {}) {
  const base = { requestId, candidateId, progress: [] };
  const fail = (status, reason, detail) => Promise.resolve({ ...base, ok: false, status, reason, detail: detail ?? null });
  if (typeof candidateId !== 'string' || !candidateId) return fail('infra-failure', 'bad-request', 'candidateId required');
  const backend = resolveNativeBackend({ env, nativeDir });
  if (!backend.ok) return fail('infra-failure', backend.reason, backend.detail);
  if (signal?.aborted) return fail('cancelled', 'aborted');
  const request = JSON.stringify({ v: 2, requestId, projectId, snapshotId, candidateId, op, payload: payload ?? {} });
  if (Buffer.byteLength(request) > MAX_V2_REQUEST_BYTES) return fail('infra-failure', 'payload-too-large');

  const startedAt = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let result = null;
    let buf = '';
    let total = 0;
    const progress = [];
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      resolve({ ...base, progress, ...r, ms: Date.now() - startedAt });
    };
    let child;
    try {
      child = spawn(backend.bin, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: process.platform !== 'win32' });
    } catch (error) {
      finish({ ok: false, status: 'infra-failure', reason: 'spawn-failed', detail: error?.code ?? String(error) });
      return;
    }
    const stop = (status, reason) => { killTree(child); finish({ ok: false, status, reason }); };
    const timer = setTimeout(() => stop('timeout', 'timeout'), Math.max(1, Math.ceil(timeoutMs)));
    const onAbort = () => {
      try { child.stdin.write('{"type":"cancel"}\n'); } catch { /* closed */ }
      setTimeout(() => stop('cancelled', 'aborted'), graceMs).unref?.();
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });

    const onLine = (line) => {
      if (!line.trim() || result) return;
      let frame;
      try { frame = JSON.parse(line); } catch { return stop('infra-failure', 'bad-response'); }
      if (frame?.type === 'progress') {
        progress.push(frame);
        try { onProgress?.(frame); } catch { /* observer errors never fail the op */ }
      } else {
        result = frame;
      }
    };
    child.stdout.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_RESPONSE_BYTES) return stop('infra-failure', 'bad-response');
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
    });
    child.on('error', (error) => finish({ ok: false, status: 'infra-failure', reason: 'spawn-failed', detail: error?.code ?? String(error) }));
    child.on('close', () => {
      if (buf.trim()) onLine(buf);
      if (!result) return finish({ ok: false, status: 'infra-failure', reason: 'crashed' });
      if (result.v !== NATIVE_PROTOCOL_V2) return finish({ ok: false, status: 'infra-failure', reason: 'version-mismatch', detail: `response v${result.v}` });
      if (result.requestId !== requestId || result.candidateId !== candidateId) {
        return finish({ ok: false, status: 'infra-failure', reason: 'id-mismatch', detail: `got ${result.requestId}/${result.candidateId}` });
      }
      const status = NATIVE_STATUSES.includes(result.status) ? result.status : null;
      if (!status) return finish({ ok: false, status: 'infra-failure', reason: 'bad-response', detail: `status ${result.status}` });
      if (result.ok === true && status === 'ok') return finish({ ok: true, status, payload: result.payload });
      return finish({ ok: false, status, reason: result.error?.code ?? status, detail: result.error?.message ?? null, error: result.error ?? null });
    });
    child.stdin.on('error', () => { /* surfaced via close */ });
    child.stdin.write(`${request}\n`);
    // stdin stays open so a cancel line can arrive; the binary exits on its own.
  });
}

/**
 * Open one two-way v2 session (`execute`): frames arrive through `onFrame` as they are written, `send` answers them, `done` resolves
 * like runNativeOpV2. There is no overall time limit: the program holds the limits of what it runs, and the caller has `kill`.
 * It starts outside this process's group and job on every platform, so a Ctrl-C reaches it as a cancel and not as a kill; the end of
 * its input, which the system also closes when this process dies, tells it that nobody is left.
 * `childEnv` (optional) is the complete environment of the child; without it the child inherits this process's (existing callers).
 */
export function openNativeSession(op, payload, { requestId = crypto.randomUUID(), candidateId = 'adhoc', projectId = null, snapshotId = null, onFrame = () => {}, env = process.env, nativeDir = DEFAULT_NATIVE_DIR, childEnv = null, spawnImpl = spawn } = {}) {
  const none = (reason, detail = null) => ({ send() {}, kill() {}, pid: null, done: Promise.resolve({ ok: false, reason, detail }) });
  const backend = resolveNativeBackend({ env, nativeDir });
  if (!backend.ok) return none(backend.reason, backend.detail);
  const request = JSON.stringify({ v: 2, requestId, projectId, snapshotId, candidateId, op, payload });
  if (Buffer.byteLength(request) > MAX_V2_REQUEST_BYTES) return none('payload-too-large');
  let child;
  try { child = spawnImpl(backend.bin, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: true, ...(childEnv ? { env: childEnv } : {}) }); } catch (error) { return none('spawn-failed', error?.code ?? String(error)); }
  let result = null; let bad = null; let rest = ''; const text = new StringDecoder('utf8');
  const kill = () => { try { child.kill('SIGKILL'); } catch { /* already gone */ } };
  const line = (l) => {
    if (!l.trim() || result || bad) return;
    let f; try { f = JSON.parse(l); } catch { bad = 'bad-response'; kill(); return; }
    if (f?.type === 'progress') onFrame(f); else { result = f; child.stdin.end(); }
  };
  child.stdout.on('data', (chunk) => {
    const parts = (rest + text.write(chunk)).split('\n'); rest = parts.pop();
    for (const l of parts) line(l);
    if (rest.length > MAX_V2_REQUEST_BYTES) { bad = 'bad-response'; kill(); }
  });
  child.stdin.on('error', () => { /* surfaced through close */ });
  const done = new Promise((resolve) => {
    child.on('error', (error) => resolve({ ok: false, reason: 'spawn-failed', detail: error?.code ?? String(error) }));
    child.on('close', () => {
      line(rest);
      if (bad || !result) resolve({ ok: false, reason: bad ?? 'crashed' });
      else if (result.v !== NATIVE_PROTOCOL_V2 || result.requestId !== requestId || result.candidateId !== candidateId) resolve({ ok: false, reason: 'id-mismatch' });
      else resolve(result.ok === true ? { ok: true, payload: result.payload } : { ok: false, reason: result.error?.code ?? 'error', detail: result.error?.message ?? null });
    });
  });
  child.stdin.write(`${request}\n`);
  return { send: (message) => { if (child.stdin.writable) child.stdin.write(`${JSON.stringify(message)}\n`); }, kill, pid: child.pid, done };
}

/**
 * Candidate-bound impact plan. Native `impact` over protocol v2 when the binary
 * advertises it, else the JS twin (same algorithm, same on-disk checkpoint).
 * Returns the plan plus `backend`; never decides skipping itself.
 */
export async function nativeImpact(request, { candidateId = 'adhoc', ...options } = {}) {
  const { projectId, snapshotId } = request;
  try {
    const caps = await getNativeCapabilities(options);
    if (caps.includes('impact')) {
      const neg = await negotiateNativeProtocol(options);
      if (neg.version === NATIVE_PROTOCOL_V2) {
        const r = await runNativeOpV2('impact', request, { candidateId, projectId, snapshotId, ...options });
        if (r.ok) return { ...r.payload, backend: 'native' };
        if (['cancelled', 'timeout'].includes(r.status)) return { ok: false, status: r.status, reason: r.reason, backend: 'native' };
        if (r.reason === 'bad-request' || r.reason === 'graph') return { ok: false, status: r.status, reason: r.reason, detail: r.detail, backend: 'native' };
      }
    }
  } catch { /* fall through to JS */ }
  if (request.kept) return { ok: false, backend: null, reason: 'kept-graph-needs-native' }; // the JS twin reads whole lists: the caller sends them
  return { ...computeImpact(request), backend: 'js' };
}
