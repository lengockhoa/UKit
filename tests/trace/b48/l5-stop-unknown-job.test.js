// b48 lane 5: an owner STOP over a job whose process cannot be identified (started by an older UKit that kept no start time, or on a
// system that gives none). Found by the update-in-flight run on Alpine: the job ran on and restore said nothing about it.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { dispatchStart, jobStart, stopGoal } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const untold = () => ({ exists: null, start: null });
const started = async () => {
  const c = await setup(); const p = { projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey };
  await dispatchStart({ ...p, toolUseId: 'seed', description: 'work' });
  await jobStart({ ...p, taskId: 'old', command: 'node job.mjs', pid: process.pid, probe: untold }); await jobStart({ ...p, taskId: 'hostonly', command: 'node other.mjs' });
  const cli = () => spawnSync(process.execPath, [path.resolve('bin/ukit'), 'mission', '--session', c.sessionKey, 'job', 'reconcile'], { cwd: c.projectRoot, encoding: 'utf8', timeout: 60_000 }).stdout;
  return { p, cli, restore: async () => (await renderRestore(p)).text };
};
describe('b48 l5: STOP over a job UKit cannot identify', () => {
  it('V5-13:387 V5-16:425 restore names the job and its pid as possibly running, never as alive or ended', async () => {
    const t = await started(); expect(await t.restore()).not.toContain('owner STOP: job'); await stopGoal(t.p); const text = await t.restore();
    expect(text).toContain(`MAY STILL RUN after owner STOP: job old pid ${process.pid} (UKit cannot tell`); expect(text).not.toContain('STILL ALIVE'); expect(text).not.toContain('job hostonly pid');
  });

  it('V5-13:387 V5-16:425 `ukit mission job reconcile` says it too and leaves the job open', async () => {
    const t = await started(); expect(t.cli()).not.toContain('MAY STILL RUN'); await stopGoal(t.p);
    for (const out of [t.cli(), t.cli()]) { expect(out).toMatch(new RegExp(`job old running pid=${process.pid} liveness=unknown MAY STILL RUN after owner STOP`)); expect(out).not.toMatch(/settled failed/); }
  });
});
