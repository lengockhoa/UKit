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
// Overrides (maintainers/tests): UKIT_NATIVE=0 disables the backend;
// UKIT_NATIVE_BIN=<path> uses an explicit binary (no manifest check).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const NATIVE_PROTOCOL_VERSION = 1;
export const NATIVE_BINARY_NAME = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
export const NATIVE_MANIFEST_NAME = 'manifest.json';
const MAX_RESPONSE_BYTES = 256 * 1024 * 1024;

// Installed layout: `.claude/ukit/index/lib/native.mjs` → `.claude/ukit/native/`.
export const DEFAULT_NATIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'native');

export function nativePlatformKey(platform = process.platform, arch = process.arch) {
  return `${platform}-${arch}`;
}

let resolvedCache = null;
let resolvedCacheKey = null;
// A spawn-level failure (crash, bad response) disables the backend for the rest
// of the process so a broken artifact costs one failed spawn, not one per call.
let processDisabledReason = null;
let lastStatus = null;

export function resetNativeBackendCache() {
  resolvedCache = null;
  resolvedCacheKey = null;
  processDisabledReason = null;
  lastStatus = null;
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
      if (!result.ok && !['timeout', 'aborted'].includes(result.reason) && !['bad-request', 'root-unavailable'].includes(result.reason)) {
        processDisabledReason = result.reason;
      }
      lastStatus = result.ok
        ? { op, backend: 'native', source: backend.source, ms }
        : { op, backend: 'js', reason: result.reason, detail: result.detail ?? null, ms };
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
      let response;
      try {
        response = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        finish({ ok: false, reason: 'crashed' });
        return;
      }
      if (response?.protocol !== NATIVE_PROTOCOL_VERSION) {
        finish({ ok: false, reason: 'protocol-mismatch', detail: `response ${response?.protocol}` });
        return;
      }
      if (response.ok !== true) {
        const code = String(response?.error?.code ?? 'error');
        finish({ ok: false, reason: code, detail: response?.error?.message ?? null });
        return;
      }
      finish({ ok: true, value: response });
    });
    child.stdin.on('error', () => { /* surfaced through close/error */ });
    child.stdin.end(JSON.stringify({ op, protocol: NATIVE_PROTOCOL_VERSION, ...payload }));
  });
}
