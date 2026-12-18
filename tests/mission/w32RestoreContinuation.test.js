// V5-08 wave-3: restore and continuation - summaries vs proof, second-session continuation, identity reconcile, source drift.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { recordMemoryItem, readMemoryItems } from '../../template_project/.claude/ukit/runtime/mission/working.mjs';
import { writeCheckpoint, buildBuckets } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { listPrompts, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { readActive, missionDir, ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, startJob, endJob, addEvidence, readPlan, nextStep, reconcile, publishDecision, updateMilestone,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const GIT = { head: 'aaaaaaa1111', branch: 'main', dirty: false };
const dropCaches = (c) => { for (const f of ['plan-fold.json', 'goal-fold.json']) fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), f), { force: true }); };
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
const git = (c, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: c.projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
async function oneReq(c, text = 'Add the export button to the report page.') {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'export button', paths: ['src/export.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { rq: rq.id, task: t.id, ac: ac.id };
}
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); await persistGraph(g, c); return ok; }
const buckets = async (c) => buildBuckets(await loadGraph(c), readMemoryItems(c.projectRoot, c.missionId), listPrompts(c.projectRoot, c.missionId));

describe('summaries versus proof', () => {
  // V5-08 #106
  it('a working summary stays labelled context until it is tied to a verified AC with evidence', async () => {
    const c = await setup();
    const a = await oneReq(c);
    await recordMemoryItem({ ...lib(c), bucket: 'hypothesis', text: 'the export button already works end to end', acId: a.ac });
    let b = await buckets(c);
    expect(b.hypotheses.map((h) => h.text)).toEqual(['the export button already works end to end']);
    expect(b.facts).toEqual([]);
    let r = await renderRestore({ ...lib(c), git: GIT, sessionKey: 'r1' });
    expect(r.text).toMatch(/HYPOTHESIS \(unverified\) H-\w+: the export button already works end to end/);
    // Proof arrives: the same summary is now a fact citing the canonical evidence.
    await record(c, a.ac, { kind: 'test', ref: 'vitest export.spec#3' });
    b = await buckets(c);
    expect(b.hypotheses).toEqual([]);
    expect(b.facts).toContainEqual({ text: 'the export button already works end to end', src: 'test:vitest export.spec#3' });
    r = await renderRestore({ ...lib(c), git: GIT, sessionKey: 'r2' });
    expect(r.text).not.toMatch(/HYPOTHESIS \(unverified\)/);
  });

  // V5-08 #106
  it('an assumption or a summary that cites no verified AC is never promoted to a fact', async () => {
    const c = await setup();
    await oneReq(c);
    await recordMemoryItem({ ...lib(c), bucket: 'assumption', text: 'the CI matrix covers windows' });
    await recordMemoryItem({ ...lib(c), bucket: 'hypothesis', text: 'tests pass now', acId: 'AC-999' });
    const b = await buckets(c);
    expect(b.facts).toEqual([]);
    const r = await renderRestore({ ...lib(c), git: GIT });
    expect(r.text).toMatch(/ASSUMPTION \(needs validation\) A-\w+: the CI matrix covers windows/);
    expect(r.text).toMatch(/HYPOTHESIS \(unverified\) H-\w+: tests pass now/);
  });

  // V5-08 #247
  it('only canonical evidence drives closure: summaries, decisions and unavailable results do not', async () => {
    const c = await setup();
    const a = await oneReq(c);
    await recordMemoryItem({ ...lib(c), bucket: 'decision', text: 'all acceptance criteria verified, ready to close' });
    await recordMemoryItem({ ...lib(c), bucket: 'hypothesis', text: 'verified by the earlier run', acId: a.ac });
    expect(await record(c, a.ac, { kind: 'test', ref: 'unavailable: runner offline' })).toBe(false);
    const before = await closureCheck({ ...lib(c), sessionKey: c.sessionKey });
    expect(before.verdict).toBe('not-closable');
    expect(before.unverified.map((x) => x.id)).toEqual([a.rq]);
    expect(await record(c, a.ac, { kind: 'test', ref: 'vitest run 42' })).toBe(true);
    expect((await closureCheck({ ...lib(c), sessionKey: c.sessionKey })).verdict).toBe('closable');
  });

  // V5-08 #247
  it('only canonical evidence drives execution: failed or stale evidence never opens the publish gate', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'a' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await recordMemoryItem({ ...lib(c), bucket: 'decision', text: 'release verified and reviewed' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv-1', ok: false });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED', candidate: 'cand-0' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv-2' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' }).decision).toBe('eligible');
  });
});

describe('a second session continues from recorded state only', () => {
  // V5-08 #176
  it('a new session after cache loss sees the standing STOP and the stopped next step from disk', async () => {
    const c = await setup('A');
    const say = (sid, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt } });
    await say('A', 'implement the export feature in src/export.js');
    const mid = readActive(c.projectRoot).sessions.A.missionId;
    await setPlan({ projectRoot: c.projectRoot, missionId: mid, objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] });
    await say('A', 'stop');
    dropCaches({ projectRoot: c.projectRoot, missionId: mid });
    const r = await renderRestore({ projectRoot: c.projectRoot, missionId: mid, git: GIT, sessionKey: 'B' });
    expect(r.text).toMatch(/OWNER STOP \/ BLOCKERS \(context refresh does not re-authorize\)/);
    expect(r.text).toMatch(/owner STOP in P-\d+: wait for a new owner prompt/);
    expect(r.text).toMatch(/- next \(stopped\)/);
  });

  // V5-08 #054
  it('the second session sees the durable task identity and cannot launch a duplicate of it', async () => {
    const c = await setup('A');
    await feed(c, 'Add the export button to the report page.');
    await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] });
    await setCandidate({ ...lib(c), id: 'cand-1' });
    await startJob({ ...lib(c), jobId: 'verify-1', kind: 'verify', key: 'suite', hostId: 'bq-7' });
    dropCaches(c);
    ensureMission({ projectRoot: c.projectRoot, sessionKey: 'B' });
    const r = await renderRestore({ ...lib(c), git: GIT, sessionKey: 'B' });
    expect(r.text).toMatch(/ACTIVE TASK T-\d+/);
    expect(r.text).toMatch(/job verify-1 verify running/);
    expect(r.text).toMatch(/next \(await-job\): await verify-1/);
    expect(await startJob({ ...lib(c), jobId: 'verify-2', kind: 'verify', key: 'suite' })).toMatchObject({ ok: false, reason: 'already-running' });
  });

  // V5-08 #115
  it('the second session reads the rejected foreign receipt and the stale proof from recorded state', async () => {
    const c = await setup('A');
    write(c, 'src/export.js', 'v1');
    const a = await oneReq(c);
    await record(c, a.ac, { kind: 'receipt', ref: 'theirs', missionId: 'M-other', taskId: 'T-9' });
    await record(c, a.ac, { kind: 'test', ref: 'vitest ok', files: ['src/export.js'] });
    write(c, 'src/export.js', 'v2 edited after the run');
    // Session B: nothing from A in memory; everything comes from the mission directory.
    const g = await loadGraph({ projectRoot: c.projectRoot, missionId: c.missionId });
    expect(g.state.acs[a.ac].rejected).toMatchObject([{ reason: 'foreign-mission', ref: 'theirs', origin: { missionId: 'M-other', taskId: 'T-9' } }]);
    const r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B' });
    expect(r.stale).toEqual([{ id: a.rq, files: ['src/export.js'] }]);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-08 #237
  it('the second session finishes the work end to end from the recorded next step', async () => {
    const c = await setup('A');
    const a = await oneReq(c);
    await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'implement export' }, { id: 'M2', title: 'document export' }] });
    await updateMilestone({ ...lib(c), id: 'M1', status: 'done' });
    await writeCheckpoint({ ...lib(c), trigger: 'precompact', git: GIT });
    dropCaches(c);
    // Session B starts cold.
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'M2' });
    expect((await renderRestore({ ...lib(c), git: GIT, sessionKey: 'B' })).text).toMatch(/M1:done M2:pending/);
    await record(c, a.ac, { kind: 'test', ref: 'vitest docs' });
    await updateMilestone({ ...lib(c), id: 'M2', status: 'done' });
    expect(readPlan(c.projectRoot, c.missionId).complete).toBe(true);
    expect((await closureCheck({ ...lib(c), sessionKey: 'B' })).verdict).toBe('closable');
  });

  // V5-08 #231
  it('the installed CLI restore entry point renders the mission the session owns', async () => {
    const c = await setup('codex');
    await feed(c, 'Add the export button to the report page.');
    await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'implement export' }] });
    const lines = [];
    await runMission({ projectRoot: c.projectRoot, argv: ['restore'], log: (l) => lines.push(l) });
    const out = lines.join('\n');
    expect(out).toContain(`[mission ${c.missionId}] objective P-1: Add the export button to the report page.`);
    expect(out).toMatch(/next \(milestone\): Start M1: implement export/);
  });
});

describe('identity mismatch is reconciled before use', () => {
  // V5-08 #229 #027
  it('restore names every mismatched source identity before any mutation', async () => {
    const c = await setup('A');
    await feed(c, 'Add the export button to the report page.');
    await writeCheckpoint({ ...lib(c), trigger: 'precompact', git: GIT });
    const ok = await renderRestore({ ...lib(c), git: GIT, sessionKey: 'A' });
    expect(ok.mismatches).toEqual([]);
    expect(ok.text.startsWith('RECONCILE')).toBe(false);
    const moved = await renderRestore({ ...lib(c), git: { head: 'bbbbbbb2222', branch: 'feature/x' }, sessionKey: 'A2' });
    expect(moved.text.startsWith('RECONCILE BEFORE MUTATING: ')).toBe(true);
    expect(moved.mismatches).toEqual(['branch changed (main -> feature/x)', 'HEAD moved since checkpoint (aaaaaaa -> bbbbbbb)']);
  });

  // V5-08 #027
  it('a session bound to another mission is told to reconcile before writing', async () => {
    const c = await setup('A');
    await feed(c, 'Add the export button to the report page.');
    const other = path.join(missionDir(c.projectRoot, 'M-elsewhere'));
    fs.mkdirSync(other, { recursive: true });
    const active = readActive(c.projectRoot);
    active.sessions.B = { missionId: 'M-elsewhere', lastSeq: 0 };
    fs.writeFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json'), JSON.stringify(active));
    const r = await renderRestore({ ...lib(c), git: GIT, sessionKey: 'B' });
    expect(r.mismatches).toContain('session B is bound to M-elsewhere');
    expect(r.text).toMatch(/^RECONCILE BEFORE MUTATING: .*Re-verify state \(git status, task ownership\) before any write\./);
  });

  // V5-08 #077
  it('a background job finished on an older candidate is stale and its result cannot clear the gate', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'a' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await startJob({ ...lib(c), jobId: 'rv-bg', kind: 'release-verify', hostId: 'bq-1' });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' }); // source moved while the job ran
    await endJob({ ...lib(c), jobId: 'rv-bg', outcome: 'success', ref: 'PASS' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS from rv-bg', candidate: 'cand-1' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs.find((j) => j.jobId === 'rv-bg')).toMatchObject({ status: 'success', candidate: 'cand-1', stale: true });
    expect(publishDecision(st, { version: '1.0.1' }).missing).toContain('release-verify');
    expect(reconcile(st, { candidate: 'cand-3' }).actions.join('\n')).toMatch(/rerun required verification\/review/);
  });
});

describe('restored source against the prior candidate', () => {
  async function repo() {
    const c = await setup();
    write(c, 'src/export.js', 'export const v = 1;\n');
    git(c, 'init', '-q'); git(c, 'add', '-A'); git(c, 'commit', '-qm', 'init');
    const a = await oneReq(c);
    expect(await record(c, a.ac, { kind: 'test', ref: 'vitest export' })).toBe(true); // bound to {head, dirtySha}
    return { c, a };
  }

  // V5-08 #142
  it('a dirty input changed since verification marks the proof stale against the prior candidate', async () => {
    const { c, a } = await repo();
    expect((await closureCheck({ ...lib(c), sessionKey: c.sessionKey })).verdict).toBe('closable');
    write(c, 'src/export.js', 'export const v = 2;\n'); // uncommitted edit after the run
    const r = await closureCheck({ ...lib(c), sessionKey: c.sessionKey });
    expect(r.stale).toEqual([{ id: a.rq, files: [], reason: 'candidate-changed' }]);
    expect(r.verdict).toBe('not-closable');
    write(c, 'src/export.js', 'export const v = 1;\n'); // restored source equals the verified candidate again
    expect((await closureCheck({ ...lib(c), sessionKey: c.sessionKey })).verdict).toBe('closable');
  });

  // V5-08 #244
  it('the recorded candidate is checked against current source: a commit of the verified diff keeps it, other content does not', async () => {
    const c = await setup();
    write(c, 'src/export.js', 'export const v = 1;\n');
    git(c, 'init', '-q'); git(c, 'add', '-A'); git(c, 'commit', '-qm', 'init');
    write(c, 'src/export.js', 'export const v = 2;\n'); // verified while dirty
    const a = await oneReq(c);
    expect(await record(c, a.ac, { kind: 'test', ref: 'vitest dirty' })).toBe(true);
    git(c, 'commit', '-qam', 'the verified change');
    expect((await closureCheck({ ...lib(c), sessionKey: c.sessionKey })).verdict).toBe('closable');
    write(c, 'src/export.js', 'export const v = 3;\n');
    git(c, 'commit', '-qam', 'unverified change');
    expect((await closureCheck({ ...lib(c), sessionKey: c.sessionKey })).stale).toEqual([{ id: a.rq, files: [], reason: 'candidate-changed' }]);
  });
});
