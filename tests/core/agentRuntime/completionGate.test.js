import { describe, it, expect } from 'vitest';
import { evaluateCompletionEvidence, COMPLETION_VERDICTS } from '../../../src/core/agentRuntime/completionGate.js';

const NOW = 1_800_000_000_000;

// ---------- fixtures ----------
const requirements = () => [
  { id: 'req-edit', checkId: 'chk-edit' },
  { id: 'req-test', checkId: 'chk-test' },
];

const passingChecks = () => [
  { checkId: 'chk-edit', status: 'passed', evidenceRef: 'artifact://ev-1', patchId: 'patch-A', head: 'head-1' },
  { checkId: 'chk-test', status: 'passed', evidenceRef: 'artifact://ev-2', patchId: 'patch-A', head: 'head-1' },
];

const completeInput = () => ({
  requirements: requirements(),
  checks: passingChecks(),
  operationRefs: { patchId: 'patch-A', head: 'head-1' },
  now: NOW,
});

describe('COMPLETION_VERDICTS', () => {
  it('exports the frozen verdict vocabulary', () => {
    expect([...COMPLETION_VERDICTS]).toEqual(['PASS', 'MORE_EVIDENCE', 'FIX_REQUIRED', 'FAILED']);
    expect(Object.isFrozen(COMPLETION_VERDICTS)).toBe(true);
  });
});

describe('evaluateCompletionEvidence', () => {
  it('1: all requirements satisfied with fresh checks → PASS, frozen verdict', () => {
    const v = evaluateCompletionEvidence(completeInput());
    expect(v.verdict).toBe('PASS');
    expect(v.satisfied).toEqual(['req-edit', 'req-test']);
    expect(v.unprovenRequirements).toEqual([]);
    expect(v.missing).toEqual([]);
    expect(v.failedChecks).toEqual([]);
    expect(v.patchId).toBe('patch-A');
    expect(Object.isFrozen(v)).toBe(true);
  });

  it('2: requirement without a check (exit clean) → MORE_EVIDENCE, names it, never PASS', () => {
    const input = completeInput();
    input.checks = input.checks.filter((c) => c.checkId !== 'chk-test');
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('MORE_EVIDENCE');
    expect(v.unprovenRequirements).toContain('req-test');
    expect(v.missing).toContain('req-test');
    expect(v.verdict).not.toBe('PASS');
  });

  it('3: a failed check → FAILED, failedChecks names checkId + evidenceRef', () => {
    const input = completeInput();
    input.checks[1] = {
      checkId: 'chk-test',
      status: 'failed',
      evidenceRef: 'artifact://ev-fail',
      patchId: 'patch-A',
      head: 'head-1',
    };
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('FAILED');
    expect(v.failedChecks).toEqual([
      expect.objectContaining({ checkId: 'chk-test', evidenceRef: 'artifact://ev-fail' }),
    ]);
    expect(v.satisfied).toEqual(['req-edit']);
  });

  it('4: failed check + positive modelJudgment → still FAILED, judgment recorded, never overrides', () => {
    const input = completeInput();
    input.checks[1] = {
      checkId: 'chk-test',
      status: 'failed',
      evidenceRef: 'artifact://ev-fail',
      patchId: 'patch-A',
      head: 'head-1',
    };
    input.modelJudgment = 'pass';
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('FAILED');
    expect(v.modelJudgment).toBe('pass');
  });

  it('4b: unproven requirement + positive modelJudgment → still MORE_EVIDENCE', () => {
    const input = completeInput();
    input.checks = input.checks.filter((c) => c.checkId !== 'chk-test');
    input.modelJudgment = 'pass';
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('MORE_EVIDENCE');
    expect(v.modelJudgment).toBe('pass');
  });

  it('5: stale evidence (old patchId) → FIX_REQUIRED, stale item named', () => {
    const input = completeInput();
    input.checks[1].patchId = 'patch-OLD';
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('FIX_REQUIRED');
    expect(v.staleEvidence).toEqual([
      expect.objectContaining({ checkId: 'chk-test' }),
    ]);
    expect(v.satisfied).toEqual(['req-edit']);
  });

  it('5b: precedence — failed check outranks stale evidence → FAILED', () => {
    const input = completeInput();
    input.checks[0] = { checkId: 'chk-edit', status: 'failed', evidenceRef: 'artifact://ev-x', patchId: 'patch-A' };
    input.checks[1].patchId = 'patch-OLD';
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('FAILED');
  });

  it('6: vmStatus failed → FAILED naming the vm state; recovery_required → FIX_REQUIRED', () => {
    const failed = evaluateCompletionEvidence({ ...completeInput(), vmStatus: 'failed' });
    expect(failed.verdict).toBe('FAILED');
    expect(failed.vmStatus).toBe('failed');

    const recovery = evaluateCompletionEvidence({ ...completeInput(), vmStatus: 'recovery_required' });
    expect(recovery.verdict).toBe('FIX_REQUIRED');
    expect(recovery.vmStatus).toBe('recovery_required');
    expect(recovery.verdict).not.toBe('PASS');
  });

  it('6b: non-zero exit status → FIX_REQUIRED even with passing checks', () => {
    const input = completeInput();
    input.operationRefs = { patchId: 'patch-A', head: 'head-1', exitStatus: 1 };
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('FIX_REQUIRED');
  });

  it('6c: positive modelJudgment cannot flip a FIX_REQUIRED exit-failure', () => {
    const input = completeInput();
    input.operationRefs = { patchId: 'patch-A', exitStatus: 2 };
    input.modelJudgment = 'pass';
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('FIX_REQUIRED');
  });

  it('7: warning check → requirement unproven (MORE_EVIDENCE), named as warning', () => {
    const input = completeInput();
    input.checks[1].status = 'warning';
    const v = evaluateCompletionEvidence(input);
    expect(v.verdict).toBe('MORE_EVIDENCE');
    expect(v.unprovenRequirements).toContain('req-test');
    expect(v.satisfied).toEqual(['req-edit']);
  });
});
