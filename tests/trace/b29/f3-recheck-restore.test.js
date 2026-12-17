// @test-size small
// b29 lane F3: stored data is rechecked against current behaviour, never silently reused (RC family), the
// task-restore / original-lookup / receipt-reconciliation boundary keeps its platform and host rules
// (V5-01:194: sanitized session keys, sha-verified original lookup, real block-breaker state), lane-adapter
// capabilities and owner permissions recheck stored data (V5-05:208), candidate changes re-mark candidate-bound
// evidence/jobs/grants stale at read time (V5-15:239), the owner outcome changes the publish decision
// (V5-11:239), and the review policy re-evaluates stored criteria (V5-10:239).
// Cases: 8
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { getPrompt, listPrompts, readPromptText, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  addEvidence,
  explainMissing,
  grantRelease,
  missionOwnerStopFor,
  publishDecision,
  readPlan,
  recordRelease,
  setCandidate,
  setPlan,
  startJob,
  standingOwnerStop,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { selectRoleFlow, sanitizeRoleFlow } from '../../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { readActiveExhaustedBreaker, normalizeBlockReason } from '../../../template_project/.claude/ukit/runtime/block-breaker.mjs';
import { reconcilePretoolDenial } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { evaluateReviewPolicy, DEFAULT_REVIEW_ROUND_CAP } from '../../../template_project/.claude/ukit/index/review-policy.mjs';

const dirs = [];
const mkTmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

describe('b29 F3: stored data rechecked against current behaviour; restore/receipt and role/owner boundaries', () => {
  it('[V5-01:194] task restore renders the real mission (objective, plan, standing STOP); identity mismatch is named, not absorbed', async () => {
    const proj = mkTmp('ukit-b29f3-restore-');
    // the hook path sanitizes a raw host session id before storing (hooks.mjs rawSessionKeyOf = missionOwnerStopFor's rule)
    const rawHostId = 'séance:1';
    const storedKey = String(rawHostId).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
    const r1 = await recordPrompt({ projectRoot: proj, sessionKey: storedKey, text: 'Xây dựng tính năng xuất báo cáo với các yêu cầu rõ ràng', origin: 'user', engine: 'claude' });
    expect(r1.ok).toBe(true);
    await setPlan({ projectRoot: proj, missionId: r1.missionId, objective: 'Xây dựng tính năng xuất báo cáo', milestones: [{ id: 'm1', title: 'Exporter module', acceptance: 'xuất được PDF' }] });
    await recordPrompt({ projectRoot: proj, sessionKey: storedKey, text: 'DỪNG LẠI', origin: 'user', engine: 'claude', ownerStop: true });
    // sanitized session identity (host difference: unicode/colon session ids) still finds the standing STOP
    expect(missionOwnerStopFor(proj, [rawHostId])).toBe(true);
    const res = await renderRestore({ projectRoot: proj, missionId: r1.missionId, sessionKey: storedKey, git: {} });
    expect(res.text).toContain(`[mission ${r1.missionId}]`);
    expect(res.text).toContain('Xây dựng tính năng xuất báo cáo');
    expect(res.text).toContain('PLAN r1');
    expect(res.text).toContain('m1');
    expect(res.text).toContain('owner STOP');
    const res2 = await renderRestore({ projectRoot: proj, missionId: r1.missionId, sessionKey: storedKey, git: { repoRoot: path.join(proj, 'other') } });
    expect(res2.text.startsWith('RECONCILE BEFORE MUTATING')).toBe(true);
    expect(res2.text).toContain('repository root differs');
  });

  it('[V5-01:194] original lookup survives the 32KiB cap through the sha-verified side file, with host-independent refs', async () => {
    const proj = mkTmp('ukit-b29f3-lookup-');
    const long = 'Yêu cầu gốc. '.repeat(3000); // > PROMPT_TEXT_CAP (32KiB), NFD-sensitive Vietnamese tail
    const nfdTail = 'được'.normalize('NFD');
    const original = `${long}TAIL-${nfdTail}`;
    const r = await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: original, origin: 'user', engine: 'claude' });
    expect(r.ok).toBe(true);
    expect(r.prompt.truncated).toBe(true);
    expect(typeof r.prompt.fullRef).toBe('string');
    expect(r.prompt.fullRef.includes('\\')).toBe(false); // journal refs are host-independent ('/' separators)
    const rec = getPrompt(proj, r.missionId, r.prompt.promptId);
    const back = readPromptText(proj, r.missionId, rec);
    expect(back.complete).toBe(true);
    expect(back.text).toBe(original); // the exact original (NFD tail intact), hash-verified on read
  });

  it('[V5-01:194] receipt reconciliation reads the REAL stored block-breaker state and re-reads it per call: exhausted denial releases only the exact enforceable block', () => {
    // the vitest config sets UKIT_BLOCK_BREAKER=0 globally; this row drives the REAL breaker state, so re-enable it here only
    const savedBreakerEnv = process.env.UKIT_BLOCK_BREAKER;
    process.env.UKIT_BLOCK_BREAKER = '1';
    try {
    const proj = mkTmp('ukit-b29f3-breaker-');
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'cache'), { recursive: true });
    const stateFile = path.join(proj, '.ukit/storage/cache/block-breaker.json');
    const now = Date.now();
    const entry = { tool: 'Bash', reason: 'protected core write refused for task TASK-900', count: 3, first: now - 1000, last: now - 500, exhaustedAt: now - 400, taskKey: 'session:s1' };
    fs.writeFileSync(stateFile, JSON.stringify({ v: 1, sessions: { s1: { 'bash-core': entry } } }));
    const denial = readActiveExhaustedBreaker({ projectRoot: proj, payload: { session_id: 's1' }, now });
    expect(denial).toMatchObject({ tool: 'Bash', count: 3, reason: entry.reason }); // produced by the product from real stored state
    const block = { decision: 'block', reason: entry.reason, policyOwner: 'task-watchdog', policies: ['task-watchdog'] };
    const released = reconcilePretoolDenial(block, denial);
    expect(released).toMatchObject({ decision: null, pretoolBlocked: true, policyOwner: 'pretool-block-breaker' }); // truthful blocked stop, no re-ask
    expect(released.systemMessage).toContain('denied 3 time(s) by Bash');
    // a block whose primary reason is NOT the denial's cause stays a block (recheck, not blanket release)
    const foreign = { decision: 'block', reason: 'different obligation entirely', policyOwner: 'task-watchdog', policies: ['task-watchdog'] };
    expect(reconcilePretoolDenial(foreign, denial)).toBe(foreign);
    // a fail-closed/infrastructure owner is never released
    const infra = { decision: 'block', reason: entry.reason, policyOwner: 'infra-fail-closed', policies: ['infra-fail-closed'] };
    expect(reconcilePretoolDenial(infra, denial)).toBe(infra);
    // no block + active denial -> truthful blocked stop with escalation
    const calm = reconcilePretoolDenial({ decision: null, reason: undefined }, denial);
    expect(calm.pretoolBlocked).toBe(true);
    expect(calm.systemMessage).toContain('denied 3 time(s) by Bash');
    // a losing lane's provenance segment is an independent obligation: its presence vetoes the release
    const veto = { decision: 'block', reason: `${entry.reason}\n[ukit-stop-coordinator] handoff-cursor also requested a block: run cursor says no`, policyOwner: 'task-watchdog', policies: ['task-watchdog'] };
    expect(reconcilePretoolDenial(veto, denial)).toBe(veto);
    // stored data is rechecked, not cached: a stale entry (outside the window) reads as no denial
    const stale = readActiveExhaustedBreaker({ projectRoot: proj, payload: { session_id: 's1' }, now: now + 31 * 60 * 1000 });
    expect(stale).toBeNull();
    // and a reason that only normalizes equal (numbers/quotes/paths folded) still matches — same rule for every host
    expect(normalizeBlockReason(entry.reason)).toBe(normalizeBlockReason('protected core write refused for task TASK-999'));
    const denial2 = readActiveExhaustedBreaker({ projectRoot: proj, payload: { session_id: 's1' }, now });
    const same = reconcilePretoolDenial({ decision: 'block', reason: 'protected core write refused for task TASK-777', policyOwner: 'task-watchdog', policies: ['task-watchdog'] }, { ...denial2, reason: 'protected core write refused for task TASK-999' });
    expect(same).toMatchObject({ decision: null, pretoolBlocked: true }); // normalized cause equality governs
    // another session owns nothing: the stored state is scoped to its session key
    expect(readActiveExhaustedBreaker({ projectRoot: proj, payload: { session_id: 'other' }, now })).toBeNull();
    } finally {
      if (savedBreakerEnv === undefined) delete process.env.UKIT_BLOCK_BREAKER; else process.env.UKIT_BLOCK_BREAKER = savedBreakerEnv;
    }
  });

  it('[V5-05:208] stored role flows are rechecked against current lane-adapter capabilities, and owner permissions recheck the stored prompt journal', async () => {
    // capability recheck: a stale stored flow with unknown roles / bad statuses is re-validated at the persistence boundary
    const stored = { v: 1, director: { role: 'Director', owns: ['integration'] }, flow: [
      { role: 'BA', status: 'run', reason: 'old', order: 1, after: ['Ghost'] },
      { role: 'Wizard', status: 'run', reason: 'no longer a role', order: 2, after: [] },
      { role: 'QC', status: 'flying', reason: 'corrupt', order: 3, after: [] },
    ], order: ['BA', 'Wizard', 'QC'] };
    const clean = sanitizeRoleFlow(stored);
    expect(clean.flow.map((f) => f.role)).toEqual(['BA', 'QC']);
    expect(clean.flow[1].status).toBe('skip'); // 'flying' is not a supported status
    expect(clean.order).toEqual(['BA']);
    // live selection honours the same capability set: the worker cap drops roles with a recorded reason
    const capped = selectRoleFlow({ ambiguous: true, newBehavior: true, testsChanged: true, maxWorkers: 2 });
    expect(capped.order).toEqual(['Implement', 'QC']);
    expect(capped.flow.find((f) => f.role === 'Tester')).toMatchObject({ status: 'skip', reason: 'root worker cap' });
    expect(capped.flow.find((f) => f.role === 'BA')).toMatchObject({ status: 'skip', reason: 'root worker cap' });
    // owner-permission recheck: earlier stored release text no longer authorizes once a later owner STOP exists
    const proj = mkTmp('ukit-b29f3-perm-');
    const mid = (await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: 'Việc một', origin: 'user', engine: 'claude' })).missionId;
    await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: 'DỪNG LẠI', origin: 'user', engine: 'claude', ownerStop: true });
    const release = await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: 'tiếp tục chạy đi', origin: 'user', engine: 'claude' });
    expect(release.ok).toBe(true);
    expect(standingOwnerStop(listPrompts(proj, mid))).toBeNull(); // the stored release lifts the stored STOP
    const stop2 = await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: 'DỪNG LẠI lần hai', origin: 'user', engine: 'claude', ownerStop: true });
    expect(standingOwnerStop(listPrompts(proj, mid))).toMatchObject({ promptId: stop2.prompt.promptId }); // new STOP overrides
    // a question after the STOP is not a release (failure semantics preserved for every input kind)
    await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: 'Trạng thái hiện tại là gì?', origin: 'user', engine: 'claude' });
    expect(standingOwnerStop(listPrompts(proj, mid))).toMatchObject({ promptId: stop2.prompt.promptId });
  });

  it('[V5-15:239] a candidate change re-marks candidate-bound evidence, jobs and grants stale at read time; the new candidate is asked again, never silently reused', async () => {
    const proj = mkTmp('ukit-b29f3-cand-');
    const mid = 'mission-candidate';
    await setPlan({ projectRoot: proj, missionId: mid, objective: 'Ship the exporter', milestones: [{ id: 'm1', title: 'Exporter' }] });
    await setCandidate({ projectRoot: proj, missionId: mid, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ projectRoot: proj, missionId: mid, kind: 'release-verify', ref: 'run-1', ok: true, summary: 'passed', candidate: 'cand-1' });
    await startJob({ projectRoot: proj, missionId: mid, jobId: 'j1', kind: 'release-verify', candidate: 'cand-1' });
    await grantRelease({ projectRoot: proj, missionId: mid, action: 'publish', version: '1.0.0', candidate: 'cand-1', by: 'owner' });
    let st = readPlan(proj, mid);
    expect(st.candidate.id).toBe('cand-1');
    expect(st.evidence[0].stale).toBe(false);
    expect(publishDecision(st, { version: '1.0.0', requiredEvidence: ['release-verify'] }).decision).toBe('eligible');
    // the candidate diff changes: everything bound to the old candidate is re-checked stale at read time
    await setCandidate({ projectRoot: proj, missionId: mid, id: 'cand-2', version: '1.1.0' });
    st = readPlan(proj, mid);
    expect(st.candidate.id).toBe('cand-2');
    expect(st.evidence[0]).toMatchObject({ candidate: 'cand-1', stale: true });
    expect(st.jobs[0]).toMatchObject({ candidate: 'cand-1', stale: true });
    const gates = ['release-verify', 'release-grant'];
    expect(publishDecision(st, { version: '1.1.0', requiredEvidence: gates })).toMatchObject({ decision: 'not-eligible', missing: expect.arrayContaining(['release-grant']) });
    expect(publishDecision(st, { version: '1.0.0', requiredEvidence: gates }).decision).toBe('not-eligible'); // the old grant no longer fits the current candidate
    expect(explainMissing(st, { version: '1.1.0', requiredEvidence: gates }).join(' ')).toContain('superseded candidate');
    // failed evidence never counts as proof for any candidate
    await addEvidence({ projectRoot: proj, missionId: mid, kind: 'release-verify', ref: 'run-2', ok: false, summary: 'failed', candidate: 'cand-2' });
    st = readPlan(proj, mid);
    expect(publishDecision(st, { version: '1.1.0', requiredEvidence: ['release-verify'] }).decision).toBe('not-eligible');
  });

  it('[V5-11:239] the owner outcome recorded on the evidence ledger changes the publish decision: verified release stops republish, unverified records demand post-publish verify', async () => {
    const proj = mkTmp('ukit-b29f3-owner-');
    const mid = 'mission-owner-outcome';
    await setPlan({ projectRoot: proj, missionId: mid, objective: 'Ship it', milestones: [{ id: 'm1', title: 'Ship' }] });
    await setCandidate({ projectRoot: proj, missionId: mid, id: 'cand-1', version: '2.0.0' });
    await grantRelease({ projectRoot: proj, missionId: mid, action: 'publish', version: '2.0.0', candidate: 'cand-1', by: 'owner' });
    let st = readPlan(proj, mid);
    expect(publishDecision(st, { version: '2.0.0', requiredEvidence: ['release-grant'] }).decision).toBe('eligible');
    // owner outcome 1: a release record WITHOUT a post-publish verification ref — still demands post-publish verify
    await recordRelease({ projectRoot: proj, missionId: mid, version: '2.0.0', candidate: 'cand-1' });
    st = readPlan(proj, mid);
    expect(publishDecision(st, { version: '2.0.0' })).toMatchObject({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    // owner outcome 2: the verification evidence lands (verifiedRef) — the same stored plan now refuses republish
    await recordRelease({ projectRoot: proj, missionId: mid, version: '2.0.0', candidate: 'cand-1', verifiedRef: 'receipt:post-publish-1', gitHead: 'a'.repeat(40) });
    st = readPlan(proj, mid);
    expect(publishDecision(st, { version: '2.0.0' })).toMatchObject({ decision: 'already-published', missing: [] });
    // an owner STOP in the journal stops the publish decision outright
    await recordPrompt({ projectRoot: proj, sessionKey: 's1', missionId: mid, text: 'DỪNG', origin: 'user', engine: 'claude', ownerStop: true });
    st = readPlan(proj, mid);
    expect(st.ownerStop).toMatchObject({ promptId: expect.any(String) });
    expect(publishDecision(st, { version: '9.9.9', requiredEvidence: ['release-grant'] })).toMatchObject({ decision: 'stopped', missing: [] });
  });

  it('[V5-10:239] the review policy re-evaluates the stored criteria each time: claimed-vs-verified changes the action, round caps end inconclusive', () => {
    // stored criteria all verified, no suspicion -> finish (review round suppressed)
    const verified = [{ name: 'ac-1', status: 'verified' }, { name: 'ac-2', status: 'verified' }];
    expect(evaluateReviewPolicy({ doneCriteria: verified, round: 0 }).action).toBe('finish');
    // the SAME stored criteria re-checked after the evidence regressed to 'claimed' -> a targeted check is demanded
    expect(evaluateReviewPolicy({ doneCriteria: [{ name: 'ac-1', status: 'claimed' }, { name: 'ac-2', status: 'verified' }], round: 0 }).action).toBe('run-targeted-check');
    // an unevidenced criterion with no signal still cannot finish
    expect(evaluateReviewPolicy({ doneCriteria: [{ name: 'ac-3', status: 'unverified' }], round: 0 }).action).toBe('run-targeted-check');
    // the round cap ends INCONCLUSIVE, never an infinite block
    expect(evaluateReviewPolicy({ doneCriteria: [{ name: 'ac-1', status: 'claimed' }], round: DEFAULT_REVIEW_ROUND_CAP }).action).toBe('inconclusive');
    // a fired suspicion forces one independent review round (the reviewer must differ from the executor)
    const indep = evaluateReviewPolicy({ doneCriteria: verified, round: 0, signals: { 'wider-than-goal': true } });
    expect(indep.action).toBe('independent-review');
    expect(indep.namedCheck).toContain('independent reviewer');
    // the depth floor raises the action but never lowers it
    expect(evaluateReviewPolicy({ doneCriteria: verified, round: 0, escalationDepth: 'review-round' }).action).toBe('independent-review');
  });
});
