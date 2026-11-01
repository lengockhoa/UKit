import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeTaskIntent, applyTaskSemantics, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Replay of the historical owner prompt of task-3cafd4152df7e635706d3a698fd5bf21 (isolated fixture;
// no ledger or route history is read or rewritten).
const owner = fs.readFileSync(path.resolve('tests/fixtures/p1/task3cafd-owner-prompt.txt'), 'utf8');
const stateFor = (promptText) => {
  const semantic = analyzeTaskIntent({ promptText }).semantic;
  return { sessionId: 's', taskInstanceId: 't', routingContext: { lastExplicitUserPromptText: promptText },
    routeSummary: { executionContract: applyTaskSemantics({}, semantic) } };
};

describe('release readiness is a deferred obligation, not an immediate publication order', () => {
  it('keeps the owner prohibition and defers the gated publication', () => {
    expect(publicationScope(owner).prohibited).toBe(true);
    const { semantic } = analyzeTaskIntent({ promptText: owner });
    expect(semantic.publication).not.toBe(true);
    expect(semantic.conditionalObligations).toEqual([expect.objectContaining({ category: 'publication', activation: 'pending', authorization: 'not-evaluated' })]);
  });
  it('retains code/verification debt and never demands a publication receipt', () => {
    const state = stateFor(owner);
    expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
    const result = evaluateCompletion({ state, ledger: {}, cwd: process.cwd() });
    expect(result.complete).not.toBe(true);
    expect(result.missingEvidence).not.toContain('release-publication');
    expect(result.missingEvidence).toContain('write-evidence');
    expect(result.reason || '').not.toMatch(/npm view|publish receipt|registry/i);
  });
  it.each([
    'Only after those gates pass, publish the next npm stable version.',
    'Only once the verifier is green, publish to npm.',
  ])('a standalone gated order carries no publication debt and grants no authorization: %s', (prompt) => {
    const state = stateFor(prompt);
    expect(state.routeSummary.executionContract.publication).not.toBe(true);
    expect(state.routeSummary.executionContract.conditionalObligations[0].authorization).toBe('not-evaluated');
    expect(evaluateCompletion({ state, ledger: {}, cwd: process.cwd() }).missingEvidence || []).not.toContain('release-publication');
  });
  it('an unconditional order still creates publication debt', () => {
    expect(analyzeTaskIntent({ promptText: 'Fix src/a.js, then publish to npm.' }).semantic.publication).toBe(true);
  });
});
