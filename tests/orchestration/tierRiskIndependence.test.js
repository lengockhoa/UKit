// Round 4 P0: model tier, reasoning effort, risk and verification rigor are independent decisions.
// Risk must never promote a coding executor (Tier 2) into the orchestrator tier (Tier 3), so a smart
// main keeps orchestrating high-risk coding and a Tier 2 worker keeps implementing it. Only verified
// failure evidence (stuck-risk / repeat count) may escalate a coding lane to smart, and even then the
// orchestrator analyses and hands the implementation to the worker where delegation is admitted.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildExecutionContract,
  resolveModelTier as resolveInstalled,
} from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { resolveModelTier as resolveSrc, MODEL_TIER_BY_CONTRACT } from '../../src/core/executionContracts.js';

const load = () => import('../../template_project/.claude/ukit/index/route-task.mjs');
const CONFIG = JSON.parse(fs.readFileSync(path.resolve('template_project/ukit/storage/config.json'), 'utf8'));
// The matrix below covers an owner-pinned Opus main session (Tier 3); UKit's shipped main is Tier 2.
const SHADOW = { ...CONFIG, orchestration: { ...CONFIG.orchestration, orchestratorModel: 'claude-opus-5' }, routing: { ...(CONFIG.routing ?? {}), escalation: { stage: 'shadow' } } };

const FLOOR = { floor: 'high-risk', codes: ['schema-change'] };
async function laneFor(executionMode, { risk = false, stuck = false, repeatCount = 0, config = SHADOW } = {}) {
  const { computeRiskEscalation, applyEscalationToRouteSummary } = await load();
  const routeSummary = {
    executionMode,
    executionContract: buildExecutionContract(executionMode),
    riskFloor: risk ? FLOOR : { floor: 'none', codes: [] },
    continuationState: { repeatCount, stuckRisk: stuck ? 'high' : null },
  };
  const riskEscalation = computeRiskEscalation({ routeSummary, previousRouteSummary: null, config });
  if (riskEscalation) routeSummary.riskEscalation = riskEscalation;
  applyEscalationToRouteSummary(routeSummary, { config });
  return routeSummary;
}

describe('smart main (Tier 3 orchestrator) across the coding matrix', () => {
  it('normal coding: Tier 2 worker, no escalation, Medium', async () => {
    const r = await laneFor('shared-edit');
    expect(r.escalatedTier).toBeUndefined();
    expect(r.tierLane.tier).toBe('code');
    expect(r.tierLane.mainTier).toBe('smart');
    expect(r.tierLane.instruction).toMatch(/code-tier worker \(feature-implementer\)/);
    expect(r.tierLane.effort).toBeUndefined();
  });

  it('high-risk coding: still a Tier 2 worker; risk raises rigor (riskEscalation) not the tier', async () => {
    for (const mode of ['shared-edit', 'find-cause', 'map-impact', 'local-build']) {
      const r = await laneFor(mode, { risk: true });
      expect(r.riskEscalation.level, mode).toBe('high');
      expect(r.escalatedTier, mode).toBeUndefined();
      expect(r.tierLane.tier, mode).toBe('code');
      expect(r.tierLane.defaultLane, mode).toBe(false);
      expect(r.tierLane.effort, mode).toBeUndefined();
    }
    const shared = await laneFor('shared-edit', { risk: true });
    expect(shared.tierLane.instruction).toMatch(/Hand the implementation to a code-tier worker \(feature-implementer\)/);
    expect(shared.tierLane.instruction).not.toMatch(/effort=/);
    const debug = await laneFor('find-cause', { risk: true });
    expect(debug.tierLane.instruction).toMatch(/bug-debugger/);
  });

  it('high-risk simple work is still Tier 2 work: dispatched to the executor, never edited by the Tier 3 main', async () => {
    // Reproduced Round 5: a smart main + local-fix/high-risk produced tier=code with NO instruction, so
    // the Tier 3 session performed the edit itself under a "code" label.
    for (const mode of ['local-fix', 'local-build', 'tiny-fix']) {
      const r = await laneFor(mode, { risk: true });
      expect(r.riskEscalation.level, mode).toBe('high');
      expect(r.escalatedTier ?? 'code', mode).toBe('code');
      expect(r.tierLane.tier, mode).toBe('code');
      expect(r.tierLane.executorTier, mode).toBe('code');
      expect(r.tierLane.instruction, mode).toMatch(/High-risk target: hand the implementation to a code-tier worker \(feature-implementer\)/);
      expect(r.tierLane.effort, mode).toBeUndefined();
    }
    const tiny = await laneFor('tiny-fix', { risk: true });
    expect(tiny.escalatedTier).toBe('code'); // lite chore lifted to the executor, never past it
  });

  it('low-risk routine work under a smart main carries a hand-off instruction, never delegationRequired', async () => {
    const fix = await laneFor('local-fix');
    expect(fix.tierLane.instruction).toMatch(/code-tier worker \(feature-implementer\)/);
    expect(fix.tierLane.executorTier).toBe('code');
    const tiny = await laneFor('tiny-fix');
    expect(tiny.tierLane.instruction).toMatch(/lite-tier worker/);
    expect(tiny.tierLane.executorTier).toBe('lite');
    const build = await laneFor('local-build');
    expect(build.tierLane.executorTier).toBe('code');
    for (const r of [fix, tiny, build]) expect(r.tierLane.delegationRequired).toBeUndefined();
    expect((await laneFor('shared-edit')).tierLane.executorTier).toBe('code');
  });

  it('complex coding (failure evidence): the orchestrator analyses, the worker implements, High effort rides the dispatch', async () => {
    for (const evidence of [{ stuck: true }, { repeatCount: 2 }]) {
      const r = await laneFor('shared-edit', evidence);
      expect(r.escalatedTier, JSON.stringify(evidence)).toBe('smart');
      expect(r.tierLane.tier).toBe('smart');
      expect(r.tierLane.instruction).toMatch(/do the root-cause analysis yourself, then hand the implementation to a code-tier worker \(feature-implementer\)/);
      expect(r.tierLane.instruction).toMatch(/pass effort="high"/);
      expect(r.tierLane).toMatchObject({ effort: 'high', effortBinding: 'dispatch-param-only' });
    }
    const debug = await laneFor('find-cause', { stuck: true });
    expect(debug.tierLane.instruction).toMatch(/\(bug-debugger\)/);
  });

  it('failure evidence on policy-inline lanes keeps the edit with the orchestrator (hand-off costs more)', async () => {
    const r = await laneFor('local-fix', { stuck: true });
    expect(r.escalatedTier).toBe('smart');
    expect(r.tierLane.instruction).toBeNull();
    expect(r.tierLane.executorTier).toBe('smart');
    expect(r.tierLane.effort).toBe('high');
  });

  it('review-only work is the Tier 3 lane and stays silent; risk changes nothing', async () => {
    for (const risk of [false, true]) {
      const r = await laneFor('review-release', { risk });
      expect(r.executionContract.modelTier).toBe('smart');
      expect(r.tierLane.tier).toBe('smart');
      expect(r.tierLane.instruction).toBeNull();
      expect(r.tierLane.effort).toBeUndefined();
    }
  });

  it('small chores stay inline under a non-smart main (disallow); a non-disallow lite lane under a Tier 2 main hands off', async () => {
    const { buildTierLane } = await load();
    const chore = await laneFor('tiny-fix');
    expect(chore.tierLane.tier).toBe('lite');
    expect(chore.tierLane.instruction).toMatch(/lite-tier worker/); // smart main hands light chores to a lite worker
    for (const mainTier of [null, 'code']) {
      expect(buildTierLane({ modelTier: 'lite', mainTier, delegationPolicy: 'disallow' }).instruction).toBeNull();
      expect(buildTierLane({ modelTier: 'lite', mainTier }).instruction)
        .toMatch(/Hand this task to an agent bound to the lite tier/);
    }
  });

  it('explicit capability escalation is preserved: configured threshold and cap still apply', async () => {
    const strict = { ...SHADOW, orchestration: { ...SHADOW.orchestration, escalation: { enabled: true, debugLoopThreshold: 4, tierOrder: ['lite', 'code', 'smart'], cap: 'code' } } };
    expect((await laneFor('shared-edit', { repeatCount: 3, config: strict })).escalatedTier).toBeUndefined();
    expect((await laneFor('shared-edit', { repeatCount: 4, config: strict })).escalatedTier).toBe('code');
    const off = { ...SHADOW, orchestration: { ...SHADOW.orchestration, escalation: { enabled: false } } };
    expect((await laneFor('shared-edit', { stuck: true, config: off })).escalatedTier).toBeUndefined();
  });
});

describe('user overrides are respected (main tier is the host-selected model)', () => {
  it('a non-smart main keeps the legacy lane and risk still cannot relabel the code lane smart', async () => {
    const { resolveMainTier, buildTierLane } = await load();
    expect(resolveMainTier({ rootDir: null, config: CONFIG, env: { ANTHROPIC_MODEL: 'sonnet' } })).toMatchObject({ tier: 'code' });
    const lane = buildTierLane({ modelTier: 'code', mainTier: 'code', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'shared-edit' });
    expect(lane.tier).toBe('code');
    expect(lane.instruction).toBeNull();
    expect(lane.defaultLane).toBe(true);
  });
});

describe('tier and effort are selected independently (both mirrors)', () => {
  for (const [name, resolve] of [['src', resolveSrc], ['installed', resolveInstalled]]) {
    it(`${name}: tier follows the contract, effort follows complexity evidence, risk touches neither past the executor`, () => {
      for (const executionMode of Object.keys(MODEL_TIER_BY_CONTRACT)) {
        const base = resolve({ executionMode });
        for (const riskFloor of [null, { floor: 'high-risk' }]) {
          for (const complexityEvidence of [false, true]) {
            const r = resolve({ executionMode, riskFloor, complexityEvidence });
            const expectedTier = riskFloor && base.tier === 'lite' ? 'code' : base.tier;
            expect(r.tier, `${executionMode}`).toBe(expectedTier);
            expect(r.effort).toBe(complexityEvidence ? 'high' : (expectedTier === 'lite' ? 'low' : 'medium'));
          }
        }
      }
    });
  }
});
