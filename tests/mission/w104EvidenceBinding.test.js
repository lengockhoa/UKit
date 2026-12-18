// @test-size medium
// V5-10 wave-10: evidence is bound to candidate, files, task revision and origin; a receipt is accepted once, goes stale when inputs change,
// and the closure audit traces every result back to its requirement, prompt and revision.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const git = (c, ...args) => execFileSync('git', args, { cwd: c.projectRoot, stdio: 'ignore' });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

async function repoWithReq(text = 'Add the CSV export to the reports page.') {
  const c = await setup();
  git(c, 'init', '-q'); git(c, 'config', 'user.email', 'a@b.c'); git(c, 'config', 'user.name', 'n');
  fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
  fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'one\n');
  git(c, 'add', '-A'); git(c, 'commit', '-qm', 'init');
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { c, rq, t, ac, promptId: r.prompt.promptId };
}
async function record(c, acId, ev) {
  const g = await loadGraph(c);
  const ok = g.recordEvidence(acId, { kind: 'test', ...ev });
  const rejection = g.lastRejection;
  await persistGraph(g, c);
  return { ok, rejection, g };
}

describe('a receipt binds to what it ran against', () => {
  // V5-10 #253 #428
  it('the stored evidence keeps the candidate head, the file content hashes, the task id and revision, and a timestamp', async () => {
    const { c, ac } = await repoWithReq();
    const { ok } = await record(c, ac.id, { ref: 'vitest#1 PASS', files: ['src/a.js'] });
    expect(ok).toBe(true);
    const ev = (await loadGraph(c)).state.acs[ac.id].evidence[0];
    expect(ev).toMatchObject({ kind: 'test', ref: 'vitest#1 PASS', taskId: 'T-1', taskRevision: 1, files: ['src/a.js'] });
    expect(ev.hashes['src/a.js']).toMatch(/^[0-9a-f]{40}$/);
    expect(ev.candidate.head).toMatch(/^[0-9a-f]{40}$/);
    expect(Number.isFinite(ev.ts)).toBe(true);
  });
  // V5-10 #261
  it('the same receipt delivered twice is credited once', async () => {
    const { c, ac } = await repoWithReq();
    await record(c, ac.id, { ref: 'vitest#1 PASS' });
    const again = await record(c, ac.id, { ref: 'vitest#1 PASS' });
    expect(again.ok).toBe(true);
    expect((await loadGraph(c)).state.acs[ac.id].evidence).toHaveLength(1);
  });
  // V5-10 #376
  it('a receipt issued for another task or another mission is rejected and kept as a rejection with its origin', async () => {
    const { c, ac } = await repoWithReq();
    const foreignTask = await record(c, ac.id, { ref: 'x PASS', taskId: 'T-99' });
    expect(foreignTask).toMatchObject({ ok: false, rejection: 'foreign-task' });
    const foreignMission = await record(c, ac.id, { ref: 'y PASS', missionId: 'other-mission' });
    expect(foreignMission).toMatchObject({ ok: false, rejection: 'foreign-mission' });
    const st = (await loadGraph(c)).state.acs[ac.id];
    expect(st.status).not.toBe('verified');
    expect(st.rejected.map((r) => r.reason)).toEqual(['foreign-task', 'foreign-mission']);
    expect(st.rejected[0].origin).toMatchObject({ taskId: 'T-99' });
  });
  // V5-10 #354 #376
  it('an UNKNOWN or unavailable result is never accepted as proof', async () => {
    const { c, ac } = await repoWithReq();
    for (const ref of ['UNKNOWN', 'unavailable: gateway down', ' Unknown ']) {
      expect(await record(c, ac.id, { ref })).toMatchObject({ ok: false, rejection: 'unavailable-evidence' });
    }
    expect((await loadGraph(c)).state.acs[ac.id].status).not.toBe('verified');
  });
});

describe('a changed input invalidates earlier proof', () => {
  // V5-10 #268 #228
  it('editing a bound file after the receipt makes the requirement stale in the closure check, naming the file', async () => {
    const { c, ac, rq } = await repoWithReq();
    await record(c, ac.id, { ref: 'vitest#1 PASS', files: ['src/a.js'] });
    const fresh = await check(c);
    expect(fresh.requirements.satisfied).toBe(1);
    expect(fresh.stale).toEqual([]);
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'two\n');
    const stale = await check(c);
    expect(stale.requirements.satisfied).toBe(0);
    expect(stale.stale).toEqual([{ id: rq.id, files: ['src/a.js'] }]);
    expect(stale.audit.find((a) => a.id === rq.id)).toMatchObject({ outcome: 'stale', results: [] });
  });
  // V5-10 #268 #228
  it('restoring the exact bound content makes the same receipt current again', async () => {
    const { c, ac } = await repoWithReq();
    await record(c, ac.id, { ref: 'vitest#1 PASS', files: ['src/a.js'] });
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'two\n');
    expect((await check(c)).stale).toHaveLength(1);
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'one\n');
    expect((await check(c)).stale).toEqual([]);
  });
  // V5-10 #228
  it('evidence without file binding goes stale when the candidate changes and is flagged as unbound until then', async () => {
    const { c, ac, rq } = await repoWithReq();
    await record(c, ac.id, { ref: 'vitest#1 PASS' });
    const bound = await check(c);
    expect(bound.candidateUnbound).toEqual([ac.id]);
    expect(bound.stale).toEqual([]);
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'changed\n');
    const after = await check(c);
    expect(after.stale).toEqual([{ id: rq.id, files: [], reason: 'candidate-changed' }]);
  });
  // V5-10 #228
  it('committing the exact verified diff keeps unbound evidence current (same content under a new head)', async () => {
    const { c, ac } = await repoWithReq();
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'changed\n');
    await record(c, ac.id, { ref: 'vitest#2 PASS' });
    expect((await check(c)).stale).toEqual([]);
    git(c, 'add', 'src'); git(c, 'commit', '-qm', 'land');
    expect((await check(c)).stale).toEqual([]);
  });
});

describe('the final audit traces every result', () => {
  // V5-10 #223 #354 #372
  it('each satisfied requirement lists its prompt, the AC, the receipt reference and the task revision that produced it', async () => {
    const { c, ac, rq, promptId } = await repoWithReq();
    await record(c, ac.id, { ref: 'vitest#1 PASS', files: ['src/a.js'] });
    const rep = await check(c);
    expect(rep.audit).toEqual([{ id: rq.id, promptId, outcome: 'satisfied', results: [{ acId: ac.id, kind: 'test', ref: 'vitest#1 PASS', taskRevision: 1 }] }]);
    expect(rep.verdict).not.toBe('closable-with-open-work');
  });
  // V5-10 #223 #228
  it('evidence minted for an earlier task revision stops counting once steering bumps the revision', async () => {
    const { c, ac, rq } = await repoWithReq();
    await record(c, ac.id, { ref: 'vitest#1 PASS', files: ['src/a.js'] });
    const g = await loadGraph(c);
    const t = g.state.tasks['T-1'];
    g.state.tasks['T-1'] = { ...t, revision: 2 };
    await persistGraph(g, c);
    const rep = await check(c);
    expect(rep.requirements.satisfied).toBe(0);
    expect(rep.stale.find((s) => s.id === rq.id)).toMatchObject({ reason: 'revision-changed' });
  });
});
