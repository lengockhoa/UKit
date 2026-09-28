/**
 * agentRuntime/artifacts.js — decision-first-runtime G2 bounded output
 * artifact writer (SPEC §2 G2-FR02/G2-FR09, §4).
 *
 * Streams child stdout/stderr into bounded artifact files under `dir`:
 * per-stream and total byte caps (over-cap input is dropped, the file is
 * marked `truncated:true`), SHA-256 over the bytes actually written, and
 * typed `ArtifactError` on write failure (ENOSPC/EIO) — never an unhandled
 * rejection. Pure I/O module: no policy, no transitions.
 *
 * Interface (frozen this cycle):
 *   createArtifactWriter(dir, limits, deps?) -> writer
 *   writer.open(operationId) -> { stdout, stderr, close() }
 *   close() -> Promise<ArtifactRef[]>
 *   ref: { path, sha256, bytes, truncated, stream, error? }
 *
 * `deps` exists for fault injection in tests: { openImpl, writeImpl,
 * fsyncImpl, closeImpl, mkdirImpl } default to fs.promises equivalents.
 */

import { promises as fs } from 'node:fs';
import { Writable } from 'node:stream';
import crypto from 'node:crypto';
import path from 'node:path';

export class ArtifactError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'ArtifactError';
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

const DEFAULT_LIMITS = Object.freeze({
  maxOutputBytes: 4 * 1024 * 1024,
  maxStderrBytes: 4 * 1024 * 1024,
  maxTotalBytes: Infinity,
});

const STREAMS = ['stdout', 'stderr'];
const PER_STREAM_LIMIT = { stdout: 'maxOutputBytes', stderr: 'maxStderrBytes' };

function toArtifactError(err) {
  if (err instanceof ArtifactError) return err;
  const code = err && err.code === 'ENOSPC' ? 'enospc' : 'artifact_write_failed';
  return new ArtifactError(
    code,
    `artifact write failed: ${err?.message ?? err}`,
    err,
  );
}

export function createArtifactWriter(dir, limits = {}, deps = {}) {
  const lim = { ...DEFAULT_LIMITS, ...limits };
  const d = {
    mkdirImpl: deps.mkdirImpl ?? ((p) => fs.mkdir(p, { recursive: true })),
    openImpl: deps.openImpl ?? ((p) => fs.open(p, 'w')),
    writeImpl: deps.writeImpl ?? ((h, b) => h.write(b)),
    fsyncImpl: deps.fsyncImpl ?? ((h) => h.fsync()),
    closeImpl: deps.closeImpl ?? ((h) => h.close()),
  };

  function open(operationId) {

    // Shared total-bytes budget across both streams.
    let totalBytes = 0;

    const streams = {};
    for (const stream of STREAMS) {
      const filePath = path.join(dir, `${operationId}.${stream}.log`);
      const cap = lim[PER_STREAM_LIMIT[stream]];
      const state = {
        stream,
        path: filePath,
        handle: null,
        handleReady: null,
        hash: crypto.createHash('sha256'),
        bytes: 0,
        truncated: false,
        error: null,
        finished: null,
      };

      state.handleReady = (async () => {
        try {
          await d.mkdirImpl(dir);
          state.handle = await d.openImpl(filePath);
        } catch (err) {
          throw toArtifactError(err);
        }
      })();
      // Mark handled so a failed open never surfaces as an unhandled
      // rejection before write()/close() await it; awaiters still reject.
      state.handleReady.catch(() => {});

      const writable = new Writable({
        async write(chunk, _enc, cb) {
          try {
            await state.handleReady;
            const perStreamRoom = Math.max(0, cap - state.bytes);
            const totalRoom = Math.max(0, lim.maxTotalBytes - totalBytes);
            const room = Math.min(perStreamRoom, totalRoom);
            if (room <= 0) {
              state.truncated = true;
              cb();
              return;
            }
            const slice =
              chunk.length > room ? chunk.subarray(0, room) : chunk;
            if (chunk.length > room) state.truncated = true;
            try {
              await d.writeImpl(state.handle, slice);
            } catch (err) {
              throw toArtifactError(err);
            }
            state.hash.update(slice);
            state.bytes += slice.length;
            totalBytes += slice.length;
            cb();
          } catch (err) {
            cb(err instanceof ArtifactError ? err : toArtifactError(err));
          }
        },
      });

      // Keep a record of the first stream error without leaving an unhandled
      // 'error' event (Writable emits asynchronously). Consumers attaching
      // their own listener (pipeline) still receive it.
      state.finished = new Promise((resolve) => {
        writable.on('error', (err) => {
          if (!state.error) {
            state.error =
              err instanceof ArtifactError ? err : toArtifactError(err);
          }
          resolve();
        });
        writable.on('finish', () => resolve());
      });

      streams[stream] = { writable, state };
    }

    async function close() {
      const refs = [];
      for (const stream of STREAMS) {
        const { writable, state } = streams[stream];
        if (!writable.destroyed && !writable.writableEnded) {
          writable.end();
        }
        await state.finished;
        // Whatever was written must be durable before refs are returned —
        // fsync + close even when a write error was recorded (partial file).
        try {
          await state.handleReady;
          if (state.handle) {
            try {
              await d.fsyncImpl(state.handle);
            } catch (err) {
              if (!state.error) state.error = toArtifactError(err);
            }
            try {
              await d.closeImpl(state.handle);
            } catch (err) {
              if (!state.error) state.error = toArtifactError(err);
            }
          }
        } catch (err) {
          // open itself failed — nothing to fsync; record the typed error.
          if (!state.error) {
            state.error =
              err instanceof ArtifactError ? err : toArtifactError(err);
          }
        }
        const ref = {
          path: state.path,
          sha256: state.hash.digest('hex'),
          bytes: state.bytes,
          truncated: state.truncated,
          stream: state.stream,
        };
        if (state.error) ref.error = state.error;
        refs.push(ref);
      }
      return refs;
    }

    return { stdout: streams.stdout.writable, stderr: streams.stderr.writable, close };
  }

  return { open };
}

// --- C89-003: single-artifact commit (SPEC §5) ------------------------------
// `createArtifactWriter` streams child stdout/stderr; `writeRunArtifact`
// commits ONE caller-supplied buffer (e.g. a full child report) as a
// checksummed original inside the run directory — the file an envelope's
// evidenceRefs point at. Commit is atomic (temp + fsync + rename) and every
// failure leaves nothing behind.

const ARTIFACT_NAME_RE = /^[A-Za-z0-9._-]{1,200}$/;

// Real FileHandle exposes .sync(), not .fsync(); tolerate both.
const defaultSyncImpl = async (handle) => {
  if (handle && typeof handle.sync === 'function') return handle.sync();
  if (handle && typeof handle.fsync === 'function') return handle.fsync();
  return undefined;
};

/**
 * Persist `bytes` as `<dir>/<name>` and return a checksummed ref:
 * `{path, sha256, bytes, truncated:false, stream:null}`. `name` must be a
 * plain basename — any path component or traversal rejects typed before a
 * single byte touches disk.
 *
 * @param {string} dir run artifact directory
 * @param {string} name basename-only file name
 * @param {Buffer|Uint8Array|string} bytes content to persist
 * @param {object} [opts] `{maxBytes, deps:{mkdirImpl,openImpl,writeImpl,fsyncImpl,closeImpl,renameImpl,unlinkImpl}}`
 * @returns {Promise<object>} artifact ref (same shape family as stream refs)
 */
export async function writeRunArtifact(dir, name, bytes, opts = {}) {
  if (
    typeof dir !== 'string' || dir === ''
    || typeof name !== 'string'
    || !ARTIFACT_NAME_RE.test(name)
    || name === '.' || name === '..'
    || path.basename(name) !== name
  ) {
    throw new ArtifactError(
      'invalid_artifact_name',
      `artifact name must be a basename: ${String(name)}`,
    );
  }
  const maxBytes = Number.isInteger(opts.maxBytes) && opts.maxBytes >= 0
    ? opts.maxBytes
    : DEFAULT_LIMITS.maxOutputBytes;
  const buf = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes === undefined || bytes === null ? '' : bytes);
  if (buf.length > maxBytes) {
    throw new ArtifactError(
      'artifact_too_large',
      `artifact ${name} is ${buf.length} bytes (cap ${maxBytes})`,
    );
  }
  const d = {
    mkdirImpl: opts.deps?.mkdirImpl ?? ((p) => fs.mkdir(p, { recursive: true })),
    openImpl: opts.deps?.openImpl ?? ((p) => fs.open(p, 'w')),
    writeImpl: opts.deps?.writeImpl ?? ((h, b) => h.write(b)),
    fsyncImpl: opts.deps?.fsyncImpl ?? defaultSyncImpl,
    closeImpl: opts.deps?.closeImpl ?? ((h) => h.close()),
    renameImpl: opts.deps?.renameImpl ?? ((a, b) => fs.rename(a, b)),
    unlinkImpl: opts.deps?.unlinkImpl ?? ((p) => fs.unlink(p)),
  };

  const finalPath = path.join(dir, name);
  const tmpPath = path.join(dir, `.${name}.${crypto.randomUUID()}.tmp`);
  let handle;
  try {
    await d.mkdirImpl(dir);
    handle = await d.openImpl(tmpPath);
    if (buf.length > 0) await d.writeImpl(handle, buf);
    await d.fsyncImpl(handle);
    await d.closeImpl(handle);
    handle = undefined;
    await d.renameImpl(tmpPath, finalPath);
  } catch (err) {
    if (handle) {
      try { await d.closeImpl(handle); } catch { /* error already in flight */ }
    }
    try { await d.unlinkImpl(tmpPath); } catch { /* nothing landed */ }
    throw toArtifactError(err);
  }
  return {
    path: finalPath,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    bytes: buf.length,
    truncated: false,
  };
}
