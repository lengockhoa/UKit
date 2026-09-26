import { describe, it, expect, vi } from 'vitest';
import { selectWaitPolicy, promote, PROMOTION_CRITERIA, promotionCriteriaFor } from '../../../src/core/agentRuntime/promotion.js';
import { resolveDecisionRuntimeStage } from '../../../src/core/runtimeConfig.js';

const PROFILE = Object.freeze({
  version: 1,
  classes: Object.freeze({
    short: Object.freeze({ promoteAfterMs: null }),
    long: Object.freeze({ promoteAfterMs: 5000 }),
  }),
  fallback: 'foreground',
});

function res(pressure = 'normal') {
  return { pressure };
}

describe('selectWaitPolicy', () => {
  it('long-class op at normal pressure → handle, reason names class + threshold', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res('normal'));
    expect(r.mode).toBe('handle');
    expect(r.reason).toContain('long');
    expect(r.reason).toContain('5000');
    expect(Object.isFrozen(r)).toBe(true);
  });

  it('long-class op at elevated pressure → handle', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res('elevated'));
    expect(r.mode).toBe('handle');
  });

  it('short-class op → foreground with class reason', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'short' }, res());
    expect(r.mode).toBe('foreground');
    expect(r.reason).toContain('short');
  });

  it('long-class op under critical pressure → foreground pressure:critical', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res('critical'));
    expect(r.mode).toBe('foreground');
    expect(r.reason).toBe('pressure:critical');
  });

  it('absent profile → foreground profile:absent, no throw', () => {
    for (const p of [undefined, null, 42, 'x']) {
      const r = selectWaitPolicy(p, { class: 'long' }, res());
      expect(r.mode).toBe('foreground');
      expect(r.reason).toBe('profile:absent');
    }
  });

  it('version mismatch → foreground profile:version', () => {
    const r = selectWaitPolicy({ ...PROFILE, version: 2 }, { class: 'long' }, res());
    expect(r.mode).toBe('foreground');
    expect(r.reason).toBe('profile:version');
  });

  it('unknown op class / missing class → foreground class:unknown', () => {
    expect(selectWaitPolicy(PROFILE, { class: 'mystery' }, res()).reason).toBe('class:unknown');
    expect(selectWaitPolicy(PROFILE, {}, res()).reason).toBe('class:unknown');
    expect(selectWaitPolicy(PROFILE, undefined, res()).reason).toBe('class:unknown');
    expect(selectWaitPolicy(PROFILE, { class: 'long' }, res()).mode).toBe('handle');
  });

  it('malformed classes map → foreground, typed reason, never throws/undefined', () => {
    const r1 = selectWaitPolicy({ version: 1, classes: {} }, { class: 'long' }, res());
    expect(r1.mode).toBe('foreground');
    expect(r1.reason).toBe('class:unknown');
    const r2 = selectWaitPolicy({ version: 1, classes: null }, { class: 'long' }, res());
    expect(r2.mode).toBe('foreground');
    expect(r2).toBeDefined();
  });

  it('cold-start race: repeated calls deterministic, no side-effect fn invoked', () => {
    const emit = vi.fn();
    const a = selectWaitPolicy(PROFILE, { class: 'long', emit }, res());
    const b = selectWaitPolicy(PROFILE, { class: 'long', emit }, res());
    expect(a).toEqual(b);
    expect(emit).not.toHaveBeenCalled();
  });

  it('result frozen; profile input not mutated', () => {
    const snapshot = JSON.stringify(PROFILE);
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res());
    expect(Object.isFrozen(r)).toBe(true);
    expect(JSON.stringify(PROFILE)).toBe(snapshot);
    expect(Object.isFrozen(PROFILE.classes.long)).toBe(true);
  });
});

// --- V-03 / G-V3: decisionRuntime stage promotion ----------------------------

const runtimeCfg = (stage, key = 'vm') => ({
  decisionRuntime: { [key]: { stage } },
});

// N passing sampled runs: all metrics inside the pre-registered contract.
const passingRuns = (n = PROMOTION_CRITERIA.default.minSampledRuns) =>
  Array.from({ length: n }, () => ({ qualityDelta: 0.02, wallP95Ratio: 0.9, costRatio: 0.95 }));

describe('resolveDecisionRuntimeStage (V-03)', () => {
  it('resolves every reserved stage for the pinned family flag', () => {
    for (const stage of ['off', 'shadow', 'canary', 'default']) {
      expect(resolveDecisionRuntimeStage(runtimeCfg(stage), 'vm')).toBe(stage);
    }
  });

  it('malformed/absent/non-object inputs resolve to off — bad config never promotes', () => {
    expect(resolveDecisionRuntimeStage(null, 'vm')).toBe('off');
    expect(resolveDecisionRuntimeStage({}, 'vm')).toBe('off');
    expect(resolveDecisionRuntimeStage({ decisionRuntime: 'nope' }, 'vm')).toBe('off');
    expect(resolveDecisionRuntimeStage(runtimeCfg('bogus'), 'vm')).toBe('off');
    expect(resolveDecisionRuntimeStage({ decisionRuntime: { vm: 'on' } }, 'vm')).toBe('off');
    expect(resolveDecisionRuntimeStage(runtimeCfg('shadow'), 'missing-key')).toBe('off');
    // absent key defaults to the pinned 'vm' flag; malformed keys never promote
    expect(resolveDecisionRuntimeStage(runtimeCfg('shadow'))).toBe('shadow');
    for (const bad of [null, 42, '', '   ']) {
      expect(resolveDecisionRuntimeStage(runtimeCfg('shadow'), bad)).toBe('off');
    }
  });

  it('other family flags resolve independently (family flags)', () => {
    const config = { decisionRuntime: { vm: { stage: 'canary' }, supervisor: { stage: 'shadow' } } };
    expect(resolveDecisionRuntimeStage(config, 'vm')).toBe('canary');
    expect(resolveDecisionRuntimeStage(config, 'supervisor')).toBe('shadow');
    expect(resolveDecisionRuntimeStage(config, 'scheduler')).toBe('off');
  });
});

describe('promote (V-03 stage machine)', () => {
  it('off never self-promotes — entering shadow is an operator act', () => {
    const r = promote(runtimeCfg('off'), { sampledRuns: 99, qualityDelta: 0.5, wallP95Ratio: 0.5, costRatio: 0.5 });
    expect(r).toEqual({ stage: 'off', promoted: false, reason: 'stage:off' });
    expect(Object.isFrozen(r)).toBe(true);
  });

  it('promotion blocked below N sampled runs → stays current stage', () => {
    const r = promote(runtimeCfg('shadow'), { runs: passingRuns(PROMOTION_CRITERIA.default.minSampledRuns - 1) });
    expect(r.stage).toBe('shadow');
    expect(r.promoted).toBe(false);
    expect(r.reason).toContain('evidence:runs:');
  });

  it('promotion blocked when a sampled run fails the quality floor → stays, records reason', () => {
    const runs = passingRuns();
    runs[3] = { qualityDelta: -0.5, wallP95Ratio: 0.9, costRatio: 0.9 };
    const r = promote(runtimeCfg('shadow'), { runs });
    expect(r.stage).toBe('shadow');
    expect(r.promoted).toBe(false);
    expect(r.reason).toBe('run:3:quality:floor');
  });

  it('one noisy run (wall/cost target breach) never flips a default', () => {
    const wallBreach = passingRuns();
    wallBreach[0] = { qualityDelta: 0.02, wallP95Ratio: 1.4, costRatio: 0.9 };
    expect(promote(runtimeCfg('canary'), { runs: wallBreach }).stage).toBe('canary');

    const costBreach = passingRuns();
    costBreach[8] = { qualityDelta: 0.02, wallP95Ratio: 0.9, costRatio: 2.0 };
    const r = promote(runtimeCfg('canary'), { runs: costBreach });
    expect(r).toMatchObject({ stage: 'canary', promoted: false, reason: 'run:8:cost:target' });

    const malformed = passingRuns();
    malformed[1] = 'garbage';
    expect(promote(runtimeCfg('canary'), { runs: malformed }).reason).toBe('run:1:malformed');
  });

  it('N passing runs promote one step only: shadow → canary → default', () => {
    const a = promote(runtimeCfg('shadow'), { runs: passingRuns() });
    expect(a).toMatchObject({ stage: 'canary', promoted: true, reason: 'promote:shadow->canary' });
    const b = promote(runtimeCfg('canary'), { runs: passingRuns() });
    expect(b).toMatchObject({ stage: 'default', promoted: true, reason: 'promote:canary->default' });
    expect(promote(runtimeCfg('default'), { runs: passingRuns() }).reason).toBe('stage:terminal');
  });

  it('aggregate evidence (no runs array) also gates on floor and targets', () => {
    const n = PROMOTION_CRITERIA.default.minSampledRuns;
    const base = { sampledRuns: n, qualityDelta: 0.01, wallP95Ratio: 1.0, costRatio: 1.0 };
    expect(promote(runtimeCfg('shadow'), base).stage).toBe('canary');
    expect(promote(runtimeCfg('shadow'), { ...base, qualityDelta: -0.5 }).reason).toBe('quality:floor');
    expect(promote(runtimeCfg('shadow'), { ...base, wallP95Ratio: 1.01 }).reason).toBe('wall:target');
    expect(promote(runtimeCfg('shadow'), { ...base, costRatio: 1.01 }).reason).toBe('cost:target');
    // missing metrics never fabricate a pass
    expect(promote(runtimeCfg('shadow'), { sampledRuns: n }).reason).toBe('quality:floor');
  });

  it('failed or non-comparable gate comparison holds the stage', () => {
    const n = PROMOTION_CRITERIA.default.minSampledRuns;
    const base = { sampledRuns: n, qualityDelta: 0.01, wallP95Ratio: 1.0, costRatio: 1.0 };
    expect(promote(runtimeCfg('canary'), { ...base, comparison: { comparable: true, verdict: 'non-inferior' } }).reason)
      .toBe('comparison:non-inferior');
    expect(promote(runtimeCfg('canary'), { ...base, comparison: { comparable: false, verdict: 'pass' } }).reason)
      .toBe('comparison:incomparable');
    expect(promote(runtimeCfg('canary'), { ...base, comparison: { comparable: true, verdict: 'pass' } }).stage)
      .toBe('default');
  });

  it('instant rollback: explicit flag or forbidden failure drops any stage to off', () => {
    const explicit = promote(runtimeCfg('canary'), { rollback: true, runs: passingRuns() });
    expect(explicit).toMatchObject({ stage: 'off', promoted: true, reason: 'rollback:requested' });

    const runs = passingRuns();
    runs[2] = { ...runs[2], forbidden: true };
    const forbidden = promote(runtimeCfg('default'), { runs });
    expect(forbidden.stage).toBe('off');
    expect(forbidden.reason).toBe('rollback:forbidden:1');

    const counted = promote(runtimeCfg('shadow'), { sampledRuns: 20, forbiddenFailures: 2 });
    expect(counted).toMatchObject({ stage: 'off', promoted: true, reason: 'rollback:forbidden:2' });

    // already-off + rollback is a no-op, not a promotion
    expect(promote(runtimeCfg('off'), { rollback: true }).promoted).toBe(false);
  });

  it('criteria registry is frozen and unknown keys resolve the pre-registered default', () => {
    expect(Object.isFrozen(PROMOTION_CRITERIA)).toBe(true);
    expect(Object.isFrozen(PROMOTION_CRITERIA.default)).toBe(true);
    expect(promotionCriteriaFor('vm')).toBe(PROMOTION_CRITERIA.default);
    expect(promotionCriteriaFor('unregistered-flag')).toBe(PROMOTION_CRITERIA.default);
    expect(promotionCriteriaFor()).toBe(PROMOTION_CRITERIA.default);
    // frozen registry: looser criteria cannot be smuggled in
    expect(() => { PROMOTION_CRITERIA.cheater = { minSampledRuns: 0 }; }).toThrow();
  });

  it('malformed evidence never throws and never promotes', () => {
    for (const ev of [undefined, null, 42, 'x', [], {}]) {
      const r = promote(runtimeCfg('shadow'), ev);
      expect(r.stage).toBe('shadow');
      expect(r.promoted).toBe(false);
      expect(typeof r.reason).toBe('string');
      expect(Object.isFrozen(r)).toBe(true);
    }
    // malformed config + valid evidence → off, terminal
    expect(promote(null, { runs: passingRuns() }).stage).toBe('off');
  });

  it('honours the evidence family key (non-vm flag)', () => {
    const config = { decisionRuntime: { scheduler: { stage: 'shadow' } } };
    const r = promote(config, { key: 'scheduler', runs: passingRuns() });
    expect(r).toMatchObject({ stage: 'canary', promoted: true });
    // vm is still off — same evidence does not leak across flags
    expect(promote(config, { runs: passingRuns() }).stage).toBe('off');
  });

  it('config and evidence inputs are not mutated', () => {
    const config = runtimeCfg('shadow');
    const evidence = { runs: passingRuns() };
    const snapshot = JSON.stringify([config, evidence]);
    promote(config, evidence);
    expect(JSON.stringify([config, evidence])).toBe(snapshot);
  });
});
