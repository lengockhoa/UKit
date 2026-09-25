import { describe, it, expect, vi } from 'vitest';

import { runQualityShadow } from '../../../src/core/agentRuntime/qualityComparison.js';

// Fixtures replay a recorded ledger evaluateCompletion() result against the
// completion-evidence gate. The ledger is authority; the harness measures —
// it never judges, never spawns, never writes.
const passEvidence = Object.freeze({
  requirements: [{ id: 'req-1' }],
  checks: [{ id: 'chk-1', status: 'passed' }],
  operationRefs: ['op-1'],
});

function fixture(id, evidence, ledger) {
  return Object.freeze({ id, evidence, ledger });
}

describe('runQualityShadow (G5-FR06 shadow replay)', () => {
  it('counts an agreed PASS when gate=PASS and ledger released complete', async () => {
    const report = await runQualityShadow({
      fixtures: [
        fixture('fx-pass', passEvidence, { complete: true, continue: false }),
      ],
      evaluator: () => ({ verdict: 'PASS' }),
    });

    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({
      id: 'fx-pass',
      gate: 'PASS',
      ledger: { complete: true, continue: false },
      agreement: true,
      kind: 'agree',
    });
    expect(report.summary).toEqual({
      total: 1,
      agreements: 1,
      disagreements: 0,
      falsePassBlocks: 0,
      unverifiable: 0,
    });
  });

  it('counts an agreed block when gate blocks and ledger continued', async () => {
    const report = await runQualityShadow({
      fixtures: [
        fixture('fx-block', passEvidence, { complete: false, continue: true }),
      ],
      evaluator: () => ({ verdict: 'MORE_EVIDENCE' }),
    });

    expect(report.rows[0]).toMatchObject({ agreement: true, kind: 'agree' });
    expect(report.summary.agreements).toBe(1);
    expect(report.summary.falsePassBlocks).toBe(0);
  });

  it('marks stricter + falsePassBlocks when ledger released but gate fails', async () => {
    const report = await runQualityShadow({
      fixtures: [
        fixture('fx-falsepass', passEvidence, { complete: true, continue: false }),
      ],
      evaluator: () => ({ verdict: 'FIX_REQUIRED' }),
    });

    expect(report.rows[0]).toMatchObject({
      gate: 'FIX_REQUIRED',
      agreement: false,
      kind: 'stricter',
    });
    expect(report.summary.disagreements).toBe(1);
    expect(report.summary.falsePassBlocks).toBe(1);
  });

  it('marks looser when ledger blocked (continue) but gate released PASS', async () => {
    const report = await runQualityShadow({
      fixtures: [
        fixture('fx-looser', passEvidence, { complete: false, continue: true }),
      ],
      evaluator: () => ({ verdict: 'PASS' }),
    });

    expect(report.rows[0]).toMatchObject({
      agreement: false,
      kind: 'looser',
    });
    expect(report.summary.disagreements).toBe(1);
    expect(report.summary.falsePassBlocks).toBe(0);
  });

  it('marks unverifiable rows instead of guessing', async () => {
    const report = await runQualityShadow({
      fixtures: [
        fixture('fx-noevidence', undefined, { complete: true, continue: false }),
        fixture('fx-noledger', passEvidence, undefined),
        fixture('fx-throws', passEvidence, { continue: 'yes' }),
      ],
      evaluator: (evidence) => {
        if (evidence && evidence.operationRefs.includes('op-1')) {
          return { verdict: 'PASS' };
        }
        return { verdict: 'FAILED' };
      },
    });

    expect(report.rows[0]).toMatchObject({ kind: 'unverifiable', gate: 'unverifiable' });
    expect(report.rows[1]).toMatchObject({ kind: 'unverifiable' });
    // fx-throws records a non-boolean continue → ledger side unverifiable
    expect(report.rows[2]).toMatchObject({ kind: 'unverifiable' });
    expect(report.summary.total).toBe(3);
    expect(report.summary.unverifiable).toBe(3);
    expect(report.summary.agreements).toBe(0);
  });

  it('is deterministic — same fixtures produce identical summaries', async () => {
    const fixtures = [
      fixture('a', passEvidence, { complete: true, continue: false }),
      fixture('b', passEvidence, { complete: false, continue: true }),
      fixture('c', passEvidence, { complete: true, continue: false }),
    ];
    const verdicts = { a: 'PASS', b: 'FAILED', c: 'FAILED' };
    const evaluator = (e) => {
      void e;
      return { verdict: verdicts.__current };
    };
    // simpler: evaluate per fixture order
    const ordered = ['PASS', 'FAILED', 'FAILED'];
    let i = 0;
    const evalOrdered = () => ({ verdict: ordered[i++] });

    const first = await runQualityShadow({ fixtures, evaluator: evalOrdered });
    i = 0;
    const second = await runQualityShadow({ fixtures, evaluator: evalOrdered });
    expect(first).toEqual(second);
    expect(first.summary).toEqual(second.summary);
    void verdicts; void evaluator;
  });

  it('is pure replay — evaluator receives only the recorded evidence input', async () => {
    const spy = vi.fn(() => ({ verdict: 'PASS' }));
    const report = await runQualityShadow({
      fixtures: [fixture('fx', passEvidence, { complete: true, continue: false })],
      evaluator: spy,
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(passEvidence);
    expect(report.rows[0].kind).toBe('agree');
  });

  it('returns frozen rows and summary', async () => {
    const report = await runQualityShadow({
      fixtures: [fixture('fx', passEvidence, { complete: true, continue: false })],
      evaluator: () => ({ verdict: 'PASS' }),
    });

    expect(Object.isFrozen(report.rows)).toBe(true);
    expect(Object.isFrozen(report.rows[0])).toBe(true);
    expect(Object.isFrozen(report.summary)).toBe(true);
  });
});
