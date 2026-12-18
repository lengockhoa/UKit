import { describe, it, expect } from 'vitest';
import * as src from '../../src/core/executionContracts.js';
import * as runtime from '../../template_project/.claude/ukit/index/execution-contracts.mjs';
import * as resolver from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import * as srcResolver from '../../src/index/routeResolver.js';
import { applyTaskSemantics, classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

import { describeNativeCapability } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const { planRequiredEvidence, EXECUTION_PLAN_VERSION, buildExecutionContract } = runtime;

describe('planRequiredEvidence', () => {
  it('src identity === runtime', () => {
    expect(src.planRequiredEvidence).toBe(runtime.planRequiredEvidence);
    expect(src.EXECUTION_PLAN_VERSION).toBe(2);
    expect(EXECUTION_PLAN_VERSION).toBe(2);
  });
  it('uses contract completionEvidence', () => {
    expect(planRequiredEvidence({ completionEvidence: ['write-evidence'] }, {})).toEqual(['write-evidence']);
  });
  it('falls back to completionState for pre-plan states', () => {
    const rs = { completionState: { missingEvidence: ['a', 'b'] } };
    expect(planRequiredEvidence(undefined, rs)).toEqual(['a', 'b']);
    expect(planRequiredEvidence({ completionEvidence: [] }, rs)).toEqual(['a', 'b']);
  });
  it('tolerates null/undefined inputs', () => {
    expect(planRequiredEvidence(null, null)).toEqual([]);
    expect(planRequiredEvidence()).toEqual([]);
  });
  it('high risk adds verification-evidence', () => {
    const rs = { riskEscalation: { level: 'high' } };
    expect(planRequiredEvidence({ completionEvidence: ['write-evidence'] }, rs)).toEqual(['write-evidence', 'verification-evidence']);
  });
  it('high risk with shadow stage adds nothing', () => {
    const rs = { riskEscalation: { level: 'high', stage: 'shadow' } };
    expect(planRequiredEvidence({ completionEvidence: ['write-evidence'] }, rs)).toEqual(['write-evidence']);
  });
  it('non-high risk adds nothing; unknown stage fails closed', () => {
    expect(planRequiredEvidence({ completionEvidence: ['w'] }, { riskEscalation: { level: 'low' } })).toEqual(['w']);
    expect(planRequiredEvidence({ completionEvidence: ['w'] }, { riskEscalation: { level: 'high', stage: 'bogus' } })).toContain('verification-evidence');
  });
  it('OPERATIONAL high risk adds operation-verification', () => {
    const rs = { riskEscalation: { level: 'high' } };
    expect(planRequiredEvidence({ taskKind: 'OPERATIONAL', completionEvidence: ['x'] }, rs)).toEqual(['x', 'operation-verification']);
  });
  it('external CONFIGURATION adds operation-verification, local does not', () => {
    const rs = { riskEscalation: { level: 'high' } };
    expect(planRequiredEvidence({ taskKind: 'CONFIGURATION', configurationScope: 'external', completionEvidence: ['x'] }, rs)).toContain('operation-verification');
    expect(planRequiredEvidence({ taskKind: 'CONFIGURATION', configurationScope: 'local', completionEvidence: ['x'] }, rs)).toContain('verification-evidence');
  });
  it('recipe tokens join verbatim, trimmed, junk ignored', () => {
    const rs = { verificationRecipe: { evidenceRequired: [' test-receipt|lint-receipt ', '', 5, null, 'build'] } };
    expect(planRequiredEvidence({ completionEvidence: ['w'] }, rs)).toEqual(['w', 'test-receipt|lint-receipt', 'build']);
  });
  it('malformed recipe adds nothing', () => {
    expect(planRequiredEvidence({ completionEvidence: ['w'] }, { verificationRecipe: { evidenceRequired: 'x' } })).toEqual(['w']);
  });
  it('dedups across sources', () => {
    const rs = { riskEscalation: { level: 'high' }, verificationRecipe: { evidenceRequired: ['verification-evidence', 'w'] } };
    expect(planRequiredEvidence({ completionEvidence: ['w', 'verification-evidence'] }, rs)).toEqual(['w', 'verification-evidence']);
  });
});

describe('buildExecutionPlan', () => {
  const prompts = [
    ['local-fix', 'fix the typo in README'],
    ['local-build', 'add a new button component'],
    ['shared-edit', 'update the shared hook safely'],
    ['review-release', 'review the diff'],
    ['map-impact', 'map impact of changing the router'],
    ['tiny-fix', 'rename a label'],
    ['local-fix', 'fix the failing test then publish to npm'],
    ['local-fix', 'review how the publish flow works'],
    ['local-build', 'restart the service and verify it'],
    [null, 'what does this repo do?'],
    ['informational', 'explain the architecture'],
  ];
  it('exports exist in both resolvers', () => {
    expect(typeof resolver.buildExecutionPlan).toBe('function');
    expect(typeof srcResolver.buildExecutionPlan).toBe('function');
  });
  for (const [mode, promptText] of prompts) {
    it(`equals inline composition + planVersion: ${promptText}`, () => {
      const inline = applyTaskSemantics(buildExecutionContract(mode), classifyTaskSemantics({ promptText, targetFile: undefined }));
      const goal = classifyTaskSemantics({ promptText, targetFile: undefined });
      const expected = { ...inline, planVersion: 2, goal, routing: { skills: [], lane: mode ?? null, playbook: null }, decision: null, native: describeNativeCapability() };
      expect(resolver.buildExecutionPlan({ executionMode: mode, promptText })).toEqual(expected);
      expect(srcResolver.buildExecutionPlan({ executionMode: mode, promptText })).toEqual(expected);
    });
  }
});
