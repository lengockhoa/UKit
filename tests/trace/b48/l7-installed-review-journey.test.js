// @test-size large
// V5-07 one owner task with an independent review, on the installed package: this tree is packed, installed into an isolated
// prefix/HOME and driven through the hook commands of the installed settings, the installed review runner and `ukit mission`.
// Controlled replay: the script plays the primary agent and a stand-in Codex answers with prepared verdicts; the packet, the
// ledger, the git tree, the tests and the processes are real. The real reviewer is in v5-b48-l7-review-live.json.
// The baseline is the same drive of 5.2.83 (scripts/e2e/v5-review-journey-installed.mjs --spec @ngockhoale/ukit@5.2.83).
// Plan: 13 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installSpec } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { driveReviewJourney, EXPECTED } from '../../../scripts/e2e/v5-review-journey-installed.mjs';

const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-review-journey-baseline-5.2.83.json'), 'utf8'));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let work; let inst; let at;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-rj-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  inst = installSpec({ spec: path.join(work, meta.filename), work });
  ({ rows: at } = await driveReviewJourney(inst));
}, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const found = (r, id) => r.findings.find((f) => f.id === id);
const observed = (r) => ({ plan: r.plan.verdict, firstFinal: r.first.verdict, acceptanceBefore: r.before.accept, acceptanceAfter: r.after.accept, followUp: r.follow.verdict, repeat: r.repeat.status, changedDuringReview: r.stale.reason, missingReviewer: r.down.status, stopped: r.stopped.status, closed: r.closed.verdict });

describe('installed review journey', () => {
  it('V5-07:290 the review runs from the installed copy of this candidate and is reached from the installed command hook', () => {
    expect(inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    for (const rel of ['.claude/ukit/runtime/sol-review.mjs', '.claude/hooks/sol-review-gate.mjs']) expect(sha(path.join(inst.project, rel))).toBe(sha(path.join(PACKAGE_ROOT, 'template_project', rel)));
    expect(at.caller.command).toBe(true);
    expect(at.caller.commands.some((c) => c.includes('sol-review-gate.mjs') && c.includes('skill-router.sh'))).toBe(true);
    expect(at.start.blocked).toEqual([]);
    expect(at.start.context).toContain('[ukit sol-review ACTIVE — advisor mode]');
  });

  it('V5-07:391 every outcome written down before the first step is the outcome observed', () => {
    expect(at.expected).toEqual(EXPECTED);
    expect(observed(at)).toEqual(EXPECTED);
  });

  it('V5-07:284 a small request starts no review; the owner command starts one bound to the task the router opened', () => {
    expect(at.ordinary).toEqual({ reviewerCalls: 0, state: false });
    expect(at.identity.task).toMatch(/^task-/);
    expect(at.identity.task).toBe(at.identity.route);
    expect(at.identity.goal).toBe(true);
    expect(at.identity.requirements.some((r) => r.text.includes('EFATAL_Q9') && r.inMaster)).toBe(true);
  });

  it('V5-07:271 the reviewer gets the whole master, the exact diff with new files and the test output, read-only and from a bundle', () => {
    expect(at.packet).toEqual({ files: ['bundle.md'], sandbox: 'read-only', model: 'unic-sol', ephemeral: true, master: true, untracked: true, diff: true, evidence: true, prohibition: true });
  });

  it('V5-07:301 a finding names the requirement, the observed code, a check and the candidate it was raised on; a second one keeps its own severity', () => {
    const f = found(at.first, at.ids.major);
    expect(f).toMatchObject({ severity: 'critical', blocking: true, status: 'OPEN', rootCause: expect.stringContaining('A1'), evidence: expect.stringContaining('src/retry.js'), verify: expect.stringContaining('EFATAL_Q9'), raisedOn: at.first.candidate });
    expect(found(at.first, at.ids.minor)).toMatchObject({ severity: 'minor', blocking: false });
    expect(at.first.findings).toHaveLength(2);
  });

  it('V5-07:322 the missed appendix requirement passes the green suite, is reproduced outside the review and is fixed in the affected file', () => {
    expect(at.before).toMatchObject({ accept: 1, suite: 0 });
    expect(at.afterFirst.src).toBe(true); // the review itself changed nothing
    expect(at.reproduced).toBe(1);
    expect(at.after).toEqual({ accept: 0, suite: 0 });
    expect(at.rest).toMatchObject({ sum: true, suite: 0, commits: '2', tags: '' });
  });

  it('V5-07:327 the follow-up carries the finding, the recorded decision and the new code, and only then is the finding verified', () => {
    expect(at.undecided).toMatchObject({ status: 'counter-review-required', reviewerCalls: 0, ids: [at.ids.major, at.ids.minor] });
    expect(at.followPacket).toEqual({ ledger: true, decision: true, fixed: true, master: true });
    expect(at.follow).toMatchObject({ round: 2, mode: 'resolution', reviewerCalls: 1 });
    expect(at.follow.candidate).not.toBe(at.first.candidate);
    expect(found(at.follow, at.ids.major)).toMatchObject({ status: 'VERIFIED', raisedOn: at.first.candidate, counter: 'ALREADY_RESOLVED' });
    expect(found(at.follow, at.ids.minor)).toMatchObject({ status: 'DEFERRED', counter: 'OPTIONAL_IMPROVEMENT' });
  });

  it('V5-07:347 an unchanged candidate is not reviewed twice and a verdict on an older diff is discarded', () => {
    expect(at.repeat).toMatchObject({ status: 'no-material-change', reviewerCalls: 0 });
    expect(at.reading).toBe(true);
    expect(at.stale).toMatchObject({ status: 'rejected', reason: 'stale' });
    expect(at.staleTask.verdict).toBeNull();
    expect(at.staleTask.job).toMatchObject({ status: 'rejected', reason: 'stale' });
  });

  it('V5-07:393 approval proves no requirement: closure waits for the checks, and no result claims to be a gate', () => {
    expect(at.follow.verdict).toBe('ĐẠT');
    expect(at.approvedOnly).toEqual({ exit: 1, verdict: 'not-closable' });
    expect(at.proof.exit).toBe(0);
    expect(at.closed).toEqual({ exit: 0, verdict: 'closable' });
    for (const r of [at.plan, at.first, at.follow, at.repeat]) expect(r).toMatchObject({ advisory: true, gate: 'none' });
    expect(at.afterFirst.stop.join('\n')).toContain('Sol advisor (information, not a gate)');
  });

  it('V5-07:371 without a reviewer the exact state is shown and edits, tests and closure go on', () => {
    expect(at.down).toMatchObject({ status: 'unavailable', unavailableReason: 'quota', reason: expect.stringContaining('usage limit reached'), reviewerCalls: 1 });
    expect(at.silent).toMatchObject({ status: 'unavailable', unavailableReason: 'timeout' });
    expect(at.waiting).toEqual({ state: 'unavailable', nextAction: 'Reviewer unavailable (timeout): continue with your own verification.' });
    expect(at.downWork).toEqual({ denied: 0, suite: 0, closure: { exit: 0, verdict: 'closable' }, run: 0, after: { exit: 0, verdict: 'closable' } });
  });

  it('V5-07:286 the review closes no other task: not in a second project, not for a second session', () => {
    expect(at.other.final).toMatchObject({ status: 'failed', reason: 'no-active-task', reviewerCalls: 0 });
    expect(at.other.foreign).toMatchObject({ status: 'failed', reason: 'no-active-task', reviewerCalls: 0 });
    expect(at.other.mismatch.reason).toContain('session-mismatch');
    expect(at.other.closure).toBe('not-closable');
  });

  it('V5-07:275 the open finding survives a new install and a compaction; the separate advisor call leaves it alone; STOP ends the review', () => {
    expect(at.resume).toEqual({ install: 0, sameLedger: true, sameTask: true, reviewer: { state: 'findings-open', nextAction: `Resolve or dismiss 2 open findings (${at.ids.major}, ${at.ids.minor}) with --resolve/--dismiss.` }, mentions: true });
    expect(at.advise).toEqual({ status: 'done', assessment: 'on-track', exit: 0, sameLedger: true });
    expect(at.stopped.status).toBe('cancelled');
    expect(at.afterStop).toMatchObject({ status: 'cancelled', reviewerCalls: 0 });
    expect(at.record).toHaveLength(1);
    expect(at.record[0].jobs.map((j) => j.reason?.replace(/:.*/, '') ?? j.status)).toEqual(['done', 'done', 'done', 'stale', 'exit-1', 'timeout', 'cancelled', 'cancelled']);
    expect(at.record[0].jobs.every((j) => j.timed)).toBe(true);
  });

  it('V5-07:356 what the published 5.2.83 did with the same task is what this candidate does', () => {
    expect(base).toMatchObject({ version: '5.2.83', origin: 'replay' });
    // the one intended difference: a used-up account is named as an unavailable reviewer, not as a failed review
    expect(base.rows.down.status).toBe('failed'); expect({ ...observed(base.rows), missingReviewer: 'unavailable' }).toEqual(observed(at));
    for (const k of ['packet', 'followPacket', 'before', 'after', 'downWork', 'waiting', 'ordinary', 'resume', 'advise']) expect(base.rows[k]).toEqual(at[k]);
    const shape = (r) => r.record.map((t) => ({ jobs: t.jobs.map((j) => [j.phase, j.status]), final: t.findings.final.map((f) => [f.id, f.status, f.decision]) }));
    expect(shape(base.rows)).toEqual(shape(at));
  });
});
