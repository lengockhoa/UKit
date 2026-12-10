// V5-14 wave 6: release guard validates before the effect, hands off the exact outstanding prerequisite,
// reacts to a candidate change between decision and execution, and concurrent answers consume a choice once.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, readPlan, guardCommand, publishDecision, explainMissing, nextStep, intendMutation, confirmMutation, setPlanBlocker, recordRelease,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { proposeConfirmation, readPendingConfirmation, confirmationFile } from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';

afterEach(cleanRoots);
const GATES = ['release-verify', 'review', 'release-grant'];
async function ready(c) {
  await setPlan({ ...c, objective: 'ship', releaseGates: GATES, milestones: [{ id: 'pub', title: 'publish' }] });
  await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
  await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-1' });
  await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-1' });
}
const st = (c) => readPlan(c.projectRoot, c.missionId);

describe('V5-14 validation happens before the downstream effect', () => {
  // V5-14 #157 #139
  it('npm publish is refused before it runs and the refusal names the exact missing prerequisite', async () => {
    const c = await setup('codex');
    await ready(c);
    const g = guardCommand('npm publish', { st: st(c) });
    expect(g).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', missing: ['release-grant'] });
    expect(explainMissing(st(c), { version: '2.0.0' })).toEqual(['release-grant: none recorded']);
    await grantRelease({ ...c, version: '2.0.0', candidate: 'cand-1' });
    expect(guardCommand('npm publish', { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
  });
  // V5-14 #233
  it('a candidate change between the grant decision and the publish makes the same command refused again', async () => {
    const c = await setup('codex');
    await ready(c);
    await grantRelease({ ...c, version: '2.0.0', candidate: 'cand-1' });
    expect(guardCommand('npm publish', { st: st(c) }).allowed).toBe(true);
    await setCandidate({ ...c, id: 'cand-2', version: '2.0.0' });
    const g = guardCommand('npm publish', { st: st(c) });
    expect(g).toMatchObject({ allowed: false, reason: 'release-gate' });
    expect(g.missing.sort()).toEqual(GATES.slice().sort());
  });
  // V5-14 #233 #157
  it('an owner STOP recorded after the grant refuses the publish and git side effects without touching the grant', async () => {
    const c = await setup('codex');
    await ready(c);
    await grantRelease({ ...c, version: '2.0.0', candidate: 'cand-1' });
    const stopped = { ...st(c), ownerStop: { promptId: 'p9' } };
    expect(guardCommand('git push origin main', { st: stopped })).toMatchObject({ allowed: false, kind: 'git', reason: 'owner-stop' });
    expect(guardCommand('npm publish', { st: stopped })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect(st(c).evidence.some((e) => e.kind === 'release-grant' && !e.stale)).toBe(true);
  });
  // V5-14 #149
  it('input failure semantics stay exact: invalid grant, evidence and decision inputs return ok false invalid', async () => {
    const c = await setup('codex');
    await ready(c);
    expect(await grantRelease({ ...c, version: '' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await addEvidence({ ...c, kind: '', ref: 'x' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await setPlanBlocker({ ...c, id: 'b', cause: '' })).toEqual({ ok: false, reason: 'invalid' });
    expect(guardCommand('echo hi', { st: st(c) })).toEqual({ allowed: true, kind: null });
  });
  // V5-14 #136
  it('an operation guarded by intent and receipt is never run twice and an unreconciled intent is reported', async () => {
    const c = await setup('codex');
    await ready(c);
    expect((await intendMutation({ ...c, id: 'pub1', action: 'npm publish' })).ok).toBe(true);
    expect(await intendMutation({ ...c, id: 'pub1', action: 'npm publish' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect(nextStep(st(c)).kind).toBe('reconcile-mutation');
    await confirmMutation({ ...c, id: 'pub1', outcome: 'success', ref: 'npm@2.0.0' });
    expect(await intendMutation({ ...c, id: 'pub1', action: 'npm publish' })).toEqual({ ok: false, reason: 'already-done' });
  });
  // V5-14 #139 #200
  it('a published but unverified release hands the next caller the single outstanding prerequisite', async () => {
    const c = await setup('codex');
    await ready(c);
    await grantRelease({ ...c, version: '2.0.0', candidate: 'cand-1' });
    expect(publishDecision(st(c), { version: '2.0.0' }).decision).toBe('eligible');
    await recordRelease({ ...c, version: '2.0.0', integrity: 'sha512-x' });
    expect(publishDecision(st(c), { version: '2.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    await recordRelease({ ...c, version: '2.0.0', verifiedRef: 'verify-release' });
    expect(publishDecision(st(c), { version: '2.0.0' })).toEqual({ decision: 'already-published', missing: [] });
  });
});

describe('V5-14 concurrent owner answers consume a choice exactly once', () => {
  const CLI = path.resolve('template_project/.claude/ukit/runtime/pending-confirmation.mjs');
  const run = (root, reply) => new Promise((resolve) => {
    const env = { ...process.env }; for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'OMP_SESSION_ID', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'UKIT_HARNESS', 'CLAUDE_PROJECT_DIR']) delete env[k];
    const p = spawn(process.execPath, [CLI, 'answer', '--reply', reply, '--session', 's1', '--root', root], { cwd: root, env });
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.on('close', () => resolve(JSON.parse(out.trim().split('\n').pop())));
  });
  // V5-14 #136 #197
  it('two simultaneous answers to one proposal: exactly one is applied and the other finds nothing pending', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w66-race-')));
    try {
      proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'migrate', impact: 'schema', options: [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }] });
      const [r1, r2] = await Promise.all([run(root, '1'), run(root, '2')]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual(['none', 'selected']);
      const stored = JSON.parse(fs.readFileSync(confirmationFile(root, 's1'), 'utf8'));
      expect(stored.status).toBe('selected');
      expect(['a', 'b']).toContain(stored.selectedOption);
      expect(stored.consumedBy).toMatch(/^[0-9a-f]{16}$/);
      expect(readPendingConfirmation(root, 's1')).toBeNull();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
