import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createRun, listRuns, processIdentity, readRun, reconcileRuns, updateRun } from '../../src/core/techIntel/lifecycle.js';
import { runTechIntel } from '../../src/core/techIntel/run.js';
import { makeApp, setStop, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => {
  while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true });
});

describe('run records', () => {
  it('terminal run states are never overwritten', async () => {
    const proj = await mk(); const r = await createRun(proj, {});
    await updateRun(proj, r.runId, { state: 'cancelled' });
    expect((await updateRun(proj, r.runId, { state: 'completed' })).state).toBe('cancelled');
  });
  it('STOP before start records nothing', async () => {
    const proj = await mk(); await makeApp(path.join(proj, 'dist')); await setStop(proj, 's1');
    const r2 = await runTechIntel({ projectRoot: proj, homeDir: await mk(), op: 'recon', target: 'dist', gap: 'g', sessionId: 's1' });
    expect(r2.code).toBe('stop-active'); expect(await listRuns(proj)).toEqual([]);
  });
});

describe('reconcileRuns', () => {
  it('marks a run with a dead launcher abandoned', async () => {
    const proj = await mk(); const rec = await createRun(proj, { launcherPid: 999999 });
    const rep = await reconcileRuns(proj);
    expect(rep[0].state).toBe('abandoned');
    expect((await readRun(proj, rec.runId)).state).toBe('abandoned');
  });
  it('marks cancelled-by-stop under an active owner STOP', async () => {
    const proj = await mk(); await setStop(proj, 'sx'); const rec = await createRun(proj, { launcherPid: 999999, sessionId: 'sx' });
    await reconcileRuns(proj);
    expect((await readRun(proj, rec.runId)).state).toBe('cancelled-by-stop');
  });
  it('leaves a run alone while its launcher is alive', async () => {
    const proj = await mk(); const rec = await createRun(proj, { launcherPid: process.pid });
    expect(await reconcileRuns(proj)).toEqual([]);
    expect((await readRun(proj, rec.runId)).state).toBe('running');
  });
  it('a completed run is never touched', async () => {
    const proj = await mk(); const rec = await createRun(proj, { launcherPid: 999999 }); await updateRun(proj, rec.runId, { state: 'completed' });
    expect(await reconcileRuns(proj)).toEqual([]);
  });
  it('Linux start comes from /proc, not from the wall-clock text of ps; without /proc the ps text stays', () => {
    const spawn = () => ({ status: 0, stdout: 'Mon Dec  1 02:01:05 2026 node x.js\n' });
    expect(processIdentity(7, { spawn, proc: () => ({ exists: true, start: 'proc:abcdef01:777' }) })).toEqual({ start: 'proc:abcdef01:777', command: 'node x.js' });
    expect(processIdentity(7, { spawn, proc: () => null }).start).toBe('Mon Dec  1 02:01:05 2026');
  });
  it('Alpine: ps refuses -p, the start still comes from /proc; a pid /proc does not know is gone', () => {
    const spawn = () => ({ status: 1, stdout: '' });
    expect(processIdentity(7, { spawn, proc: () => ({ exists: true, start: 'proc:abcdef01:777' }) })).toEqual({ start: 'proc:abcdef01:777', command: '' });
    expect(processIdentity(7, { spawn, proc: () => null })).toBeNull();
    expect(processIdentity(7, { spawn: () => ({ status: 0, stdout: 'Mon Dec  1 02:01:05 2026 node x.js\n' }), proc: () => ({ exists: false, start: null }) })).toBeNull();
  });
  it('processIdentity returns null for a bogus pid', () => expect(processIdentity(-5)).toBeNull());
});
