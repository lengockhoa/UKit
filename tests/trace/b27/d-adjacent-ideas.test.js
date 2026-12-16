// @test-size small
// b27 lane D — adjacent ideas, authority and the optional backlog through the real `ukit mission plan` CLI on a temp
// mission: a proposed adjacent idea is listed as optional backlog with its evidence and does not hold the accepted scope
// open, only the owner's acceptance gives it authority (before that its result is refused), a decline is final. 1 case.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { setPlan, readPlan, nextStep } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });
const cli = async (c, ...argv) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, sessionKey: c.sessionKey, log: (l) => lines.push(String(l)) });
  const code = process.exitCode || 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
};

describe('adjacent ideas, authority and optional backlog', () => {
  it('[V5-15:317] an adjacent idea waits as optional backlog without holding the scope open, gains authority only by owner acceptance, and a declined one stays out', async () => {
    const c = await setup('s1');
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'fix parser', scope: 'parser only', milestones: [{ id: 'M1', title: 'fix parser' }] });
    const st = () => readPlan(c.projectRoot, c.missionId);
    // adjacent ideas are recorded as proposals with their evidence, not as scope.
    expect((await cli(c, 'plan', 'expansion', 'propose', 'tok', 'Rewrite the tokenizer', '--evidence', 'profiling shows 30% in lexer', '--modules', 'src/lexer.js')).code).toBe(0);
    expect((await cli(c, 'plan', 'expansion', 'propose', 'pdf', 'Add a PDF export')).code).toBe(0);
    expect(st().milestones.map((m) => m.id)).toEqual(['M1']);
    expect(st().expansions.find((x) => x.id === 'tok')).toMatchObject({ status: 'proposed', evidence: 'profiling shows 30% in lexer', modules: ['src/lexer.js'] });
    // optional backlog: shown to the user as awaiting the owner, and it does not hold the accepted scope open.
    const shown = await cli(c, 'plan', 'show');
    expect(shown.out).toContain('optional expansion awaiting owner decision (does not hold this scope open)');
    expect(shown.out).toContain('tok Rewrite the tokenizer');
    // authority: a result for an idea nobody accepted is refused.
    expect((await cli(c, 'plan', 'milestone', 'x-tok', 'done')).code).toBe(1);
    expect((await cli(c, 'plan', 'milestone', 'M1', 'done')).code).toBe(0);
    expect(nextStep(st()).kind).toBe('complete');
    // the owner accepts one and declines the other: the accepted one is scope again, the declined one never is.
    expect((await cli(c, 'plan', 'expansion', 'accepted', 'tok')).code).toBe(0);
    expect((await cli(c, 'plan', 'expansion', 'declined', 'pdf')).code).toBe(0);
    expect(st().milestones.map((m) => `${m.id}:${m.status}`)).toEqual(['M1:done', 'x-tok:pending']);
    expect(nextStep(st()).kind).not.toBe('complete');
    expect((await cli(c, 'plan', 'expansion', 'accepted', 'pdf')).code).toBe(1); // a decline is final
    expect(st().milestones.map((m) => m.id)).toEqual(['M1', 'x-tok']);
    expect((await cli(c, 'plan', 'milestone', 'x-tok', 'done')).code).toBe(0);
    expect(nextStep(st()).kind).toBe('complete');
    expect((await cli(c, 'plan', 'show')).out).not.toContain('Add a PDF export');
  });
});
