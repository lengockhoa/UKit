import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

vi.mock('node:child_process', async (importOriginal) => {
  const mod = await importOriginal();
  return {
    ...mod,
    spawn: vi.fn(),
    spawnSync: vi.fn(),
    exec: vi.fn(),
    execFile: vi.fn(),
    fork: vi.fn(),
  };
});
import * as childProcess from 'node:child_process';
import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { appendEvent } from '../../../src/core/agentRuntime/eventStore.js';
import {
  renderOperationTimeline,
  replayOperation,
  DiagnosticsError,
} from '../../../src/core/agentRuntime/diagnostics.js';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-diagnostics-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

function ev(overrides = {}) {
  return {
    eventId: `evt-${overrides.seq ?? Math.random().toString(36).slice(2)}`,
    operationId: 'op-1',
    seq: 1,
    eventType: 'operation.transition',
    observedAt: '2026-09-25T00:00:00.000Z',
    producerVersion: '3.0.8',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { from: 'queued', to: 'starting' },
    ...overrides,
  };
}

async function seedCompleted() {
  await appendEvent(dir, ev({ seq: 1, safePayload: { from: 'queued', to: 'starting' } }));
  await appendEvent(dir, ev({
    seq: 2,
    eventType: 'operation.progress',
    safePayload: { step: 1, code: 'chunk_done' },
  }));
  await appendEvent(dir, ev({ seq: 3, safePayload: { from: 'starting', to: 'running' } }));
  await appendEvent(dir, ev({ seq: 4, safePayload: { from: 'running', to: 'completed' } }));
}

const journalFile = () => path.join(dir, 'events', 'op-1.jsonl');

async function dirHash(root) {
  const out = [];
  async function walk(p) {
    const st = await fs.lstat(p);
    if (st.isDirectory()) {
      for (const e of await fs.readdir(p)) await walk(path.join(p, e));
    } else {
      out.push(crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex'));
    }
  }
  await walk(root);
  return out.sort().join('|');
}

describe('renderOperationTimeline', () => {
  it('completed op journal → ordered steps, terminalState, full replayable', async () => {
    await seedCompleted();
    const t = await renderOperationTimeline(dir, 'op-1');
    expect(t.version).toBe(1);
    expect(t.operationId).toBe('op-1');
    expect(t.steps.map((s) => s.seq)).toEqual([1, 2, 3, 4]);
    expect(t.terminalState).toBe('completed');
    expect(t.journalTruncated).toBe(false);
    expect(t.gaps).toEqual([]);
    expect(Object.isFrozen(t)).toBe(true);
    expect(Object.isFrozen(t.steps[0])).toBe(true);
  });

  it('missing journal → DiagnosticsError journal_missing', async () => {
    await expect(renderOperationTimeline(dir, 'op-1')).rejects.toMatchObject({
      name: 'DiagnosticsError',
      code: 'journal_missing',
    });
    await expect(replayOperation(dir, 'op-1')).rejects.toBeInstanceOf(DiagnosticsError);
  });

  it('truncated tail → journalTruncated:true, steps end at last good seq', async () => {
    await seedCompleted();
    await fs.appendFile(journalFile(), '{"eventId":"evt-x","seq":5');
    const t = await renderOperationTimeline(dir, 'op-1');
    expect(t.journalTruncated).toBe(true);
    expect(t.steps.map((s) => s.seq)).toEqual([1, 2, 3, 4]);
    expect(t.terminalState).toBe('completed');
  });

  it('secret-shaped safePayload never copied into summary text', async () => {
    await appendEvent(dir, ev({ seq: 1, safePayload: { from: 'queued', to: 'starting' } }));
    await appendEvent(dir, ev({
      seq: 2,
      eventType: 'tool.invocation',
      safePayload: {
        cmd: 'export AWS_SECRET=AKIAIOSFODNN7EXAMPLE',
        blob: 'x'.repeat(5000),
      },
    }));
    await appendEvent(dir, ev({ seq: 3, safePayload: { from: 'starting', to: 'running' } }));
    const t = await renderOperationTimeline(dir, 'op-1');
    const raw = JSON.stringify(t);
    expect(raw).not.toContain('AWS_SECRET');
    expect(raw).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(raw).not.toContain('x'.repeat(200));
    expect(t.steps[1].summary).toContain('tool.invocation');
  });
});

describe('replayOperation', () => {
  it('completed op → derivedState completed, replayable full', async () => {
    await seedCompleted();
    const r = await replayOperation(dir, 'op-1');
    expect(r.version).toBe(1);
    expect(r.derivedState).toBe('completed');
    expect(r.lastSeq).toBe(4);
    expect(r.replayable).toBe('full');
    expect(r.gaps).toEqual([]);
    expect(Object.isFrozen(r)).toBe(true);
  });

  it('recovery_required op → partial + recovery_boundary gap, no state inferred past it', async () => {
    await appendEvent(dir, ev({ seq: 1, safePayload: { from: 'queued', to: 'starting' } }));
    await appendEvent(dir, ev({ seq: 2, safePayload: { from: 'starting', to: 'running' } }));
    await appendEvent(dir, ev({ seq: 3, safePayload: { from: 'running', to: 'recovery_required' } }));
    await appendEvent(dir, ev({ seq: 4, eventType: 'model.response', safePayload: {} }));
    const r = await replayOperation(dir, 'op-1');
    expect(r.derivedState).toBe('recovery_required');
    expect(r.replayable).toBe('partial');
    const codes = r.gaps.map((g) => g.code);
    expect(codes).toContain('recovery_boundary');
    expect(codes).toContain('external_input');
    for (const g of r.gaps) expect(Object.isFrozen(g)).toBe(true);
  });

  it('read-only + deterministic: byte-identical result, dir unchanged, no spawn/write', async () => {
    await seedCompleted();
    const before = await dirHash(dir);
    const writeSpy = vi.spyOn(fs, 'writeFile');
    const appendSpy = vi.spyOn(fs, 'appendFile');
    const renameSpy = vi.spyOn(fs, 'rename');

    const r1 = await replayOperation(dir, 'op-1');
    const r2 = await replayOperation(dir, 'op-1');
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));

    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(childProcess.execFile).not.toHaveBeenCalled();
    expect(writeSpy).not.toHaveBeenCalled();
    expect(appendSpy).not.toHaveBeenCalled();
    expect(renameSpy).not.toHaveBeenCalled();
    expect(await dirHash(dir)).toBe(before);
  });
});

describe('loadJournal TOCTOU guard', () => {
  const rawFsErr = (code) => Object.assign(new Error(code), { code });

  it('journal exists and readable → loads events, correct truncatedTail', async () => {
    await seedCompleted();
    const t = await renderOperationTimeline(dir, 'op-1');
    expect(t.steps).toHaveLength(4);
    expect(t.journalTruncated).toBe(false);
  });

  it('file deleted between pathExists and read → DiagnosticsError, not raw ENOENT', async () => {
    await seedCompleted();
    vi.spyOn(fs, 'readFile').mockRejectedValueOnce(rawFsErr('ENOENT'));
    const err = await renderOperationTimeline(dir, 'op-1').catch((e) => e);
    expect(err).toBeInstanceOf(DiagnosticsError);
    expect(err.name).toBe('DiagnosticsError');
    expect(err.code).not.toBe('ENOENT');
    vi.spyOn(fs, 'readFile').mockRejectedValueOnce(rawFsErr('ENOENT'));
    await expect(replayOperation(dir, 'op-1')).rejects.toBeInstanceOf(DiagnosticsError);
  });

  it('journal unreadable (EACCES) at pre-read → DiagnosticsError, not raw EACCES', async () => {
    await seedCompleted();
    vi.spyOn(fs, 'readFile').mockRejectedValueOnce(rawFsErr('EACCES'));
    const err = await renderOperationTimeline(dir, 'op-1').catch((e) => e);
    expect(err).toBeInstanceOf(DiagnosticsError);
    expect(err.name).toBe('DiagnosticsError');
    expect(err.code).not.toBe('EACCES');
  });

  it('no bare Error escapes loadJournal on fs failure (typed-error contract)', async () => {
    await seedCompleted();
    for (const code of ['ENOENT', 'EACCES', 'EIO']) {
      vi.spyOn(fs, 'readFile').mockRejectedValueOnce(rawFsErr(code));
      const err = await renderOperationTimeline(dir, 'op-1').catch((e) => e);
      expect(err).toBeInstanceOf(DiagnosticsError);
      expect(err.name).toBe('DiagnosticsError');
      vi.restoreAllMocks();
    }
  });

  it('file deleted after guarded pre-read, before readJournal\'s inner readFile → DiagnosticsError, not raw ENOENT', async () => {
    await seedCompleted();
    const origReadFile = fs.readFile;
    vi.spyOn(fs, 'readFile')
      .mockImplementationOnce((p, enc) => origReadFile(p, enc))
      .mockRejectedValueOnce(rawFsErr('ENOENT'));
    const err = await renderOperationTimeline(dir, 'op-1').catch((e) => e);
    expect(err).toBeInstanceOf(DiagnosticsError);
    expect(err.name).toBe('DiagnosticsError');
    expect(err.code).toBe('journal_missing');
    expect(err.code).not.toBe('ENOENT');
  });

  it('fs failure inside readJournal\'s inner readFile → DiagnosticsError, not raw code', async () => {
    await seedCompleted();
    const origReadFile = fs.readFile;
    vi.spyOn(fs, 'readFile')
      .mockImplementationOnce((p, enc) => origReadFile(p, enc))
      .mockRejectedValueOnce(rawFsErr('EIO'));
    const err = await replayOperation(dir, 'op-1').catch((e) => e);
    expect(err).toBeInstanceOf(DiagnosticsError);
    expect(err.name).toBe('DiagnosticsError');
    expect(err.code).toBe('journal_unreadable');
  });
});
