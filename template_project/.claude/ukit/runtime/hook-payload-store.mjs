// hook-payload-store.mjs — atomic payload lifecycle for hook chains (TASK-031, H24).
//
// The OMP bridge used to stage EVERY chain payload through a temp file and pay a
// synchronous stale-file sweep (readdir + statSync per entry) before each exec —
// unbounded filesystem work on the critical path, outside the runner's timeout
// scope. This module keeps `@temp-file` transport (macOS ARG_MAX protection for
// PostToolUse payloads that embed whole tool outputs) but makes the request path
// O(1):
//   - payloads at or under PAYLOAD_INLINE_MAX_BYTES never touch the filesystem;
//   - over-cap payloads are written once, atomically (tmp + rename), owner-only;
//   - stale sweeps are sampled (default 1/16 of file-mode chains), bounded
//     (<= maxEntries entries of stat/rm work), and deferred off the request path
//     by the caller;
//   - probePayloadIntegrity lets the bridge verify, after a chain returns, that
//     the file it staged is what the chain actually read.
// Readers (hook-chain-runner.mjs) keep accepting the `@path` argv form unchanged.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

// Comfortably under both macOS limits (256KB per argv entry, ~1MB total ARG_MAX
// including environment), so a chain never fails exec before any hook runs.
export const PAYLOAD_INLINE_MAX_BYTES = 64 * 1024;

const SWEEP_PROBABILITY_DEFAULT = 1 / 16;
const SWEEP_MAX_ENTRIES = 128;
const SWEEP_MAX_AGE_MS = 60 * 60 * 1000;

function sweepProbabilityFromEnv() {
  const raw = Number(process.env.UKIT_HOOK_SWEEP_PROBABILITY);
  if (!Number.isFinite(raw)) return SWEEP_PROBABILITY_DEFAULT;
  return Math.min(1, Math.max(0, raw));
}

function inlineReference(payloadText, bytes) {
  return {
    mode: 'inline',
    arg: payloadText,
    text: payloadText,
    path: null,
    bytes,
    cleanup() { /* nothing was staged — O(1) by construction */ },
    async cleanupAsync() { /* nothing was staged — O(1) by construction */ },
  };
}

// createPayloadReference(text, {maxBytes, deadlineMs, dir}) ->
//   { mode: 'inline'|'file', arg, text, path, bytes, cleanup() }
//
// `arg` is what the bridge passes to the runner: the payload text itself for
// inline mode (raw JSON never starts with '@', so the two forms stay
// unambiguous), or `@<safe-temp-path>` for file mode. `cleanup()` removes a
// staged file exactly once and is a no-op for inline mode. Any staging failure
// (unwritable root, deadline exhausted) degrades to inline transport — the
// bridge owns the policy for what an oversized argv then costs at exec.
export function createPayloadReference(text, {
  maxBytes = PAYLOAD_INLINE_MAX_BYTES,
  deadlineMs = 250,
  dir,
} = {}) {
  const payloadText = String(text ?? '');
  const bytes = Buffer.byteLength(payloadText, 'utf8');
  if (bytes <= maxBytes) return inlineReference(payloadText, bytes);
  try {
    const startedAt = Date.now();
    if (!(deadlineMs > 0) || Date.now() - startedAt > deadlineMs) {
      throw new Error('payload staging deadline exhausted');
    }
    if (!dir) throw new Error('payload staging dir is required for over-cap payloads');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const name = `${Date.now().toString(36)}-${process.pid}-${crypto.randomBytes(6).toString('hex')}.json`;
    const finalPath = path.join(dir, name);
    const tmpPath = path.join(dir, `.${name}.tmp`);
    // Atomic lifecycle: readers either see the complete previous state or the
    // complete new file — never a partial write mid-stream.
    fs.writeFileSync(tmpPath, payloadText, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, finalPath);
    return {
      mode: 'file',
      arg: `@${finalPath}`,
      text: payloadText,
      path: finalPath,
      bytes,
      cleanup() {
        try { fs.rmSync(finalPath, { force: true }); } catch { /* best effort */ }
      },
      async cleanupAsync() {
        try { await fsp.rm(finalPath, { force: true }); } catch { /* best effort */ }
      },
    };
  } catch {
    return inlineReference(payloadText, bytes);
  }
}

// createPayloadReferenceAsync(text, {maxBytes, deadlineMs, dir}) -> Promise<reference>
//
// TASK-008 (SPEC §S8, OMP-6): the sync variant's mkdirSync/writeFileSync/renameSync
// run deadline-free on the CALLER's event loop — on the omp host a stalled mount
// freezes the whole app, and the deadlineMs check at t≈0 is decorative because a
// stalled sync call never returns to re-check it. This variant does the same
// atomic staging through async fs raced against a real deadline; on expiry or
// any failure it degrades to inline transport exactly like the sync path.
// The losing fs promise is left to settle in the background — it is unref'd by
// the race and its result discarded; worst case it completes a tmp write that
// the sampled sweep later reclaims.
export async function createPayloadReferenceAsync(text, {
  maxBytes = PAYLOAD_INLINE_MAX_BYTES,
  deadlineMs = 250,
  dir,
} = {}) {
  const payloadText = String(text ?? '');
  const bytes = Buffer.byteLength(payloadText, 'utf8');
  if (bytes <= maxBytes) return inlineReference(payloadText, bytes);
  if (!(deadlineMs > 0) || !dir) return inlineReference(payloadText, bytes);

  const stage = (async () => {
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    const name = `${Date.now().toString(36)}-${process.pid}-${crypto.randomBytes(6).toString('hex')}.json`;
    const finalPath = path.join(dir, name);
    const tmpPath = path.join(dir, `.${name}.tmp`);
    await fsp.writeFile(tmpPath, payloadText, { encoding: 'utf8', mode: 0o600 });
    await fsp.rename(tmpPath, finalPath);
    return {
      mode: 'file',
      arg: `@${finalPath}`,
      text: payloadText,
      path: finalPath,
      bytes,
      // TASK-002 (OMP-4): the bridge request path awaits cleanupAsync(); the
      // sync-named cleanup() is kept for tests/CLI but must not run a blocking
      // fs call on the omp host loop either — it delegates to the same async
      // removal fire-and-forget.
      cleanup() {
        fsp.rm(finalPath, { force: true }).catch(() => { /* best effort */ });
      },
      async cleanupAsync() {
        try { await fsp.rm(finalPath, { force: true }); } catch { /* best effort */ }
      },
    };
  })();
  // Fail-open contract (TASK-008 fix): the race must resolve to inline on ANY
  // staging outcome that is not a completed file — deadline expiry AND fs
  // rejection (ENOTDIR/EACCES/EROFS on a read-only or wedged mount). Racing the
  // raw stage promise let a fast rejection propagate through runScriptChain and
  // skip the whole hook chain; .catch(() => null) consumes it so the winner is
  // always a reference or null. The same catch also swallows a rejection that
  // lands after the deadline already won, so no unhandled rejection escapes.
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), deadlineMs);
    timer.unref?.();
  });
  const winner = await Promise.race([stage.catch(() => null), deadline]);
  clearTimeout(timer);
  if (winner) return winner;
  // The deadline (or a failure) won, so the caller transports inline and never learns the staged
  // path. If the losing write still completes it would leave an orphan payload file (full tool
  // output) until a 1-in-16 sampled sweep eventually ages it out: remove it once it settles.
  stage.then((late) => late?.cleanupAsync?.()).catch(() => { /* best effort */ });
  return inlineReference(payloadText, bytes);
}

// probePayloadIntegrity(reference) -> null | 'missing' | 'partial'
//
// O(1): one stat of the file this bridge staged. Called by the bridge after the
// chain returns and before cleanup — if the file vanished or changed size
// mid-flight, the scripts ran against something other than the host's payload
// and their verdicts are void.
export function probePayloadIntegrity(reference) {
  if (!reference || reference.mode !== 'file' || !reference.path) return null;
  try {
    const stats = fs.statSync(reference.path);
    return stats.size === reference.bytes ? null : 'partial';
  } catch {
    return 'missing';
  }
}

// probePayloadIntegrityAsync(reference) -> Promise<null | 'missing' | 'partial'>
//
// TASK-002 (OMP-4): async twin of probePayloadIntegrity. The sync variant's
// statSync runs on the CALLER's event loop — on the omp host a stalled mount
// freezes the whole app (the socket-closed bug class). Identical verdicts.
export async function probePayloadIntegrityAsync(reference) {
  if (!reference || reference.mode !== 'file' || !reference.path) return null;
  try {
    const stats = await fsp.stat(reference.path);
    return stats.size === reference.bytes ? null : 'partial';
  } catch {
    return 'missing';
  }
}

// sweepStalePayloadsAsync(dir, {now, maxAgeMs, maxEntries}) ->
//   Promise<{sampled, scanned, removed}>
//
// TASK-002 (OMP-4): async twin of sweepStalePayloads — same bounded semantics
// through fs.promises so the omp host loop never blocks on directory work.
export async function sweepStalePayloadsAsync(dir, {
  now = Date.now,
  maxAgeMs = SWEEP_MAX_AGE_MS,
  maxEntries = SWEEP_MAX_ENTRIES,
  random = Math.random,
} = {}) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return { sampled: true, scanned: 0, removed: 0 };
  }
  const cutoff = now() - maxAgeMs;
  const eligibleNames = names.filter((name) => name.endsWith('.json') || name.endsWith('.tmp'));
  // FR-002 (BUG-2): scan a circular window of at most maxEntries names from a
  // random start so files past the first maxEntries are eventually pruned.
  const total = eligibleNames.length;
  const rawStart = total > maxEntries ? Math.floor(random() * total) : 0;
  const start = Number.isFinite(rawStart) ? Math.min(total - 1, Math.max(0, rawStart)) : 0;
  const limit = Math.min(maxEntries, total);
  let scanned = 0;
  let removed = 0;
  for (let i = 0; i < limit; i += 1) {
    const name = eligibleNames[(start + i) % total];
    scanned += 1;
    const filePath = path.join(dir, name);
    try {
      if ((await fsp.stat(filePath)).mtimeMs < cutoff) {
        await fsp.rm(filePath, { force: true });
        removed += 1;
      }
    } catch { /* raced away — fine */ }
  }
  return { sampled: true, scanned, removed };
}

// maybeSweepStalePayloadsAsync(dir, {probability, random, ...}) ->
//   Promise<sweep report>
//
// TASK-002 (OMP-4): async twin of maybeSweepStalePayloads — identical sampled
// gate, delegating to sweepStalePayloadsAsync.
export async function maybeSweepStalePayloadsAsync(dir, {
  probability,
  random = Math.random,
  now,
  maxAgeMs,
  maxEntries,
} = {}) {
  const p = Number.isFinite(probability) ? Math.min(1, Math.max(0, probability)) : sweepProbabilityFromEnv();
  if (random() >= p) return { sampled: false, scanned: 0, removed: 0 };
  return sweepStalePayloadsAsync(dir, { now, maxAgeMs, maxEntries, random });
}

// sweepStalePayloads(dir, {now, maxAgeMs, maxEntries}) -> {sampled, scanned, removed}
//
// Bounded: processes at most maxEntries directory entries regardless of how many
// stale files accumulated (the crash-after-abandon scenario), so even an
// unsampled sweep cannot stall a session on a huge directory. Fresh files and
// non-payload entries are never removed.
export function sweepStalePayloads(dir, {
  now = Date.now,
  maxAgeMs = SWEEP_MAX_AGE_MS,
  maxEntries = SWEEP_MAX_ENTRIES,
  random = Math.random,
} = {}) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return { sampled: true, scanned: 0, removed: 0 };
  }
  const cutoff = now() - maxAgeMs;
  const eligibleNames = names.filter((name) => name.endsWith('.json') || name.endsWith('.tmp'));
  // FR-002 (BUG-2): scan a circular window of at most maxEntries names from a
  // random start so files past the first maxEntries are eventually pruned.
  const total = eligibleNames.length;
  const rawStart = total > maxEntries ? Math.floor(random() * total) : 0;
  const start = Number.isFinite(rawStart) ? Math.min(total - 1, Math.max(0, rawStart)) : 0;
  const limit = Math.min(maxEntries, total);
  let scanned = 0;
  let removed = 0;
  for (let i = 0; i < limit; i += 1) {
    const name = eligibleNames[(start + i) % total];
    scanned += 1;
    const filePath = path.join(dir, name);
    try {
      if (fs.statSync(filePath).mtimeMs < cutoff) {
        fs.rmSync(filePath, { force: true });
        removed += 1;
      }
    } catch { /* raced away — fine */ }
  }
  return { sampled: true, scanned, removed };
}

// maybeSweepStalePayloads(dir, {probability, random, ...}) -> sweep report
//
// Sampled gate: by default only ~1 in 16 file-mode chain requests pays for a
// (bounded) sweep at all. Probability comes from the caller, or from
// UKIT_HOOK_SWEEP_PROBABILITY (clamped to [0,1]) so operators and tests can
// disable or force sweeping without editing code.
export function maybeSweepStalePayloads(dir, {
  probability,
  random = Math.random,
  now,
  maxAgeMs,
  maxEntries,
} = {}) {
  const p = Number.isFinite(probability) ? Math.min(1, Math.max(0, probability)) : sweepProbabilityFromEnv();
  if (random() >= p) return { sampled: false, scanned: 0, removed: 0 };
  return sweepStalePayloads(dir, { now, maxAgeMs, maxEntries, random });
}
