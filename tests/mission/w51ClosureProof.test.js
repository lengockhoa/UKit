// V5-01 wave-5: closure proof. Every applicable requirement needs genuine evidence under the final candidate; inapplicable
// conditional scenarios carry an exact reason; logs, plans, predictions and UNKNOWN results are never acceptance; a
// foreign-candidate receipt cannot close; results keep the scope of the candidate they ran on; the final audit links
// early and late obligations to their current results.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { candidateOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { addEvidence, setPlan, updateMilestone, startJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const git = (c, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: c.projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const write = (c, rel, body) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, rel)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, rel), body); };
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
async function record(c, acId, ev) {
  let rej = null;
  const m = await mutateGraph(lib(c), (g) => { const ok = g.recordEvidence(acId, { kind: 'test', ...ev }); rej = g.lastRejection; return ok; });
  return { ok: m.value, rej };
}
const acOf = async (c, reqId) => Object.values((await loadGraph(lib(c))).state.acs).find((a) => a.reqId === reqId).id;

async function repo(c) {
  write(c, 'src/export.js', 'export const v = 1;\n');
  git(c, 'init', '-q'); git(c, 'add', '-A'); git(c, 'commit', '-qm', 'init');
}

describe('evidence under the final candidate', () => {
  // V5-01 #223
  it('each applicable requirement needs genuine evidence recorded under the final candidate; moving the candidate makes it stale', async () => {
    const c = await setup();
    await repo(c);
    await send(c, 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.');
    expect((await record(c, 'AC-1', { ref: 'csv PASS' })).ok).toBe(true);
    let r = await check(c);
    expect(r.unverified).toEqual([{ id: 'R-2', reason: 'unverified-ac' }]); // one requirement proven never covers the other
    expect((await record(c, 'AC-2', { ref: 'viewer PASS' })).ok).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/export.js', 'export const v = 2;\n');
    git(c, 'commit', '-qam', 'final candidate differs');
    r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'candidate-changed' }, { id: 'R-2', files: [], reason: 'candidate-changed' }]);
    await record(c, 'AC-1', { ref: 'csv PASS on final' });
    await record(c, 'AC-2', { ref: 'viewer PASS on final' });
    expect((await check(c)).verdict).toBe('closable');
  });

  // V5-01 #425
  it('a receipt carrying a foreign candidate cannot close the current requirement', async () => {
    const c = await setup();
    await repo(c);
    await send(c, 'Add a CSV export to the reports page.');
    const foreign = { head: '0000000000000000000000000000000000000000', dirtySha: 'abcdefabcdef' };
    expect((await record(c, 'AC-1', { kind: 'receipt', ref: 'receipt from another candidate', candidate: foreign })).ok).toBe(true);
    const g = await loadGraph(lib(c));
    expect(g.state.acs['AC-1'].evidence[0].candidate).toEqual(foreign); // stored with the candidate it was produced on
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'candidate-changed' }]);
    expect(r.items).toContain('R-1: stale evidence (candidate-changed)');
    // b30: a receipt is bound to run provenance (here: the job it came from, recorded so the origin exists) — a bare free-text receipt is refused by the closure audit
    expect((await startJob({ ...lib(c), jobId: 'job-425', kind: 'work' })).ok).toBe(true);
    await record(c, 'AC-1', { kind: 'receipt', ref: 'receipt for this candidate', jobId: 'job-425', candidate: candidateOf(c.projectRoot) });
    expect((await check(c)).verdict).toBe('closable');
  });

  // V5-01 #448
  it('a result run on an earlier worker candidate keeps its job, worktree and candidate scope and is not credited to the later candidate', async () => {
    const c = await setup();
    await repo(c);
    await send(c, 'Add a CSV export to the reports page.');
    const early = candidateOf(c.projectRoot);
    expect((await record(c, 'AC-1', { ref: 'vitest run by worker', jobId: 'dispatch-w1', worktree: 'wt-w1' })).ok).toBe(true);
    write(c, 'src/export.js', 'export const v = 9;\n'); // the integrated candidate moved after the worker run
    const ev = (await loadGraph(lib(c))).state.acs['AC-1'].evidence[0];
    expect(ev).toMatchObject({ ref: 'vitest run by worker', jobId: 'dispatch-w1', worktree: 'wt-w1', candidate: early });
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'candidate-changed' }]);
    expect(r.audit).toEqual([{ id: 'R-1', promptId: 'P-1', outcome: 'stale', results: [] }]);
  });
});

describe('inapplicable conditional scenarios', () => {
  // V5-01 #224
  it('an inapplicable conditional scenario is closed only with its exact reason, never silently dropped', async () => {
    const c = await setup();
    await send(c, 'Add a CSV export to the reports page.\nIf the report has more than 10000 rows, the export must be streamed.');
    const g = await loadGraph(lib(c));
    const cond = Object.values(g.state.reqs).find((r) => r.text.startsWith('If the report'));
    await record(c, 'AC-1', { ref: 'csv PASS' });
    expect((await check(c)).unverified.map((u) => u.id)).toEqual([cond.id]); // still applicable until a reason is recorded
    const reason = 'not applicable: reports are capped at 5000 rows by the API (src/api/limits.js)';
    await mutateGraph(lib(c), (gr) => gr.cancelRequirement(cond.id, reason));
    const r = await check(c);
    expect(r.cancelled).toEqual([{ id: cond.id, reason }]);
    expect(r.verdict).toBe('closable');
    expect(await cli(c, 'close-check')).toContain(`cancelled: ${cond.id} (${reason})`);
    // without a reason the disposition is refused
    const c2 = await setup();
    await send(c2, 'If the report has more than 10000 rows, the export must be streamed.');
    expect((await mutateGraph(lib(c2), (gr) => gr.cancelRequirement('R-1', '  '))).value).toBe(false);
    expect((await check(c2)).cancelled).toEqual([]);
  });
});

describe('logs, plans and predictions are not acceptance', () => {
  // V5-01 #410
  it('a log line, a done plan milestone, plan evidence and an UNKNOWN result never resolve a requirement against the final source', async () => {
    const c = await setup();
    await send(c, 'Fix the CSV export crash on the reports page.');
    const ac = await acOf(c, 'R-1');
    expect((await record(c, ac, { kind: 'log', ref: 'build.log: export ok' })).ok).toBe(false);
    expect((await record(c, ac, { ref: 'UNKNOWN: live run not observed' }))).toEqual({ ok: false, rej: 'unavailable-evidence' });
    await setPlan({ ...lib(c), objective: 'fix the crash', milestones: [{ id: 'M1', title: 'fix', acceptance: 'export works' }] });
    await updateMilestone({ ...lib(c), id: 'M1', status: 'done', note: 'should work now' });
    await addEvidence({ ...lib(c), kind: 'prediction', ref: 'expected to pass', summary: 'likely fixed' });
    const g = await loadGraph(lib(c));
    expect(g.state.acs[ac].status).not.toBe('verified');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified).toEqual([{ id: 'R-1', reason: 'unverified-ac' }]);
  });

  // V5-01 #433
  it('every applicable binding requirement needs its own authentic acceptance: a CLI log or UNKNOWN ref is refused, a real test ref closes', async () => {
    const c = await setup();
    await send(c, 'Add a CSV export to the reports page.\nThe export must include a header row.');
    let out = await cli(c, 'verify', 'all', 'log', 'export.log looks fine');
    expect(out).toMatch(/unknown evidence kind log/);
    out = await cli(c, 'verify', 'all', 'test', 'unavailable');
    expect(out).toMatch(/refused AC-1 \(unavailable-evidence\), AC-2 \(unavailable-evidence\)/);
    expect((await check(c)).requirements).toEqual({ total: 2, satisfied: 0 });
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest csv.test.js PASS', '--run');
    let r = await check(c);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.verdict).toBe('not-closable');
    await cli(c, 'verify', 'AC-2', 'test', 'true # vitest header.test.js PASS', '--run');
    r = await check(c);
    expect(r.verdict).toBe('closable');
  });
});

describe('final audit', () => {
  // V5-01 #407
  it('links both early and late obligations to their current verified results and leaves superseded proof out', async () => {
    const c = await setup();
    await send(c, 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.');
    await record(c, 'AC-1', { ref: 'csv PASS r1' });
    await send(c, 'Update the CSV export on the reports page to use semicolons.'); // late obligation; R-1 proof becomes revision-stale
    await record(c, 'AC-2', { ref: 'viewer PASS' });
    let r = await check(c);
    const byId = Object.fromEntries(r.audit.map((a) => [a.id, a]));
    expect(byId['R-1']).toEqual({ id: 'R-1', promptId: 'P-1', outcome: 'unverified', results: [] });
    expect(byId['R-3']).toMatchObject({ promptId: 'P-2', outcome: 'unverified' });
    await record(c, 'AC-1', { ref: 'csv PASS r2', taskRevision: 2 });
    await record(c, await acOf(c, 'R-3'), { ref: 'semicolon PASS' });
    r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.audit).toEqual([
      { id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: 'csv PASS r2', taskRevision: 2 }] },
      { id: 'R-2', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-2', kind: 'test', ref: 'viewer PASS', taskRevision: 1 }] },
      { id: 'R-3', promptId: 'P-2', outcome: 'satisfied', results: [{ acId: 'AC-3', kind: 'test', ref: 'semicolon PASS', taskRevision: 1 }] },
    ]);
  });
});
