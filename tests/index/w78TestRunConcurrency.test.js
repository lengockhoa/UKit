// @test-size small
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireSlot, releaseSlot } from '../../template_project/.claude/ukit/index/uve-slots.mjs';
import { runSuite } from '../../template_project/.claude/ukit/index/test-batches.mjs';

let dir; let env;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w78slots-')); env = { UKIT_UVE_SLOTS_DIR: dir }; });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const opts = (o = {}) => ({ env, cap: 1, pollMs: 5, installHandlers: false, memory: () => ({ availableMb: 99999, pressure: 'normal' }), ...o });

describe('concurrent test runs are resolved by the existing slot control (V5-15)', () => {
  // V5-15 #197
  it('a second runner under cap 1 is refused busy, names the holder pid and project, and does not steal the slot', async () => {
    const first = await acquireSlot(opts({ project: '/proj/a' }));
    expect(first.ok).toBe(true);
    const second = await acquireSlot(opts({ project: '/proj/b', timeoutMs: 30 }));
    expect(second.ok).toBe(false);
    expect(second.busy).toBe(true);
    expect(second.holders).toEqual([expect.objectContaining({ pid: process.pid, project: '/proj/a' })]);
    expect(second.detail).toContain(String(process.pid));
    expect(fs.existsSync(first.file)).toBe(true);
    expect(first.release()).toBe(true);
  });

  // V5-15 #197
  it('after the holder releases, the waiting runner is granted the freed slot', async () => {
    const first = await acquireSlot(opts());
    const waiter = acquireSlot(opts({ timeoutMs: 2000 }));
    setTimeout(() => first.release(), 40);
    const got = await waiter;
    expect(got.ok).toBe(true);
    expect(got.release()).toBe(true);
  });

  // V5-15 #197
  it('releasing with a foreign token never frees another runner slot', async () => {
    const first = await acquireSlot(opts());
    expect(releaseSlot(first.file, 'not-the-token')).toBe(false);
    expect(fs.existsSync(first.file)).toBe(true);
    expect(first.release()).toBe(true);
    expect(fs.existsSync(first.file)).toBe(false);
  });

  // V5-15 #197
  it('runSuite on a busy machine reports INCOMPLETE busy and never runs the suite (no silent pass)', async () => {
    const out = await runSuite({ runId: 'r1', root: dir }, 'vitest', { acquireSlot: async () => ({ ok: false, busy: true, detail: 'UVE slots busy (1 max)' }) });
    expect(out.verdict).toBe('INCOMPLETE');
    expect(out.busy).toBe(true);
    expect(out.error).toContain('busy');
  });
});
