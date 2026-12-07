import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

// Codex has no tool hooks: `ukit mission dispatch|job` drive the same goal/cap/job/language runtime the hooks use.
let root;
let lines;
const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
const out = () => lines.join('\n');
const goal = async () => {
  const store = await import('../../template_project/.claude/ukit/runtime/mission/store.mjs');
  const g = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
  const mid = store.readActive(root).activeMissionId;
  const evs = store.readEvents(root, mid);
  return { status: g.goalStatus(root, mid, 'codex'), starts: evs.filter((e) => e.kind === 'job.start').map((e) => e.data.jobId).sort(), ends: Object.fromEntries(evs.filter((e) => e.kind === 'job.end').map((e) => [e.data.jobId, e.data.outcome])) };
};
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mission-dispatch-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

describe('ukit mission dispatch/job (Codex path)', () => {
  it('first dispatch activates one goal; the second joins it; end frees the slot', async () => {
    await run('capture', 'Add a CSV export to the reports page.');
    lines = []; await run('dispatch', 'start', 'a1', 'Map the reports module');
    expect(out()).toMatch(/dispatch a1 on goal G-\w+ \(goal activated\)/);
    lines = []; await run('dispatch', 'start', 'a2', 'Write the export test');
    expect(out()).not.toMatch(/goal activated/);
    let { status } = await goal();
    expect(status.dispatches.map((d) => d.toolUseId)).toEqual(['a1', 'a2']);
    expect(status.dispatches.every((d) => d.engine === 'codex' || d.engine == null)).toBe(true);
    lines = []; await run('dispatch', 'end', 'a1');
    expect(out()).toMatch(/dispatch a1 completed/);
    ({ status } = await goal());
    expect(status.dispatches.find((d) => d.toolUseId === 'a1').status).toBe('completed');
    expect(process.exitCode).toBe(0);
  });
  it('refuses the 9th concurrent dispatch with exit 1, and admits one after an end', async () => {
    await run('capture', 'Audit every module.');
    for (let i = 1; i <= 8; i += 1) await run('dispatch', 'start', `s${i}`, `Audit module ${i}`);
    expect(process.exitCode).toBe(0);
    lines = []; await run('dispatch', 'start', 's9', 'Audit module 9');
    expect(out()).toMatch(/s9 REFUSED .*8 subagents already running/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    await run('dispatch', 'end', 's3');
    lines = []; await run('dispatch', 'start', 's9', 'Audit module 9');
    expect(out()).toMatch(/s9 was already used \(killed\)/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    lines = []; await run('dispatch', 'start', 's10', 'Audit module 10');
    expect(out()).not.toMatch(/REFUSED/);
    expect(process.exitCode).toBe(0);
  });
  it('honours orchestration.maxConcurrentSubagents from config', async () => {
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ orchestration: { maxConcurrentSubagents: 2 } }));
    await run('capture', 'Audit two modules.');
    await run('dispatch', 'start', 'c1', 'one');
    await run('dispatch', 'start', 'c2', 'two');
    lines = []; await run('dispatch', 'start', 'c3', 'three');
    expect(out()).toMatch(/2 subagents already running/);
    expect(process.exitCode).toBe(1);
  });
  it('background dispatch and shell job are durable plan jobs ended by id', async () => {
    await run('capture', 'Run the long suite and review.');
    lines = []; await run('job', 'start', 'bg1', 'yarn test');
    expect(out()).toMatch(/not attached \(no-goal/);
    lines = []; await run('dispatch', 'start', 'r1', 'Review the diff', '--background', '--agent', 'code-reviewer');
    expect(out()).toMatch(/background job started/);
    lines = []; await run('job', 'start', 'bg1', 'yarn test');
    expect(out()).toMatch(/job bg1 started on goal/);
    let { status, starts } = await goal();
    expect(status.openJobs.length).toBe(2);
    expect(starts).toEqual(['bash-bg1', 'dispatch-r1']);
    await run('job', 'end', 'bg1', 'failed');
    await run('dispatch', 'end', 'r1');
    lines = []; await run('dispatch', 'end', 'r1');
    expect(out()).toMatch(/already ended/);
    const after = await goal();
    expect(after.status.openJobs.length).toBe(0);
    expect(after.ends).toEqual({ 'bash-bg1': 'failure', 'dispatch-r1': 'success' });
  });
  it('a Vietnamese brief gets the English-brief advisory; an English one does not', async () => {
    await run('capture', 'Hãy thêm nút xuất CSV vào trang báo cáo và viết test cho nó nhé.');
    lines = []; await run('dispatch', 'start', 'v1', 'Hãy rà soát module báo cáo và liệt kê các file cần sửa');
    expect(out()).toMatch(/\[language\] This subagent brief is Vietnamese/);
    lines = []; await run('dispatch', 'start', 'v2', 'Review the reports module and list files to change');
    expect(out()).not.toMatch(/\[language\]/);
  });
  it('usage errors exit 1', async () => {
    await run('dispatch', 'start');
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    await run('capture', 'x task');
    await run('dispatch', 'start', 'z1', 'brief');
    lines = []; await run('dispatch', 'end', 'z1', 'bogus');
    expect(process.exitCode).toBe(1);
  });
});
