import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createRun, listRuns, processIdentity, readRun, reconcileRuns, updateRun } from '../../src/core/techIntel/lifecycle.js';
import { runTechIntel } from '../../src/core/techIntel/run.js';
import { WATCHDOG_PATH } from '../../src/core/techIntel/provider.js';
import { cannedScript, makeApp, makeFakeProvider, pidGone, setStop, tmp, waitFor } from './helpers.js';

const dirs = []; const pids = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => {
  for (const p of pids.splice(0)) { try { process.kill(-p, 'SIGKILL'); } catch { /* gone */ } try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
  while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true });
});

const HANG = 'setTimeout(()=>{},60000)';
async function world(script = HANG) {
  const proj = await mk(); const home = await mk();
  await makeApp(path.join(proj, 'dist')); await makeFakeProvider(home, script);
  return { proj, home };
}
const go = (w, extra = {}) => runTechIntel({ projectRoot: w.proj, homeDir: w.home, op: 'js-app', target: 'dist', gap: 'g', config: { timeoutMs: 20000 }, tickMs: 100, ...extra });

describe('lifecycle with real child processes', () => {
  it('STOP before start spawns nothing', async () => {
    const w = await world(); await setStop(w.proj, 's1');
    const r = await go(w, { sessionId: 's1' });
    expect(r.code).toBe('stop-active'); expect(await listRuns(w.proj)).toEqual([]);
  });
  it('STOP mid-run kills the provider group and records cancelled-by-stop', async () => {
    const w = await world(); const p = go(w, { sessionId: 's2' });
    const run = await waitFor(async () => (await listRuns(w.proj))[0]?.pgid ? (await listRuns(w.proj))[0] : null);
    expect(run).toBeTruthy();
    await setStop(w.proj, 's2');
    const r = await p;
    expect(r.code).toBe('stop-active');
    expect(await waitFor(() => pidGone(run.pgid), 3000)).toBe(true);
    expect((await listRuns(w.proj))[0].state).toBe('cancelled-by-stop');
  }, 15000);
  it('AbortSignal kills the group and records cancelled', async () => {
    const w = await world(); const ac = new AbortController(); const p = go(w, { signal: ac.signal });
    const run = await waitFor(async () => (await listRuns(w.proj))[0]?.pgid ? (await listRuns(w.proj))[0] : null);
    ac.abort();
    expect((await p).code).toBe('cancelled');
    expect(await waitFor(() => pidGone(run.pgid), 3000)).toBe(true);
  }, 15000);
  it('grandchild of the provider dies with the group', async () => {
    const gcPidFile = path.join(await mk(), 'gc.pid');
    const w = await world(`import {spawn} from 'node:child_process'; import fs from 'node:fs';
      const c = spawn(process.execPath, ['-e','setTimeout(()=>{},60000)'], {stdio:'ignore'}); fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(c.pid)); setTimeout(()=>{},60000);`);
    const ac = new AbortController(); const p = go(w, { signal: ac.signal });
    const gc = await waitFor(async () => fs.readFile(gcPidFile, 'utf8').then(Number, () => null));
    ac.abort(); await p;
    expect(await waitFor(() => pidGone(gc), 3000)).toBe(true);
  }, 15000);
  it('watchdog: SIGKILL of the launcher leaves no orphan', async () => {
    const dir = await mk(); const pidFile = path.join(dir, 'child.pid');
    const launcher = path.join(dir, 'launcher.mjs');
    await fs.writeFile(launcher, `import {spawn} from 'node:child_process'; import fs from 'node:fs';
      const c = spawn(process.execPath, ['--require', ${JSON.stringify(WATCHDOG_PATH)}, '-e', 'setTimeout(()=>{},60000)'], {detached:true, stdio:'ignore'});
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); setTimeout(()=>{},60000);`);
    const l = spawn(process.execPath, [launcher], { stdio: 'ignore' });
    const cpid = await waitFor(async () => fs.readFile(pidFile, 'utf8').then(Number, () => null));
    pids.push(cpid);
    l.kill('SIGKILL');
    expect(await waitFor(() => pidGone(cpid), 4000)).toBe(true);
  }, 15000);
  it('terminal run states are never overwritten', async () => {
    const proj = await mk(); const r = await createRun(proj, {});
    await updateRun(proj, r.runId, { state: 'cancelled' });
    expect((await updateRun(proj, r.runId, { state: 'completed' })).state).toBe('cancelled');
  });
});

describe('reconcileRuns', () => {
  async function orphan(proj, extra = {}) {
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { detached: true, stdio: 'ignore' });
    pids.push(child.pid);
    const id = processIdentity(child.pid);
    const rec = await createRun(proj, { launcherPid: 999999, pgid: child.pid, childStart: id?.start, providerRoot: 'setTimeout', ...extra });
    return { child, rec };
  }
  it('kills a stale group whose start time and cmdline match, marks abandoned', async () => {
    const proj = await mk(); const { child, rec } = await orphan(proj);
    const rep = await reconcileRuns(proj, { graceMs: 100 });
    expect(rep[0].killed).toBe(true);
    expect(await waitFor(() => pidGone(child.pid), 3000)).toBe(true);
    expect((await readRun(proj, rec.runId)).state).toBe('abandoned');
  });
  it('does NOT kill a pid whose start time mismatches', async () => {
    const proj = await mk(); const { child, rec } = await orphan(proj, { childStart: 'Mon Jan  1 00:00:00 1990' });
    const rep = await reconcileRuns(proj, { graceMs: 100 });
    expect(rep[0].killed).toBe(false); expect(rep[0].skippedKill).toBe('identity-mismatch');
    expect(pidGone(child.pid)).toBe(false);
    expect((await readRun(proj, rec.runId)).state).toBe('abandoned');
  });
  it('does NOT kill a pid whose cmdline does not contain the provider root', async () => {
    const proj = await mk(); const { child } = await orphan(proj, { providerRoot: '/not/the/provider' });
    expect((await reconcileRuns(proj, { graceMs: 100 }))[0].killed).toBe(false);
    expect(pidGone(child.pid)).toBe(false);
  });
  it('marks cancelled-by-stop under an active owner STOP', async () => {
    const proj = await mk(); await setStop(proj, 'sx'); const { rec } = await orphan(proj, { sessionId: 'sx' });
    await reconcileRuns(proj, { graceMs: 100 });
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
  it('normal run still completes with watchdog preloaded', async () => {
    const w = await world(cannedScript());
    expect((await go(w)).status).toBe('completed');
  });
});
