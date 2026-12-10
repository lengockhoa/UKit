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
    for (const ac of Object.values(g.state.acs)) if (ac.id !== appAc) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#export' });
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
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'job-7', candidate: { head: 'deadbeef', dirtySha: 'aaaaaaaaaaaa' } });
    let r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: a.rq.id, files: [], reason: 'candidate-changed' }]);
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'job-8' });
    await evidence(c, a.ac.id, { kind: 'receipt', ref: 'job-8' });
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
    const out = await cli(c, ['verify', b.ac.id, 'test', 'vitest#b'], 's2');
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

describe('exit observations and failures', () => {
  async function receipt(out, key = 'tool_output') {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'w33-exit-'));
    try {
      fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
      await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 's', tool_input: { command: 'npx vitest run tests/a.test.js' }, [key]: out } });
      const l = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/exec-ledger/s.json'), 'utf8'));
      return { r: l.receipts.find((x) => x.kind === 'verification'), failed: l.verificationFailed };
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }

  // V5-10 #84
  it('a nonzero exit is a failed verification; no exit observation carries no exit proof; exit 0 carries native-exit proof', async () => {
    const nz = await receipt({ output: 'FAIL', exitCode: 1 });
    expect(nz.r).toMatchObject({ success: false, exitCode: 1 });
    expect(nz.r.verdict.kind).toBe('failed');
    expect(nz.failed).toBe(true);
    const none = await receipt({ output: 'ok' });
    expect(none.r.exitCode).toBeUndefined();
    expect(none.r.exitProof).toBeUndefined();
    expect(none.failed).toBe(false);
    const zero = await receipt({ output: 'ok', exitCode: 0 });
    expect(zero.r).toMatchObject({ exitCode: 0, exitProof: 'native-exit' });
    const host = await receipt({ stdout: 'ok', interrupted: false }, 'tool_response');
    expect(host.r.exitProof).toBe('host-contract');
  });

  // V5-10 #284
  it('a genuine failure keeps the affected requirement unverified and drives recovery, not completion', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    await startJob(A(c, { jobId: 'suite', kind: 'tests' }));
    await endJob(A(c, { jobId: 'suite', outcome: 'failure', ref: 'exit 1' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs[0]).toMatchObject({ status: 'failure', ref: 'exit 1' });
    expect(nextStep(st).kind).toBe('recover-job');
    const r = await check(c);
    expect(r.unverified).toEqual([{ id: a.rq.id, reason: 'unverified-ac' }]);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-10 #285
  it('a lost notification leaves the job unresolved: past its deadline it must be reconciled, never silently retried', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    const t0 = Date.now();
    await startJob(A(c, { jobId: 'suite', kind: 'tests', hostId: 'bq9', deadlineMs: 1000, now: t0 }));
    let st = readPlan(c.projectRoot, c.missionId, { now: t0 + 500 });
    expect(nextStep(st).kind).toBe('await-job');
    st = readPlan(c.projectRoot, c.missionId, { now: t0 + 5000 });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'suite', hostId: 'bq9' } });
    expect(await startJob(A(c, { jobId: 'suite-2', kind: 'tests', now: t0 + 5000 }))).toEqual({ ok: false, reason: 'unreconciled-timeout' });
    // reading the real outcome (it succeeded) settles it
    expect((await endJob(A(c, { jobId: 'suite', outcome: 'success', ref: 'bq9 output: 12 passed' }))).ok).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('milestone');
  });
});

describe('waiting, blockers and resume triggers', () => {
  // V5-10 #287
  it('records the waiting reason and the independent milestone that is ready from actual job state', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'docs' }, { id: 'M2', title: 'ship' }] }));
    await startJob(A(c, { jobId: 'suite', kind: 'tests', blocks: 'M2' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'suite', blocks: 'M2' }], ready: { milestone: 'M1' } });
    expect(renderPlan(st)).toContain('next (await-job): await suite (host notification), then validate result; meanwhile Start M1: docs');
  });

  // V5-10 #497
  // V5-09 #497
  // V5-09 #226
  it('each remaining blocker in the closure report names its actual cause and its safe resume trigger', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    await setPlanBlocker(A(c, { id: 'npm-auth', cause: 'npm credential missing', prerequisite: 'owner runs npm login' }));
    await setPlanBlocker(A(c, { id: 'db', cause: 'test database unreachable' }));
    const r = await check(c);
    expect(r.items).toContain('plan blocker npm-auth: npm credential missing; resume when: owner runs npm login');
    expect(r.items).toContain('plan blocker db: test database unreachable; resume trigger not recorded');
    const out = await cli(c, ['close-check']);
    expect(out).toContain('- plan blocker npm-auth: npm credential missing; resume when: owner runs npm login');
  });

  // V5-10 #87
  it('genuinely unavailable proof is never accepted and stays open with an explicit resume condition', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    expect(await evidence(c, a.ac.id, { kind: 'receipt', ref: 'unavailable: gateway timeout' })).toEqual({ ok: false, why: 'unavailable-evidence' });
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    await setPlanBlocker(A(c, { id: 'gateway', cause: 'live gateway unreachable', prerequisite: 'gateway answers a health probe' }));
    const r = await check(c);
    expect(r.unverified).toEqual([{ id: a.rq.id, reason: 'unverified-ac' }]);
    expect(r.items).toContain('plan blocker gateway: live gateway unreachable; resume when: gateway answers a health probe');
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'gateway', prerequisite: 'gateway answers a health probe' }] });
  });
});

describe('semantics and recomputation', () => {
  // V5-10 #46
  // V5-10 #204
  it('verified, pending, failed, blocked and inapplicable conditions are reported separately, each by its own source', async () => {
    const c = await setup();
    const v = await req(c, 'Add the export button to the report page.');
    const p = await req(c, 'Add pagination to the report table.');
    const x = await req(c, 'Add dark mode to the settings page.');
    await evidence(c, v.ac.id, { kind: 'test', ref: 'vitest#export' });
    const g = await loadGraph(c); g.cancelRequirement(x.rq.id, 'owner: dark mode is out of scope'); await persistGraph(g, c);
    await setPlan(A(c, { objective: 'reports', milestones: [{ id: 'M1', title: 'impl' }] }));
    await startJob(A(c, { jobId: 'e2e', kind: 'tests' }));
    await endJob(A(c, { jobId: 'e2e', outcome: 'failure', ref: 'playwright exit 1' }));
    await setPlanBlocker(A(c, { id: 'db', cause: 'test database unreachable', prerequisite: 'DB_URL reachable' }));
    const r = await check(c);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.unverified).toEqual([{ id: p.rq.id, reason: 'unverified-ac' }]);
    expect(r.cancelled).toEqual([{ id: x.rq.id, reason: 'owner: dark mode is out of scope' }]);
    expect(r.blockers).toEqual([{ id: 'db', cause: 'test database unreachable' }]);
    expect((await loadGraph(c)).state.acs[v.ac.id].evidence[0].ref).toBe('vitest#export');
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ status: 'failure', ref: 'playwright exit 1' });
  });

  // V5-10 #403
  it('the close-check summary matches the underlying evidence records', async () => {
    const c = await setup();
    const reqs = [];
    for (const t of ['Add the export button to the report page.', 'Add pagination to the report table.', 'Add a total row to the report.']) reqs.push(await req(c, t));
    await evidence(c, reqs[0].ac.id, { kind: 'test', ref: 'vitest#1' });
    await evidence(c, reqs[2].ac.id, { kind: 'test', ref: 'vitest#3' });
    const g = await loadGraph(c);
    const proven = Object.values(g.state.reqs).filter((rq) => Object.values(g.state.acs).some((ac) => ac.reqId === rq.id && ac.status === 'verified' && ac.evidence?.length)).length;
    const out = await cli(c, ['close-check']);
    expect(out).toContain(`not-closable (${proven}/3 requirement(s) satisfied)`);
    expect(proven).toBe(2);
    expect(out).toContain(`${reqs[1].rq.id}: no verified AC evidence`);
    expect(out).not.toContain(`${reqs[0].rq.id}:`);
  });

  // V5-10 #406
  it('providing the actual missing result recomputes the decision on the next check', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    expect((await check(c)).verdict).toBe('not-closable');
    expect(await cli(c, ['verify', a.ac.id, 'test', 'vitest#export'])).toMatch(/verified/);
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'closable', status: 'ok', unverified: [] });
  });
});

describe('release case without authorization', () => {
  // V5-10 #343
  // V5-10 #344
  it('a release missing its grant is refused with the exact gap while independent work keeps progressing', async () => {
    const c = await setup('s1');
    await say(c, 'Implement the CSV export and publish it to npm.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'ship' }], releaseGates: ['tests', 'release-grant'] }));
    await setCandidate(A(c, { id: 'c1', version: '1.2.0' }));
    await addEvidence(A(c, { kind: 'tests', ref: 'vitest' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.2.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st, { version: '1.2.0' })).toEqual(['release-grant: none recorded']);
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    const r = await check(c);
    expect(r.release).toMatchObject({ code: 'release-receipt-missing' });
    expect(r.verdict).toBe('not-closable');
    expect(nextStep(st)).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: impl' });
  });
});

describe('bash jobs under STOP', () => {
  // V5-09 #287
  it('a background bash job that finishes after STOP keeps its genuine result beside the cancelled disposition', async () => {
    const c = await setup('s1');
    await say(c, 'Run the full test suite and fix failures.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    await setPlan(A(c, { objective: 'tests', milestones: [{ id: 'M1', title: 'fix' }] }));
    await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'tb1', tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bq1' } });
    await say(c, 'stop');
    await say(c, '<task-notification> <task-id>bq1</task-id> <status>failed</status> <summary>x</summary> </task-notification>');
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-bq1');
    expect(job).toMatchObject({ status: 'cancelled', reported: 'failure', hostId: 'bq1' });
    expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0].status).toBe('failed');
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.end')).toHaveLength(1);
  });
});
