import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSuite } from '../../template_project/.claude/ukit/index/test-batches.mjs';

let dir; let prev;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-rs-')); prev = { ...process.env }; process.env.UKIT_UVE_SLOTS_DIR = dir; delete process.env.UKIT_UVE_SLOTS; });
afterEach(() => { process.env = prev; fs.rmSync(dir, { recursive: true, force: true }); });
// runSuiteInner fails fast with INCOMPLETE on a root without tests: enough to exercise slot wiring.
const ctx = () => ({ root: dir, runId: 'r1', runDir: dir, storage: dir, guard: [], batchFiles: 1, workers: 1, config: {} });
const slotFiles = () => fs.readdirSync(dir).filter((n) => n.endsWith('.slot'));

describe('runSuite slot wiring', () => {
  it('acquires a slot with a memEstimate and releases it afterwards', async () => {
    const release = vi.fn(() => true);
    const acquire = vi.fn(async () => ({ ok: true, release }));
    const out = await runSuite(ctx(), 'nope', { acquireSlot: acquire, slots: undefined }).catch((e) => ({ threw: e }));
    expect(out).toBeTruthy();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(acquire.mock.calls[0][0]).toMatchObject({ project: dir, memEstimateMb: expect.any(Number) });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('releases the slot even when the inner run throws, real slot file removed', async () => {
    await runSuite(ctx(), 'nope', {}).catch(() => {});
    expect(slotFiles()).toEqual([]);
  });

  it('busy slot yields INCOMPLETE with busy flag and no inner run', async () => {
    const out = await runSuite(ctx(), 'nope', { acquireSlot: async () => ({ ok: false, detail: 'busy!' }) });
    expect(out).toMatchObject({ verdict: 'INCOMPLETE', busy: true, error: 'busy!' });
  });

  it('UKIT_UVE_SLOTS=0 bypasses acquisition', async () => {
    process.env.UKIT_UVE_SLOTS = '0';
    const acquire = vi.fn();
    await runSuite(ctx(), 'nope', { acquireSlot: acquire }).catch(() => {});
    expect(acquire).not.toHaveBeenCalled();
  });

  it('deps.slots === false bypasses acquisition', async () => {
    const acquire = vi.fn();
    await runSuite(ctx(), 'nope', { acquireSlot: acquire, slots: false }).catch(() => {});
    expect(acquire).not.toHaveBeenCalled();
  });
});
