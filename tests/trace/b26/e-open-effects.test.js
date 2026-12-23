// @test-size small
// Proves V5-03:338 (an intake or Playbook effect stays open until its authoritative result is observed) and V5-09:273
// (a missing authentic propagation observation stays visible with its exact prerequisite, never a pass). 2 cases.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { send, check, cli, lib } from '../../mission/w84MissionJourneyHarness.js';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { reserveNormalized, putNormalized, languageState, getNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { setPlan, readPlan, nextStep } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import {
  buildHandbackRecord, foldPlaybookRun, emptyPlaybookRun, assessWorkers,
} from '../../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

afterEach(cleanRoots);

const VI = 'Phải thêm nút xuất báo cáo CSV vào trang báo cáo.';
const EN = 'Must add a CSV export button to the reports page.';
const AID = 'agent-0042';

describe('effects stay open until their authoritative result exists', () => {
  it('[V5-03:338] an intake or Playbook effect stays open until the authoritative result is observed', async () => {
    // Intake: the normalization of a Vietnamese prompt is claimed (reserved) by a worker, but nothing is stored yet.
    const c = await setup();
    const p = (await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: VI })).prompt;
    const st = (x) => languageState({ ...lib(c), prompts: [x], config: {} });
    expect(reserveNormalized({ ...lib(c), sha: p.textSha256, owner: 'w1' })).toEqual({ status: 'reserved' });
    let s = st(p);
    expect(s.prompts[0].path).toBe('pending');
    expect(s.pending).toEqual([p.promptId]);
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toBeNull();
    // The authoritative result (the stored English normalization) is observed: the effect closes.
    putNormalized({ ...lib(c), sha: p.textSha256, english: EN, source: VI });
    s = st(p);
    expect(s.pending).toEqual([]);
    expect(s.prompts[0].path).not.toBe('pending');
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256).english).toBe(EN);

    // Playbook: a worker hands back claiming success ("all tests passed") with no attributed receipt.
    const handback = buildHandbackRecord({
      toolInput: { subagent_type: 'feature-implementer', prompt: 'implement the export button' },
      toolResponse: { agentId: AID, content: [{ type: 'text', text: 'Done, all tests passed' }] },
    });
    let run = foldPlaybookRun(emptyPlaybookRun(), { kind: 'handback', handback, toolUseId: 't1' }, { seq: 1 });
    let w = assessWorkers(run);
    expect(w.workers[0]).toMatchObject({ agentId: AID, state: 'claim-only', claimedPass: true });
    expect(w.evidenced).toBe(false);
    // Only the observed, attributed write receipt for that worker closes the effect.
    run = foldPlaybookRun(emptyPlaybookRun(), { kind: 'write', success: true, agentId: AID, file: 'src/reports/export.js', contentSha: 'sha-1' }, { seq: 1 });
    run = foldPlaybookRun(run, { kind: 'handback', handback, toolUseId: 't1' }, { seq: 2 });
    w = assessWorkers(run);
    expect(w.workers[0]).toMatchObject({ agentId: AID, state: 'evidenced', writes: 1 });
    expect(w.evidenced).toBe(true);
  });

  it('[V5-09:273] a missing authentic propagation observation stays visible with its prerequisite, never a pass', async () => {
    const c = await setup();
    await send(c, 'Propagate the login fix to the owned branches release/1.x and release/2.x.');
    await setPlan({ ...lib(c), objective: 'propagate the fix', milestones: [{ id: 'A', title: 'push owned branches' }] });
    // No authentic observation exists: UNKNOWN / unavailable results are refused, never recorded as a pass.
    expect(await cli(c, 'verify', 'AC-1', 'test', 'UNKNOWN')).toContain('refused AC-1 (unavailable-evidence)');
    expect(await cli(c, 'verify', 'AC-1', 'test', 'unavailable: remote not reachable')).toContain('refused AC-1 (unavailable-evidence)');
    expect(await cli(c, 'plan', 'blocker', 'set', 'PROP', 'release/2.x push not observed', 'git ls-remote shows the fix commit on release/1.x and release/2.x')).toContain('blocker PROP set');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.audit.find((a) => a.id === 'R-1').outcome).not.toBe('satisfied');
    expect(r.unverified).toContainEqual({ id: 'R-1', reason: 'unverified-ac' });
    expect(r.items).toContain('R-1: no verified AC evidence; not observed yet: remote not reachable');
    expect(r.items).toContain('plan blocker PROP: release/2.x push not observed; resume when: git ls-remote shows the fix commit on release/1.x and release/2.x');
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'PROP', prerequisite: 'git ls-remote shows the fix commit on release/1.x and release/2.x' }] });
    const out = await cli(c, 'close-check');
    expect(out).toContain('not-closable (0/1 requirement(s) satisfied)');
    expect(out).toContain('resume when: git ls-remote shows the fix commit on release/1.x and release/2.x');
  });
});
