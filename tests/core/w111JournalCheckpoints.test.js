// @test-size small
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { InstallJournal, readJournal, describeInterruption, journalPathFor, recordGlobalRollback } from '../../src/core/installJournal.js';

let root; let meta;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-w111-j-')); meta = path.join(root, '.claude/ukit/.ukit/install.json'); });
afterEach(async () => { delete process.env.UKIT_TEST_FAULT_AT; await fs.rm(root, { recursive: true, force: true }); });

describe('V5-11 transaction checkpoints, idempotence and rollback', () => {
  // V5-11 #81
  for (const cp of ['intent', 'apply', 'pruneIntent', 'pruneDone']) {
    it(`an interruption right after the ${cp} checkpoint leaves a durable in-progress journal`, async () => {
      const j = new InstallJournal(meta);
      if (cp === 'intent') {
        process.env.UKIT_TEST_FAULT_AT = cp;
        await expect(j.begin({ version: '5.0.0', planned: ['a'] })).rejects.toThrow(`interrupted at ${cp}`);
      } else {
        await j.begin({ version: '5.0.0', planned: ['a'] });
        if (cp === 'pruneDone') await j.pruneIntent('x', 'h');
        process.env.UKIT_TEST_FAULT_AT = cp;
        const act = cp === 'apply' ? j.phase('apply') : cp === 'pruneIntent' ? j.pruneIntent('x', 'h') : j.pruneDone('x');
        await expect(act).rejects.toThrow(`interrupted at ${cp}`);
      }
      const d = describeInterruption(await readJournal(meta));
      expect(d).toMatchObject({ interrupted: true, version: '5.0.0', plannedWrites: 1 });
    });
  }

  // V5-11 #81
  // V5-11 #97
  it('idempotence: replaying the same begin over a recovered journal keeps done prunes once and complete removes the journal', async () => {
    const a = new InstallJournal(meta);
    await a.begin({ version: '5.0.0', planned: [] });
    await a.pruneIntent('x', 'h'); await a.pruneDone('x');
    const b = new InstallJournal(meta, await readJournal(meta));
    await b.begin({ version: '5.0.0', planned: [] });
    const c = new InstallJournal(meta, await readJournal(meta));
    await c.begin({ version: '5.0.0', planned: [] });
    expect((await readJournal(meta)).pruned).toEqual([{ p: 'x', h: 'h', done: true }]);
    await c.complete();
    await expect(fs.access(journalPathFor(meta))).rejects.toThrow();
  });

  // V5-11 #81
  it('rollback is recorded without turning a clean journal into an interrupted one, and keeps an interrupted one interrupted', async () => {
    expect(await recordGlobalRollback(meta, { from: '5.1.0', to: '5.0.0', ok: true })).toBe(true);
    const clean = await readJournal(meta);
    expect(clean.globalRollback).toMatchObject({ from: '5.1.0', to: '5.0.0', ok: true });
    expect(describeInterruption(clean)).toBeNull();
    await fs.rm(journalPathFor(meta));
    const j = new InstallJournal(meta);
    await j.begin({ version: '5.1.0', planned: [] });
    await recordGlobalRollback(meta, { from: '5.1.0', to: '5.0.0', ok: false, reason: 'npm exited with code 3' });
    const d = await readJournal(meta);
    expect(d.status).toBe('in-progress');
    expect(d.globalRollback).toMatchObject({ ok: false, reason: 'npm exited with code 3' });
    expect(describeInterruption(d).interrupted).toBe(true);
  });
});
