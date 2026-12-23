// V5-14 w84: brief owner interaction (yes/no and short option choice), permission wait measured as a delay while
// independent work proceeds, and the release/side-effect guards on the hookless (Codex) CLI path. Temp dirs only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  proposeConfirmation, resolveConfirmation, cancelConfirmation, renderProposal, readPendingConfirmation, classifyConfirmationReply,
  confirmationFile,
} from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';
import { ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { autoDelayStart, autoDelayEnd, openAutoDelays, summarizeDelays, summarizeMissionDelays } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';
import { approvalDelayStep, approvalMarker } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import {
  setPlan, setCandidate, addEvidence, grantRelease, readPlan, guardCommand, publishDecision, explainMissing, nextStep,
  intendMutation, confirmMutation, startJob,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const MOD = path.resolve('template_project/.claude/ukit/runtime/pending-confirmation.mjs');
const tmps = [];
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w84pw-'))); tmps.push(d); return d; };
afterEach(() => { vi.restoreAllMocks(); cleanRoots(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const cli = async (c, ...argv) => { const lines = []; const prev = process.exitCode; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); const code = process.exitCode; process.exitCode = prev; return { out: lines.join('\n'), code }; };
const OPTS = [{ id: 's3', label: 'S3', difference: 'cheaper storage' }, { id: 'gcs', label: 'GCS', difference: 'same region as the API' }];
const NOHOST = { CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '', OMP_SESSION_ID: '', CODEX_SESSION_ID: '', UKIT_HARNESS: '' };
const runCli = (root, args, env = {}) => spawnSync(process.execPath, [MOD, ...args, '--root', root], { encoding: 'utf8', env: { ...process.env, ...NOHOST, ...env } });

describe('V5-14 brief supported interaction: yes or no and short option choice', () => {
  // V5-14 #101
  it('a proposal is one pending record per session and a newer proposal replaces the older pending one', () => {
    const root = tmp();
    const a = proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Enable paid CI runners', impact: 'monthly cost' });
    const b = proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Delete the stale bucket', impact: 'data loss' });
    expect(readPendingConfirmation(root, 's').id).toBe(b.id);
    expect(b.id).not.toBe(a.id);
    expect(readPendingConfirmation(root, 'other')).toBeNull();
  });

  // V5-14 #110
  it('a natural yes or no reply resolves the proposal once and a second reply finds nothing pending', () => {
    const root = tmp();
    proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Enable paid CI runners', impact: 'cost' });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'ok cứ làm theo đề xuất' }).status).toBe('confirmed');
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'ok' }).status).toBe('none');
    proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Drop table', impact: 'data loss' });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'thôi' }).status).toBe('declined');
  });

  // V5-14 #180
  it('a question, a STOP word or a mixed answer stays pending instead of being guessed as consent', () => {
    expect(classifyConfirmationReply('ok nhưng dùng S3 thay vì GCS')).toBeNull();
    expect(classifyConfirmationReply('có được không?')).toBeNull();
    expect(classifyConfirmationReply('stop')).toBeNull();
    expect(classifyConfirmationReply('không có')).toBeNull();
    const root = tmp();
    proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Enable paid CI runners', impact: 'cost' });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'why?' }).status).toBe('ambiguous');
    expect(readPendingConfirmation(root, 's')).not.toBeNull();
  });

  // V5-14 #113
  it('a short choice keeps two to six options with their material difference and drops duplicates', () => {
    const root = tmp();
    const p = proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Pick storage', impact: 'cost', options: [...OPTS, { id: 'gcs', label: 'dup' }, 'Azure', 'a', 'b', 'c', 'd'] });
    expect(p.options.map((o) => o.id)).toEqual(['s3', 'gcs', 'o3', 'o4', 'o5']);
    expect(p.options[1].difference).toBe('same region as the API');
    const one = proposeConfirmation({ projectRoot: root, sessionId: 't', summary: 'x', impact: 'y', options: ['only'] });
    expect(one.options).toBeNull();
  });

  // V5-14 #109
  it('an option is selected by number or by label and the selected identity is recorded on the proposal', () => {
    const root = tmp();
    proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Pick storage', impact: 'cost', options: OPTS });
    const r = resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'phương án 2' });
    expect(r).toMatchObject({ status: 'selected', option: { id: 'gcs' } });
    expect(JSON.parse(fs.readFileSync(confirmationFile(root, 's'), 'utf8'))).toMatchObject({ status: 'selected', selectedOption: 'gcs' });
    proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Pick storage', impact: 'cost', options: OPTS });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'dùng S3' }).option.id).toBe('s3');
  });

  // V5-14 #396
  it('a negated option, a reply naming both options and an out of range number stay ambiguous', () => {
    const root = tmp();
    proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Pick storage', impact: 'cost', options: OPTS });
    for (const reply of ['not GCS', 'S3 or GCS', '7', 'GCS thì không']) {
      expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply }).status).toBe('ambiguous');
    }
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'không' }).status).toBe('declined');
  });

  // V5-14 #199
  it('a reply bound to a different task leaves the choice pending for its own task', () => {
    const root = tmp();
    proposeConfirmation({ projectRoot: root, sessionId: 's', taskInstanceId: 'T-1', summary: 'Pick storage', impact: 'cost', options: OPTS });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', taskInstanceId: 'T-2', reply: '1' }).status).toBe('wrong-task');
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', taskInstanceId: 'T-1', reply: '1' }).status).toBe('selected');
  });

  // V5-14 #358
  it('an expired proposal is reported as expired and never confirmed by a late yes', () => {
    const root = tmp();
    const p = proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Enable paid CI', impact: 'cost', ttlMs: 1000, now: 1000 });
    expect(p.expiresAt).toBe(2000);
    const r = resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'có', now: 2001 });
    expect(r.status).toBe('expired');
    expect(r.proposal.status).toBe('expired');
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'có', now: 2002 }).status).toBe('none');
  });

  // V5-14 #136
  it('an owner STOP cancels the pending proposal so no later reply can confirm it', () => {
    const root = tmp();
    proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Enable paid CI', impact: 'cost' });
    expect(cancelConfirmation({ projectRoot: root, sessionId: 's', reason: 'owner-stop' })).toBe(true);
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's', reply: 'có' }).status).toBe('none');
    expect(cancelConfirmation({ projectRoot: root, sessionId: 's' })).toBe(false);
  });

  // V5-14 #270
  it('the rendered question names the step, the impact, the recommended option and the plain answers', () => {
    const root = tmp();
    const yn = renderProposal(proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Enable paid CI', impact: 'monthly cost' }));
    expect(yn).toMatch(/^Đề xuất: Enable paid CI\. Ảnh hưởng: monthly cost\. Trả lời “Có” \(Đề xuất\).*“Không”.*\[ukit-confirm C-[0-9a-f]{8}\]$/);
    const ch = renderProposal(proposeConfirmation({ projectRoot: root, sessionId: 's', summary: 'Pick storage', impact: 'cost', options: OPTS }));
    expect(ch).toContain('Chọn: 1. S3 (cheaper storage) (Đề xuất) · 2. GCS (same region as the API)');
  });

  // V5-14 #313
  it('the installed CLI registers, reports and answers a proposal for an explicit session without a host session id', () => {
    const root = tmp();
    const p = runCli(root, ['propose', '--summary', 'Enable paid CI', '--impact', 'cost', '--session', 'cli-s']);
    expect(p.status).toBe(0);
    const pj = JSON.parse(p.stdout);
    expect(pj).toMatchObject({ status: 'pending', options: ['Có (Đề xuất)', 'Không'] });
    expect(JSON.parse(runCli(root, ['status', '--session', 'cli-s']).stdout).proposal.id).toBe(pj.id);
    expect(JSON.parse(runCli(root, ['answer', '--reply', 'đồng ý', '--session', 'cli-s']).stdout)).toMatchObject({ status: 'confirmed', id: pj.id });
  });

  // V5-14 #382
  it('the CLI binds to the host session id and refuses a session flag that names another session', () => {
    const root = tmp();
    const r = runCli(root, ['status', '--session', 'other'], { CLAUDE_CODE_SESSION_ID: 'host-1' });
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout).reason).toBe('session-mismatch: --session other is not this session (host-1)');
    runCli(root, ['propose', '--summary', 'Enable paid CI'], { CODEX_SESSION_ID: 'cx-1' });
    expect(readPendingConfirmation(root, 'cx-1')).toMatchObject({ engine: 'codex', summary: 'Enable paid CI' });
  });

  // V5-14 #319
  it('the CLI rejects a missing summary and a non generic kind with a usage status instead of recording', () => {
    const root = tmp();
    const a = runCli(root, ['propose', '--session', 's']);
    expect(a.status).toBe(2);
    expect(JSON.parse(a.stdout).reason).toBe('--summary required');
    const b = runCli(root, ['propose', '--summary', 'x', '--kind', 'sol-review-activate', '--session', 's']);
    expect(JSON.parse(b.stdout).reason).toBe('only generic proposals are registered from the CLI');
    expect(fs.existsSync(confirmationFile(root, 's'))).toBe(false);
  });
});

describe('V5-14 permission wait and independent progress', () => {
  let clock = 1_800_000_000_000;
  // V5-14 #171
  it('a permission notification opens an approval delay with a session marker and the next event closes it', async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const c = await setup('pw1');
    const r = await approvalDelayStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'Notification', session_id: 'pw1', notification_type: 'permission_prompt', message: 'needs permission' } });
    expect(r.ok).toBe(true);
    expect(fs.readFileSync(approvalMarker(c.projectRoot, 'pw1'), 'utf8')).toBe(c.missionId);
    clock += 30_000;
    expect(await approvalDelayStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', session_id: 'pw1' } })).toEqual({ ok: true, closed: 1 });
    expect(fs.existsSync(approvalMarker(c.projectRoot, 'pw1'))).toBe(false);
    expect(summarizeMissionDelays(c.projectRoot, c.missionId).delayMs.byReason).toEqual({ approval: 30000 });
  });

  it('resolving one session leaves another session\'s approval wait open on the shared mission', async () => {
    const c = await setup('pwA');
    ensureMission({ projectRoot: c.projectRoot, sessionKey: 'pwB' });
    const step = (hook, session) => approvalDelayStep({ projectRoot: c.projectRoot, payload: { hook_event_name: hook, session_id: session, notification_type: 'permission_prompt' } });
    await step('Notification', 'pwA'); await step('Notification', 'pwB');
    expect(await step('PreToolUse', 'pwB')).toEqual({ ok: true, closed: 1 });
    expect(openAutoDelays(c.projectRoot, c.missionId, 'approval')).toEqual(['auto-approval:pwA']);
    expect(await step('PreToolUse', 'pwA')).toEqual({ ok: true, closed: 1 });
    expect(openAutoDelays(c.projectRoot, c.missionId, 'approval')).toEqual([]);
  });

  // V5-14 #177
  it('a notification that is not a permission prompt and an event with no open wait record nothing', async () => {
    const c = await setup('pw2');
    expect(await approvalDelayStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'Notification', session_id: 'pw2', message: 'idle' } })).toEqual({ ok: true, skipped: 'not-permission' });
    expect(await approvalDelayStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PostToolUse', session_id: 'pw2' } })).toEqual({ ok: true, skipped: 'none-open' });
    expect(summarizeMissionDelays(c.projectRoot, c.missionId).intervals).toEqual([]);
  });

  // V5-14 #380
  it('a permission prompt in a session without a mission is skipped and leaves no marker', async () => {
    const root = tmp();
    expect(await approvalDelayStep({ projectRoot: root, payload: { hook_event_name: 'Notification', session_id: 'none', message: 'permission needed' } })).toEqual({ ok: true, skipped: 'no-mission' });
    expect(fs.existsSync(approvalMarker(root, 'none'))).toBe(false);
  });

  // V5-14 #378
  it('repeated permission prompts of one session never stack a second open interval', async () => {
    const c = await setup('pw3');
    await autoDelayStart({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'pw3', kind: 'approval', reason: 'p' });
    expect(await autoDelayStart({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'pw3', kind: 'approval', reason: 'p' })).toEqual({ ok: true, skipped: 'open' });
    expect(openAutoDelays(c.projectRoot, c.missionId, 'approval')).toEqual(['auto-approval:pw3']);
    expect(openAutoDelays(c.projectRoot, c.missionId, 'quota')).toEqual([]);
    expect((await autoDelayEnd({ projectRoot: c.projectRoot, missionId: c.missionId, kind: 'approval' })).closed).toBe(1);
  });

  // V5-14 #368
  it('a wait that is still open is reported as unknown duration instead of an estimate', () => {
    const s = summarizeDelays([{ seq: 1, ts: 1000, kind: 'delay.start', data: { id: 'auto-approval:s', reason: 'approval' } }]);
    expect(s.openIntervals).toBe(1);
    expect(s.intervals[0]).toMatchObject({ id: 'auto-approval:s', reason: 'approval', endedAt: null, ms: null });
    expect(s.delayMs).toEqual({ total: 'UNKNOWN', byReason: { approval: 'UNKNOWN' } });
  });

  // V5-14 #176
  it('the hookless CLI records a manual approval wait and its report lets another session read the interval', async () => {
    const c = await setup('pw4');
    expect((await cli(c, 'delay', 'start', 'ask-1', 'approval', 'waiting for owner')).out).toBe('[UKit] mission delay: start ask-1.');
    expect((await cli(c, 'delay', 'end', 'ask-1')).out).toBe('[UKit] mission delay: end ask-1.');
    const rep = JSON.parse((await cli(c, 'delay', 'report')).out);
    expect(rep.intervals[0]).toMatchObject({ id: 'ask-1', reason: 'approval' });
    expect(Number.isFinite(rep.intervals[0].ms)).toBe(true);
    expect((await cli(c, 'delay', 'bogus')).code).toBe(1);
  });

  // V5-14 #175
  it('a job waiting on one milestone lets an earlier independent milestone proceed as ready work', async () => {
    const c = await setup('pw5');
    await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'M1', title: 'docs' }, { id: 'M2', title: 'publish' }] });
    await startJob({ ...c, jobId: 'j1', kind: 'approval-wait', blocks: 'M2' });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('await-job');
    expect(n.jobs[0]).toMatchObject({ jobId: 'j1', blocks: 'M2' });
    expect(n.ready).toEqual({ milestone: 'M1', action: 'Start M1: docs' });
  });

  // V5-14 #372
  it('a milestone that depends on the waiting one is not offered and an unscoped wait blocks all work', async () => {
    const c = await setup('pw6');
    await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'notes', after: ['M1'] }] });
    await startJob({ ...c, jobId: 'j1', kind: 'wait', blocks: 'M1' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).ready).toBeUndefined();
    const d = await setup('pw7');
    await setPlan({ ...d, objective: 'ship', milestones: [{ id: 'M1', title: 'a' }, { id: 'M2', title: 'b' }] });
    await startJob({ ...d, jobId: 'j2', kind: 'wait' });
    expect(nextStep(readPlan(d.projectRoot, d.missionId)).ready).toBeUndefined();
  });

  // V5-14 #377
  it('the running wait keeps its host id and deadline so the observed operation can be reconciled later', async () => {
    const c = await setup('pw8');
    await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'M1', title: 'a' }] });
    await startJob({ ...c, jobId: 'j1', kind: 'review', hostId: 'bg-42', blocks: 'M1', deadlineMs: 60_000, now: 5000 });
    const j = nextStep(readPlan(c.projectRoot, c.missionId, { now: 6000 })).jobs[0];
    expect(j).toMatchObject({ jobId: 'j1', hostId: 'bg-42', blocks: 'M1' });
    expect(j.deadlineAt).toBe(65000);
  });
});

describe('V5-14 authentic effect authorization on the guard path', () => {
  const ready = async (c, gates) => {
    await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'M1', title: 'a' }], releaseGates: gates });
    await setCandidate({ ...c, id: 'cand-A', version: '5.0.1' });
  };
  // V5-14 #121
  it('a side effect command is refused under an owner STOP and a plain command is always allowed', () => {
    expect(guardCommand('git -C repo push origin main', { stop: true })).toMatchObject({ allowed: false, kind: 'git', reason: 'owner-stop' });
    expect(guardCommand('pnpm --filter pkg publish', { stop: true })).toMatchObject({ allowed: false, kind: 'publish' });
    expect(guardCommand('git status', { stop: true })).toEqual({ allowed: true, kind: null });
    expect(guardCommand('git commit -m x')).toEqual({ allowed: true, kind: 'git' });
  });

  // V5-14 #339
  it('the CLI guard prints the unmet gate list and exits non zero before a publish', async () => {
    const c = await setup('g1');
    await ready(c);
    const r = await cli(c, 'guard', 'npm', 'publish');
    expect(r.code).toBe(1);
    expect(r.out).toBe('[UKit] mission guard: REFUSED - release gate unmet (not-eligible; missing: release-verify, review). Do not publish.\n  release-verify: none recorded\n  review: none recorded');
    expect((await cli(c, 'guard', 'ls')).out).toBe('[UKit] mission guard: allowed.');
  });

  // V5-14 #140
  it('the CLI guard reads a standing owner STOP from the journal and refuses a push', async () => {
    const c = await setup('g2');
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'g2', text: 'STOP', ownerStop: true });
    const r = await cli(c, 'guard', 'git', 'push');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^\[UKit\] mission guard: REFUSED - owner STOP is in effect/);
    expect((await cli(c, 'guard')).out).toBe('[UKit] mission: guard needs the command: ukit mission guard <command>');
  });

  // V5-14 #331
  it('once every gate has evidence on the current candidate the guard allows the publish and names why', async () => {
    const c = await setup('g3');
    await ready(c);
    await addEvidence({ ...c, kind: 'release-verify', ref: 'verify-run-1' });
    await addEvidence({ ...c, kind: 'review', ref: 'review-1' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '5.0.1' }).decision).toBe('eligible');
    expect((await cli(c, 'guard', 'npm', 'publish')).out).toBe('[UKit] mission guard: allowed (publish command; no STOP, gates met).');
  });

  // V5-14 #327
  it('a release grant is recorded as action at version evidence and is refused without a plan', async () => {
    const c = await setup('g4');
    expect(await grantRelease({ ...c, version: '5.0.1' })).toEqual({ ok: false, reason: 'no-plan' });
    await ready(c, ['release-grant']);
    await grantRelease({ ...c, version: '5.0.1', by: 'owner' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence.find((e) => e.kind === 'release-grant');
    expect(ev).toMatchObject({ ref: 'publish@5.0.1', summary: 'granted by owner', candidate: 'cand-A' });
  });

  // V5-14 #357
  it('a grant for another version or a superseded candidate is explained instead of silently reused', async () => {
    const c = await setup('g5');
    await ready(c, ['release-grant', 'review']);
    await addEvidence({ ...c, kind: 'review', ref: 'r1' });
    await setCandidate({ ...c, id: 'cand-B', version: '5.0.1' });
    await grantRelease({ ...c, version: '5.0.0' });
    expect(explainMissing(readPlan(c.projectRoot, c.missionId), { version: '5.0.1' })).toEqual([
      'release-grant: granted for publish@5.0.0, not publish@5.0.1',
      'review: bound to superseded candidate cand-A, current is cand-B',
    ]);
  });

  // V5-14 #334
  it('a receipt without an intent and a conflicting receipt return an exact error status', async () => {
    const c = await setup('g6');
    await ready(c);
    expect(await confirmMutation({ ...c, id: 'pub-1', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    await intendMutation({ ...c, id: 'pub-1', action: 'npm publish', target: 'registry' });
    await confirmMutation({ ...c, id: 'pub-1', outcome: 'success', ref: 'npm view' });
    expect(await confirmMutation({ ...c, id: 'pub-1', outcome: 'success' })).toEqual({ ok: true, duplicate: true });
    expect(await confirmMutation({ ...c, id: 'pub-1', outcome: 'absent' })).toEqual({ ok: false, reason: 'already-success' });
    expect(await intendMutation({ ...c, id: 'pub-1', action: 'npm publish' })).toEqual({ ok: false, reason: 'already-done' });
  });

  // V5-14 #229
  it('an intent with no receipt blocks the next step until reconciled and is never replayed', async () => {
    const c = await setup('g7');
    await ready(c);
    await intendMutation({ ...c, id: 'tag-1', action: 'git tag v5.0.1', target: 'origin' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1', action: 'git tag v5.0.1', target: 'origin' }] });
    expect(await intendMutation({ ...c, id: 'tag-1', action: 'git tag v5.0.1' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
  });

  // V5-14 #336
  it('the plan grant and receipt CLI verbs reach the same guarded runtime as the module', async () => {
    const c = await setup('g8');
    expect((await cli(c, 'plan', 'grant', '5.0.1')).code).toBe(1);
    await ready(c);
    expect((await cli(c, 'plan', 'grant', '5.0.1', '--by', 'owner')).code).toBe(0);
    expect(readPlan(c.projectRoot, c.missionId).evidence.some((e) => e.kind === 'release-grant' && e.ref === 'publish@5.0.1')).toBe(true);
    expect((await cli(c, 'plan', 'receipt', 'nope', 'success')).code).toBe(1);
  });
});
