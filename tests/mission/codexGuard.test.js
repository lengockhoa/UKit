// V5-09 Codex (no hooks): `ukit mission guard <cmd>` refuses commit/push/tag/publish under an owner STOP or an unmet release gate;
// owner STOP settles/reports jobs UKit cannot kill itself.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, mkRoot, setup } from './_wp3-helpers.js';
import { runMission } from '../../src/cli/commands/mission.js';
import { guardCommand } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { jobLiveness, jobStart, dispatchStart, stopGoal, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

describe('guardCommand (pure)', () => {
  it.each(['git commit -m x', 'git push origin main', 'git -C . tag v1', 'npm publish', 'yarn publish --tag x', 'pnpm -r publish'])('%s is a side-effect command refused under STOP', (cmd) => {
    expect(guardCommand(cmd, { stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
  });
  it.each(['git status', 'git log --oneline', 'npm test', 'npm view x version'])('%s is never refused', (cmd) => {
    expect(guardCommand(cmd, { stop: true }).allowed).toBe(true);
  });
  it('without STOP or plan a commit is allowed', () => {
    expect(guardCommand('git commit -m x', {})).toMatchObject({ allowed: true, kind: 'git' });
  });
  it('a publish with unmet release gates is refused with the missing evidence; git push is not gate-bound', () => {
    const st = { ownerStop: null, releases: [], evidence: [], candidate: { id: 'c1', version: '1.0.0' }, releaseGates: ['release-verify', 'review'] };
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-verify', 'review'] });
    expect(guardCommand('git push', { st }).allowed).toBe(true);
  });
});

describe('Codex CLI: mission guard', () => {
  let c; let lines;
  const run = async (...argv) => { lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };
  beforeEach(() => { c = { projectRoot: mkRoot() }; });
  afterEach(() => { process.exitCode = 0; });

  it('allows before STOP, refuses npm publish and git push after STOP, allows again after an explicit resume', async () => {
    await run('capture', 'implement the export feature in src/export.js');
    expect((await run('guard', 'git', 'push')).code).toBe(0);
    await run('capture', 'stop');
    for (const cmd of [['npm', 'publish'], ['git', 'push', 'origin', 'main'], ['git', 'commit', '-m', 'x']]) {
      const r = await run('guard', ...cmd);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/REFUSED - owner STOP/);
    }
    expect((await run('guard', 'git', 'status')).code).toBe(0);
    await run('capture', 'continue');
    expect((await run('guard', 'git', 'push')).code).toBe(0);
  });
  it('refuses a publish while the plan release gates are unmet', async () => {
    await run('capture', 'implement the export feature in src/export.js and publish to npm');
    fs.writeFileSync(path.join(c.projectRoot, 'plan.json'), JSON.stringify({ objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] }));
    await run('plan', 'set', 'plan.json');
    await run('plan', 'candidate', 'c1', '1.0.0');
    const r = await run('guard', 'npm', 'publish');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/release gate unmet/);
  });
  it('needs a command', async () => {
    await run('capture', 'implement the export feature in src/export.js');
    expect((await run('guard')).code).toBe(1);
  });
});

describe('owner STOP and processes UKit cannot kill', () => {
    async function withJob(pid) {
    const c = await setup();
    await dispatchStart({ ...c, toolUseId: 'd1', description: 'worker' });
    await jobStart({ ...c, engine: 'codex', taskId: 'j1', command: 'sleep 99', pid });
    return c;
  }
  it('STOP marks the job stop-requested, names the live pid, and restore + liveness keep reporting it', async () => {
    const c = await withJob(process.pid);
    const s = await stopGoal({ ...c, probe: undefined });
    expect(s.jobs).toEqual([{ taskId: 'j1', pid: process.pid, liveness: 'alive' }]);
    expect(readEvents(c.projectRoot, c.missionId).some((e) => e.kind === 'goal.stop')).toBe(true);
    const rows = jobLiveness({ ...c, probe: undefined });
    expect(rows[0]).toMatchObject({ taskId: 'j1', stopRequested: true, stillAlive: true });
    const text = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, git: {}, maxChars: 6000 }))?.text || '';
    expect(text).toContain(`STILL ALIVE after owner STOP: job j1 pid ${process.pid}`);
  });
  it('a stopped job whose process is gone is settled as ended (killed outcome), not left running', async () => {
    const c = await withJob(process.pid);
    const gone = () => ({ exists: false, start: null });
    const { reconcileJobs } = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    await stopGoal({ ...c, probe: undefined });
    const out = await reconcileJobs({ ...c, probe: gone });
    expect(out[0]).toMatchObject({ taskId: 'j1', settled: true });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).not.toBe('running');
    expect(readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'job.end')?.data.outcome).toBe('cancelled');
  });
});
