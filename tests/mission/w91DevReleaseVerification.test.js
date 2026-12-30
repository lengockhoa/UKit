// @test-size medium
// V5-15 developer and release verification (wave 9): unchanged evidence is reused while a changed file reopens only its own
// requirement, foreign or unavailable receipts never verify, the audit links each requirement to the exact observed ref,
// and genuine delivery obligations stay open with their precise outstanding prerequisite.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { setPlan, intendMutation, confirmMutation, recordRelease, setPlanBlocker } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const write = (c, rel, body) => { const p = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };

async function two() {
  const c = await setup('s1');
  write(c, 'src/totals.js', 'export const round = (x) => Math.round(x);\n');
  write(c, 'src/export.js', 'export const csv = () => "";\n');
  await feed(c, 'Fix the rounding bug in src/totals.js.');
  await feed(c, 'Add a CSV export in src/export.js.');
  const g = await loadGraph(c);
  const reqOf = (file) => Object.values(g.state.reqs).find((r) => r.text.includes(file));
  const acOf = (req) => Object.values(g.state.acs).find((a) => a.reqId === req.id);
  c.rTotals = reqOf('src/totals.js'); c.rExport = reqOf('src/export.js');
  c.acTotals = acOf(c.rTotals); c.acExport = acOf(c.rExport);
  return c;
}
async function verify(c, acId, ev) {
  const g = await loadGraph(c);
  const ok = g.recordEvidence(acId, ev);
  const rejection = g.lastRejection;
  await persistGraph(g, c);
  return { ok, rejection };
}

describe('V5-15 evidence reuse and invalidation', () => {
  // V5-15 #188 #184
  it('a change to one file reopens only its own requirement and keeps unchanged evidence for the other', async () => {
    const c = await two();
    await verify(c, c.acTotals.id, { kind: 'test', ref: 'vitest tests/totals.test.js', files: ['src/totals.js'] });
    await verify(c, c.acExport.id, { kind: 'test', ref: 'vitest tests/export.test.js', files: ['src/export.js'] });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/totals.js', 'export const round = (x) => Math.round(x * 100) / 100;\n');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: c.rTotals.id, files: ['src/totals.js'] }]);
    expect(r.audit.find((a) => a.id === c.rExport.id).outcome).toBe('satisfied');
    expect(r.items).toContain(`${c.rTotals.id}: stale evidence (src/totals.js)`);
  });

  // V5-15 #198 #196
  it('after the corrective change the CLI verify all re-targets only the stale AC and the mission closes again', async () => {
    const c = await two();
    await verify(c, c.acTotals.id, { kind: 'test', ref: 'run-1', files: ['src/totals.js'] });
    await verify(c, c.acExport.id, { kind: 'test', ref: 'run-1', files: ['src/export.js'] });
    write(c, 'src/totals.js', 'export const round = (x) => +x.toFixed(2);\n');
    const v = await cli(c, 'verify', 'all', 'test', 'true # run-2', '--run', '--files', 'src/totals.js');
    expect(v.out).toBe(`[UKit] mission: verified ${c.acTotals.id} by test true # run-2`);
    expect((await check(c)).verdict).toBe('closable');
  });
});

describe('V5-15 source identity and provenance', () => {
  // V5-15 #199
  it('a receipt minted under another mission or for another task is rejected and recorded with its true origin', async () => {
    const c = await two();
    expect(await verify(c, c.acTotals.id, { kind: 'test', ref: 'r', missionId: 'M-other' })).toEqual({ ok: false, rejection: 'foreign-mission' });
    expect(await verify(c, c.acTotals.id, { kind: 'test', ref: 'r', taskId: c.acExport.taskId })).toEqual({ ok: false, rejection: 'foreign-task' });
    const ac = (await loadGraph(c)).state.acs[c.acTotals.id];
    expect(ac.status).not.toBe('verified');
    expect(ac.rejected.map((x) => x.reason)).toEqual(['foreign-mission', 'foreign-task']);
    expect(ac.rejected[0].origin).toEqual({ missionId: 'M-other' });
  });

  // V5-15 #191
  it('accepted evidence keeps distinct job, worktree, task revision and file hash provenance', async () => {
    const c = await two();
    await verify(c, c.acTotals.id, { kind: 'test', ref: 'vitest totals', files: ['src/totals.js'], jobId: 'job-7', worktree: '/wt/a' });
    const ev = (await loadGraph(c)).state.acs[c.acTotals.id].evidence[0];
    expect(ev).toMatchObject({ kind: 'test', ref: 'vitest totals', jobId: 'job-7', worktree: '/wt/a', taskRevision: 1, missionId: c.missionId, files: ['src/totals.js'] });
    expect(ev.hashes['src/totals.js']).toMatch(/^[0-9a-f]{40}$/);
  });

  // V5-15 #390
  it('a result recorded as unavailable or UNKNOWN is the absence of evidence and leaves the requirement open', async () => {
    const c = await two();
    expect(await verify(c, c.acTotals.id, { kind: 'test', ref: 'UNKNOWN' })).toEqual({ ok: false, rejection: 'unavailable-evidence' });
    expect(await verify(c, c.acTotals.id, { kind: 'test', ref: 'unavailable: gateway timeout' })).toEqual({ ok: false, rejection: 'unavailable-evidence' });
    expect((await check(c)).unverified.map((u) => u.id)).toContain(c.rTotals.id);
  });

  // V5-15 #189 #400
  it('the final audit links each requirement to the exact AC, kind and observed ref that establish it', async () => {
    const c = await two();
    await verify(c, c.acTotals.id, { kind: 'test', ref: 'yarn vitest run tests/totals.test.js (3 passed)' });
    const r = await check(c);
    expect(r.audit.find((a) => a.id === c.rTotals.id)).toEqual({ id: c.rTotals.id, promptId: c.rTotals.promptId, outcome: 'satisfied', results: [{ acId: c.acTotals.id, kind: 'test', ref: 'yarn vitest run tests/totals.test.js (3 passed)', taskRevision: 1 }] });
    expect(r.audit.find((a) => a.id === c.rExport.id)).toMatchObject({ outcome: 'unverified', results: [] });
  });
});

describe('V5-15 genuine delivery obligations and hand-off', () => {
  async function ship() {
    const c = await setup('s1');
    await feed(c, 'Fix the rounding bug in src/totals.js and publish the fix to npm with a consumer install test.');
    const g = await loadGraph(c);
    for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest totals' });
    await persistGraph(g, c);
    c.req = Object.values(g.state.reqs)[0];
    await setPlan(A(c, { objective: 'ship rounding fix', milestones: [{ id: 'M1', title: 'fix' }] }));
    return c;
  }

  // V5-15 #192
  it('an unreceipted publish intent blocks a retry and names the reconcile step that must happen first', async () => {
    const c = await ship();
    await intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: '1.4.1' }));
    expect(await intendMutation(A(c, { id: 'pub-1', action: 'npm publish' }))).toEqual({ ok: false, reason: 'unreconciled-intent' });
    const r = await check(c);
    expect(r.release).toEqual({ code: 'release-receipt-missing', requirement: c.req.id, unreceipted: 'pub-1' });
    expect(r.items.join('\n')).toContain('publish intent pub-1 is unreceipted (outcome unknown); reconcile the registry (npm view), then run ukit mission plan receipt pub-1 success|absent before any retry');
  });

  // V5-15 #395 #387
  it('package proof alone does not close a publish requirement; registry proof then consumer proof are each named as missing', async () => {
    const c = await ship();
    await intendMutation(A(c, { id: 'pub-1', action: 'npm publish' }));
    await confirmMutation(A(c, { id: 'pub-1', outcome: 'success', ref: 'npm publish 1.4.1' }));
    expect((await check(c)).release).toEqual({ code: 'release-registry-proof-missing', requirement: c.req.id, missing: ['registry'] });
    await recordRelease(A(c, { version: '1.4.1', verifiedRef: 'npm view pkg version = 1.4.1' }));
    expect((await check(c)).release).toEqual({ code: 'release-consumer-proof-missing', requirement: c.req.id, missing: ['consumer'] });
    await recordRelease(A(c, { version: '1.4.1', consumerRef: 'ukit update in /tmp/consumer -> 1.4.1' }));
    const r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });

  // V5-15 #394
  it('a registry record without consumer resolution is not treated as installed-consumer evidence', async () => {
    const c = await ship();
    await recordRelease(A(c, { version: '1.4.1', verifiedRef: 'post-publish verify' }));
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.items).toContain(`release-consumer-proof-missing: ${c.req.id}: registry proof recorded but no consumer install/update proof; record consumerRef via ukit mission plan release <version> --consumer-ref <ref>`);
  });

  // V5-15 #200
  it('a blocked hand-off names its cause and the exact resume prerequisite for the next caller', async () => {
    const c = await ship();
    await setPlanBlocker(A(c, { id: 'npm-auth', cause: 'npm token missing', prerequisite: 'owner runs npm login' }));
    const out = await cli(c, 'close-check');
    expect(out.code).toBe(1);
    expect(out.out).toContain('plan blocker npm-auth: npm token missing; resume when: owner runs npm login');
  });
});
