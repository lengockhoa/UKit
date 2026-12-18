// @test-size small
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { resolveEffectiveCap, resolveSubagentCap, MAX_SUBAGENTS } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { resolveHeavyCap, classifyHeavy } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { setPlan, setCandidate, addEvidence, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

describe('V5-04 resource bounds and evidence reuse', () => {
  // V5-04 #42
  it('the effective bound is the lowest of host limit, task cap and the hard maximum, and names which controls', () => {
    const cfg = { orchestration: { maxConcurrentSubagents: 6, hostSubagentLimits: { codex: 2, omp: 7 } } };
    expect(resolveEffectiveCap(cfg, 'codex')).toEqual({ cap: 2, bound: 'host:codex' });
    expect(resolveEffectiveCap(cfg, 'omp')).toEqual({ cap: 6, bound: 'config' });
    expect(resolveEffectiveCap(null, 'claude')).toEqual({ cap: MAX_SUBAGENTS, bound: 'max' });
  });

  // V5-04 #42
  it('an authorized task cap above the hard maximum is clamped and a nonsense value falls back to the maximum', () => {
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 50 } })).toBe(8);
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 0 } })).toBe(1);
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 'many' } })).toBe(8);
  });

  // V5-04 #42
  it('the heavy-job resource bound defaults to one and is clamped to 1..8', () => {
    expect(resolveHeavyCap(null)).toBe(1);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 3 } })).toBe(3);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 99 } })).toBe(8);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 0 } })).toBe(1);
  });

  // V5-04 #164
  it('compute-heavy CI and device-class work is classified so its policy applies, while ordinary work is not', () => {
    expect(classifyHeavy('run the full test suite')).toBe('test-suite');
    expect(classifyHeavy('yarn release:verify')).toBe('release-verify');
    expect(classifyHeavy('yarn build')).toBe('build');
    expect(classifyHeavy('npm run bench:all')).toBe('bench');
    expect(classifyHeavy('rename a variable in one file')).toBeNull();
    expect(classifyHeavy('npx vitest run tests/a.test.js')).toBeNull();
  });

  // V5-04 #187
  it('evidence for a superseded candidate is not reused while evidence on the current candidate is', async () => {
    const c = await setup();
    await setPlan({ ...c, objective: 'o', milestones: [{ id: 'm1' }] });
    await setCandidate({ ...c, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...c, kind: 'verify', ref: 'v-old' });
    await setCandidate({ ...c, id: 'cand-2', version: '1.0.0' });
    await addEvidence({ ...c, kind: 'review', ref: 'r-new' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev.find((x) => x.ref === 'v-old')).toMatchObject({ stale: true, candidate: 'cand-1' });
    expect(ev.find((x) => x.ref === 'r-new')).toMatchObject({ candidate: 'cand-2' });
    expect(ev.find((x) => x.ref === 'r-new').stale).toBeFalsy();
  });
});
