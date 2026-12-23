// @test-size medium
// b28 lane E: the mission journal and its scope controls — concurrent owner-event appends resolve through the store's
// per-file lock with contiguous seqs and a same-key replay collapsing (V5-19:197); mismatched source identity
// (foreign mission/task evidence, foreign dispatch end) is reconciled before any result is used (V5-19:199); the exact
// liveness fallbacks for a material probe failure keep UNKNOWN running and settle only provably dead/reused pids, with
// file-hash staleness naming the exact file (V5-19:057); and every scoped record stays attributable to its original
// controller and operation (V5-19:060). 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf, writeJson, WORK } from '../b25/_e-helpers.js';
import { appendEvent, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordPrompt, listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readPlan, startJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { goalStatus, jobLiveness, reconcileJobs } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { processIdentity, processLiveness } from '../../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { evidenceStale } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const PASSING = 'node -e "process.exit(0)"';
async function withGoal(session = 's1') {
  const root = mkRoot();
  const cli = cliAs(root, session);
  expect((await cli('capture', WORK)).out).toContain('prompt captured');
  return { root, cli, mid: missionOf(root) };
}

describe('b28 E: concurrent owner-event appends resolve through the existing scope controls', () => {
  it('[e-19-197] parallel prompt records and plan writes keep distinct contiguous seqs with no torn record for a mid-flight reader; a same-text replay collapses to one record', async () => {
    const c = await withGoal();
    expect((await c.cli('plan', 'set', writeJson(c.root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }))).code).toBe(0);
    // two owner prompts recorded concurrently for the same mission
    const [a, b] = await Promise.all([
      recordPrompt({ projectRoot: c.root, sessionKey: 's1', text: 'first owner prompt about the exporter' }),
      recordPrompt({ projectRoot: c.root, sessionKey: 's2', text: 'second owner prompt about the importer' }),
    ]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.prompt.promptId).not.toBe(b.prompt.promptId);
    const rows = listPrompts(c.root, c.mid);
    expect(rows.map((r) => r.promptId)).toEqual(expect.arrayContaining([a.prompt.promptId, b.prompt.promptId]));
    const two = rows.filter((r) => [a.prompt.promptId, b.prompt.promptId].includes(r.promptId));
    expect(two.map((r) => r.sessionKey).sort()).toEqual(['s1', 's2']);
    expect(new Set(two.map((r) => r.seq)).size).toBe(2);
    // a reader running while a burst of appends lands sees only well-formed records (no torn line), and the
    // final journal is contiguous: every seq 1..N exactly once
    const writes = [];
    for (let i = 0; i < 8; i += 1) writes.push(appendEvent(c.root, c.mid, { kind: 'probe.mark', data: { i } }));
    const readers = [1, 2, 3].map(() => readEvents(c.root, c.mid));
    await Promise.all([...writes, ...readers]);
    for (const snap of readers) for (const e of snap) expect(e.kind).toEqual(expect.any(String));
    const seqs = readEvents(c.root, c.mid).map((e) => e.seq).sort((x, y) => x - y);
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
    // a same-dedupeKey replay collapses in the store: one record, the loser sees duplicate
    const first = await appendEvent(c.root, c.mid, { kind: 'probe.keyed', dedupeKey: 'k1', data: { n: 1 } });
    expect(first.ok).toBe(true);
    const again = await appendEvent(c.root, c.mid, { kind: 'probe.keyed', dedupeKey: 'k1', data: { n: 2 } });
    expect(again.duplicate).toBe(true);
    expect(readEvents(c.root, c.mid).filter((e) => e.kind === 'probe.keyed')).toHaveLength(1);
    // a plan write concurrent with prompt appends keeps the plan fold exact (one job, not two)
    const [job, pr] = await Promise.all([
      startJob({ projectRoot: c.root, missionId: c.mid, jobId: 'cj', kind: 'build' }),
      recordPrompt({ projectRoot: c.root, sessionKey: 's1', text: 'a prompt during the plan write' }),
    ]);
    expect(job.ok).toBe(true);
    expect(pr.ok).toBe(true);
    expect(readPlan(c.root, c.mid).jobs.filter((j) => j.jobId === 'cj')).toHaveLength(1);
  });
});

describe('b28 E: mismatched source identity reconciles before any result is used', () => {
  it('[e-19-199] evidence minted for another mission or task is rejected with its reason and an ac.reject record; a foreign dispatch end is refused and changes nothing', async () => {
    const c = await withGoal();
    expect((await c.cli('dispatch', 'start', 'd0', 'work the exporter')).code).toBe(0);
    const g = await loadGraph({ projectRoot: c.root, missionId: c.mid });
    // evidence carrying a foreign missionId never verifies an AC here
    expect(g.recordEvidence('AC-1', { kind: 'test', ref: 'ok', missionId: 'M-other' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-mission');
    const rej = g.drainEvents().filter((e) => e.kind === 'ac.reject');
    expect(rej.at(-1).data.rejection.reason).toBe('foreign-mission');
    // a receipt issued for another task is rejected the same way
    expect(g.recordEvidence('AC-1', { kind: 'test', ref: 'ok2', taskId: 'T-other' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-task');
    expect(g.drainEvents().filter((e) => e.kind === 'ac.reject').at(-1).data.rejection.reason).toBe('foreign-task');
    expect(g.state.acs['AC-1'].status).not.toBe('verified');
    expect(g.state.acs['AC-1'].evidence || []).toHaveLength(0);
    // a dispatch end from a foreign session is refused with the owner named and the dispatch state is unchanged
    const s2 = cliAs(c.root, 's2');
    const fend = await s2('dispatch', 'end', 'd0', 'completed');
    expect(fend.code).toBe(1);
    expect(fend.out).toContain('dispatch d0 end refused (foreign-dispatch): it belongs to session s1');
    const goal = goalStatus(c.root, c.mid, 's1');
    expect(goal.dispatches.find((d) => d.toolUseId === 'd0')).toMatchObject({ status: 'running' });
    expect(events(c.root, 'dispatch.end')).toHaveLength(0);
  });
});

describe('b28 E: exact liveness fallbacks for a material probe failure', () => {
  it('[e-19-057] an unreadable pid is UNKNOWN (never settled by silence), a dead or reused pid settles failed, and stale hashed evidence names the exact changed file', async () => {
    // unit level: the four liveness verdicts follow exactly from the probe result
    const verified = { pid: 4242, start: 'Mon Jan  1 00:00:00 2026', status: 'verified' };
    expect(processLiveness(verified, { probe: () => ({ exists: null, start: null }) })).toBe('unknown');
    expect(processLiveness(verified, { probe: () => ({ exists: false, start: null }) })).toBe('dead');
    expect(processLiveness(verified, { probe: () => ({ exists: true, start: 'Tue Feb  2 00:00:00 2026' }) })).toBe('reused');
    expect(processLiveness(verified, { probe: () => ({ exists: true, start: verified.start }) })).toBe('alive');
    expect(processLiveness({ pid: 4242, start: null, status: 'unknown' })).toBe('unknown');
    expect(processIdentity(4242, { probe: () => ({ exists: null, start: null }) })).toMatchObject({ pid: 4242, status: 'unknown' });
    // goal level: three running jobs, one per probe outcome
    const c = await withGoal();
    expect((await c.cli('dispatch', 'start', 'd0', 'work the exporter')).code).toBe(0);
    const pidBehavior = {};
    const { jobStart } = await import('../../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    const START = 'Mon Jan  1 00:00:00 2026';
    let pid = 4200;
    for (const id of ['h1', 'h2', 'h3']) {
      pid += 1;
      const r = await jobStart({ projectRoot: c.root, missionId: c.mid, sessionKey: 's1', taskId: id, command: 'sleep 60', pid, probe: () => ({ exists: true, start: START }) });
      expect(r).toMatchObject({ ok: true, jobStarted: true });
      const job = goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === id);
      expect(job.proc).toMatchObject({ pid, start: START, status: 'verified' });
      pidBehavior[pid] = id === 'h1' ? { exists: null, start: null } : id === 'h2' ? { exists: false, start: null } : { exists: true, start: 'Wed Mar  3 00:00:00 2026' };
    }
    const out = await reconcileJobs({ projectRoot: c.root, missionId: c.mid, sessionKey: 's1', probe: (pid) => pidBehavior[pid] });
    const byId = Object.fromEntries(out.map((r) => [r.taskId, r]));
    expect(byId.h1).toMatchObject({ liveness: 'unknown', settled: false });
    expect(byId.h2).toMatchObject({ liveness: 'dead', settled: true });
    expect(byId.h3).toMatchObject({ liveness: 'reused', settled: true });
    const goal = goalStatus(c.root, c.mid, 's1');
    expect(goal.jobs.find((j) => j.taskId === 'h1').status).toBe('running');
    expect(goal.jobs.find((j) => j.taskId === 'h2').status).toBe('failed');
    expect(goal.jobs.find((j) => j.taskId === 'h3').status).toBe('failed');
    // stale hashed evidence: the exact changed file is named, unchanged ones are not
    fs.writeFileSync(path.join(c.root, 'src-export.js'), 'module.exports = {};\n');
    fs.writeFileSync(path.join(c.root, 'src-import.js'), 'module.exports = {};\n');
    expect((await c.cli('verify', 'AC-1', 'test', PASSING, '--run', '--files', 'src-export.js,src-import.js')).out).toContain('verified AC-1');
    fs.writeFileSync(path.join(c.root, 'src-export.js'), 'module.exports = { v: 2 };\n');
    const { loadGraph: lg } = await import('../../../template_project/.claude/ukit/runtime/mission/graph.mjs');
    const g2 = await lg({ projectRoot: c.root, missionId: c.mid });
    const ev = g2.state.acs['AC-1'].evidence.at(-1);
    expect(evidenceStale(c.root, ev)).toEqual({ files: ['src-export.js'] });
  });
});

describe('b28 E: scoped work stays attributable to its original controller and operation', () => {
  it('[e-19-060] prompts keep their session+engine; plan jobs keep the starting session and lease generation across a takeover; a foreign job end lands on the launching goal with endedBy', async () => {
    const c = await withGoal();
    expect((await c.cli('dispatch', 'start', 'd0', 'work the exporter')).code).toBe(0);
    expect((await c.cli('plan', 'set', writeJson(c.root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }))).code).toBe(0);
    await recordPrompt({ projectRoot: c.root, sessionKey: 's1', engine: 'claude', text: 'prompt from the first session' });
    await recordPrompt({ projectRoot: c.root, sessionKey: 's2', engine: 'codex', text: 'prompt from the second session' });
    const rows = listPrompts(c.root, c.mid).filter((r) => r.text.includes('prompt from the'));
    expect(rows.map((r) => [r.sessionKey, r.engine]).sort()).toEqual([['s1', 'claude'], ['s2', 'codex']]);
    // s1 holds the controller lease: its plan job records session + generation 1
    expect(await acquireController({ projectRoot: c.root, missionId: c.mid, sessionKey: 's1', ttlMs: 60000 })).toMatchObject({ ok: true, generation: 1 });
    expect((await c.cli('plan', 'job', 'start', 'j1', 'build')).out).toContain('job j1 started');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'j1').by).toMatchObject({ session: 's1', generation: 1 });
    // s1 launches a background job on its goal while it still holds the lease
    expect((await c.cli('job', 'start', 'bg1', 'sleep', '60')).out).toContain('job bg1 started');
    // takeover by s2 once s1's lease is expired — driven through the API's documented `now` parameter, not a sleep
    // (a short real ttl would be silently renewed to the default by the CLI's own writes between steps)
    const takeover = await acquireController({ projectRoot: c.root, missionId: c.mid, sessionKey: 's2', ttlMs: 60_000, now: Date.now() + 61000 });
    expect(takeover).toMatchObject({ ok: true, tookOver: true, generation: 2 });
    const s2 = cliAs(c.root, 's2');
    expect((await s2('plan', 'job', 'start', 'j2', 'test')).out).toContain('job j2 started (attempt 1)');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'j2').by).toMatchObject({ session: 's2', generation: 2 });
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'j1').by).toMatchObject({ session: 's1', generation: 1 });
    // s2 (the new controller, no goal of its own) ends s1's job: the end carries endedBy s2 but
    // stays on the original operation (s1's goal)
    expect((await s2('job', 'end', 'bg1', 'completed')).out).toContain('job bg1 completed');
    const endEv = events(c.root, 'goal.job.end');
    expect(endEv).toHaveLength(1);
    expect(endEv[0]).toMatchObject({ sessionKey: 's1', data: { taskId: 'bg1', status: 'completed', endedBy: 's2' } });
    expect(endEv[0].data.goalId).toBe(goalStatus(c.root, c.mid, 's1').goalId);
  });
});
