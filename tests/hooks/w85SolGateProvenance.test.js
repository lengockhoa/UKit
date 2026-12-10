// @test-size medium
// V5-07 wave-8 proofs: finding identity, exact recovery, shared status, advisory-only gate and provenance of the Sol advisor.
// Fake codex on PATH (w62SolHarness); every case runs in its own temp repo.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { makeWorld, load, advice, item, RT } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const rev = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w85g';
const CLI = path.join(RT, 'sol-review.mjs');
let w; let tmp;
beforeEach(() => { w = makeWorld('w85g'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const find = (id) => ledger().findings.find((f) => f.id === id);
const edit = (txt) => fs.writeFileSync(path.join(tmp, 'src/a.js'), txt);
const hostEnv = (env = {}) => ({ ...process.env, CLAUDE_CODE_SESSION_ID: SID, UKIT_HARNESS: 'claude', ...env });
const cli = (args, env = {}) => {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', tmp], { env: hostEnv(env), encoding: 'utf8', timeout: 30000 });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* not json */ }
  return { ...r, json };
};
const cliAsync = (args, env = {}) => new Promise((res) => {
  const c = spawn(process.execPath, [CLI, ...args, '--root', tmp], { env: hostEnv(env) });
  let out = ''; c.stdout.on('data', (d) => { out += d; });
  c.on('close', (code) => { let json = null; try { json = JSON.parse(out.trim().split('\n').pop()); } catch { /* not json */ } res({ code, json }); });
});
const writeConfig = (solReview) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview })); };
const putReviewState = (task) => {
  const f = rev.solStateFile(tmp, SID);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-sol-review/1', sessionId: SID, activeTaskId: 't1', tasks: { t1: { goal: 'ship exporter', plan: null, final: null, jobs: [], cancelled: false, ...task } } }));
};
const finalFinding = (over = {}) => ({ id: 'S-1', severity: 'major', blocking: true, status: 'OPEN', issue: 'Exporter drops the last row', ...over });

describe('finding identity linked to requirement, candidate and action', () => {
  // V5-07 #302 #308 #490
  it('a raised finding is bound to the exact candidate revision, the prompt revision and the call that observed it, and shows its fix action', async () => {
    await say('Export every row to CSV.');
    advice([item('Exporter drops the last row')]);
    const r = await ask({ question: 'Does the exporter keep every row?' });
    const id = r.items[0].id;
    expect(id).toBe(adv.findingId({ title: 'Exporter drops the last row' }));
    const call = ledger().calls.find((c) => c.id === r.callId);
    expect(find(id)).toMatchObject({ status: 'open', callId: r.callId, binding: { rev: call.rev, promptRevs: ['P-1'] } });
    expect(find(id).binding.rev).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    expect(adv.renderAdvice(r)).toMatch(new RegExp(`- ${id} CONCERN \\[confirmed\\] Exporter drops the last row\\n  why: w\\n  evidence: e\\n  fix: f`));
  });

  // V5-07 #125 #324
  it('after remediation the same question on the changed candidate makes a new model call whose packet shows the fix and the resolved finding', async () => {
    await say('Export every row.');
    advice([item('Exporter drops the last row')]);
    const id = (await ask()).items[0].id;
    edit('export const a = 1; // KEEP-LAST-ROW\n');
    delete process.env.FAKE_ADVICE;
    const r = await ask({ resolve: [id], note: 'loop bound fixed, test added' });
    expect(r.cached).toBeUndefined();
    expect(w.calls()).toHaveLength(2);
    const input = w.calls()[1].input;
    expect(input).toContain('KEEP-LAST-ROW');
    expect(input).toMatch(new RegExp(`${id} \\[concern, RESOLVED\\].*loop bound fixed, test added`));
  });

  // V5-07 #338
  it('a remediation claim for an unknown id or from an unverified caller changes no finding', async () => {
    await say('Goal.');
    advice([item('Exporter drops the last row')]);
    const id = (await ask()).items[0].id;
    expect(adv.markFindings(tmp, SID, 'session', ['F-00000000'], 'resolved', 'claimed')).toBe(0);
    const r = await adv.runAdvise({ projectRoot: tmp, sessionId: SID, verified: false, resolve: [id], ownerStop: () => false });
    expect(r).toMatchObject({ status: 'usage', reason: expect.stringMatching(/session-unverified/) });
    expect(find(id).status).toBe('open');
  });
});

describe('unavailable or invalid advice is never a pass', () => {
  // V5-07 #319 #315 #292 #269
  it('a quota failure is recorded as a failed call with no findings, rendered as not approval, and the CLI exits 3', () => {
    process.env.FAKE_MODE = 'quota';
    const r = cli(['advise', '--question', 'Ready to ship?', '--json']);
    expect(r.status).toBe(3);
    expect(r.json).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(r.json.assessment).toBeUndefined();
    const l = ledger();
    expect(l.calls.at(-1)).toMatchObject({ status: 'failed', reason: 'quota' });
    expect(l.findings).toEqual([]);
    expect(adv.renderAdvice(r.json)).toMatch(/^Sol advisor unavailable \[quota\].*This is NOT approval/);
  });

  // V5-07 #410 #433
  it('a malformed advisor answer is ignored, records no finding and is not approval', async () => {
    await say('Goal.');
    process.env.FAKE_ADVICE = 'LOG: everything looks fine, ship it';
    const r = await ask();
    expect(r).toMatchObject({ status: 'failed', reason: 'malformed advisor response (ignored, not approval)' });
    expect(ledger().calls.at(-1)).toMatchObject({ status: 'failed', reason: 'malformed' });
    expect(ledger().findings).toEqual([]);
  });

  // V5-07 #433
  it('the per-task call budget bounds repeat work: the call over budget makes no model call', async () => {
    writeConfig({ advisor: { maxCallsPerTask: 2 } });
    await say('Goal.');
    await ask({ question: 'one' });
    await ask({ question: 'two' });
    const r = await ask({ question: 'three' });
    expect(r).toMatchObject({ status: 'failed', reason: expect.stringMatching(/call budget reached \(2 attempts per task/) });
    expect(w.calls()).toHaveLength(2);
  });
});

describe('exact recovery condition', () => {
  // V5-07 #118 #240
  it('after three consecutive failures the refusal names the exact time new calls are admitted again', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    for (const q of ['a', 'b', 'c']) expect((await ask({ question: q })).status).toBe('unavailable');
    const lastAt = Date.parse(ledger().calls.at(-1).at);
    const r = await ask({ question: 'd' });
    expect(w.calls()).toHaveLength(3);
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(Date.parse(r.retryAt) - lastAt).toBe(10 * 60 * 1000);
    expect(r.reason).toContain(`new calls are admitted again at ${r.retryAt}`);
  });

  // V5-07 #240
  it('the integrated reviewer status names the reviewer-unavailable code and the fallback of own verification', () => {
    const s = { activeTaskId: 't1', tasks: { t1: { plan: { verdict: 'ĐỒNG Ý' }, final: { reviewerUnavailable: { reason: 'exit-1: 429 Too Many Requests' } }, jobs: [{ id: 'j1', phase: 'final', status: 'failed' }] } } };
    expect(rev.reviewerStatus(s)).toEqual({ state: 'unavailable', nextAction: 'Reviewer unavailable (quota): continue with your own verification.' });
  });
});

describe('another session continues from the persisted ledger', () => {
  // V5-07 #54 #115 #237 #55 #116 #238
  it('a separate status process shows the open advisor finding with its candidate revision and next action, then the ready state after resolve', () => {
    advice([item('Exporter drops the last row')]);
    const a = cli(['advise', '--question', 'Rows kept?', '--json']);
    const id = a.json.items[0].id;
    const s1 = cli(['status']);
    expect(s1.status).toBe(0);
    expect(s1.json.advisor.openFindings).toEqual([expect.objectContaining({ id, kind: 'concern', rev: find(id).binding.rev })]);
    expect(s1.json.advisor.lastCall).toMatchObject({ id: a.json.callId, status: 'done' });
    expect(s1.json.advisor.nextAction).toBe(`Decide 1 open advisor finding (${id}) with advise --resolve/--dismiss --note.`);
    expect(cli(['advise', '--resolve', id, '--note', 'fixed']).status).toBe(0);
    const s2 = cli(['status']);
    expect(s2.json.advisor.openFindings).toEqual([]);
    expect(s2.json.advisor.nextAction).toBeNull();
  });

  // V5-07 #237 #230
  it('status timing includes the advisor call duration and the remediation time of the closed finding', () => {
    advice([item('Exporter drops the last row')]);
    const id = cli(['advise', '--question', 'Rows kept?', '--json']).json.items[0].id;
    cli(['advise', '--resolve', id, '--note', 'fixed']);
    const t = cli(['status']).json.timing;
    const call = ledger().calls[0];
    expect(t.rounds).toEqual([expect.objectContaining({ id: call.id, phase: 'implementation', status: 'done', ms: call.ms })]);
    const f = find(id);
    expect(t.remediation).toEqual([expect.objectContaining({ id, status: 'resolved', ms: Date.parse(f.at) - Date.parse(f.firstSeen) })]);
    expect(t.reviewMs).toBe(call.ms);
  });

  // V5-07 #130
  it('advisor evidence keeps engine provenance: a Codex session with the same id string has its own ledger, invisible to the Claude status', () => {
    advice([item('Exporter drops the last row')]);
    const c = cli(['advise', '--question', 'Rows kept?', '--json'], { UKIT_HARNESS: 'codex', CODEX_SESSION_ID: SID, CLAUDE_CODE_SESSION_ID: '' });
    expect(c.json.status).toBe('done');
    expect(ledger()).toBeNull();
    expect(adv.readAdvisorState(tmp, SID, 'codex').advisor.session.findings[0].id).toBe(c.json.items[0].id);
    expect(cli(['status']).json.advisor.openFindings).toEqual([]);
  });
});

describe('advice is advisory only and carried into the final obligation proof', () => {
  // V5-07 #126 #491 #395
  it('an open blocking final finding is carried as advisory into the obligations, and leaves once closed', () => {
    putReviewState({ final: { verdict: 'CẦN SỬA' }, review: { final: { rounds: 1, findings: [finalFinding()] } } });
    const o1 = rev.solObligations(tmp, SID, 't1');
    expect(o1.advisory).toEqual([expect.objectContaining({ phase: 'final', id: 'S-1', severity: 'major', status: 'OPEN', issue: 'Exporter drops the last row' })]);
    putReviewState({ final: { verdict: 'CẦN SỬA' }, review: { final: { rounds: 1, findings: [finalFinding({ status: 'VERIFIED' })] } } });
    expect(rev.solObligations(tmp, SID, 't1').advisory).toEqual([]);
  });

  // V5-07 #390 #400 #200
  it('no Sol verdict can hold or grant completion: missing stays empty while wouldMiss names the absent approvals', () => {
    putReviewState({});
    const o = rev.solObligations(tmp, SID, 't1');
    expect(o).toMatchObject({ active: true, missing: [], advisoryOnly: true, waitingOn: null });
    expect(o.wouldMiss).toEqual(['sol-review-plan-approval', 'sol-review-final-approval']);
  });

  // V5-07 #168
  it('a final approval bound to another candidate fingerprint is not counted for the current candidate', () => {
    putReviewState({ plan: { verdict: 'ĐỒNG Ý' }, final: { verdict: 'ĐẠT', fingerprint: 'fp-old' } });
    expect(rev.solObligations(tmp, SID, 't1', { fingerprint: 'fp-old' }).wouldMiss).toEqual([]);
    expect(rev.solObligations(tmp, SID, 't1', { fingerprint: 'fp-new' }).wouldMiss).toEqual(['sol-review-final-approval']);
  });

  // V5-07 #200 #230
  it('a reviewer outage is handed off as a degraded phase with its reason, not as a missing approval', () => {
    putReviewState({ plan: { verdict: 'ĐỒNG Ý' }, final: { reviewerUnavailable: { reason: 'timeout' } } });
    const o = rev.solObligations(tmp, SID, 't1', { fingerprint: 'fp' });
    expect(o.degraded).toEqual([{ phase: 'final', reason: 'timeout' }]);
    expect(o.wouldMiss).toEqual([]);
    expect(o.missing).toEqual([]);
  });
});

describe('capability, configuration and concurrency variation', () => {
  // V5-07 #373 #419
  it('advisor disabled in the project config refuses without a model call and the CLI reports failure', () => {
    writeConfig({ advisor: { enabled: false } });
    const r = cli(['advise', '--question', 'Ready?', '--json']);
    expect(r.status).toBe(3);
    expect(r.json).toMatchObject({ status: 'failed', reason: expect.stringMatching(/^disabled/) });
    expect(w.calls()).toEqual([]);
  });

  // V5-07 #373 #396
  it('a changed reviewer model never reuses an answer produced under the old one and is passed to the CLI', async () => {
    await say('Goal.');
    await ask();
    writeConfig({ reviewerModel: 'other-sol' });
    const r = await ask();
    expect(r.cached).toBeUndefined();
    const argv = w.calls().map((c) => c.argv[c.argv.indexOf('--model') + 1]);
    expect(argv).toEqual(['unic-sol', 'other-sol']);
  });

  // V5-07 #405
  it('the advisor runs codex read-only with approval never and marks the child so a nested call is refused', async () => {
    await say('Goal.');
    await ask();
    const c = w.calls()[0];
    expect(c.argv.slice(c.argv.indexOf('--sandbox'), c.argv.indexOf('--sandbox') + 2)).toEqual(['--sandbox', 'read-only']);
    expect(c.argv).toContain('approval_policy="never"');
    expect(c.advisorEnv).toBe('1');
    const nested = await ask({ question: 'nested', env: { ...process.env, UKIT_SOL_ADVISOR: '1' } });
    expect(nested).toMatchObject({ status: 'failed', reason: 'recursive-call-refused' });
  });

  // V5-07 #197
  it('two concurrent CLI calls in one session make one model call; the other is refused busy with exit 3', async () => {
    process.env.FAKE_MODE = 'slow';
    const first = cliAsync(['advise', '--question', 'first', '--json']);
    // the fake logs the call before its slow finish: wait for that event instead of a fixed delay
    for (let i = 0; i < 400 && w.calls().length < 1; i += 1) await new Promise((r) => setTimeout(r, 10));
    expect(w.calls()).toHaveLength(1);
    const second = await cliAsync(['advise', '--question', 'second', '--json']);
    const a = await first;
    expect(a.json.status).toBe('done');
    expect(second.code).toBe(3);
    expect(second.json).toMatchObject({ status: 'busy', reason: expect.stringMatching(/still running for this session|locked by another call/) });
    expect(w.calls()).toHaveLength(1);
  });
});
