// b48 lane 5, V5-01: a rule of the final appendix is missed, a review finds it, the primary corrects it, the proof and the
// closure follow, on the installed package. The reviewer is a stand-in CLI: these are controlled replays, and case 411 holds that they say so.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveReview } from './l5-admission-drive.js';
import { mkBase, packPrefix } from './l5-installed.js';

const SESSION = '019b0000-0000-7000-8000-000000000000'; const BANNER = `OpenAI Codex v0.172.0\n--------\nmodel: unic-sol\nsession id: ${SESSION}\n--------\n`;
let f; beforeAll(() => { const base = mkBase('adm-rv'); f = driveReview(base, packPrefix(base), BANNER); }, 600_000);

describe('V5-01 review, correction and closure on the installed package', () => {
  it('V5-01:201 the review packet carries the exact appendix rule, the restriction, the current source and the run it is judged on, read only', () => {
    expect(f.packet).toMatchObject({ sandbox: 'read-only', model: 'unic-sol', appendix: true, missed: true, restriction: true, evidence: true }); expect(f.srcAfterReview).toBe(true);
  });

  it('V5-01:402 V5-01:403 V5-01:404 the missed appendix rule is a blocking finding; the behaviour is wrong before and right after the primary corrects it', () => {
    expect(f.denied).toBe(0); expect(f.missed).toEqual({ accept: 1, suite: 0 }); // the project's own tests did not see it
    expect(f.first).toMatchObject({ outcome: 'CHANGES_REQUESTED', round: 1 }); expect(f.first.findings).toHaveLength(1); expect(f.first.findings[0]).toMatchObject({ severity: 'critical', blocking: true, status: 'OPEN', rootCause: 'requirement A1 of the final appendix is not implemented', raisedOn: f.first.candidate });
    expect(f.fixed).toEqual({ accept: 0, suite: 0 }); expect(f.followPacket).toEqual({ id: true, fixed: true }); expect(f.follow.candidate).not.toBe(f.first.candidate);
    expect(f.follow.findings[0]).toMatchObject({ id: f.id, status: 'VERIFIED', resolution: { round: 2, candidate: f.follow.candidate } });
  });

  it('V5-01:411 V5-01:434 each round and each resolution says whether a live reviewer session was observed', () => {
    expect(f.first.reviewer).toEqual({ source: 'not-observed', reason: expect.stringContaining('controlled replay or unknown') });
    expect(f.follow.reviewer).toEqual({ source: 'live', cli: '0.172.0', model: 'unic-sol', session: SESSION }); expect(f.follow.findings[0].resolution.reviewer).toBe('live'); expect(f.jobs.map((j) => j.reviewer.source)).toEqual(['not-observed', 'live']);
  });

  it('V5-01:418 the resolved finding is linked to its one requirement, and the others stay open', () => {
    expect(f.verdictOnly).toMatchObject({ verdict: 'not-closable', requirements: { satisfied: 0 } }); expect(f.link.exit).toBe(0);
    const row = f.linked.closure.audit.find((a) => a.id === f.a1); expect(row).toMatchObject({ outcome: 'satisfied', results: [{ kind: 'review', ref: `sol-review:final:${f.id}` }] });
    expect(f.linked.closure.unverified.map((u) => u.id)).toEqual(f.linked.closure.audit.map((a) => a.id).filter((id) => id !== f.a1)); expect(f.linked.closure.verdict).toBe('not-closable');
  });

  it('V5-01:231 V5-01:232 V5-01:437 V5-01:440 the closure goes from refused to closable only with the proof of every requirement', () => {
    expect([f.openClosure.exit, f.linked.closure.exit, f.verify, f.close.exit]).toEqual([1, 1, 0, 0]); expect(f.close).toMatchObject({ verdict: 'closable', requirements: { total: 6, satisfied: 6 }, unverified: [], openJobs: [] });
    for (const a of f.close.audit) { expect(a.outcome).toBe('satisfied'); expect(a.results.length).toBeGreaterThan(0); } expect(f.closeText).toContain('goal closed (closure-verified)');
  });

  it('V5-01:438 V5-01:439 V5-01:449 closure keeps the original, is taken back when the source or the stored master changes, and publishes or commits nothing', () => {
    expect(f.moved).toMatchObject({ exit: 1, verdict: 'not-closable', requirements: { satisfied: 0 } }); expect(f.moved.stale.every((s) => s.reason === 'candidate-changed')).toBe(true); expect([f.again, f.closedAgain.verdict]).toEqual([0, 'closable']);
    expect(f.altered).toMatchObject({ exit: 1, verdict: 'not-closable' }); expect(f.altered.refused.every((r) => r.reason === 'source-prompt-incomplete' && r.promptId === 'P-1')).toBe(true); expect(f.altered.refused).toHaveLength(6); expect(f.original).toBe('closable');
    expect(f.after).toMatchObject({ sum: f.sum, commits: '1', status: [' M src/retry.js', '?? tests/'] });
  });
});
