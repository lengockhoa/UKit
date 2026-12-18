// @test-size medium
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { setPlan, setPlanBlocker } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (c, rel, body) => { const p = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
async function one(text = 'Fix the rounding bug in src/totals.js.') {
  const c = await setup('s1');
  write(c, 'src/totals.js', 'export const round = (x) => Math.round(x);\n');
  await feed(c, text);
  const g = await loadGraph(c);
  c.ac = Object.values(g.state.acs)[0];
  c.req = Object.values(g.state.reqs)[0];
  return c;
}
async function record(c, ev, acId = c.ac.id) {
  const g = await loadGraph(c);
  const ok = g.recordEvidence(acId, ev);
  const rejection = g.lastRejection;
  await persistGraph(g, c);
  return { ok, rejection };
}
const acOf = async (c, id = c.ac.id) => (await loadGraph(c)).state.acs[id];

describe('V5-15 proof is invalidated by a candidate, requirement or environment change', () => {
  // V5-15 #228
  it('a candidate change reopens the requirement with reason candidate-changed', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: 'run-1', candidate: { head: 'aaaa', dirtySha: 'bbbb' } });
    const r = await check(c);
    expect(r.stale).toEqual([{ id: c.req.id, files: [], reason: 'candidate-changed' }]);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-15 #228
  it('an environment change reopens the requirement with reason environment-changed', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: 'run-1', candidate: { head: null, dirtySha: null }, env: { platform: 'plan9', arch: 'riscv' } });
    expect((await check(c)).stale).toEqual([{ id: c.req.id, files: [], reason: 'environment-changed' }]);
  });

  // V5-15 #228 #291
  it('a requirement change (steering bumps the task revision) marks the old proof stale and the requirement unverified', async () => {
    const c = await setup('s1');
    const send = (prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: 's1', ukit_harness: 'codex' } });
    await send('Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.');
    const g0 = await loadGraph(c);
    const ac = Object.values(g0.state.acs)[0];
    await record(c, { kind: 'test', ref: 'run-1', candidate: { head: null, dirtySha: null } }, ac.id);
    expect((await check(c)).stale).toEqual([]);
    await send('Update the CSV export on the reports page to use semicolons.');
    const r = await check(c);
    expect((await acOf(c, ac.id)).status).toBe('stale');
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified.map((u) => u.id)).toContain((await acOf(c, ac.id)).reqId);
  });

  // V5-15 #228 #291
  it('unchanged candidate, environment and requirement keep the proof valid', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: 'run-1', candidate: { head: null, dirtySha: null } });
    const r = await check(c);
    expect(r.stale).toEqual([]);
    expect(r.verdict).toBe('closable');
  });

  // V5-15 #312
  it('after a corrective change a replayed ref is not reused; only a new check closes the requirement again', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: 'run-1', files: ['src/totals.js'] });
    write(c, 'src/totals.js', 'export const round = (x) => +x.toFixed(2);\n');
    expect((await check(c)).stale[0].files).toEqual(['src/totals.js']);
    await record(c, { kind: 'test', ref: 'run-1', files: ['src/totals.js'] });
    expect((await check(c)).verdict).toBe('not-closable');
    await record(c, { kind: 'test', ref: 'run-2', files: ['src/totals.js'] });
    expect((await check(c)).verdict).toBe('closable');
  });
});

describe('V5-15 an accepted observation captures candidate, environment, inputs and result', () => {
  // V5-15 #253 #299 #428
  it('the stored record carries candidate, platform and arch, bound file hashes, kind, ref and timestamp', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: 'vitest tests/totals.test.js', files: ['src/totals.js'], candidate: { head: 'h1', dirtySha: 'd1' } });
    const ev = (await acOf(c)).evidence[0];
    expect(ev).toMatchObject({ kind: 'test', ref: 'vitest tests/totals.test.js', candidate: { head: 'h1', dirtySha: 'd1' }, env: { platform: process.platform, arch: process.arch }, files: ['src/totals.js'], taskId: c.ac.taskId });
    expect(ev.hashes['src/totals.js']).toMatch(/^[0-9a-f]{40}$/);
    expect(ev.ts).toBeGreaterThan(0);
    expect((await acOf(c)).status).toBe('verified');
  });
});

describe('V5-15 only authentic observations count, and gaps stay visible', () => {
  // V5-15 #250 #292 #296
  it('an UNKNOWN or unavailable result is never recorded as a pass and the requirement stays unverified', async () => {
    const c = await one();
    for (const ref of ['UNKNOWN', 'unavailable: live host', 'Unknown: needs gateway']) {
      expect(await record(c, { kind: 'test', ref })).toEqual({ ok: false, rejection: 'unavailable-evidence' });
    }
    expect((await acOf(c)).evidence || []).toEqual([]);
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified).toEqual([{ id: c.req.id, reason: 'unverified-ac' }]);
  });

  // V5-15 #250 #296
  it('the missing observation stays open with its exact prerequisite as the resume condition', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: 'UNKNOWN' });
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'o', milestones: [{ id: 'm1' }] });
    await setPlanBlocker({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'live', cause: 'no authentic live-host run', prerequisite: 'run the check on the live host and record its ref' });
    const r = await check(c);
    expect(r.items).toContain(`${c.req.id}: no verified AC evidence`);
    expect(r.items).toContain('plan blocker live: no authentic live-host run; resume when: run the check on the live host and record its ref');
  });

  // V5-15 #258 #433
  it('logs, plans and predictions are not evidence kinds and never verify a requirement', async () => {
    const c = await one();
    for (const kind of ['log', 'plan', 'prediction', 'summary']) expect((await record(c, { kind, ref: 'something' })).ok).toBe(false);
    expect(await record(c, { kind: 'test', ref: '' })).toMatchObject({ ok: false });
    expect((await acOf(c)).status).not.toBe('verified');
    expect((await check(c)).verdict).toBe('not-closable');
  });
});

describe('V5-15 partial implementation is caught by a discriminating condition', () => {
  async function two() {
    const c = await setup('s1');
    write(c, 'src/a.js', 'a\n'); write(c, 'src/b.js', 'b\n');
    await feed(c, 'Fix the rounding bug in src/a.js.');
    await feed(c, 'Add a CSV export in src/b.js.');
    const g = await loadGraph(c);
    c.reqs = Object.values(g.state.reqs);
    c.acs = Object.values(g.state.acs);
    return c;
  }

  // V5-15 #256 #431
  it('verifying one of two requirements is not closable and names exactly the unverified one', async () => {
    const c = await two();
    await record(c, { kind: 'test', ref: 'r-a', files: ['src/a.js'] }, c.acs[0].id);
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.unverified.map((u) => u.id)).toEqual([c.acs[1].reqId]);
    await record(c, { kind: 'test', ref: 'r-b', files: ['src/b.js'] }, c.acs[1].id);
    expect((await check(c)).verdict).toBe('closable');
  });

  // V5-15 #255 #278 #430
  it('a task with two acceptance checks is not verified until both are, and closure follows the task', async () => {
    const c = await one('Fix the rounding bug in src/totals.js.');
    let g = await loadGraph(c);
    const taskId = c.ac.taskId;
    g.addAc({ taskId, reqId: c.req.id, text: 'second acceptance check' });
    await persistGraph(g, c);
    g = await loadGraph(c);
    const acIds = g.state.tasks[taskId].acIds;
    expect(acIds).toHaveLength(2);
    await record(c, { kind: 'test', ref: 'r1' }, acIds[0]);
    expect((await loadGraph(c)).state.tasks[taskId].status).not.toBe('verified');
    expect((await check(c)).verdict).toBe('not-closable');
    await record(c, { kind: 'test', ref: 'r2' }, acIds[1]);
    expect((await loadGraph(c)).state.tasks[taskId].status).toBe('verified');
  });
});
