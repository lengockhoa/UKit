// @test-size small
// b27 lane E: drives the real `ukit mission plan expansion|milestone|show` CLI (real mission journal in a temp project). Proves that
// adjacent ideas found mid-task stay an optional backlog under owner authority: a proposal never widens or holds open the accepted
// scope, only the controller may propose/decide, and only an owner acceptance admits it (V5-15:318). 1 case.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, WORK, writeJson, events, missionOf } from '../b25/_e-helpers.js';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('b27 E: adjacent ideas stay an optional backlog under owner authority', () => {
  it('[e-15-318] a proposed expansion is optional (scope and progress unchanged, repeat proposal idempotent), a non-controller session cannot propose or decide, acceptance admits it once, an accepted idea cannot be declined', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA'); const B = cliAs(root, 'ownerB');
    await A('capture', WORK);
    await A('plan', 'set', writeJson(root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'csv export' }] }));
    const ms = () => readPlan(root, missionOf(root)).milestones.map((m) => `${m.id}:${m.status}`);
    const exps = () => readPlan(root, missionOf(root)).expansions.map((x) => `${x.id}:${x.status}:${x.title}`);

    // Failure injection 1: an idea arrives mid-task; it is recorded as optional and the accepted scope is untouched.
    expect((await A('plan', 'expansion', 'propose', 'cache', 'Add a report cache', '--value', 'faster', '--scope', 'src/cache.js')).out).toContain('proposed (optional; the accepted scope stays closable)');
    expect((await A('plan', 'expansion', 'propose', 'cache', 'A different title')).code).toBe(0);
    expect(exps()).toEqual(['cache:proposed:Add a report cache']);
    expect(ms()).toEqual(['M1:pending']);
    const show = (await A('plan', 'show')).out;
    expect(show).toContain('optional expansion awaiting owner decision (does not hold this scope open): cache Add a report cache');
    // finishing the accepted scope completes the plan although the proposal is still undecided
    await A('plan', 'milestone', 'M1', 'done');
    expect((await A('plan', 'show')).out).toContain('milestones 1/1 done');
    expect(ms()).toEqual(['M1:done']);

    // Authority: while ownerA holds the controller lease another session can neither propose nor decide.
    await A('controller', 'acquire');
    const nProposals = events(root, 'expansion.propose').length; const nDecisions = events(root, 'expansion.decide').length;
    for (const argv of [['expansion', 'accepted', 'cache'], ['expansion', 'propose', 'zzz', 'Other idea'], ['expansion', 'declined', 'cache']]) {
      const r = await B('plan', ...argv);
      expect([argv[1], r.code]).toEqual([argv[1], 1]);
      expect(r.out).toContain('refused (controller-held)');
    }
    expect([events(root, 'expansion.propose').length, events(root, 'expansion.decide').length]).toEqual([nProposals, nDecisions]);
    expect(exps()).toEqual(['cache:proposed:Add a report cache']);

    // Acceptance admits exactly the accepted idea; unknown ids and a reversal of the decision are refused with reasons.
    expect((await A('plan', 'expansion', 'accepted', 'cache')).out).toContain('expansion cache accepted');
    expect(ms()).toEqual(['M1:done', 'x-cache:pending']);
    expect((await A('plan', 'expansion', 'accepted', 'cache')).code).toBe(0);
    expect(ms()).toEqual(['M1:done', 'x-cache:pending']);
    const rev = await A('plan', 'expansion', 'declined', 'cache');
    expect([rev.code, rev.out]).toEqual([1, '[UKit] mission: plan expansion cache declined failed (already-accepted).']);
    const unk = await A('plan', 'expansion', 'accepted', 'nope');
    expect([unk.code, unk.out]).toEqual([1, '[UKit] mission: plan expansion nope accepted failed (unknown-expansion).']);
    expect((await A('plan', 'show')).out).toContain('milestones 1/2 done');
  });
});
