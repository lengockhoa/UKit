// Wave 3 (N=3) V5-10: receipts and checks reach the actual closure decision - foreign/stale/mismatched receipts never close,
// drift reopens only what it touches, exit observations stay distinct, and every remaining condition names cause and resume trigger.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordPrompt, getPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, setPlanBlocker, readPlan, nextStep, renderPlan, publishDecision, explainMissing, guardCommand,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
// b30: job origins on receipts are existence-checked, so the pinned job ids are recorded as real jobs first.
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, argv, sessionKey = c.sessionKey) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey }); return lines.join('\n'); };
const write = (c, rel, body) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, rel)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, rel), body); };
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });

// one prompt -> one requirement with one task + AC
async function req(c, text, { paths = ['src/a.js'] } = {}) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: text.slice(0, 40) });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { rq, t, ac };
}
async function evidence(c, acId, ev) {
  const g = await loadGraph(c);
  const ok = g.recordEvidence(acId, ev);
  const why = g.lastRejection;
  await persistGraph(g, c);
  return { ok, why };
}

const MASTER = () => `Implement the reporting export in src/export.js.\n\n${Array.from({ length: 5000 }, (_, i) => `word${i}`).join(' ')}\n\nAppendix A (binding):\n- The CSV export must include a header row with column names.\n`;

describe('binding appendix requirement through the installed evaluator', () => {
  // V5-10 #422
  it('a long master keeps its exact appendix requirement, sourced from the full stored prompt', async () => {
    const c = await setup('s1');
    await say(c, MASTER());
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    const g = await loadGraph(c);
    const app = Object.values(g.state.reqs).find((r) => /header row/.test(r.text));
    expect(app.text).toBe('The CSV export must include a header row with column names');
    const p = getPrompt(c.projectRoot, c.missionId, app.promptId);
    expect(p.fullRef).toMatch(/^prompts\/P-\d+\.txt$/);
    expect(g.tasksForReq(app.id)).toHaveLength(1);
  });

  // V5-10 #21
  // V5-10 #500
  it('a foreign and then a stale receipt for the appendix requirement both end in a not-closable close-check; a current receipt closes', async () => {
    const c = await setup('s1');
    write(c, 'src/export.js', 'export const header = true;\n');
    await say(c, MASTER());
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    const g = await loadGraph(c);
    const app = Object.values(g.state.reqs).find((r) => /header row/.test(r.text));
    const appAc = Object.values(g.state.acs).find((a) => a.reqId === app.id).id;
    for (const ac of Object.values(g.state.acs)) if (ac.id !== appAc) g.recordEvidence(ac.id, { kind: 'test', ref: 'true # vitest#export' });
    expect(g.recordEvidence(appAc, { kind: 'receipt', ref: 'run-elsewhere', missionId: 'M-foreign' })).toBe(false);
    await persistGraph(g, c);
    let out = await cli(c, ['close-check']);
    expect(out).toMatch(/close-check: not-closable/);
    expect(out).toContain(`${app.id}: no verified AC evidence`);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    // stale: a receipt bound to the file content that has since changed
    expect(await cli(c, ['verify', appAc, 'receipt', 'run-1', '--files', 'src/export.js'])).toMatch(/verified AC-\d+ by receipt run-1/);
    write(c, 'src/export.js', 'export const header = false;\n');
    out = await cli(c, ['close-check']);
    expect(out).toContain(`${app.id}: stale evidence (src/export.js)`);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    expect(await cli(c, ['verify', appAc, 'receipt', 'run-2', '--files', 'src/export.js'])).toMatch(/verified/);
    out = await cli(c, ['close-check']);
    expect(out).toMatch(/close-check: closable/);
    expect(process.exitCode).toBe(0);
  });
});

describe('receipt binding and invalidation', () => {
  // V5-10 #266
  it('the correct job receipt bound to another candidate does not count; the exact current match counts once', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    expect((await startJob(A(c, { jobId: 'job-7', kind: 'work' }))).ok).toBe(true);
    expect((await startJob(A(c, { jobId: 'job-8', kind: 'work' }))).ok).toBe(true);
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'job-7', jobId: 'job-7', candidate: { head: 'deadbeef', dirtySha: 'aaaaaaaaaaaa' } });
    let r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: a.rq.id, files: [], reason: 'candidate-changed' }]);
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'job-8', jobId: 'job-8' });
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'job-8', jobId: 'job-8' });
    r = await check(c);
    expect(r.verdict).toBe('closable');
    expect((await loadGraph(c)).state.acs[a.ac.id].evidence.map((e) => e.ref)).toEqual(['job-7', 'job-8']);
  });

  // V5-10 #76
  it('an accepted exact receipt is invalidated by a candidate change, a requirement revision or a changed file', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'one');
    const a = await req(c, 'Add the export button to the report page.');
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'r1', files: ['src/a.js'] });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/a.js', 'two');
    expect((await check(c)).stale).toEqual([{ id: a.rq.id, files: ['src/a.js'] }]);
    write(c, 'src/a.js', 'one');
    expect((await check(c)).verdict).toBe('closable');
    const g = await loadGraph(c); g.apply('task.update', { id: a.t.id, patch: { revision: 2 } }); await persistGraph(g, c);
    expect((await check(c)).stale).toEqual([{ id: a.rq.id, files: [], reason: 'revision-changed' }]);
    const b = await req(c, 'Add pagination to the report table.');
    await evidence(c, b.ac.id, { kind: 'receipt', ref: 'r2', candidate: { head: 'old', dirtySha: 'old' } });
    expect((await check(c)).stale.find((x) => x.id === b.rq.id)).toEqual({ id: b.rq.id, files: [], reason: 'candidate-changed' });
  });

  // V5-10 #62
  it('proof is bound to its mission, task revision, candidate and file hashes, and only the controller may record it', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'one');
    const a = await req(c, 'Add the export button to the report page.');
    await evidence(c, a.ac.id, { kind: 'test', ref: 'vitest#a', files: ['src/a.js'] });
    const rec = (await loadGraph(c)).state.acs[a.ac.id].evidence[0];
    expect(rec).toMatchObject({ missionId: c.missionId, taskRevision: 1, files: ['src/a.js'] });
    expect(rec.hashes['src/a.js']).toMatch(/^[0-9a-f]{40}$/);
    expect(rec.candidate).toHaveProperty('head');
    expect(await evidence(c, a.ac.id, { kind: 'test', ref: 'x', missionId: 'M-other' })).toEqual({ ok: false, why: 'foreign-mission' });
    const b = await req(c, 'Add pagination to the report table.');
    expect((await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' })).ok).toBe(true);
    const out = await cli(c, ['verify', b.ac.id, 'test', 'true # vitest#b', '--run'], 's2');
    expect(out).toMatch(/refused \(controller-held\)/);
    expect((await loadGraph(c)).state.acs[b.ac.id].status).not.toBe('verified');
  });

  // V5-10 #86
  it('a late receipt is assessed against current content: one carrying hashes of replaced content is stale on arrival', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'new content');
    const a = await req(c, 'Add the export button to the report page.');
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'late-run', files: ['src/a.js'], hashes: { 'src/a.js': '0'.repeat(40) } });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: a.rq.id, files: ['src/a.js'] }]);
  });

  // V5-10 #289
  it('after a corrective change the invalidated result is not reused: replaying its ref stays stale, a new check closes', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'buggy');
    const a = await req(c, 'Fix the rounding in the report totals.');
    await evidence(c, a.ac.id, { kind: 'test', ref: 'vitest#round', files: ['src/a.js'] });
    write(c, 'src/a.js', 'fixed');
    await evidence(c, a.ac.id, { kind: 'test', ref: 'vitest#round', files: ['src/a.js'] });
    let r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale[0]).toMatchObject({ id: a.rq.id, files: ['src/a.js'] });
    await evidence(c, a.ac.id, { kind: 'test', ref: 'vitest#round-after-fix', files: ['src/a.js'] });
    r = await check(c);
    expect(r.verdict).toBe('closable');
  });
});

describe('drift reopens only the affected requirement', () => {
  async function two(c) {
    write(c, 'src/a.js', 'a'); write(c, 'src/b.js', 'b'); write(c, 'src/shared.js', 's');
    const a = await req(c, 'Add the export button to the report page.', { paths: ['src/a.js'] });
    const b = await req(c, 'Add pagination to the report table.', { paths: ['src/b.js'] });
    // V5-10 #302 targeted check per candidate area
    await evidence(c, a.ac.id, { kind: 'test', ref: 'vitest#a', files: ['src/a.js', 'src/shared.js'] });
    await evidence(c, b.ac.id, { kind: 'review', ref: 'review#b', files: ['src/b.js', 'src/shared.js'] });
    return { a, b };
  }

  // V5-10 #302
  // V5-10 #303
  it('altering one relevant file reopens only its requirement; altering the shared dependency reopens both', async () => {
    const c = await setup();
    const { a, b } = await two(c);
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/a.js', 'a2');
    let r = await check(c);
    expect(r.stale).toEqual([{ id: a.rq.id, files: ['src/a.js'] }]);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    write(c, 'src/shared.js', 's2');
    r = await check(c);
    expect(r.stale).toEqual([{ id: a.rq.id, files: ['src/a.js', 'src/shared.js'] }, { id: b.rq.id, files: ['src/shared.js'] }]);
  });

  // V5-10 #304
  // V5-10 #307
  it('the previous check and prior review remain as state but do not count; final checks on the new candidate close it', async () => {
    const c = await setup();
    const { a, b } = await two(c);
    write(c, 'src/shared.js', 's2');
    let g = await loadGraph(c);
    expect(g.state.acs[a.ac.id].evidence.map((e) => e.ref)).toEqual(['vitest#a']);
    expect(g.state.acs[b.ac.id].evidence.map((e) => e.ref)).toEqual(['review#b']);
    expect((await check(c)).verdict).toBe('not-closable');
    await evidence(c, a.ac.id, { kind: 'test', ref: 'vitest#a-2', files: ['src/a.js', 'src/shared.js'] });
    expect((await check(c)).stale.map((x) => x.id)).toEqual([b.rq.id]);
    await evidence(c, b.ac.id, { kind: 'review', ref: 'review#b-2', files: ['src/b.js', 'src/shared.js'] });
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'closable', requirements: { total: 2, satisfied: 2 } });
    g = await loadGraph(c);
    expect(g.state.acs[b.ac.id].evidence.map((e) => e.ref)).toEqual(['review#b', 'review#b-2']);
  });
});
