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
