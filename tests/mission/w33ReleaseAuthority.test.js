// Wave 3 (N=3) V5-09: release authority - grants are scoped to action+version+candidate, unknown effects are reconciled
// against authoritative state before any retry, read-only reconciliation survives STOP, and footer text is not exit authority.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import {
  setPlan, setCandidate, addEvidence, grantRelease, intendMutation, confirmMutation, readPlan, nextStep,
  publishDecision, explainMissing, guardCommand, reconcile, startJob, updateMilestone,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode || 0 }; };
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });

async function ready(c, version = '2.0.0', cand = 'c1') {
  await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'docs' }] }));
  await setCandidate(A(c, { id: cand, version }));
  await addEvidence(A(c, { kind: 'release-verify', ref: 'rv', candidate: cand }));
  await addEvidence(A(c, { kind: 'review', ref: 'rev', candidate: cand }));
}
async function shipMission() {
  const c = await setup('s1');
  await say(c, 'Fix the parser in src/p.js and publish the fix to npm.');
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  return c;
}

describe('grant scope: action, version and candidate', () => {
  // V5-09 #162
  it('a publish grant resolves exactly one action on one version of the current candidate', async () => {
    const c = await setup();
    await ready(c);
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'build' }], releaseGates: ['release-verify', 'review', 'release-grant'] }));
    expect(publishDecision(st(c), { version: '2.0.0' })).toMatchObject({ decision: 'not-eligible', missing: ['release-grant'] });
    await grantRelease(A(c, { action: 'tag', version: '2.0.0', candidate: 'c1' }));
    await grantRelease(A(c, { version: '1.9.9', candidate: 'c1' }));
    expect(publishDecision(st(c), { version: '2.0.0' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st(c), { version: '2.0.0' })[0]).toMatch(/granted for publish@1\.9\.9, not publish@2\.0\.0/);
    await grantRelease(A(c, { version: '2.0.0', candidate: 'c1' }));
    expect(publishDecision(st(c), { version: '2.0.0' }).decision).toBe('eligible');
  });

  // V5-09 #172
  it('a candidate change between grant and publish makes the publish not eligible and names the superseded binding', async () => {
    const c = await setup();
    await ready(c);
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'build' }], releaseGates: ['release-verify', 'review', 'release-grant'] }));
    await grantRelease(A(c, { version: '2.0.0', candidate: 'c1' }));
    expect(guardCommand('npm publish', { st: st(c) }).allowed).toBe(true);
    await setCandidate(A(c, { id: 'c2', version: '2.0.0' }));
    const g = guardCommand('npm publish', { st: st(c) });
    expect(g).toMatchObject({ allowed: false, reason: 'release-gate', decision: 'not-eligible' });
    expect(g.missing).toEqual(expect.arrayContaining(['release-verify', 'review', 'release-grant']));
    expect(explainMissing(st(c), { version: '2.0.0' }).join('\n')).toMatch(/release-grant: bound to superseded candidate c1, current is c2/);
  });

  // V5-09 #385
  it('the actual publish guard command preserves scope: refused for an unmet version, allowed only when the gates fit', async () => {
    const c = await setup();
    await say(c, 'Prepare release 2.0.0 of the package.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'build' }] }));
    await setCandidate(A(c, { id: 'c1', version: '2.0.0' }));
    const refused = await cli(c, 'guard', 'npm', 'publish');
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(/REFUSED - release gate unmet \(not-eligible; missing: release-verify, review\)/);
    expect((await cli(c, 'guard', 'git', 'status')).code).toBe(0);
    await addEvidence(A(c, { kind: 'release-verify', ref: 'rv', candidate: 'c1' }));
    await addEvidence(A(c, { kind: 'review', ref: 'rev', candidate: 'c1' }));
    const ok = await cli(c, 'guard', 'npm', 'publish');
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/allowed \(publish command; no STOP, gates met\)/);
  });

  // V5-09 #362
  it('a fenced unauthorized operation gets a recommendation naming what is missing, and the guard still refuses it', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'build' }], releaseGates: ['review', 'release-grant'] }));
    await setCandidate(A(c, { id: 'c1', version: '3.0.0' }));
    const why = explainMissing(st(c), { version: '3.0.0' });
    expect(why).toEqual(['review: none recorded', 'release-grant: none recorded']);
    expect(guardCommand('yarn publish --access public', { st: st(c) })).toMatchObject({ allowed: false, reason: 'release-gate' });
  });
});

describe('unknown effects and lost acknowledgment', () => {
  // V5-09 #386
  // V5-09 #85
  it('a lost acknowledgment leaves the publish unknown; the next step is reconcile, and a retry intent is refused', async () => {
    const c = await setup();
    await ready(c);
    expect((await intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: '@x/y@2.0.0', head: 'aaaaaaaa11' }))).ok).toBe(true);
    expect(st(c).mutations.find((m) => m.id === 'pub-1').status).toBe('unknown');
    expect(nextStep(st(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'pub-1', action: 'npm publish', target: '@x/y@2.0.0' }] });
    expect(await intendMutation(A(c, { id: 'pub-1', action: 'npm publish' }))).toEqual({ ok: false, reason: 'unreconciled-intent' });
    const rec = reconcile(st(c), { head: 'bbbbbbbb22' });
    expect(rec.mismatches[0]).toMatch(/pub-1 \(npm publish\) has an intent but no receipt; HEAD moved since the intent/);
    expect(rec.actions[0]).toMatch(/run ukit mission plan receipt pub-1 success\|absent/);
  });

  // V5-09 #85
  it('authoritative registry state already serving the version means never republish', async () => {
    const c = await setup();
    await ready(c);
    expect(publishDecision(st(c), { version: '2.0.0', registryVersion: '2.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    const rec = reconcile(st(c), { version: '2.0.0', registryVersion: '2.0.0' });
    expect(rec.actions.join('\n')).toMatch(/ukit mission plan release 2\.0\.0 --verified-ref <post-publish evidence> after post-publish verification; never republish/);
  });

  // V5-09 #407
  it('a pending result is observed through the receipt once; repeats are idempotent and never emit a second effect', async () => {
    const c = await setup();
    await ready(c);
    await intendMutation(A(c, { id: 'pub-2', action: 'npm publish' }));
    expect((await confirmMutation(A(c, { id: 'pub-2', outcome: 'success', ref: 'npm view 2.0.0' }))).ok).toBe(true);
    expect(await confirmMutation(A(c, { id: 'pub-2', outcome: 'success' }))).toEqual({ ok: true, duplicate: true });
    expect(await confirmMutation(A(c, { id: 'pub-2', outcome: 'absent' }))).toEqual({ ok: false, reason: 'already-success' });
    expect(await intendMutation(A(c, { id: 'pub-2', action: 'npm publish' }))).toEqual({ ok: false, reason: 'already-done' });
    expect(st(c).mutations.filter((m) => m.id === 'pub-2')).toHaveLength(1);
    expect(nextStep(st(c)).kind).not.toBe('reconcile-mutation');
  });

  // V5-09 #198
  it('required npm delivery stays open after a candidate change and an unreceipted publish intent', async () => {
    const c = await shipMission();
    await ready(c);
    await setCandidate(A(c, { id: 'c2', version: '2.0.1' }));
    let r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', unreceipted: null });
    await intendMutation(A(c, { id: 'pub-3', action: 'npm publish' }));
    r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    expect(r.verdict).toBe('not-closable');
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', unreceipted: 'pub-3' });
    expect(r.items.join('\n')).toMatch(/publish intent pub-3 is unreceipted .* before any retry/);
  });
});

describe('read-only reconciliation under STOP', () => {
  // V5-09 #207
  it('during an owner STOP the side effect is refused but plan reconcile and close-check still report', async () => {
    const c = await shipMission();
    await ready(c);
    await intendMutation(A(c, { id: 'pub-4', action: 'npm publish' }));
    await say(c, 'STOP');
    const g = await cli(c, 'guard', 'npm', 'publish');
    expect(g.code).toBe(1);
    expect(g.out).toMatch(/owner STOP is in effect/);
    const rec = await cli(c, 'plan', 'reconcile');
    expect(rec.out).toMatch(/mission plan mismatch: mutation pub-4 \(npm publish\) has an intent but no receipt/);
    const cc = await cli(c, 'close-check');
    expect(cc.code).toBe(1);
    expect(cc.out).toMatch(/standing owner STOP/);
    expect(cc.out).toMatch(/pub-4 is unreceipted/);
  });
});

describe('independent progress while authority is pending', () => {
  // V5-09 #424
  // V5-09 #454
  // V5-09 #470
  it('an independent milestone proceeds and completes while a grant job awaits the owner', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'verify docs' }, { id: 'M2', title: 'publish' }] }));
    await setCandidate(A(c, { id: 'c1', version: '2.0.0' }));
    await startJob(A(c, { jobId: 'grant-wait', kind: 'owner-grant', blocks: 'M2', candidate: 'c1' }));
    const n = nextStep(st(c));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toMatchObject({ milestone: 'M1' });
    await updateMilestone(A(c, { id: 'M1', status: 'done' }));
    expect(st(c).milestones.find((m) => m.id === 'M1').status).toBe('done');
    expect(nextStep(st(c)).ready).toBeUndefined();
    expect(publishDecision(st(c), { version: '2.0.0' }).decision).toBe('not-eligible');
  });

  // V5-09 #454
  it('a job without a milestone gate blocks independent work instead of guessing', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'verify docs' }, { id: 'M2', title: 'publish' }] }));
    await startJob(A(c, { jobId: 'any', kind: 'review' }));
    expect(nextStep(st(c)).ready).toBeUndefined();
  });
});

describe('exit authority', () => {
  const ledger = async (out) => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'w33ra-'));
    try {
      fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
      await recordExecutionReceipt({ projectRoot: root, payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 's', tool_input: { command: 'npx vitest run tests/a.test.js' }, tool_output: out }, harness: 'claude-code' });
      const l = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/exec-ledger/s.json'), 'utf8'));
      return l.receipts.find((x) => x.kind === 'verification');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  };
  // V5-09 #405
  it('a simulated log footer is not authentic exit authority; a real exit code wins over it', async () => {
    const fake = await ledger({ output: 'tests ran\nExit code: 0\nProcess exited with code 0' });
    expect(fake.exitCode).toBeUndefined();
    expect(fake.exitProof).toBeUndefined();
    const real = await ledger({ output: 'ok\nExit code: 0', exitCode: 2 });
    expect(real.exitCode).toBe(2);
    expect(real.success).toBe(false);
  });
});
