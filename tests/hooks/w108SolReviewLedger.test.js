// @test-size medium
// V5-07 wave-10: Sol review finding ledger — evidence-backed closure, bounded rounds, revision applicability, CLI boundary.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { sol, SID, ROOT, RT, makeReview, F, V, cn } from './w108SolReviewHarness.js';

let h;
beforeEach(() => { h = makeReview(); });
afterEach(() => h.cleanup());

describe('finding closure and identity', () => {
  // V5-07 #321
  it('a real finding is closed by correction: accepted, fixed, then verified by Sol', async () => {
    h.script(V('PHẢN BIỆN', [F()]));
    await h.plan('p1');
    const [id] = h.ids();
    h.script(V('PHẢN BIỆN'), V('ĐỒNG Ý', [F({ ref: id, status: 'closed' })]));
    const r = await h.plan('p2 fixed', cn([id]));
    expect(r.outcome).toBe('APPROVED');
    expect(h.task().review.plan.findings[0]).toMatchObject({ id, status: 'VERIFIED', counter: { decision: 'ACCEPTED' } });
  });

  // V5-07 #321
  it('a real finding is closed by evidence-backed resolution: a rejection with evidence is withdrawn by Sol', async () => {
    h.script(V('PHẢN BIỆN', [F()]));
    await h.plan('p1');
    const [id] = h.ids();
    h.script(V('PHẢN BIỆN'), V('ĐỒNG Ý', [F({ ref: id, status: 'withdrawn' })]));
    const r = await h.plan('p1b', cn([id], 'REJECTED_WITH_EVIDENCE', 'the handler validates in middleware, see src/a.js line 4'));
    expect(r.outcome).toBe('APPROVED');
    expect(h.task().review.plan.findings[0]).toMatchObject({ status: 'REJECTED', counter: { decision: 'REJECTED_WITH_EVIDENCE' } });
  });

  // V5-07 #301
  it('a finding carries a testable concern: severity, issue, evidence and the check that verifies it', async () => {
    h.script(V('PHẢN BIỆN', [F({ verify: 'run npm test -- handler' })]));
    const r = await h.plan('p1');
    expect(r.findings[0]).toMatchObject({ severity: 'major', issue: 'input validation is absent in the handler', evidence: 'src/a.js', verify: 'run npm test -- handler' });
    expect(r.findings[0].id).toMatch(/^R-[0-9a-f]{8}$/);
  });

  // V5-07 #113
  it('an unknown severity or an extra key in the review answer is refused and counts no round', async () => {
    h.script(V('PHẢN BIỆN', [F({ severity: 'catastrophic' })]));
    const r = await h.plan('p1');
    expect(r.status).not.toBe('done');
    expect(h.task().review?.plan?.findings?.length ?? 0).toBe(0);
    expect(sol.validateVerdict('plan', { ...V('ĐỒNG Ý'), extra: 1 })).toBe(false);
  });
});

describe('stale candidates and targeted follow-up', () => {
  // V5-07 #141 #341 #492
  it('a changed plan reopens only the re-raised finding; the other closed finding keeps its closure', async () => {
    const a = F({ root_cause: 'validation layer is missing', issue: 'input validation is absent in the handler' });
    const b = F({ root_cause: 'logging gap', issue: 'failures are never logged anywhere in the exporter' });
    h.script(V('PHẢN BIỆN', [a, b]));
    await h.plan('p1');
    const [ida, idb] = h.ids();
    h.script(V('PHẢN BIỆN'), V('ĐỒNG Ý', [F({ ref: ida, status: 'closed' }), F({ ref: idb, status: 'closed' })]),
      V('PHẢN BIỆN', [F({ ref: ida, new_evidence: 'new repro: curl -d x returns 500 on the handler' })]));
    await h.plan('p2', cn([ida, idb]));
    expect(h.task().review.plan.findings.map((f) => f.status)).toEqual(['VERIFIED', 'VERIFIED']);
    const r = await h.plan('p3 changed scope');
    const byId = Object.fromEntries(h.task().review.plan.findings.map((f) => [f.id, f.status]));
    expect(byId[ida]).toBe('OPEN');
    expect(byId[idb]).toBe('VERIFIED');
    expect(r.outcome).toBe('CHANGES_REQUESTED');
  });

  // V5-07 #141 #157
  it('a finding is bound to the candidate it was raised on and the re-check on a new one is recorded', async () => {
    h.script(V('PHẢN BIỆN', [F()]));
    const r1 = await h.plan('p1');
    const first = h.task().review.plan.findings[0].raisedOn;
    expect(first).toBeTruthy();
    expect(r1.candidate).toBe(first);
    fs.writeFileSync(path.join(h.tmp, 'a.txt'), 'changed candidate\n');
    const [id] = h.ids();
    h.script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id })]));
    await h.plan('p2 after edit', cn([id]));
    const f = h.task().review.plan.findings[0];
    expect(f.raisedOn).not.toBe(first);
    expect(f.history.some((x) => String(x.note).includes(`re-checked on ${f.raisedOn} (raised on ${first})`))).toBe(true);
  });
});

describe('bounded rounds and recovery', () => {
  const disagree = async () => {
    h.script(V('PHẢN BIỆN', [F({ severity: 'critical' })]));
    await h.plan('p1');
    const [id] = h.ids();
    h.script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id, severity: 'critical' })]), V('PHẢN BIỆN', [F({ ref: id, severity: 'critical' })]));
    return id;
  };

  // V5-07 #208 #220
  it('maxRounds from the stored settings caps prolonged disagreement and invalid settings fall back to 3', async () => {
    fs.mkdirSync(path.join(h.tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(h.tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { maxRounds: 2 } }));
    expect(sol.readSolReviewConfig(h.tmp).maxRounds).toBe(2);
    const id = await disagree();
    const r = await h.plan('p2', cn([id], 'NEEDS_EVIDENCE', 'still gathering the reproduction'));
    expect(r.outcome).toBe('DECISION_PENDING');
    expect(h.calls()).toBe(2);
    fs.writeFileSync(path.join(h.tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { maxRounds: 'many' } }));
    expect(sol.readSolReviewConfig(h.tmp).maxRounds).toBe(3);
  });

  // V5-07 #148 #209
  it('at the cap the recovery is exact: the pending ids are named and a NEEDS_EVIDENCE retry spawns no reviewer', async () => {
    const id = await disagree();
    await h.plan('p2', cn([id], 'NEEDS_EVIDENCE', 'first note on evidence gathering'));
    const r3 = await h.plan('p3', cn([id], 'NEEDS_EVIDENCE', 'second note on evidence gathering'));
    expect(r3).toMatchObject({ outcome: 'DECISION_PENDING', ids: [id] });
    const before = h.calls();
    const r4 = await h.plan('p3', cn([id], 'NEEDS_EVIDENCE', 'third note on evidence gathering'));
    expect(r4).toMatchObject({ status: 'decision-required', ids: [id] });
    expect(h.calls()).toBe(before);
  });

  // V5-07 #217 #318
  it('a reviewer quota failure is reported as unavailable with a recoverable state and is never approval', async () => {
    h.script({ __exit: 1 });
    const r = await h.plan('p1');
    expect(r.status).toBe('unavailable');
    expect(h.task().plan.verdict).not.toBe('ĐỒNG Ý');
    expect(sol.reviewerUnavailableCode?.('quota exceeded')).toBeTruthy();
  });
});

describe('the supported CLI boundary', () => {
  function cli(args) {
    const r = spawnSync(process.execPath, [path.join(RT, 'sol-review.mjs'), ...args, '--session', SID, '--root', h.tmp], {
      cwd: h.tmp, encoding: 'utf8', timeout: 30_000, env: { ...process.env, CLAUDE_CODE_SESSION_ID: SID, CLAUDE_SESSION_ID: '', OMP_SESSION_ID: '', CODEX_SESSION_ID: '' },
    });
    return { code: r.status, out: JSON.parse(r.stdout.trim().split('\n').pop()) };
  }

  // V5-07 #316 #317 #500
  it('plan through the installed entry reaches the reviewer and returns a usable finding that changes the outcome', () => {
    h.script(V('PHẢN BIỆN', [F()]));
    fs.writeFileSync(path.join(h.tmp, 'plan.md'), 'the plan\n');
    const r = cli(['plan', '--plan-file', path.join(h.tmp, 'plan.md')]);
    expect(r.code).toBe(0);
    expect(r.out).toMatchObject({ status: 'done', outcome: 'CHANGES_REQUESTED', verdict: 'PHẢN BIỆN' });
    expect(r.out.findings[0].id).toMatch(/^R-/);
    expect(h.calls()).toBe(1);
  });

  // V5-07 #316
  it('a counter file that is not a JSON array of decisions is a usage error that spawns nothing', () => {
    fs.writeFileSync(path.join(h.tmp, 'plan.md'), 'the plan\n');
    fs.writeFileSync(path.join(h.tmp, 'bad.json'), '{not json');
    const r = cli(['plan', '--plan-file', path.join(h.tmp, 'plan.md'), '--counter-file', path.join(h.tmp, 'bad.json')]);
    expect(r.code).toBe(2);
    expect(r.out.status).toBe('usage');
    expect(h.calls()).toBe(0);
  });
});
