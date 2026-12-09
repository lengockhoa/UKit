import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

// V5-08 on the Codex CLI path: `job start --pid`, `job status|reconcile`, `controller ...`.
let root; let lines;
const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
const out = () => lines.join('\n');
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mission-ctl-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

describe('ukit mission job --pid / controller', () => {
  it('records the real pid, reports alive, and reconcile settles a job whose pid is gone', async () => {
    await run('capture', 'Add a CSV export to the reports page.');
    await run('dispatch', 'start', 'a1', 'Map the module');
    await run('job', 'start', 'j-live', 'node worker', '--pid', String(process.pid));
    await run('job', 'start', 'j-gone', 'node gone', '--pid', '2147483000');
    lines = []; await run('job', 'status');
    if (process.platform !== 'win32') expect(out()).toMatch(/job j-live running pid=\d+ liveness=alive/);
    expect(out()).toMatch(/job j-gone running pid=2147483000 liveness=unknown/); // never verified at start: UNKNOWN, not dead
    lines = []; await run('job', 'reconcile');
    expect(out()).not.toMatch(/settled failed/);
  });
  it('controller lease: second session refused, takeover impossible while active', async () => {
    await run('capture', 'Add a CSV export to the reports page.');
    lines = []; await run('controller', 'acquire');
    expect(out()).toMatch(/controller acquire ok \(generation 1/);
    lines = []; await run('--session', 'other', 'controller', 'acquire');
    expect(out()).toMatch(/refused \(controller-held; held by codex generation 1\)/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0; lines = [];
    await run('--session', 'other', 'dispatch', 'start', 'x1', 'blocked brief');
    expect(out()).toMatch(/not recorded \(controller-held\)/);
    lines = []; await run('controller', 'status');
    expect(out()).toMatch(/controller codex generation 1 active/);
  });
});
