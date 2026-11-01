import { describe, it, expect } from 'vitest';
import { classifyTaskSemantics, applyTaskSemantics } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';
import { loadHookClassifier } from '../helpers/hookClassifier.mjs';

// Owner prompt shape: "verify the existing deployment, do not redeploy unless needed". A conditional redeploy after a
// verification lead is a pending obligation, and a past-state statement about a release ("2.3.19 was already
// published") is not a publication order. Genuine unconditional deploy/publish/release orders stay hard.
// The classifier is shared pure code: source, installed resolver and the embedded hook copy must agree.

const embedded = loadHookClassifier();
const run = (promptText) => {
  const semantic = classifyTaskSemantics({ promptText });
  const contract = applyTaskSemantics({ completionEvidence: [] }, semantic);
  return { semantic, evidence: contract.completionEvidence };
};

describe('conditional redeploy after a verification lead is pending, not hard', () => {
  it.each([
    'Verify the existing deployment. Redeploy only if needed.',
    'Check deployment status. If it is broken, redeploy.',
    'verify the existing deployment; if verification fails then redeploy',
    'kiểm tra deployment hiện có, nếu lỗi thì deploy lại',
    'kiem tra deployment hien co, neu loi thi deploy lai',
  ])('%s', (promptText) => {
    const { semantic, evidence } = run(promptText);
    expect(semantic.taskKind).toBe('READ_ONLY');
    expect(semantic.verificationOnly).toBe(true);
    expect(semantic.publication).toBeFalsy();
    expect(semantic.operationGoal).toBeUndefined();
    expect(evidence).toEqual(['verification-evidence']);
    expect(semantic.conditionalObligations).toEqual([expect.objectContaining({ category: 'runtime', activation: 'pending' })]);
  });

  it.each([
    'verify the existing deployment, do not redeploy unless needed',
    'Do not publish; verify the existing deployment',
    'verify the existing deployment',
  ])('already read-only and unchanged: %s', (promptText) => {
    const { semantic, evidence } = run(promptText);
    expect(semantic).toEqual({ taskKind: 'READ_ONLY', verificationOnly: true });
    expect(evidence).toEqual(['verification-evidence']);
  });

  it.each([
    'kiểm tra deployment hiện có, không deploy lại nếu không cần',
    'kiem tra deployment hien co, khong deploy lai neu khong can',
  ])('Vietnamese prohibition stays read-only: %s', (promptText) => {
    const { semantic, evidence } = run(promptText);
    expect(semantic.taskKind).toBe('READ_ONLY');
    expect(semantic.operationGoal).toBeUndefined();
    expect(semantic.publication).toBeFalsy();
    expect(evidence).not.toContain('operation-verification');
  });
});

describe('unconditional deploy orders stay hard', () => {
  it.each([
    'deploy to production now',
    'deploy lại lên server đi',
    'verify then redeploy',
    'Verify the existing deployment, then redeploy.',
    'kiểm tra rồi deploy lại',
    'kiem tra roi deploy lai',
    'Redeploy the api service.',
    'Redeploy only if the tests pass, and restart worker.',
  ])('%s', (promptText) => {
    const { semantic, evidence } = run(promptText);
    expect(semantic.taskKind).toBe('OPERATIONAL');
    expect(semantic.operationGoal.domain).toBe('service-runtime');
    expect(semantic.conditionalObligations).toBeUndefined();
    expect(evidence).toEqual(['operation-verification']);
  });

  it('never records a conditional word as a service target', () => {
    for (const promptText of ['Redeploy only if needed. Restart worker.', 'deploy unless necessary, then restart api']) {
      const targets = classifyTaskSemantics({ promptText }).operationGoal?.requiredTargets || [];
      for (const word of ['only', 'if', 'unless', 'needed', 'necessary']) expect(targets).not.toContain(word);
    }
  });
});

describe('past-state release statements are not publication orders', () => {
  const VERIFY = 'Verify the existing deployment.';
  it.each([
    'Release 2.3.19 is already on npm.',
    'Release 2.3.19 was published yesterday.',
    'Release 2.3.19 already shipped.',
    'Release 2.3.19 has been published.',
    'Release 2.3.19 đã publish rồi.',
    'Release 2.3.19 da phat hanh roi.',
    'Release 2.3.19 đã phát hành rồi.',
  ])('%s', (past) => {
    const { semantic, evidence } = run(`${past} ${VERIFY}`);
    expect(semantic.publication).toBeFalsy();
    expect(evidence).not.toContain('release-publication');
    expect(evidence).not.toContain('operation-verification');
    expect(semantic).toEqual(classifyTaskSemantics({ promptText: VERIFY }));
    expect(semantic).toEqual({ taskKind: 'READ_ONLY', verificationOnly: true });
  });

  it('Vietnamese verify clause classifies exactly like the clause alone', () => {
    const alone = classifyTaskSemantics({ promptText: 'Kiểm tra deployment hiện có.' });
    const withPast = classifyTaskSemantics({ promptText: 'Release 2.3.19 đã phát hành rồi. Kiểm tra deployment hiện có.' });
    expect(withPast).toEqual(alone);
    expect(withPast.taskKind).toBe('READ_ONLY');
    expect(withPast.publication).toBeFalsy();
  });
});

describe('genuine publication/release orders are unchanged', () => {
  it.each([
    'npm publish the new version',
    'release v2.3.19 now',
    'publish to npm',
    'Release 2.3.19 now. Verify the existing deployment.',
    'Release 2.3.19, then verify the existing deployment.',
    'Publish what was released last week.',
  ])('%s', (promptText) => {
    const { semantic, evidence } = run(promptText);
    expect(semantic.publication).toBe(true);
    expect(evidence).toContain('release-publication');
  });

  it('phát hành bản 2.3.19 is still not read-only (behaviour unchanged)', () => {
    expect(run('phát hành bản 2.3.19').semantic.taskKind).not.toBe('READ_ONLY');
  });
});

describe('mixed prompt: commit ordered, release already published, verify-only deployment', () => {
  const MIXED = 'Update docs and archive old plans, commit. Release 2.3.19 was already published. Verify the existing deployment; do not redeploy unless needed.';
  it('keeps only the honest commit/doc obligations', () => {
    const { semantic, evidence } = run(MIXED);
    expect(semantic.publication).toBeFalsy();
    expect(evidence).not.toContain('release-publication');
    expect(semantic.operationGoal?.domain).toBe('git-integrity');
    expect(semantic.operationGoal.requiredTargets).toEqual(['commit']);
    expect(semantic.operationGoal.requiredTargets).not.toContain('redeploy');
    expect(semantic.taskKind).toBe('MIXED');
    expect(evidence.sort()).toEqual(['operation-verification', 'write-evidence']);
  });
  it('the verify/deploy/past-release clauses add nothing beyond the commit clause', () => {
    const base = run('Update docs and archive old plans, commit.');
    expect(run(MIXED).semantic).toEqual(base.semantic);
    expect(run(MIXED).evidence.sort()).toEqual(base.evidence.sort());
  });
});

describe('status-report / lookup prompts are unchanged', () => {
  it('Check deployment status stays a status report', () => {
    const { semantic, evidence } = run('Check deployment status');
    expect(semantic).toEqual({ taskKind: 'READ_ONLY', statusReport: true });
    expect(evidence).toEqual([]);
  });
});

describe('source, installed resolver and embedded hook agree', () => {
  it.each([
    'Verify the existing deployment. Redeploy only if needed.',
    'kiểm tra deployment hiện có, nếu lỗi thì deploy lại',
    'kiểm tra rồi deploy lại',
    'Release 2.3.19 đã phát hành rồi. Verify the existing deployment.',
    'Update docs and archive old plans, commit. Release 2.3.19 was already published. Verify the existing deployment; do not redeploy unless needed.',
    'release v2.3.19 now',
  ])('%s', (promptText) => {
    const shipped = classifyTaskSemantics({ promptText });
    expect(classifySrc({ promptText })).toEqual(shipped);
    expect(embedded.classifyTaskSemantics({ promptText })).toEqual(shipped);
  });
});

describe('success-gated deploy orders stay hard (only need/failure-gated redeploys are deferred)', () => {
  it.each([
    'Verify the staging deployment; if healthy, deploy to production',
    'Verify the build; if tests pass, deploy to production',
    'kiểm tra, nếu test pass thì deploy lên production',
    'Check staging. If everything is OK, deploy to prod',
    'Kiểm tra deployment hiện có, nếu ổn thì deploy lên production',
  ])('%s', (promptText) => {
    const { semantic, evidence } = run(promptText);
    expect(semantic.taskKind).toBe('OPERATIONAL');
    expect(semantic.conditionalObligations).toBeUndefined();
    expect(evidence).toContain('operation-verification');
  });
});
