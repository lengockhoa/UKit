// TASK-C91-015 — source-side twins of the observability-emit hardening plus
// the crash/import sinks the task owns:
//   W3-OB3  segments/internal.js readState fails CLOSED on a corrupt
//           _state.json (the append gate sees disabled) and writeState
//           publishes via tmp + rename.
//   W3-OB2  recorder.js's CONFIG_INVALID report latches per PROCESS, not
//           per recorder instance (observability-emit.mjs creates one per emit).
//   W3-OB1  sanitizeObserved drops denied payload fields case-insensitively.
//   W2-B4   validateSupportBundle bounds both file-mode reads and buffer
//           inputs at IMPORT_LIMITS.MAX_TOTAL_BYTES.
//   C90-15  crash.js tmp names carry per-call entropy, not pid alone.

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

import { registerCrashCapture } from '../../../src/core/observability/emit/crash.js';
import { validateSupportBundle, IMPORT_LIMITS } from '../../../src/core/observability/support/import.js';
import { readState, writeState, STATE_FILE } from '../../../src/core/observability/segments/internal.js';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { resetSamplingConfigInvalid } from '../../../src/core/observability/emit/config.js';
import { sanitizeObserved } from '../../../src/core/observability/privacy/sanitizeObserved.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const tmpRoots = [];
const captures = [];

function tmp(prefix = 'ukit-c91-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (captures.length) {
    try { captures.pop().dispose(); } catch {}
  }
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

let seq = 0;
function mkRecord(overrides = {}) {
  seq += 1;
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${seq}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-c91',
    span_id: `span-${seq}`,
    parent_span_id: null,
    execution_id: 'exec-c91',
    session_id: 'session-c91',
    project_ref: 'project-c91',
    boot_id: 'boot-c91',
    writer_id: 'writer-c91',
    sequence: seq,
    wall_time_utc: '2026-09-29T00:00:00.010Z',
    monotonic_ns: seq * 1_000_000,
    importance: 'normal',
    privacy_class: 'internal',
    payload: { operation: 'task' },
    ...overrides,
  };
}

describe('C90-15: crash tmp names carry per-call entropy', () => {
  it('writeRecord publishes via <target>.tmp-<pid>-<random> distinct per write', () => {
    const root = tmp();
    const c = registerCrashCapture({ root, writerId: 'w', bootId: 'b' });
    captures.push(c);
    expect(c.ok).toBe(true);

    const tmpPaths = [];
    const origWriteFileSync = fs.writeFileSync;
    const writeSpy = vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, opts) => {
      const name = String(file);
      if (name.includes('.tmp-')) tmpPaths.push(name);
      return origWriteFileSync.call(fs, file, data, opts);
    });
    try {
      c._onError(new Error('first'), 'uncaught_exception');
      c._onError(new Error('second'), 'uncaught_exception');
    } finally {
      writeSpy.mockRestore();
    }
    expect(tmpPaths.length).toBe(2);
    for (const p of tmpPaths) {
      expect(path.basename(p)).toMatch(/^crash-b-\d+\.json\.tmp-\d+-[0-9a-f]+$/);
    }
    expect(tmpPaths[0]).not.toBe(tmpPaths[1]);
    const files = fs.readdirSync(path.join(root, 'crashes')).sort();
    expect(files).toEqual(['crash-b-1.json', 'crash-b-2.json']);
  });
});

describe('W2-B4: support-bundle reads are size-bounded', () => {
  it('file-mode bundle larger than the total cap rejects without unzipping', async () => {
    const zipPath = path.join(tmp(), 'huge.zip');
    // Sparse file — the point is the pre-read stat, not real bytes.
    const fd = fs.openSync(zipPath, 'w');
    fs.ftruncateSync(fd, IMPORT_LIMITS.MAX_TOTAL_BYTES + 1);
    fs.closeSync(fd);
    const res = await validateSupportBundle({ path: zipPath });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('bundle_too_large');
  });

  it('buffer input larger than the total cap rejects with the same reason', async () => {
    const res = await validateSupportBundle({
      buffer: Buffer.alloc(IMPORT_LIMITS.MAX_TOTAL_BYTES + 1),
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('bundle_too_large');
  });

  it('a directory member over the entry cap rejects before its bytes are read', async () => {
    const dir = path.join(tmp(), 'bundle-dir');
    fs.mkdirSync(dir, { recursive: true });
    const fat = path.join(dir, 'records.jsonl');
    const fd = fs.openSync(fat, 'w');
    fs.ftruncateSync(fd, IMPORT_LIMITS.MAX_ENTRY_BYTES + 1);
    fs.closeSync(fd);
    const res = await validateSupportBundle({ path: dir });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('entry_too_large');
  });
});

describe('W3-OB3: _state.json read fails closed, writes are atomic (canonical)', () => {
  it('readState defaults to open on ENOENT and disabled on corrupt state', async () => {
    const root = tmp();
    const missing = await readState(root);
    expect(missing.disabled).toBe(false);

    fs.writeFileSync(path.join(root, STATE_FILE), '{invalid', 'utf8');
    const corrupt = await readState(root);
    expect(corrupt.disabled).toBe(true);

    fs.writeFileSync(path.join(root, STATE_FILE), '"just a string"', 'utf8');
    expect((await readState(root)).disabled).toBe(true);

    fs.writeFileSync(path.join(root, STATE_FILE), JSON.stringify({ disabled: false }), 'utf8');
    expect((await readState(root)).disabled).toBe(false);
  });

  it('appendRecord refuses writes while _state.json is corrupt', async () => {
    const root = path.join(tmp(), 'segments');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, STATE_FILE), '{invalid', 'utf8');
    const res = await appendRecord(root, mkRecord());
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('disabled');
    expect(fs.existsSync(path.join(root, 'active.jsonl'))).toBe(false);
  });

  it('writeState publishes via tmp+rename — never a direct write to _state.json', async () => {
    const root = tmp();
    const statePath = path.join(root, STATE_FILE);
    const writeSpy = vi.spyOn(fs.promises, 'writeFile');
    const renameSpy = vi.spyOn(fs.promises, 'rename');
    try {
      const ok = await writeState(root, { ...STATE_DEFAULTS_FOR_TEST, active_since_ms: 1 });
      expect(ok).toBe(true);
      const direct = writeSpy.mock.calls.filter((c) => String(c[0]) === statePath);
      expect(direct.length).toBe(0);
      const renames = renameSpy.mock.calls.map((c) => [String(c[0]), String(c[1])]);
      expect(renames.some(([from, to]) => to === statePath && /_state\.json\.tmp-/.test(from))).toBe(true);
      JSON.parse(fs.readFileSync(statePath, 'utf8'));
    } finally {
      writeSpy.mockRestore();
      renameSpy.mockRestore();
    }
  });

  // TASK-C91-015 review r1: fail-closed is an in-memory verdict only. A
  // transient read error (EACCES / IO_TIMEOUT) inside enforceRetention must
  // never persist its synthesized disabled:true — the store stays open once
  // the error clears.
  it('a transient state-read failure never persists disabled:true', async () => {
    const root = tmp();
    // resolveRoot realpaths the segment dir (macOS /var → /private/var) —
    // the injected failure must match the resolved path, not the tmp alias.
    const statePath = path.join(fs.realpathSync(root), STATE_FILE);
    await writeState(root, { ...STATE_DEFAULTS_FOR_TEST, expired_segments: 7 });

    const origRead = fs.promises.readFile.bind(fs.promises);
    let stateReads = 0;
    // Second read of _state.json — the one inside enforceRetention — fails
    // transiently; every other readFile (including the first readState in
    // appendRecord) behaves normally.
    const readSpy = vi.spyOn(fs.promises, 'readFile').mockImplementation((file, ...rest) => {
      if (String(file) === statePath) {
        stateReads += 1;
        if (stateReads === 2) {
          return Promise.reject(Object.assign(new Error('transient deny'), { code: 'EACCES' }));
        }
      }
      return origRead(file, ...rest);
    });
    let res;
    try {
      res = await appendRecord(root, mkRecord());
    } finally {
      readSpy.mockRestore();
    }
    expect(res.ok).toBe(true);
    const persisted = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(persisted.disabled).toBe(false);
    // The store self-heals: the next append under a clean read is open.
    const heal = await appendRecord(root, mkRecord());
    expect(heal.ok).toBe(true);
  });

  it('a real cap breach during a failed read still persists disabled:true', async () => {
    const root = tmp();
    const statePath = path.join(fs.realpathSync(root), STATE_FILE);
    // Pre-seed the active segment over a tiny cap — enforced, not derived.
    fs.writeFileSync(path.join(root, 'active.jsonl'), 'x'.repeat(2048), 'utf8');

    const origRead = fs.promises.readFile.bind(fs.promises);
    let stateReads = 0;
    const readSpy = vi.spyOn(fs.promises, 'readFile').mockImplementation((file, ...rest) => {
      if (String(file) === statePath) {
        stateReads += 1;
        if (stateReads === 2) {
          return Promise.reject(Object.assign(new Error('transient timeout'), { code: 'IO_TIMEOUT' }));
        }
      }
      return origRead(file, ...rest);
    });
    let res;
    try {
      res = await appendRecord(root, mkRecord(), { maxTotalBytes: 1024, maxSegmentBytes: 64 * 1024 * 1024 });
    } finally {
      readSpy.mockRestore();
    }
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('disabled');
    expect(JSON.parse(fs.readFileSync(statePath, 'utf8')).disabled).toBe(true);
  });
});

const STATE_DEFAULTS_FOR_TEST = {
  next_segment_seq: 1,
  expired_segments: 0,
  quarantined_segments: 0,
  disabled: false,
  active_since_ms: null,
};

describe('W3-OB2: CONFIG_INVALID aggregates once per process (canonical recorder)', () => {
  beforeEach(() => resetSamplingConfigInvalid());

  it('separate recorders under a malformed sampling config emit one CONFIG_INVALID', async () => {
    const badConfig = { observability: { stage: 'default', sampling: { rates: 'nope' } } };
    const written = [];
    const writer = async (r) => { written.push(r); return { ok: true }; };
    for (let i = 0; i < 3; i++) {
      const recorder = createRecorder({ root: path.join(tmp(), 'segments'), config: badConfig, writer });
      expect(recorder.emit(mkRecord()).status).toBe('accepted');
      const flush = await recorder.flush({ deadlineMs: 5000 });
      expect(flush.status).toBe('ok');
    }
    const aggregates = written.filter((r) => r.semantic_name === 'telemetry.dropped');
    expect(aggregates.length).toBe(1);
    expect(aggregates[0].payload.reason_code).toBe('CONFIG_INVALID');
    expect(aggregates[0].payload.dropped_count).toBe(1);
    expect(written.filter((r) => r.semantic_name !== 'telemetry.dropped').length).toBe(3);
  });
});

describe('W3-OB1: canonical sanitizeObserved drops denied fields case-insensitively', () => {
  it('mixed-case variants of denied keys never survive the payload', () => {
    const res = sanitizeObserved(mkRecord({
      payload: {
        operation: 'task',
        Prompt: 'LEAK-ME',
        AUTHORIZATION: 'Bearer sekrit',
        CoOkIe: 'a=b',
      },
    }));
    expect(res.ok).toBe(true);
    expect(res.record.payload.operation).toBe('task');
    expect(res.record.payload.Prompt).toBeUndefined();
    expect(res.record.payload.AUTHORIZATION).toBeUndefined();
    expect(res.record.payload.CoOkIe).toBeUndefined();
  });
});
