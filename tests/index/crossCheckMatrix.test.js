import { describe, it, expect } from 'vitest';
import { performance } from 'node:perf_hooks';

// TASK-C85-016 (BL-016): adaptive cross-check depth matrix — cases 1-6 of the
// task test plan. change-risk × implementer-reliability × evidence-quality
// resolves to none | runnable | review-round | escalate per ARCH §Adaptive
// Cross-Check (7 rows, verbatim). High change-risk overrides reliability;
// a same-model-family reviewer is not independent review; absent reviewer →
// runnable checks + honest stated limit.

import {
  CROSS_CHECK_DEPTHS,
  CROSS_CHECK_MATRIX,
  resolveCrossCheckDepth,
} from '../../src/index/crossCheckMatrix.js';
import { evaluateReviewPolicy } from '../../template_project/.claude/ukit/index/review-policy.mjs';

const LOW_RISK = { floor: 'none', codes: [] };
const HIGH_RISK = { floor: 'high-risk', codes: ['auth-surface'] };

// ─── depth contract ─────────────────────────────────────────────────────────

describe('depth contract', () => {
  it('exports the closed depth enum in ascending severity order', () => {
    expect(CROSS_CHECK_DEPTHS).toEqual(['none', 'runnable', 'review-round', 'escalate']);
  });

  it('ships the ARCH matrix verbatim — 7 rows', () => {
    expect(CROSS_CHECK_MATRIX).toHaveLength(7);
    const escalates = CROSS_CHECK_MATRIX.filter((row) => row.depth === 'escalate');
    expect(escalates).toHaveLength(1);
    expect(escalates[0].risk).toBe('high');
    expect(escalates[0].reliability).toBe('any');
    expect(escalates[0].evidence).toBe('any');
    const missingHooks = CROSS_CHECK_MATRIX.filter((row) => row.evidence === 'missing-hooks');
    expect(missingHooks).toHaveLength(1);
    expect(missingHooks[0].depth).toBe('runnable');
  });

  it('reasons[] always names the deciding matrix row or rule', () => {
    for (const args of [
      { riskFloor: 'low', implementerReliability: 'trusted', evidenceQuality: 'strong' },
      { riskFloor: 'high', implementerReliability: 'trusted', evidenceQuality: 'strong' },
      { riskFloor: 'low', implementerReliability: 'unknown', evidenceQuality: 'missing-hooks' },
    ]) {
      const result = resolveCrossCheckDepth(args);
      expect(CROSS_CHECK_DEPTHS).toContain(result.depth);
      expect(Array.isArray(result.reasons)).toBe(true);
      expect(result.reasons.length).toBeGreaterThan(0);
    }
  });
});

// ─── case 1: ARCH case (a) — trusted model + strong evidence, low risk ──────

describe('case 1 — ARCH case (a): trusted implementer, strong evidence, low risk', () => {
  const input = {
    riskFloor: LOW_RISK,
    rigor: 'R1',
    implementerReliability: 'trusted',
    evidenceQuality: ['surface-check', 'render-observation', 'io-run'],
  };

  it('resolves depth none', () => {
    const result = resolveCrossCheckDepth(input);
    expect(result.depth).toBe('none');
  });

  it('a none depth adds no review action to the policy (finish stays finish)', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [
        { name: 'component rendered', status: 'verified' },
        { name: 'wired into usage flow', status: 'verified' },
      ],
      escalationDepth: resolveCrossCheckDepth(input),
    });
    expect(decision.action).toBe('finish');
    expect(decision.reviewRounds).toBe(0);
  });

  it('added latency on case (a) is <10% of the policy evaluation it feeds', () => {
    const criteria = [{ name: 'ok', status: 'verified' }];
    const ITERATIONS = 5000;
    const ROUNDS = 5;
    for (let i = 0; i < 100; i += 1) evaluateReviewPolicy({ doneCriteria: criteria }); // warm
    // Interleave baseline/with-resolve per round and keep the best round of each: a load
    // spike or GC pause during one back-to-back loop must not read as "added latency".
    let policyMs = Infinity;
    let withResolveMs = Infinity;
    for (let round = 0; round < ROUNDS; round += 1) {
      const t0 = performance.now();
      for (let i = 0; i < ITERATIONS; i += 1) evaluateReviewPolicy({ doneCriteria: criteria });
      policyMs = Math.min(policyMs, performance.now() - t0);
      const t1 = performance.now();
      for (let i = 0; i < ITERATIONS; i += 1) {
        evaluateReviewPolicy({ doneCriteria: criteria, escalationDepth: resolveCrossCheckDepth(input) });
      }
      withResolveMs = Math.min(withResolveMs, performance.now() - t1);
    }
    const added = withResolveMs - policyMs;
    // ARCH bound: case (a) added latency <10%. Absolute floor of 15ms absorbs
    // timer jitter on slow CI; the ratio is what the spec actually constrains.
    expect(added).toBeLessThan(Math.max(policyMs * 0.10, 15));
  });
});

// ─── case 2: ARCH case (b) — needs-oversight model, thin evidence ───────────

describe('case 2 — ARCH case (b): needs-oversight implementer, thin evidence', () => {
  const input = {
    riskFloor: LOW_RISK,
    rigor: 'R1',
    implementerReliability: 'needs-oversight',
    evidenceQuality: 'thin',
    implementer: { modelFamily: 'impl-family' },
    reviewer: { modelFamily: 'review-family' },
  };

  it('resolves depth review-round', () => {
    expect(resolveCrossCheckDepth(input).depth).toBe('review-round');
  });

  it('one review round catches a seeded unwired component — depth lifts the action floor to independent-review', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [
        { name: 'component created', status: 'verified' },
        { name: 'reachable in usage flow', status: 'missing' },
      ],
      signals: { 'unwired-component': true },
      escalationDepth: resolveCrossCheckDepth(input),
    });
    expect(decision.action).toBe('independent-review');
    expect(decision.namedCheck).toBeTruthy();
  });

  it('the crossCheck sub-record input wires depth into the policy end to end', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [
        { name: 'component created', status: 'verified' },
        { name: 'reachable in usage flow', status: 'missing' },
      ],
      signals: { 'unwired-component': true },
      crossCheck: input,
    });
    expect(decision.action).toBe('independent-review');
  });
});

// ─── case 3: ARCH case (c) — high-risk change, strong model ─────────────────

describe('case 3 — ARCH case (c): high-risk change overrides implementer reliability', () => {
  it('auth/data-path risk escalates even for a trusted implementer with strong evidence', () => {
    const result = resolveCrossCheckDepth({
      riskFloor: HIGH_RISK,
      rigor: 'R3',
      implementerReliability: 'trusted',
      evidenceQuality: 'strong',
    });
    expect(result.depth).toBe('escalate');
    expect(result.reasons.join(' ')).toMatch(/high|risk/i);
  });

  it('escalate also beats needs-oversight (mandatory review regardless of track record)', () => {
    const result = resolveCrossCheckDepth({
      riskFloor: 'high',
      implementerReliability: 'needs-oversight',
      evidenceQuality: 'missing-hooks',
    });
    expect(result.depth).toBe('escalate');
  });

  it('escalate depth raises the policy action to escalate — terminal, never capped', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'token path verified', status: 'verified' }],
      round: 5,
      cap: 2,
      escalationDepth: resolveCrossCheckDepth({ riskFloor: HIGH_RISK }),
    });
    expect(decision.action).toBe('escalate');
  });
});

// ─── case 4: no independent reviewer → runnable + stated limit ───────────────

describe('case 4 — no different-family reviewer means no independent review', () => {
  const oversight = {
    riskFloor: LOW_RISK,
    implementerReliability: 'needs-oversight',
    evidenceQuality: 'thin',
  };

  it('empty reviewer registry demotes review-round to runnable with the limit stated', () => {
    const result = resolveCrossCheckDepth({ ...oversight, reviewer: null });
    expect(result.depth).toBe('runnable');
    expect(result.reasons.join(' ')).toMatch(/no independent reviewer|nothing to review|stated limit|reviewer/i);
  });

  it('a same-model-family reviewer never counts as independent (self re-read)', () => {
    const result = resolveCrossCheckDepth({
      ...oversight,
      implementer: { modelFamily: 'unic-family' },
      reviewer: { modelFamily: 'unic-family' },
    });
    expect(result.depth).toBe('runnable');
    expect(result.reasons.join(' ')).toMatch(/same|family|independent/i);
  });

  it('the implementer re-reading its own diff is not independent review', () => {
    const result = resolveCrossCheckDepth({
      ...oversight,
      implementer: { model: 'unic-code' },
      reviewer: { model: 'unic-code' },
    });
    expect(result.depth).toBe('runnable');
  });

  it('a different-model-family reviewer keeps the review round', () => {
    const result = resolveCrossCheckDepth({
      ...oversight,
      implementer: { modelFamily: 'unic' },
      reviewer: { modelFamily: 'claude' },
    });
    expect(result.depth).toBe('review-round');
  });

  it('missing-hooks evidence resolves runnable with an honest stated limit', () => {
    const result = resolveCrossCheckDepth({
      riskFloor: LOW_RISK,
      implementerReliability: 'unknown',
      evidenceQuality: 'missing-hooks',
    });
    expect(result.depth).toBe('runnable');
    expect(result.reasons.join(' ')).toMatch(/missing hooks|receipt class|stated limit|honest/i);
  });

  it('nothing runnable anywhere names INCONCLUSIVE as the reportable end state', () => {
    const result = resolveCrossCheckDepth({
      riskFloor: LOW_RISK,
      implementerReliability: 'unknown',
      evidenceQuality: 'missing-hooks',
      runnable: false,
    });
    expect(result.depth).toBe('runnable');
    expect(result.reasons.join(' ')).toMatch(/INCONCLUSIVE/);
  });

  it('escalate never silently downgrades — reviewer absence is surfaced for the consumer', () => {
    const result = resolveCrossCheckDepth({ riskFloor: HIGH_RISK, reviewer: null });
    expect(result.depth).toBe('escalate');
    expect(result.reasons.join(' ')).toMatch(/reviewer|independent/i);
  });
});

// ─── case 5: bounded maintainer overrides ────────────────────────────────────

describe('case 5 — bounded crossCheck overrides (maintainer level, enum-only)', () => {
  const trusted = {
    riskFloor: LOW_RISK,
    implementerReliability: 'trusted',
    evidenceQuality: 'strong',
  };

  it('a depth pin tightens a low-risk trusted route up to review-round', () => {
    const result = resolveCrossCheckDepth({ ...trusted, overrides: { depth: 'review-round' } });
    expect(result.depth).toBe('review-round');
    expect(result.reasons.join(' ')).toMatch(/override/i);
  });

  it('maxDepth loosens a review-round down to runnable within the enum', () => {
    const result = resolveCrossCheckDepth({
      riskFloor: LOW_RISK,
      implementerReliability: 'needs-oversight',
      evidenceQuality: 'thin',
      reviewer: { modelFamily: 'other' },
      overrides: { maxDepth: 'runnable' },
    });
    expect(result.depth).toBe('runnable');
  });

  it('minDepth raises a none depth to runnable', () => {
    const result = resolveCrossCheckDepth({ ...trusted, overrides: { minDepth: 'runnable' } });
    expect(result.depth).toBe('runnable');
  });

  it('role × project overrides resolve through the byRole map with * fallback', () => {
    const overrides = { byRole: { executor: { '*': { maxDepth: 'runnable' } } } };
    const result = resolveCrossCheckDepth({
      riskFloor: LOW_RISK,
      implementerReliability: 'needs-oversight',
      evidenceQuality: 'thin',
      reviewer: { modelFamily: 'other' },
      role: 'executor',
      project: 'ukit',
      overrides,
    });
    expect(result.depth).toBe('runnable');
  });

  it('a project-specific model bound beats the * bound of the same map', () => {
    const overrides = {
      byModel: {
        'unic-lite': {
          '*': { maxDepth: 'runnable' },
          ukit: { minDepth: 'review-round' },
        },
      },
    };
    const result = resolveCrossCheckDepth({
      ...trusted,
      model: 'unic-lite',
      project: 'ukit',
      overrides,
    });
    expect(result.depth).toBe('review-round');
  });

  it('a malformed override is ignored with a reason — never crashes, never invents a depth', () => {
    const result = resolveCrossCheckDepth({ ...trusted, overrides: { depth: 'paranoid-max' } });
    expect(result.depth).toBe('none');
    expect(result.reasons.join(' ')).toMatch(/override|ignored/i);
  });

  it('crossCheck.enabled=false ignores the whole overrides block', () => {
    const result = resolveCrossCheckDepth({
      ...trusted,
      overrides: { enabled: false, depth: 'escalate' },
    });
    expect(result.depth).toBe('none');
  });
});

// ─── case 6: reliability is a signal, never a model-name verdict ─────────────

describe('case 6 — thin join data resolves to project-baseline neutral reliability', () => {
  it('absent reliability data is baseline unknown, not a verdict by model name', () => {
    const result = resolveCrossCheckDepth({
      riskFloor: LOW_RISK,
      implementerReliability: null,
      evidenceQuality: 'strong',
    });
    expect(result.depth).toBe('runnable'); // low × unknown × strong = matrix row 3
    expect(result.reasons.join(' ')).toMatch(/baseline|neutral|unknown/i);
  });

  it('an unrecognized reliability string normalizes to unknown, never trusted/needs-oversight', () => {
    const result = resolveCrossCheckDepth({
      riskFloor: LOW_RISK,
      implementerReliability: 'claude-opus-is-great',
      evidenceQuality: 'strong',
    });
    expect(result.depth).toBe('runnable');
    expect(result.reasons.join(' ')).not.toMatch(/claude-opus-is-great/);
  });

  it('no model name ever appears in reasons — the signal is joined outcome data', () => {
    for (const rel of ['trusted', 'needs-oversight', 'unknown', 'a-model-name-here']) {
      const result = resolveCrossCheckDepth({
        riskFloor: LOW_RISK,
        implementerReliability: rel,
        evidenceQuality: 'strong',
      });
      expect(result.reasons.join(' ')).not.toMatch(/opus|sonnet|gpt|claude-\d|unic-(code|lite|smart)/i);
    }
  });
});
