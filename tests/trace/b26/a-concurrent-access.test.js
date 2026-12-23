// @test-size small
// b26 lane A family 3: racing writers on mission state are resolved by the existing store seq/lock, mutateGraph retry and controller lease controls.
// Cases: 2 (V5-03:075 moved to a-concurrent-processes.test.js: real OS-process races)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const cap = (projectRoot, sessionKey, prompt) => captureStep({ projectRoot, payload: { prompt, session_id: sessionKey, ukit_harness: 'codex' } });
// Output only: concurrent CLI calls share process.exitCode, so racing cases judge each call by its own log lines.
async function cli(projectRoot, sessionKey, ...argv) {
  const lines = [];
  await runMission({ projectRoot, argv, sessionKey, log: (l) => lines.push(String(l)) });
  return lines.join('\n');
}
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';

describe('b26 lane A: concurrent access resolved by existing controls', () => {
  it('[V5-08:197] a second session on the same checkout is refused by the controller lease', async () => {
    const c = await setup('A');
    await cap(c.projectRoot, 'A', MASTER);
    const claim = ['--task', c.missionId, '--project', c.projectRoot];
    const outs = await Promise.all([
      cli(c.projectRoot, 'A', 'controller', 'acquire', ...claim),
      cli(c.projectRoot, 'B', 'controller', 'acquire', ...claim),
    ]);
    const won = outs.findIndex((o) => o === '[UKit] mission: controller acquire ok (generation 1).');
    expect(won).toBeGreaterThanOrEqual(0);
    const winner = won === 0 ? 'A' : 'B'; const loser = won === 0 ? 'B' : 'A';
    expect(outs[1 - won]).toBe(`[UKit] mission: controller acquire refused (controller-held; held by ${winner} generation 1).`);
    expect(await cli(c.projectRoot, loser, 'controller', 'status')).toBe(`[UKit] mission: controller ${winner} generation 1 active; claim task ${c.missionId}, project ${c.projectRoot}`);
    // current checkout / project identity: a claim for another checkout is refused before the lease is touched
    const other = mkRoot();
    expect(await cli(c.projectRoot, winner, 'controller', 'acquire', '--project', other)).toMatch(/controller acquire refused \(identity-mismatch: project - claimed .+, mission repository is .+\)\./);
    // owner scope: a claim for another task is refused; the lease owner and generation are unchanged
    expect(await cli(c.projectRoot, winner, 'controller', 'acquire', '--task', 'M-other')).toBe(`[UKit] mission: controller acquire refused (identity-mismatch: task - claimed M-other, mission is ${c.missionId}).`);
    expect(await cli(c.projectRoot, winner, 'controller', 'status')).toBe(`[UKit] mission: controller ${winner} generation 1 active; claim task ${c.missionId}, project ${c.projectRoot}`);
    // the refused session cannot write evidence while the lease is held
    expect(await cli(c.projectRoot, loser, 'verify', 'AC-1', 'review', 'loser-review')).toMatch(/^\[UKit\] mission: refused \(controller-held\): another session holds the controller lease/);
    const g = await loadGraph(c);
    expect(g.state.acs['AC-1'].evidence || []).toEqual([]);
  });

  it('[V5-09:136] two interleaved verification writers both land before close-check evaluates', async () => {
    const c = await setup('s1');
    await cap(c.projectRoot, 's1', MASTER); // master conditions: two requirements, one AC each
    const acIds = Object.keys((await loadGraph(c)).state.acs).sort();
    expect(acIds).toEqual(['AC-1', 'AC-2']);
    const outs = await Promise.all(acIds.map((id) => cli(c.projectRoot, 's1', 'verify', id, 'review', `rev-${id}`)));
    expect(outs).toEqual(acIds.map((id) => `[UKit] mission: verified ${id} by review rev-${id}`));
    const g = await loadGraph(c);
    for (const id of acIds) {
      expect(g.state.acs[id].status).toBe('verified');
      expect((g.state.acs[id].evidence || []).map((e) => e.ref)).toEqual([`rev-${id}`]);
    }
    // the completion evaluator sees both writes
    const rep = JSON.parse(await cli(c.projectRoot, 's1', 'close-check', '--json'));
    expect(rep.verdict).toBe('closable');
    expect(rep.requirements).toEqual({ total: 2, satisfied: 2 });
    expect(rep.items).toEqual([]);
    expect(rep.audit.flatMap((a) => a.results.map((r) => r.ref)).sort()).toEqual(acIds.map((id) => `rev-${id}`));
  });
});
