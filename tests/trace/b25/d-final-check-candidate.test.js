// @test-size medium
// b25 lane D2 V5-16:447 - the existing acceptance (closureCheck, behind `ukit mission close-check`) and final-check/review (plan publishDecision)
// entry points accept proof only for the exact integrated candidate: proof recorded on a superseded candidate is refused until re-proven.
// Real git repo + real mission events in a temp dir, no network. 1 case.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, readPlan, publishDecision, explainMissing } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { candidateOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('b25 lane D2 exact integrated candidate', () => {
  it('[b25-447-exact-candidate] acceptance, final check and review refuse proof recorded on a superseded candidate and accept it again only on the integrated one', async () => {
    const c = await setup('s1');
    const git = (...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8' }).trim();
    git('init', '-q'); git('config', 'user.email', 'b25@example.invalid'); git('config', 'user.name', 'b25');
    fs.writeFileSync(path.join(c.projectRoot, '.gitignore'), '.ukit\n');
    fs.writeFileSync(path.join(c.projectRoot, 'a.js'), 'v1\n');
    git('add', '.'); git('commit', '-qm', 'init');
    const A = (x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Implement module a.' });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text: 'module a' });
    const t = g.addTask({ reqIds: [rq.id], title: 'impl' });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    await persistGraph(g, c);
    let n = 0;
    const prove = async () => { const gg = await loadGraph(c); const ok = gg.recordEvidence(ac.id, { kind: 'test', ref: `vitest#a-${++n}`, candidate: candidateOf(c.projectRoot) }); await persistGraph(gg, c); return ok; };
    const check = () => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

    // final check + review are recorded for plan candidate c1; acceptance proof is recorded on the current checkout
    await setPlan(A({ objective: 'ship', milestones: [{ id: 'A', title: 'a' }] }));
    await setCandidate(A({ id: 'c1', version: '1.0.0' }));
    await addEvidence(A({ kind: 'release-verify', ref: 'yarn release:verify PASS' }));
    await addEvidence(A({ kind: 'review', ref: 'review receipt APPROVED' }));
    expect(await prove()).toBe(true);
    expect((await check()).verdict).toBe('closable');
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });

    // the integrated candidate changes (integration edit): every entry point refuses the earlier proof
    fs.writeFileSync(path.join(c.projectRoot, 'a.js'), 'v2 integrated\n');
    await setCandidate(A({ id: 'c2', version: '1.0.0' }));
    const stale = await check();
    expect(stale.verdict).not.toBe('closable');
    expect(stale.audit.find((x) => x.id === rq.id).outcome).toBe('stale');
    const pd = publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' });
    expect(pd.decision).toBe('not-eligible');
    expect(pd.missing.sort()).toEqual(['release-verify', 'review']);
    const why = explainMissing(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' }).join('\n');
    expect(why).toContain('review: bound to superseded candidate c1, current is c2');
    expect(why).toContain('release-verify: bound to superseded candidate c1, current is c2');

    // the same entry points accept proof recorded on the integrated candidate
    expect(await prove()).toBe(true);
    await addEvidence(A({ kind: 'release-verify', ref: 'yarn release:verify PASS (c2)' }));
    await addEvidence(A({ kind: 'review', ref: 'review receipt APPROVED (c2)' }));
    expect((await check()).verdict).toBe('closable');
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
  });
});
