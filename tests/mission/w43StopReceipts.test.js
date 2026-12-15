// V5-08 wave-4: owner STOP across session changes (producer, ready condition, recovery, input semantics, observed status)
// and foreign/stale receipts (producer link, ready condition, recovery, observed status, reevaluation on input change).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { listPrompts, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import {
  setPlan, setCandidate, startJob, endJob, intendMutation, confirmMutation, readPlan, nextStep, renderPlan, guardCommand,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const say = (c, sid, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt } });
const denied = async (c, sid) => (await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Agent' } })).stdout.includes('deny');
const midOf = (c, sid) => readActive(c.projectRoot).sessions[sid].missionId;
const count = (root, mid, kind) => readEvents(root, mid).filter((e) => e.kind === kind).length;
const WORK = 'implement the export feature in src/export.js';

async function planned(sid = 'A') {
  const c = await setup(sid);
  await say(c, sid, WORK);
  const mid = midOf(c, sid);
  const L = { projectRoot: c.projectRoot, missionId: mid };
  await setPlan({ ...L, objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
  await setCandidate({ ...L, id: 'cand-1', version: '1.0.0' });
  return { c, mid, L };
}
const cliIn = (root) => async (...argv) => {
  const lines = []; const prev = process.exitCode; process.exitCode = 0;
  await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
  const code = process.exitCode; process.exitCode = prev;
  return { out: lines.join('\n'), code: code || 0 };
};

describe('STOP across session changes', () => {
  // V5-08 #175
  it('the STOP producer is the owner prompt record and every diagnostic names that same prompt id', async () => {
    const { c, mid } = await planned();
    await say(c, 'A', 'stop');
    await say(c, 'B', 'what is the status?'); // a different session observes it
    const producer = listPrompts(c.projectRoot, mid).filter((p) => p.ownerStop);
    expect(producer).toHaveLength(1);
    const pid = producer[0].promptId;
    const st = readPlan(c.projectRoot, mid);
    expect(st.ownerStop).toEqual({ promptId: pid });
    expect(nextStep(st).reason).toBe(`owner STOP in ${pid}; wait for a new owner prompt`);
    expect(renderPlan(st)).toContain(`next (stopped): owner STOP in ${pid}`);
    const rep = await closureCheck({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'B' });
    expect(rep.ownerStop).toEqual({ promptId: pid });
    expect(rep.items).toContain(`standing owner STOP (${pid})`);
  });

  // V5-08 #177
  it('ready condition: work is ready only when no standing STOP remains in the journal, observed the same by plan, gate and closure', async () => {
    const { c, mid } = await planned();
    await say(c, 'A', 'stop');
    await say(c, 'B', 'ok');
    expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('stopped');
    expect(await denied(c, 'B')).toBe(true);
    expect((await closureCheck({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'B' })).status).toBe('stopped');
    await say(c, 'B', 'continue the export work');
    expect(nextStep(readPlan(c.projectRoot, mid))).toMatchObject({ kind: 'milestone', milestone: 'M1' });
    expect(await denied(c, 'B')).toBe(false);
    expect((await closureCheck({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'B' })).ownerStop).toBeNull();
  });

  // V5-08 #179
  it('recovery under STOP: the receipt of an action already in flight is still recorded while any new intent is refused', async () => {
    const { c, mid, L } = await planned();
    await intendMutation({ ...L, id: 'tag-1', action: 'git tag v1.0.0', head: 'h1' });
    await say(c, 'A', 'stop');
    await say(c, 'NEW', 'status?');
    expect(await intendMutation({ ...L, id: 'tag-2', action: 'git tag v1.0.1' })).toEqual({ ok: false, reason: 'owner-stop' });
    expect((await confirmMutation({ ...L, id: 'tag-1', outcome: 'success', ref: 'tag exists' })).ok).toBe(true);
    const st = readPlan(c.projectRoot, mid);
    expect(st.mutations.map((m) => [m.id, m.status])).toEqual([['tag-1', 'success']]);
    expect(nextStep(st).kind).toBe('stopped'); // the receipt does not lift the STOP
  });

  // V5-08 #180
  it('input and failure semantics under STOP are unchanged: invalid input stays invalid, known refusals keep their reason', async () => {
    const { c, mid, L } = await planned();
    await startJob({ ...L, jobId: 'j1', kind: 'build' });
    await say(c, 'A', 'stop');
    expect(await startJob({ ...L, kind: 'build' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await endJob({ ...L, jobId: 'j1', outcome: 'bogus' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await confirmMutation({ ...L, id: 'never', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    expect(await startJob({ ...L, jobId: 'j2', kind: 'build' })).toEqual({ ok: false, reason: 'owner-stop' });
    for (const p of ['ok', 'is it done?', "don't publish anything"]) {
      await say(c, 'A', p);
      expect(readPlan(c.projectRoot, mid).ownerStop).not.toBeNull();
    }
    expect(guardCommand('ls -la', { st: readPlan(c.projectRoot, mid) })).toEqual({ allowed: true, kind: null });
  });

  // V5-08 #376
  it('a job finalized under STOP reconciles receipt, actual result and requested scope before it counts', async () => {
    const { c, mid, L } = await planned();
    await startJob({ ...L, jobId: 'v1', kind: 'verify', scope: 'tests/mission', blocks: 'M1' });
    await say(c, 'A', 'stop');
    await say(c, 'NEW', 'what is going on?');
    const r = await endJob({ ...L, jobId: 'v1', outcome: 'success', ref: 'run-1', scope: 'tests' });
    expect(r).toMatchObject({ ok: true, outcome: 'failure', scopeMismatch: { requested: 'tests/mission', executed: 'tests' } });
    expect(readPlan(c.projectRoot, mid).jobs[0]).toMatchObject({ status: 'failure', ref: 'run-1' });
    await say(c, 'NEW', 'continue the export work');
    expect(nextStep(readPlan(c.projectRoot, mid))).toMatchObject({ kind: 'recover-job', job: { jobId: 'v1' }, strategy: 'retry' });
  });

  // V5-08 #380
  it('the Codex CLI captures the actual refusal text and exit status for guard, job start and close-check under STOP', async () => {
    const root = mkRoot();
    const cli = cliIn(root);
    await cli('capture', WORK);
    await cli('plan', 'job', 'start', 'j0', 'build');
    await cli('capture', 'stop');
    const g = await cli('guard', 'git', 'push', 'origin', 'main');
    expect(g).toEqual({ out: expect.stringMatching(/REFUSED - owner STOP is in effect; no commit\/push\/tag\/publish until the owner explicitly resumes/), code: 1 });
    const j = await cli('plan', 'job', 'start', 'j1', 'build');
    expect(j.code).toBe(1);
    expect(j.out).toMatch(/refused: owner STOP is in effect for this task .*ukit mission plan receipt <id> success\|failure\|absent/);
    const cc = await cli('close-check');
    expect(cc.code).toBe(1);
    expect(cc.out).toMatch(/close-check: not-closable[\s\S]*standing owner STOP \(P-?\d+\)/);
    const mid = readActive(root).activeMissionId;
    expect(count(root, mid, 'job.start')).toBe(1);
  });
});

// Graph helpers: requirements with one task and AC each.
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); const rej = g.lastRejection; await persistGraph(g, c); return { ok, rej }; }
async function reqs(c, texts) {
  const g = await loadGraph(c);
  const out = [];
  for (const [i, text] of texts.entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: `impl${i}`, paths: [`src/f${i}.js`] });
    out.push({ rq: rq.id, task: t.id, ac: g.addAc({ taskId: t.id, reqId: rq.id }).id });
  }
  await persistGraph(g, c);
  return out;
}
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const TWO = ['Add the export button to the report page.', 'Add the import dialog to the settings page.'];

describe('foreign and stale receipts', () => {
  // V5-08 #114
  it('a rejected foreign receipt stays linked to its producing job and worktree, and the accepted one to its own job', async () => {
    const c = await setup();
    const [a, b] = await reqs(c, TWO);
    expect(await record(c, a.ac, { kind: 'test', ref: 'yarn test', missionId: c.missionId, taskId: b.task, jobId: 'bash-other', worktree: '/wt/b' })).toEqual({ ok: false, rej: 'foreign-task' });
    expect((await record(c, a.ac, { kind: 'test', ref: 'yarn test a', missionId: c.missionId, taskId: a.task, jobId: 'bash-mine', worktree: '/wt/a' })).ok).toBe(true);
    const ac = (await loadGraph(c)).state.acs[a.ac];
    expect(ac.rejected[0]).toMatchObject({ reason: 'foreign-task', ref: 'yarn test', origin: { jobId: 'bash-other', worktree: '/wt/b', taskId: b.task } });
    expect(ac.evidence.map((e) => [e.ref, e.jobId, e.worktree])).toEqual([['yarn test a', 'bash-mine', '/wt/a']]);
  });

  // V5-08 #116
  it('ready condition: an obligation is ready to close only with own-mission, own-task, available, unchanged evidence', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'v1');
    const [a] = await reqs(c, TWO.slice(0, 1));
    const attempts = [
      { kind: 'receipt', ref: 'r-foreign', missionId: 'M-other' },
      { kind: 'test', ref: 'r-task', missionId: c.missionId, taskId: 'T-999' },
      { kind: 'test', ref: 'unavailable: gateway timeout' },
    ];
    for (const ev of attempts) {
      expect((await record(c, a.ac, ev)).ok).toBe(false);
      expect((await check(c)).verdict).toBe('not-closable');
    }
    expect((await record(c, a.ac, { kind: 'test', ref: 'vitest ok', taskId: a.task, files: ['src/f0.js'] })).ok).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/f0.js', 'v2');
    expect((await check(c)).stale).toEqual([{ id: a.rq, files: ['src/f0.js'] }]);
  });

  // V5-08 #118
  it('recovery for a rejected or stale receipt is exact: rerun on the own task and current content, then closure passes', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'v1');
    const [a, b] = await reqs(c, TWO);
    await record(c, b.ac, { kind: 'test', ref: 'b-ok', taskId: b.task });
    await record(c, a.ac, { kind: 'test', ref: 'wrong', taskId: b.task });
    expect((await check(c)).items).toContain(`${a.rq}: no verified AC evidence`);
    await record(c, a.ac, { kind: 'test', ref: 'a-1', taskId: a.task, files: ['src/f0.js'] });
    write(c, 'src/f0.js', 'v2');
    expect((await check(c)).items).toContain(`${a.rq}: stale evidence (src/f0.js)`);
    await record(c, a.ac, { kind: 'test', ref: 'a-2', taskId: a.task, files: ['src/f0.js'] });
    expect(await check(c)).toMatchObject({ verdict: 'closable', items: [] });
  });

  // V5-08 #311
  it('the Codex CLI reports the actual refusal for an unavailable receipt and the stale status at close-check', async () => {
    const root = mkRoot();
    const cli = cliIn(root);
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'csv.js'), 'one');
    await cli('capture', 'Add a CSV export to the reports page.');
    const u = await cli('verify', 'all', 'test', 'unavailable: runner offline');
    expect(u.code).toBe(1);
    expect(u.out).toMatch(/refused AC-\d+ \(unavailable-evidence\)/);
    expect((await cli('verify', 'all', 'test', 'true # vitest-ok', '--run', '--files', 'src/csv.js')).out).toMatch(/verified AC-\d+ by test true # vitest-ok/);
    expect((await cli('close-check')).code).toBe(0);
    fs.writeFileSync(path.join(root, 'src', 'csv.js'), 'two');
    const cc = await cli('close-check');
    expect(cc.code).toBe(1);
    expect(cc.out).toMatch(/stale evidence \(src\/csv\.js\)/);
  });

  // V5-08 #314
  it('when material inputs change before integration an accepted result keeps its origin but is reevaluated as not applicable', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a, b] = await reqs(c, TWO);
    await record(c, a.ac, { kind: 'test', ref: 't0', taskId: a.task, jobId: 'bash-a', files: ['src/f0.js'] });
    await record(c, b.ac, { kind: 'test', ref: 't1', taskId: b.task, jobId: 'bash-b', files: ['src/f1.js'] });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/f0.js', 'changed before integration');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale.map((x) => x.id)).toEqual([a.rq]); // only the result whose inputs changed
    const ev = (await loadGraph(c)).state.acs[a.ac].evidence[0];
    expect(ev).toMatchObject({ ref: 't0', jobId: 'bash-a', taskId: a.task }); // origin retained
  });
});
