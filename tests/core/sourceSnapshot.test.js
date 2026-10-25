import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

// source-snapshot.mjs — the deterministic SOURCE.md writer the create/planner docs
// reference (gate 2 of the roadmap-create field regression). Contract: ONE simple
// command, exclusive write (refuses overwrite), verbatim byte copy of the original,
// recorded sha256, and a --check mode that re-hashes the embedded copy.
//
// The helper ships from template_project/.claude/ukit/index/ (user installs have no
// src/), so these tests import/run the template twin directly.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HELPER = path.join(root, 'template_project/.claude/ukit/index/source-snapshot.mjs');
const BEGIN = '<!-- BEGIN VERBATIM SOURCE';

function run(args, { cwd = root } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [HELPER, ...args], {
      cwd,
      encoding: 'utf8',
    });
    return { code: 0, stdout };
  } catch (err) {
    return { code: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? String(err) };
  }
}

// Embedded copy = every byte after the BEGIN marker line's newline. Byte-exact by
// construction: the writer writes header, marker line, then the original bytes.
function embeddedCopy(snapshotPath) {
  const raw = fs.readFileSync(snapshotPath);
  const idx = raw.indexOf(Buffer.from(`${BEGIN} `));
  const lineEnd = raw.indexOf(0x0a, idx);
  expect(idx).toBeGreaterThan(-1);
  expect(lineEnd).toBeGreaterThan(-1);
  return raw.subarray(lineEnd + 1);
}

let tmpDir;

function makeTmp() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-source-snapshot-'));
  return tmpDir;
}

afterEach(() => {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  tmpDir = undefined;
});

describe('source-snapshot write', () => {
  it('writes SOURCE.md with origin path, sha256, byte count and a byte-identical copy', () => {
    const dir = makeTmp();
    const src = path.join(dir, 'OWNER-ROADMAP.md');
    // Includes UTF-8 multi-byte + a trailing newline + CRLF mix to pin byte fidelity.
    fs.writeFileSync(src, Buffer.from('# Roadmap\n\n- yêu cầu số 1\r\n- last line', 'utf8'));
    const out = path.join(dir, 'SOURCE.md');

    const res = run([src, out]);
    expect(res.code).toBe(0);
    expect(res.stdout).toMatch(/SOURCE\.md/);
    expect(res.stdout).toMatch(/sha256/i);

    const raw = fs.readFileSync(out, 'utf8');
    const original = fs.readFileSync(src);
    const sha = createHash('sha256').update(original).digest('hex');
    expect(raw).toContain(`- Origin: ${src}`);
    expect(raw).toContain(`- SHA-256: ${sha}`);
    expect(raw).toContain(`- Bytes: ${original.length}`);
    expect(embeddedCopy(out).equals(original)).toBe(true);
  });

  it('defaults the output to docs/AI_HANDOFF/SOURCE.md under the cwd', () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, 'hello\n');
    fs.mkdirSync(path.join(dir, 'docs/AI_HANDOFF'), { recursive: true });

    const res = run([src], { cwd: dir });
    expect(res.code).toBe(0);
    const out = path.join(dir, 'docs/AI_HANDOFF/SOURCE.md');
    expect(fs.existsSync(out)).toBe(true);
    expect(embeddedCopy(out).equals(Buffer.from('hello\n'))).toBe(true);
  });

  it('refuses to overwrite an existing snapshot (exclusive write, non-zero exit)', () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, 'v1\n');
    const out = path.join(dir, 'SOURCE.md');

    expect(run([src, out]).code).toBe(0);
    fs.writeFileSync(src, 'v2 — drifted\n');
    const second = run([src, out]);
    expect(second.code).not.toBe(0);
    expect(`${second.stdout}${second.stderr}`).toMatch(/exists|refus/i);
    // The first snapshot is untouched.
    const raw = fs.readFileSync(out, 'utf8');
    expect(raw).not.toContain('v2 — drifted');
    expect(embeddedCopy(out).equals(Buffer.from('v1\n'))).toBe(true);
  });

  it('nested dirs of the output path are created; missing source is a clean error', () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, 'x\n');
    const out = path.join(dir, 'docs/AI_HANDOFF/queued/slug/SOURCE.md');
    expect(run([src, out]).code).toBe(0);
    expect(fs.existsSync(out)).toBe(true);

    const missing = run([path.join(dir, 'nope.md'), path.join(dir, 'OUT.md')]);
    expect(missing.code).not.toBe(0);
    expect(`${missing.stdout}${missing.stderr}`).toMatch(/nope\.md/);
  });
});

describe('source-snapshot --check', () => {
  it('re-hashes the embedded copy against the recorded sha256 and passes unmodified', () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, '# spec\nverbatim bytes\n');
    const out = path.join(dir, 'SOURCE.md');
    expect(run([src, out]).code).toBe(0);
    expect(run(['--check', out]).code).toBe(0);
  });

  it('fails when the embedded copy was tampered with', () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, '# spec\nverbatim bytes\n');
    const out = path.join(dir, 'SOURCE.md');
    expect(run([src, out]).code).toBe(0);

    const raw = fs.readFileSync(out, 'utf8').replace('verbatim bytes', 'tampered bytes');
    fs.writeFileSync(out, raw);
    const res = run(['--check', out]);
    expect(res.code).not.toBe(0);
    expect(`${res.stdout}${res.stderr}`).toMatch(/sha256|mismatch|mismatch/i);
  });

  it('compares against the live original too when given', () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, 'original\n');
    const out = path.join(dir, 'SOURCE.md');
    expect(run([src, out]).code).toBe(0);
    expect(run(['--check', out, src]).code).toBe(0);

    fs.writeFileSync(src, 'edited after snapshot\n');
    const res = run(['--check', out, src]);
    expect(res.code).not.toBe(0);
    expect(`${res.stdout}${res.stderr}`).toMatch(/original|drift|mismatch/i);
  });
});

// ─── Partial-write recovery (in-process injection) ──────────────────────────
//
// A torn write (bytes landed, then the write failed) is not deterministically
// reproducible through a CLI subprocess, so these tests import the helper and
// inject the failure at the fs boundary. process.exit is mocked to a throw so
// the test process survives the helper's exit codes.

describe('source-snapshot partial-write recovery (in-process)', () => {
  // Captured BEFORE any spy: the pristine writeFileSync, immune to mock recursion.
  const pristineWrite = fs.writeFileSync;

  // Denied string-target writes guarantee the module's CLI dispatch (if a future
  // regression drops the main guard) can never create a stray file mid-import.
  function denyNonFdWrites() {
    return vi.spyOn(fs, 'writeFileSync').mockImplementation((target, ...rest) => {
      if (typeof target !== 'number') {
        const denied = new Error('inject: non-fd write denied');
        denied.code = 'EIO';
        throw denied;
      }
      return pristineWrite(target, ...rest);
    });
  }

  function injectTornWrite(partialBytes) {
    return vi.spyOn(fs, 'writeFileSync').mockImplementation((target, data) => {
      if (typeof target !== 'number') {
        const denied = new Error('inject: non-fd write denied');
        denied.code = 'EIO';
        throw denied;
      }
      // Land a few bytes, then the disk gives up (ENOSPC-shaped).
      pristineWrite(target, data.subarray(0, partialBytes));
      const enospc = new Error('ENOSPC: no space left on device, write');
      enospc.code = 'ENOSPC';
      throw enospc;
    });
  }

  async function importHelper() {
    return import(pathToFileURL(HELPER).href);
  }

  it('recovers from a write failure after the exclusive open: partial snapshot removed, retry succeeds', async () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, 'source bytes that survive a torn write\n');
    const out = path.join(dir, 'SOURCE.md');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('PROCESS_EXIT_SENTINEL');
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const importGuard = denyNonFdWrites();
    let mod;
    try {
      mod = await importHelper();
    } finally {
      importGuard.mockRestore();
    }
    expect(typeof mod.writeSnapshot).toBe('function');

    const tornWrite = injectTornWrite(16);
    let exitCalls = [];
    try {
      expect(() => mod.writeSnapshot(src, out)).toThrow('PROCESS_EXIT_SENTINEL');
      // Captured before mockRestore (restore clears call history).
      exitCalls = exitSpy.mock.calls.map((c) => c[0]);
    } finally {
      tornWrite.mockRestore();
      errSpy.mockRestore();
      exitSpy.mockRestore();
    }
    expect(exitCalls).toEqual([2]);
    // The torn snapshot must not survive as an exit-3 tombstone for the retry.
    expect(fs.existsSync(out)).toBe(false);

    // Retry with the real implementation succeeds — no exit 3.
    expect(run([src, out]).code).toBe(0);
    expect(embeddedCopy(out).equals(fs.readFileSync(src))).toBe(true);
  });

  it('never deletes a pre-existing snapshot: EEXIST still refuses and the file is untouched', async () => {
    const dir = makeTmp();
    const src = path.join(dir, 'input.md');
    fs.writeFileSync(src, 'v1\n');
    const out = path.join(dir, 'SOURCE.md');
    fs.writeFileSync(out, 'PRE-EXISTING — KEEP\n');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('PROCESS_EXIT_SENTINEL');
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const importGuard = denyNonFdWrites();
    let mod;
    try {
      mod = await importHelper();
    } finally {
      importGuard.mockRestore();
    }
    expect(typeof mod.writeSnapshot).toBe('function');

    let exitCalls = [];
    try {
      expect(() => mod.writeSnapshot(src, out)).toThrow('PROCESS_EXIT_SENTINEL');
      exitCalls = exitSpy.mock.calls.map((c) => c[0]);
    } finally {
      errSpy.mockRestore();
      exitSpy.mockRestore();
    }
    expect(exitCalls).toEqual([3]);
    expect(fs.readFileSync(out, 'utf8')).toBe('PRE-EXISTING — KEEP\n');
  });
});
