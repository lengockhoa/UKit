// The lifecycle-diagnosis journey: one task through two dispatches and two identical jobs, waits, review, replay and missing
// usage. Each case asserts its own ledger sentence on the committed installed capture and on a live drive of this tree. Cases: 30.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAP, EXP, S, drive } from './l4-telemetry-drive.mjs';

let d;
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => d?.close());
const kinds = (l, k) => l.filter((e) => e.kind === k);
const evOf = (re, id) => d.events(re).filter((e) => e.data.taskId === id);
const names = (t) => [...String(t).matchAll(/job (bg-\w+) (\w+)/g)].map((m) => `${m[1]} ${m[2]}`);

describe('one task traced across events and receipts', () => {
  it('V5-19:261 the task, both dispatches, both jobs and both results carry one goal, and the timeline shows that goal with its work', () => {
    const t = S.trace.foreignDelivery; const goal = t[0].data.goalId; expect(kinds(t, 'goal.job').concat(kinds(t, 'goal.job.end')).every((e) => e.data.goalId === goal)).toBe(true); expect(kinds(t, 'job.start').every((e) => e.data.owner === goal)).toBe(true);
    const line = S.trace.final.timeline.find((x) => x.goalId === goal); expect(line).toBeTruthy(); expect(line.work.length).toBe(EXP.trace.dispatches); expect(names(S.trace.final.jobs.out)).toEqual(Object.entries(EXP.trace.jobs).map((x) => x.join(' ')));
    const ids = new Set(d.events(/^(goal\.activate|dispatch|goal\.job|goal\.job\.end)$/).map((e) => e.data.goalId)); expect([...ids]).toEqual([d.goalId]);
  });
  it('V5-19:262 two assignments with one description and two jobs with one command are kept apart by their own ids', () => {
    const disp = kinds(S.trace.final.events, 'dispatch'); expect(disp.map((e) => e.data.toolUseId)).toEqual(['tu-1', 'tu-2']); expect(new Set(disp.map((e) => e.data.description)).size).toBe(1);
    for (const id of ['bg-a', 'bg-b']) { const [j] = evOf(/^goal\.job$/, id); expect(j.data.command).toBe(EXP.trace.sameCommand); } expect(d.events(/^dispatch$/).filter((e) => e.data.description === 'check the totals').map((e) => e.data.toolUseId)).toEqual(['tu-1', 'tu-2']);
    expect(d.started).toMatch(/bg-a running[\s\S]*bg-b running/); expect(d.afterNotices.digest).toMatch(/bg-a failed[\s\S]*bg-b completed/);
  });
  it('V5-19:264 a notice delivered in another session is recorded for the session and goal that started the job, and an unknown job is not invented', () => {
    expect(S.trace.unknownJob).toEqual([]); for (const e of S.trace.foreignDelivery.filter((x) => x.kind.startsWith('goal.job'))) expect(e.session).toBe('s-owner');
    const [end] = evOf(/^goal\.job\.end$/, 'bg-b'); expect(end.sessionKey).toBe('s-own'); expect(end.data.goalId).toBe(d.goalId); expect(d.events(/./).filter((e) => JSON.stringify(e.data).includes('"bg-unknown"') && /job/.test(e.kind))).toEqual([]);
  });
  it('V5-19:266 after a reconnect the new session lists the same jobs with their results and the session that owns them', () => {
    const seen = names(S.trace.reconnect.jobs.out); expect(seen).toEqual(['bg-a failed', 'bg-b completed']); expect(names(d.reconnect)).toEqual(seen); expect(d.reconnect).toMatch(/started by other sessions:/); expect(d.reconnect.match(/session=s-own/g)).toHaveLength(2);
  });
  it('V5-19:268 V5-19:314 a changed source makes the earlier receipt stale before anything is accepted on it, and history keeps the first run', () => {
    expect(d.proof.accepted.close.exit).toBe(0); expect(d.proof.stale.close.exit).toBe(1); expect(d.proof.stale.close.out).toMatch(/stale evidence/); expect(d.proof.fresh.close.exit).toBe(0); expect(S.replay.stale.close.exit).toBe(1);
    expect(d.proof.receipt[0].data.observed.exitCode).toBe(0); expect(d.proof.fresh.detail.evidence.length).toBeGreaterThan(d.proof.accepted.detail.evidence.length);
  });
  it('V5-19:270 the ids a user needs are printed by ordinary commands: job, session, goal and next step', () => {
    const t = S.trace.final.support.timeline.out; expect(t).toMatch(/goal=G-\w+ mission=M-\w+ session=s-owner/); expect(d.afterNotices.digest).toMatch(/background job bg-a failed session=s-own · npm test/); expect(d.afterNotices.digest).toMatch(/next \(recover-job\): retry bash \(bash-bg-a failure\)/);
  });
  it('V5-19:276 the receipt holds candidate, environment, invocation and result, and the capture holds package, host and outcome', () => {
    const r = d.proof.receipt[0].data; expect(r.candidate.head).toMatch(/^[0-9a-f]{40}$/); expect(r.env).toEqual({ platform: process.platform, arch: process.arch }); expect(r).toMatchObject({ invocation: expect.stringContaining('test/a.test.js'), observed: { exitCode: 0, timedOut: false }, status: 'passed' });
    expect(CAP.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(CAP.candidate.integrity).toMatch(/^sha512-/); expect(CAP.host.os).toMatch(/Darwin/); expect(CAP.finishedAt).toBeTruthy();
  });
});

describe('where the task is and why it waits', () => {
  it('V5-19:281 every reported position is the one the plan holds at that moment: milestone, waiting, blocked, recovery, stopped', () => {
    expect([d.ready.next.kind, d.blocked.next.kind, d.cleared.kind, d.stopped.next.kind, d.resumed.next.kind]).toEqual(['milestone', 'blocked', 'recover-job', 'stopped', 'await-job']);
    for (const [g, k] of [[d.ready.digest, 'milestone'], [d.started, 'await-job'], [d.blocked.digest, 'blocked'], [d.stopped.digest, 'stopped']]) expect(g).toContain(`next (${k})`);
  });
  it('V5-19:282 a real background command of a live host session ends with the exit status the host reported', () => {
    const [turn] = S.live.turns; expect(turn.mode).toBe('live-host'); const end = S.live.firstLook.events.find((e) => e.kind === 'goal.job.end'); const start = S.live.firstLook.events.find((e) => e.kind === 'goal.job'); expect(end.data.taskId).toBe(start.data.taskId); expect(end.session).toBe(turn.session); expect(end.data.status).toBe('failed'); expect(S.live.firstLook.jobs.out).toContain(`job ${start.data.taskId} failed`);
  });
  it('V5-19:283 a review that asks for changes is refused, an approval is bound to its candidate', () => {
    const r = S.review; expect(r.rejected).toMatchObject({ exit: 1, out: expect.stringContaining('CHANGES-REQUESTED') }); expect(r.accepted.exit).toBe(0); expect(r.receipt.verdict).toBe(EXP.review.accepted); expect(r.receipt.candidate).toMatch(/^[0-9a-f]{64}$/); expect(r.afterChange.close.out).toMatch(/candidate-changed/);
  });
  it('V5-19:284 a quota delay is open with its reason while it lasts and gets a duration when it ends', () => {
    expect(S.waits.quotaOpen.report.out).toMatch(/"reason": "quota"[\s\S]*"ms": null/); expect(S.waits.closed.out).toMatch(/"id": "q1"[\s\S]*?"ms": \d+/); expect(d.quota).toMatch(/waiting quota q1 \d+ min · provider limit reached/); expect(d.quotaEnded).not.toMatch(/waiting quota/);
  });
  it('V5-19:285 waiting for the owner to authorize is a class of its own beside the ended quota wait', () => {
    const o = S.waits.approvalOpen.report.out; const l = JSON.parse(o.slice(o.indexOf('{'))).intervals; expect(l.map((x) => [x.reason, x.ms === null])).toEqual([['quota', false], ['approval', true]]); expect(S.waits.closed.out).not.toMatch(/"ms": null/);
  });
  it('V5-19:286 V5-19:397 V5-19:420 a dev-only task completes without a release condition; what does not apply is named, not passed', () => {
    const v = S.devOnly; expect(v.before.exit).toBe(1); expect(v.after.exit).toBe(EXP.devOnly.closeCheckExit); expect(v.view.nextStep.kind).toBe('complete'); for (const x of [v.after, v.show, v.status]) expect(x.out).not.toMatch(/publish|release/i);
    const n = v.inapplicable; expect(n.guardOther.exit).toBe(0); expect(n.guardRelease).toMatchObject({ exit: 1, out: expect.stringContaining('not-eligible') }); expect(n.noMission.json).toEqual({ status: 'no_data', reason: 'no_mission_recorded' }); expect(d.emptyDigest).toContain('no data (no_mission_recorded)');
  });
  it('V5-19:287 the next action is read from the plan: start M1, await both jobs, retry the failed one', () => {
    expect(d.ready.next.action).toBe('Start M1: fix a.js'); expect(d.started).toContain('await bash-bg-a, bash-bg-b (host notification)'); expect(d.cleared).toMatchObject({ job: { key: 'bg-a', status: 'failure' }, strategy: 'retry' }); expect(d.afterNotices.digest).not.toMatch(/retry bash \(bash-bg-b/);
  });
  it('V5-19:289 V5-19:312 after a corrective change the old proof is refused also when it is offered again; only a new run counts', () => {
    expect(S.review.afterChange.close.exit).toBe(1); expect(S.review.afterChange.again).toMatchObject({ exit: 1, out: expect.stringMatching(/replayed-stale-evidence/) }); expect(EXP.replay.staleAfterSourceChange).toBe(true); expect(d.proof.stale.close.exit).toBe(1); expect(d.proof.rerun.exit).toBe(0); expect(d.proof.fresh.close.exit).toBe(0);
  });
  it('V5-19:293 V5-19:294 the installed CLI and hooks show admission, job, review and release state under the intended plan', () => {
    expect(S.trace.resolves).toBe('<W>/cand/prefix/bin/ukit'); expect(d.started).toMatch(/background job bg-a running/); expect(S.review.accepted.command).toMatch(/verify AC-1 review/); expect(S.devOnly.inapplicable.guardRelease.exit).toBe(1); expect(d.stopped.dispatch).toMatchObject({ exit: 1, out: expect.stringContaining('REFUSED') }); expect(d.resumed.dispatch.exit).toBe(0);
  });
  it('V5-19:326 V5-19:238 V5-19:405 two blockers each show their own recovery condition; clearing them one by one ends in the eligible retry', () => {
    expect(d.blocked.next.blockers.map((b) => [b.cause, b.prerequisite])).toEqual([['npm login missing', 'owner runs npm login'], ['mirror unreachable', 'mirror answers on port 443']]); expect(d.oneBlocker.blockers.map((b) => b.id)).toEqual(['net']); expect(d.cleared.kind).toBe('recover-job');
    expect(S.waits.twoBlockers.view.nextStep.kind).toBe('blocked'); expect(S.waits.unblocked.nextStep).toMatchObject({ kind: 'milestone', milestone: 'M1' });
  });
  it('V5-19:327 V5-19:424 the support digest leads from the wait to its actionable cause: provider limit, missing login, lost host job', () => {
    expect(S.waits.quotaOpen.support.digest.out).toMatch(/waiting quota q1/); expect(S.waits.twoBlockers.support.digest.out).toMatch(/creds needs owner runs npm login; net needs mirror answers/); expect(S.waits.stalled.support.digest.out).toMatch(/check host task host-77/); expect(d.blocked.digest).toMatch(/creds needs owner runs npm login/);
  });
});

describe('replay, stale evidence and no progress', () => {
  it('V5-19:304 three callbacks without progress leave the plan and the job events as they were, and the turn may end', () => {
    const [a, b, c] = S.replay.noProgress; expect(b.view).toEqual(a.view); expect(c.view).toEqual(a.view); expect(new Set([a, b, c].map((x) => x.events)).size).toBe(1); expect(b.stop[0].slice(0, 2)).toEqual([0, null]); expect(b.stop[0][2]).toMatch(/cannot progress/); expect(c.stop[0][1]).toBe(null);
  });
  it('V5-19:305 V5-19:409 three deliveries of one notice give one accepted event; the counts per event kind are those of one delivery', () => {
    expect(S.replay.endsThrice).toEqual(S.replay.endsOnce); expect(S.replay.nonPromptEvents[0]).toBe(S.replay.nonPromptEvents[1]); expect(kinds(S.replay.endsThrice, 'goal.job.end')).toHaveLength(EXP.replay.endEventsAfterThreeDeliveries); expect(evOf(/^goal\.job\.end$/, 'bg-a')).toHaveLength(1);
    const again = d.events(/^(goal\.job|goal\.job\.end|dispatch)$/).map((e) => `${e.kind} ${e.kind === 'dispatch' ? e.data.toolUseId : e.data.taskId}`); expect(new Set(again).size).toBe(again.length);
  });
  it('V5-19:307 a result with a wrong job id is refused, the right id is then recorded for its own job', () => {
    expect(S.replay.wrongJob.out).toMatch(/not open/); expect(S.replay.afterWrong).not.toEqual(S.replay.afterRight); expect(JSON.stringify(S.replay.afterRight)).toMatch(/completed|success/); const lost = d.mis('s-own', 'job', 'end', 'bg-zzz', 'completed'); expect(lost.out).toMatch(/bg-zzz not open/); expect(evOf(/^goal\.job\.end$/, 'bg-zzz')).toEqual([]);
  });
  it('V5-19:311 V5-19:319 what cannot pass yet is reported with its exact lack, never as a pass', () => {
    expect(S.replay.typed).toMatchObject({ exit: 1, out: expect.stringContaining('no passing run') }); expect(d.proof.typed.out).toMatch(/Run the command first/); expect(d.proof.afterTyped.close.out).toMatch(/R-1: no verified AC evidence/); expect(d.proof.afterTyped.detail.status).toBe('unverified'); expect(d.afterNotices.digest).toMatch(/bg-a failed/);
  });
  it('V5-19:313 the replay ran on the installed package whose files are those of the packed candidate', () => {
    expect(CAP.candidate.files).toBeGreaterThan(900); for (const o of S.trace.ownership) { expect(o.package, o.file).toBe(o.source); if (o.installed) expect(o.installed, o.file).toBe(o.source); } expect(S.replay.run.mode).toBe('live-cli');
  });
  it('V5-19:315 a typed claim leaves the requirement open until the executed command is observed', () => {
    expect(d.proof.afterTyped.close.exit).toBe(1); expect(d.proof.run.exit).toBe(0); expect(d.proof.accepted.detail).toMatchObject({ status: 'verified', evidence: [{ runBound: { exitCode: 0, via: 'run' } }] }); expect(d.proof.accepted.close.exit).toBe(0); expect(S.replay.afterTyped.close.exit).toBe(1);
  });
  it('V5-19:316 the user sees in ordinary status output that the proof is stale and what to do', () => {
    expect(d.proof.accepted.status).toMatch(/mission complete: yes/); expect(d.proof.stale.status).toMatch(/mission complete: no \(R-1: stale evidence.*run the check again and record it/); expect(d.proof.fresh.status).toMatch(/mission complete: yes/);
  });
  it('V5-19:404 the stale receipt names its producer and candidate, so its owner is told apart from the current one', () => {
    const [first] = d.proof.receipt; expect(first.data.producer.session).toMatch(/^[0-9a-f]{12}$/); expect(first.data.evidenceOwner).toBe(first.data.producer.session); const last = d.proof.fresh.detail.evidence.at(-1); expect(last.candidate.dirtySha).not.toBe(first.data.candidate.dirtySha); expect(d.proof.stale.close.out).toMatch(/R-1: stale evidence/);
  });
});

describe('missing data and support truth', () => {
  it('V5-19:321 V5-19:331 without usage every total is null, each gap names what was observed and what to do', () => {
    for (const u of [S.noData.without.json, d.stalled.usage]) { expect(u.verdict).toBe(EXP.noData.verdictWithout); expect(u.next_actions.length).toBeGreaterThan(3); for (const a of u.next_actions) { expect(a.observed, a.gap).toMatch(/\d/); expect(a.action.length).toBeGreaterThan(20); } }
    for (const c of Object.values(d.stalled.usage.categories)) for (const s of Object.values(c.by_source)) expect(s.total).toBe(null);
  });
  it('V5-19:322 V5-19:337 the usage a run withheld stays unknown, and the verdict changes once provider numbers arrive', () => {
    const w = S.noData.with.json; expect(S.noData.without.json.verdict).toBe('no_data'); expect(w.verdict).toBe('categorized'); expect(w.categories.fresh_input_tokens.by_source.PROVIDER.records).toBeGreaterThan(0); for (const k of ['cache_write_tokens', 'reasoning_tokens']) expect(w.categories[k].unknown_records, k).toBe(1);
  });
  it('V5-19:323 the stalled job is still diagnosed while usage has no data', () => {
    expect(S.noData.diagnosis.view.nextStep).toMatchObject({ kind: 'reconcile-job', job: { hostId: 'host-88', status: 'timeout' } }); expect(S.noData.diagnosis.support.digest.out).toMatch(/host-88/); expect(d.stalled.usage.verdict).toBe('no_data'); expect(d.stalled.digest).toMatch(/job j1 test timeout \(deadline-passed\)/);
  });
  it('V5-19:332 the scope of the answer is stated: how many records were read, that nothing was cut, and which calls the store can hold', () => {
    const u = d.stalled.usage; expect(u.records_scanned).toBeGreaterThan(0); expect(u.truncated).toBe(false); expect(u.next_actions[0].observed).toContain(`scanned ${u.records_scanned} record(s)`); expect(u.next_actions[0].action).toMatch(/only model calls UKit itself routed/); expect(S.live.usage).toBeTruthy();
  });
});
