import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs, createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import {
  createArtifactWriter,
  ArtifactError,
} from '../../../src/core/agentRuntime/artifacts.js';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-artifacts-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function readFile(p) {
  return fs.readFile(p);
}

function streamFrom(chunks) {
  return Readable.from(chunks);
}

describe('createArtifactWriter', () => {
  it('small stdout+stderr → two artifact files with sha256, truncated:false', async () => {
    const writer = createArtifactWriter(dir, {
      maxOutputBytes: 1024 * 1024,
      maxStderrBytes: 1024 * 1024,
    });
    const handle = writer.open('op-1');

    const out = Buffer.alloc(100, 'a');
    const err = Buffer.alloc(100, 'b');
    await pipeline(streamFrom([out]), handle.stdout);
    await pipeline(streamFrom([err]), handle.stderr);

    const refs = await handle.close();
    expect(refs).toHaveLength(2);

    const stdoutRef = refs.find((r) => r.stream === 'stdout');
    const stderrRef = refs.find((r) => r.stream === 'stderr');
    expect(stdoutRef).toBeDefined();
    expect(stderrRef).toBeDefined();

    expect(stdoutRef.bytes).toBe(100);
    expect(stderrRef.bytes).toBe(100);
    expect(stdoutRef.truncated).toBe(false);
    expect(stderrRef.truncated).toBe(false);

    const stdoutContent = await readFile(stdoutRef.path);
    const stderrContent = await readFile(stderrRef.path);
    expect(stdoutContent.equals(out)).toBe(true);
    expect(stderrContent.equals(err)).toBe(true);
    expect(stdoutRef.sha256).toBe(sha256(stdoutContent));
    expect(stderrRef.sha256).toBe(sha256(stderrContent));
    expect(path.dirname(stdoutRef.path)).toBe(dir);
    expect(path.dirname(stderrRef.path)).toBe(dir);
    expect(stdoutRef.path).not.toBe(stderrRef.path);
  });

  it('output exceeding cap → file capped, truncated:true, hash covers written bytes only', async () => {
    const cap = 64 * 1024;
    const writer = createArtifactWriter(dir, {
      maxOutputBytes: cap,
      maxStderrBytes: cap,
    });
    const handle = writer.open('op-2');

    const big = Buffer.alloc(1024 * 1024, 'x');
    // Feed in chunks to exercise streaming cap logic.
    const chunks = [];
    for (let i = 0; i < big.length; i += 8192) {
      chunks.push(big.subarray(i, i + 8192));
    }
    await pipeline(streamFrom(chunks), handle.stdout);

    const refs = await handle.close();
    const ref = refs.find((r) => r.stream === 'stdout');
    expect(ref.bytes).toBe(cap);
    expect(ref.truncated).toBe(true);

    const content = await readFile(ref.path);
    expect(content.length).toBe(cap);
    expect(content.equals(big.subarray(0, cap))).toBe(true);
    expect(ref.sha256).toBe(sha256(content));
    // Hash covers written bytes only — not the full source.
    expect(ref.sha256).not.toBe(sha256(big));
  });

  it('injected write failure (ENOSPC) → typed ArtifactError, caller can continue', async () => {
    const enospc = Object.assign(new Error('ENOSPC: no space left on device'), {
      code: 'ENOSPC',
    });
    const deps = {
      writeImpl: async () => {
        throw enospc;
      },
    };
    const writer = createArtifactWriter(dir, { maxOutputBytes: 1 << 20 }, deps);
    const handle = writer.open('op-3');

    // Pipeline rejection must surface the typed error, not the raw ENOSPC.
    let pipelineErr = null;
    try {
      await pipeline(streamFrom([Buffer.alloc(64, 'z')]), handle.stdout);
    } catch (e) {
      pipelineErr = e;
    }
    expect(pipelineErr).toBeInstanceOf(ArtifactError);
    expect(['artifact_write_failed', 'enospc']).toContain(pipelineErr.code);

    // close() resolves (no unhandled rejection); the failed stream's ref
    // carries the typed error so the supervisor can continue.
    const refs = await handle.close();
    const ref = refs.find((r) => r.stream === 'stdout');
    expect(ref.error).toBeInstanceOf(ArtifactError);
    expect(['artifact_write_failed', 'enospc']).toContain(ref.error.code);
  });

  it('binary/empty stream handled; empty stream → valid ref bytes=0', async () => {
    const writer = createArtifactWriter(dir, { maxOutputBytes: 1024 });
    const handle = writer.open('op-4');

    await pipeline(streamFrom([]), handle.stdout);
    const binary = Buffer.from([0x00, 0xff, 0x10, 0x80, 0x00]);
    await pipeline(streamFrom([binary]), handle.stderr);

    const refs = await handle.close();
    const stdoutRef = refs.find((r) => r.stream === 'stdout');
    const stderrRef = refs.find((r) => r.stream === 'stderr');

    expect(stdoutRef.bytes).toBe(0);
    expect(stdoutRef.truncated).toBe(false);
    expect(stdoutRef.sha256).toBe(sha256(Buffer.alloc(0)));
    const emptyFile = await readFile(stdoutRef.path);
    expect(emptyFile.length).toBe(0);

    expect(stderrRef.bytes).toBe(5);
    expect(stderrRef.sha256).toBe(sha256(binary));
  });

  it('total cap across streams enforced', async () => {
    const writer = createArtifactWriter(dir, {
      maxOutputBytes: 1 << 20,
      maxStderrBytes: 1 << 20,
      maxTotalBytes: 100,
    });
    const handle = writer.open('op-5');

    await pipeline(streamFrom([Buffer.alloc(80, 'a')]), handle.stdout);
    await pipeline(streamFrom([Buffer.alloc(80, 'b')]), handle.stderr);

    const refs = await handle.close();
    const total = refs.reduce((n, r) => n + r.bytes, 0);
    expect(total).toBeLessThanOrEqual(100);
    expect(refs.some((r) => r.truncated)).toBe(true);
  });

  it('close() on never-written streams yields valid empty refs', async () => {
    const writer = createArtifactWriter(dir, { maxOutputBytes: 1024 });
    const handle = writer.open('op-6');
    const refs = await handle.close();
    expect(refs).toHaveLength(2);
    for (const r of refs) {
      expect(r.bytes).toBe(0);
      expect(r.truncated).toBe(false);
      expect(r.sha256).toBe(sha256(Buffer.alloc(0)));
    }
  });
});
