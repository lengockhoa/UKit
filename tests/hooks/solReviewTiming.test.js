import { describe, expect, it } from 'vitest';
import { computeSolTiming } from '../../template_project/.claude/ukit/runtime/sol-review.mjs';

const T = (s) => `2026-01-01T00:${s}Z`;

describe('computeSolTiming', () => {
  it('computes per-round, remediation and total from recorded timestamps', () => {
    const s = {
      tasks: { a: { jobs: [
        { id: 'j1', phase: 'plan', status: 'done', startedAt: T('00:00'), endedAt: T('00:30') },
        { id: 'j2', phase: 'final', status: 'failed', startedAt: T('01:00'), endedAt: T('01:10') },
      ] } },
      advisor: { k: { calls: [{ id: 'c1', stage: 'testing', status: 'done', at: T('02:00'), ms: 5000 }],
        findings: [
          { id: 'F-1', status: 'resolved', firstSeen: T('00:30'), at: T('02:30') },
          { id: 'F-2', status: 'open', firstSeen: T('00:30') },
        ] } },
    };
    const r = computeSolTiming(s);
    expect(r.rounds.map((x) => x.ms)).toEqual([30000, 10000, 5000]);
    expect(r.reviewMs).toBe(45000);
    expect(r.remediationMs).toBe(120000);
    expect(r.totalMs).toBe(165000);
    expect(r.unknown.openFindings).toBe(1);
  });

  it('reports null (not 0) when nothing was recorded', () => {
    expect(computeSolTiming({}).totalMs).toBeNull();
    const r = computeSolTiming({ tasks: { a: { jobs: [{ id: 'j', phase: 'plan', status: 'done', startedAt: T('00:00') }] } } });
    expect(r.rounds[0].ms).toBeNull();
    expect(r.reviewMs).toBeNull();
    expect(r.unknown.rounds).toBe(1);
  });

  it('closes a running job only when now is supplied', () => {
    const s = { tasks: { a: { jobs: [{ id: 'j', phase: 'plan', status: 'running', startedAt: T('00:00') }] } } };
    expect(computeSolTiming(s).rounds[0].ms).toBeNull();
    expect(computeSolTiming(s, { now: Date.parse(T('00:20')) }).rounds[0].ms).toBe(20000);
  });
});
