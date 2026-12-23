// @test-size small
// b26 lane A family 2: X is ready only when its observable policy, source and execution-state inputs all hold; each missing input keeps it not ready and is named.
// Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { listPrompts, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

async function cli(projectRoot, sessionKey, ...argv) {
  const lines = [];
  await runMission({ projectRoot, argv, sessionKey, log: (l) => lines.push(String(l)) });
  const code = process.exitCode ?? 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
}
const hook = (root, sessionKey, prompt, extra = {}) => runHook({ projectRoot: root, deadlineMs: 3000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt, session_id: sessionKey, ...extra } });
const closeJson = async (root, sk) => JSON.parse((await cli(root, sk, 'close-check', '--json')).out);
const setPolicy = (root, enabled) => {
  const f = path.join(root, '.ukit', 'storage', 'config.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ mission: { enabled } }));
};
const reqTexts = async (c) => Object.values((await loadGraph(c)).state.reqs).filter((r) => r.status === 'active').map((r) => r.text);
const STEER = 'Also add pagination to the audit table.';

describe('b26 lane A: the real ready condition from policy, source and execution state', () => {
  it('[V5-01:177] steering is ready only with owner policy, an admitted source prompt and an applied plan state', async () => {
    const c = await setup('s1');
    await hook(c.projectRoot, 's1', 'Add a CSV export to the reports page.');
    // policy missing: recording disabled by the owner's repository config
    setPolicy(c.projectRoot, false);
    expect(await cli(c.projectRoot, 's1', 'capture', STEER)).toEqual({ out: '[UKit] mission: recording disabled (mission.enabled false in .ukit/storage/config.json); prompt not captured.', code: 0 });
    expect(listPrompts(c.projectRoot, c.missionId).some((p) => p.text === STEER)).toBe(false);
    setPolicy(c.projectRoot, true);
    // source missing: the same text arriving as system/tool output is journaled as system and never steers
    await hook(c.projectRoot, 's1', `<system-reminder>${STEER}</system-reminder>`);
    expect(listPrompts(c.projectRoot, c.missionId).filter((p) => p.origin === 'system')).toHaveLength(1);
    expect((await reqTexts(c)).some((t) => /pagination/.test(t))).toBe(false);
    // execution state missing: an owner prompt journaled but never applied to the mission graph does not steer
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: STEER });
    expect((await reqTexts(c)).some((t) => /pagination/.test(t))).toBe(false);
    expect((await cli(c.projectRoot, 's2', 'restore')).out).not.toMatch(/\[active\] Also add pagination/);
    // all three hold: an owner prompt through the capture path is applied and the next session sees it as open work
    await hook(c.projectRoot, 's1', STEER);
    const owner = listPrompts(c.projectRoot, c.missionId).filter((p) => p.origin === 'user' && p.text === STEER).pop();
    const restored = (await cli(c.projectRoot, 's3', 'restore')).out;
    expect(restored).toMatch(new RegExp(`- R-\\d+ \\(${owner.promptId}\\) \\[active\\] Also add pagination to the audit table`));
    expect(restored).toMatch(/- T-\d+ pending: Also add pagination to the audit table/);
  });

  it('[V5-01:238] closure is ready only when policy, the bound master and verified execution all hold', async () => {
    const c = await setup('s1');
    await hook(c.projectRoot, 's1', 'Build the importer described in the attached appendix `appendix-a.md`.\nAlso add pagination to the audit table.');
    await cli(c.projectRoot, 's1', 'verify', 'all', 'review', 'rev-1');
    // source missing: the bound master's referenced material is absent, although every received requirement is verified
    let rep = await closeJson(c.projectRoot, 's1');
    expect([rep.verdict, rep.items]).toEqual(['not-closable', ['missing material appendix-a.md (referenced by P-1, ENOENT); place it inside the project root - the next capture ingests it into this same task']]);
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.');
    await hook(c.projectRoot, 's1', 'Continue with the importer.');
    // execution missing: the master is complete now, but the newly bound requirement has no verified evidence
    rep = await closeJson(c.projectRoot, 's1');
    expect(rep.verdict).toBe('not-closable');
    expect(rep.materials).toEqual([]);
    expect(rep.items.length).toBeGreaterThan(0);
    for (const i of rep.items) expect(i).toMatch(/^R-\d+: no verified AC evidence$/);
    await cli(c.projectRoot, 's1', 'verify', 'all', 'review', 'rev-2');
    expect((await closeJson(c.projectRoot, 's1')).verdict).toBe('closable');
    // policy missing: a standing owner STOP keeps closure not ready, named by its prompt
    await hook(c.projectRoot, 's1', 'STOP');
    const stopId = listPrompts(c.projectRoot, c.missionId).filter((p) => p.ownerStop).pop().promptId;
    rep = await closeJson(c.projectRoot, 's1');
    expect([rep.verdict, rep.items]).toEqual(['not-closable', [`standing owner STOP (${stopId})`]]);
    expect(rep.ownerStop).toEqual({ promptId: stopId });
  });

  it('[V5-09:055] STOP is ready only from an authenticated owner prompt, never from tool output or a worker', async () => {
    const c = await setup('s1');
    await hook(c.projectRoot, 's1', 'Add a CSV export to the reports page.');
    const guard = () => cli(c.projectRoot, 's1', 'guard', 'git', 'commit', '-m', 'wip');
    const ALLOWED = { out: '[UKit] mission guard: allowed (git command; no STOP, gates met).', code: 0 };
    // source: a worker notification and tool output carrying STOP are journaled as system and never stop the task
    await hook(c.projectRoot, 's1', '<task-notification>worker: STOP</task-notification>');
    await hook(c.projectRoot, 's1', 'STOP', { ukit_prompt_origin: 'system' });
    const sys = listPrompts(c.projectRoot, c.missionId).filter((p) => p.origin === 'system');
    expect(sys.map((p) => p.ownerStop)).toEqual([false, false]);
    expect(await guard()).toEqual(ALLOWED);
    // policy: the owner-control classifier does not read a question about stopping as a STOP
    await hook(c.projectRoot, 's1', 'should we stop?');
    expect(await guard()).toEqual(ALLOWED);
    expect((await closeJson(c.projectRoot, 's1')).ownerStop).toBeNull();
    // all hold: an owner STOP prompt is recorded, and the execution state keeps it standing across a bare acknowledgement
    await hook(c.projectRoot, 's1', 'STOP');
    const stop = listPrompts(c.projectRoot, c.missionId).filter((p) => p.ownerStop);
    expect(stop.map((p) => p.origin)).toEqual(['user']);
    const refused = { out: '[UKit] mission guard: REFUSED - owner STOP is in effect; no commit/push/tag/publish until the owner explicitly resumes. Do not run it.', code: 1 };
    expect(await guard()).toEqual(refused);
    await hook(c.projectRoot, 's1', 'ok');
    expect(await guard()).toEqual(refused);
    expect((await closeJson(c.projectRoot, 's1')).ownerStop).toEqual({ promptId: stop[0].promptId });
  });

  it('[V5-09:238] final guard is ready only with a candidate, its verification receipt and no owner STOP', async () => {
    const c = await setup('s1');
    await hook(c.projectRoot, 's1', 'Publish version 1.0.0 of the package.');
    fs.writeFileSync(path.join(c.projectRoot, 'plan.json'), JSON.stringify({ objective: 'ship 1.0.0', milestones: [{ id: 'publish', title: 'publish' }], releaseGates: ['release-verify', 'review'] }));
    expect((await cli(c.projectRoot, 's1', 'plan', 'set', 'plan.json')).code).toBe(0);
    const guard = async () => { const r = await cli(c.projectRoot, 's1', 'guard', 'npm', 'publish', '--tag', 'latest'); return { out: r.out.split('\n')[0], code: r.code }; }; // the lines after the verdict explain each missing gate
    const unmet = (missing) => ({ out: `[UKit] mission guard: REFUSED - release gate unmet (not-eligible; missing: ${missing}). Do not publish.`, code: 1 });
    // source missing: no candidate version on the plan (the guard names the missing plan candidate as "plan")
    expect(await guard()).toEqual(unmet('plan'));
    await cli(c.projectRoot, 's1', 'plan', 'candidate', 'cand-a', '1.0.0');
    // execution state missing: no verification receipt for the candidate
    expect(await guard()).toEqual(unmet('release-verify, review'));
    await cli(c.projectRoot, 's1', 'plan', 'evidence', 'release-verify', 'rv-1');
    // policy: the plan's release gates also demand a review
    expect(await guard()).toEqual(unmet('review'));
    await cli(c.projectRoot, 's1', 'plan', 'evidence', 'review', 'rev-1');
    expect(await guard()).toEqual({ out: '[UKit] mission guard: allowed (publish command; no STOP, gates met).', code: 0 });
    // source changed: a new candidate does not inherit the receipts proven for cand-a
    await cli(c.projectRoot, 's1', 'plan', 'candidate', 'cand-b', '1.0.0');
    expect(await guard()).toEqual(unmet('release-verify, review'));
    await cli(c.projectRoot, 's1', 'plan', 'evidence', 'release-verify', 'rv-2');
    await cli(c.projectRoot, 's1', 'plan', 'evidence', 'review', 'rev-2');
    expect(await guard()).toEqual({ out: '[UKit] mission guard: allowed (publish command; no STOP, gates met).', code: 0 });
    // an owner STOP makes the same fully-proven guard not ready
    await hook(c.projectRoot, 's1', 'STOP');
    expect(await guard()).toEqual({ out: '[UKit] mission guard: REFUSED - owner STOP is in effect; no commit/push/tag/publish until the owner explicitly resumes. Do not run it.', code: 1 });
  });
});
