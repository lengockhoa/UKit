// V5 continuity closure regressions: 422 (late appendix requirement), 424/425 (steering vs evidence revision), 431 (evidence + dispatch replay).
// 435 (two worktrees, near-identical task text) is intentionally not covered here: see the note at the bottom.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph, taskRevision } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, p) => runHook({ projectRoot: c.projectRoot, deadlineMs: 5000, payload: { session_id: c.sessionKey, ...p } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const spawn = (c, id, extra = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', ...extra } });
const finish = (c, id, status = 'completed') => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { status } });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const goal = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const taskOf = async (c, re) => Object.values((await loadGraph(c)).state.tasks).find((t) => re.test(t.title));
// give every task without an AC one AC per requirement, then return the AC id of the task matching `re`
async function ensureAcs(c) {
  await mutateGraph(c, (g) => {
    for (const t of Object.values(g.state.tasks)) if (!(t.acIds || []).length) for (const rid of t.reqIds || []) g.addAc({ taskId: t.id, reqId: rid });
    return true;
  }, { shouldPersist: (v) => v });
}
const acOf = async (c, re) => { const t = await taskOf(c, re); return (await loadGraph(c)).state.tasks[t.id].acIds[0]; };
const evidence = (c, acId, ref) => mutateGraph(c, (g) => g.recordEvidence(acId, { kind: 'test', ref, missionId: c.missionId }), { shouldPersist: () => true });

const APPENDIX = 'The release gate must set maxConcurrentSubagents=8 and write the notes to docs/release/x.md.';
const filler = Array.from({ length: 200 }, (_, i) => `Context sentence number ${i} describes the legacy background of the importer, its history and the surrounding systems only.`).join(' ');
const MASTER = [
  'Build the release importer.',
  '1. Add an invoice list screen to the portal.',
  '2. Add a CSV export for invoices.',
  '3. Write the refund API endpoint.',
  filler,
  'Appendix',
  APPENDIX,
].join('\n');

describe('422 long master: binding requirement in the final appendix', () => {
  it('422: closure refuses while only the appendix requirement is unverified, names it, and passes once verified', async () => {
    const c = await setup();
    await prompt(c, MASTER);
    await ensureAcs(c);
    const g = await loadGraph(c);
    const app = Object.values(g.state.reqs).find((r) => /maxConcurrentSubagents=8/.test(r.text));
    expect(app).toBeTruthy();
    const appTasks = g.tasksForReq(app.id);
    expect(appTasks.length).toBeGreaterThan(0);
    const appAcs = new Set(appTasks.flatMap((t) => t.acIds));
    let n = 0;
    for (const ac of Object.keys(g.state.acs).filter((id) => !appAcs.has(id))) await evidence(c, ac, `early-${n++}`);
    const refused = await check(c);
    expect(refused.verdict).toBe('not-closable');
    expect(refused.unverified.map((u) => u.id)).toEqual([app.id]);
    expect(refused.items.join('\n')).toContain(`${app.id}: no verified AC evidence`);
    for (const ac of appAcs) await evidence(c, ac, 'appendix-ok');
    const ok = await check(c);
    expect(ok.unverified).toEqual([]);
    expect(ok.verdict).toBe('closable');
  }, 60000);
});

describe('424/425 owner steering mid-work', () => {
  const BASE = 'Build the billing portal.\n1. Add an invoice list screen to the portal.\n2. Add a CSV export for invoices.';
  const STEER = 'Update the CSV export for invoices to use semicolons.';
  async function steered() {
    const c = await setup();
    await prompt(c, BASE);
    await spawn(c, 'toolu_root');
    await ensureAcs(c);
    const csvAc = await acOf(c, /CSV export/i);
    const invAc = await acOf(c, /invoice list/i);
    await evidence(c, csvAc, 'csv-old');
    await evidence(c, invAc, 'inv-old');
    for (const id of Object.keys((await loadGraph(c)).state.acs).filter((x) => x !== csvAc && x !== invAc)) await evidence(c, id, `other-${id}`);
    await finish(c, 'toolu_root');
    const rootGoal = goal(c).goalId;
    return { c, csvAc, invAc, rootGoal };
  }
  it('424: steering keeps the root goal; old-revision evidence no longer satisfies the changed criterion, new evidence does', async () => {
    const { c, csvAc, rootGoal } = await steered();
    expect((await check(c)).verdict).toBe('closable');
    await prompt(c, STEER);
    const csv = await taskOf(c, /CSV export/i);
    expect(taskRevision(csv)).toBe(2);
    expect(goal(c).goalId).toBe(rootGoal);
    const stale = await check(c);
    expect(stale.verdict).toBe('not-closable');
    // the old evidence (rev 1) does not satisfy the changed criterion: its requirement is unverified (invalidated or stale)
    const csvReq = (await loadGraph(c)).state.tasks[csv.id].reqIds[0];
    expect([...stale.unverified, ...stale.stale].map((x) => x.id)).toContain(csvReq);
    await mutateGraph(c, (gr) => { for (const [id, ac] of Object.entries(gr.state.acs)) if (ac.status !== 'verified') gr.recordEvidence(id, { kind: 'test', ref: `rev2-${id}`, missionId: c.missionId }); return true; }, { shouldPersist: (v) => v });
    const g = await loadGraph(c);
    expect(g.state.acs[csvAc].evidence.map((e) => e.taskRevision)).toEqual([1, 2]);
    const ok = await check(c);
    expect(ok.stale).toEqual([]);
    expect(ok.verdict).toBe('closable');
    expect(goal(c).goalId).toBe(rootGoal);
  });
  it('425: evidence of an unaffected task still counts after the steering', async () => {
    const { c, invAc } = await steered();
    await prompt(c, STEER);
    const inv = await taskOf(c, /invoice list/i);
    expect(taskRevision(inv)).toBe(1);
    const r = await check(c);
    const g = await loadGraph(c);
    const invReq = g.state.tasks[inv.id].reqIds[0];
    expect(g.state.acs[invAc].status).toBe('verified');
    expect(r.stale.map((s) => s.id)).not.toContain(invReq);
    expect(r.unverified.map((u) => u.id)).not.toContain(invReq);
  });
});

describe('431 evidence recorded before the dispatch launch/ack is replayed', () => {
  it('431: replayed launch and end keep the evidence, credit it once, and add no duplicate dispatch', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    await spawn(c, 'toolu_a');
    await ensureAcs(c);
    const [acId] = Object.keys((await loadGraph(c)).state.acs);
    await evidence(c, acId, 'early-evidence');
    const before = (await loadGraph(c)).state.acs[acId].evidence;
    await spawn(c, 'toolu_a'); // replayed launch
    await finish(c, 'toolu_a'); await finish(c, 'toolu_a'); // end + replayed end
    await evidence(c, acId, 'early-evidence'); // replayed evidence record
    const after = (await loadGraph(c)).state.acs[acId];
    expect(after.status).toBe('verified');
    expect(after.evidence).toHaveLength(1);
    expect(after.evidence[0]).toMatchObject({ ref: 'early-evidence', ts: before[0].ts });
    expect(goal(c).dispatches.filter((d) => d.toolUseId === 'toolu_a')).toHaveLength(1);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => /dispatch/.test(e.kind) && !/end/.test(e.kind))).toHaveLength(1);
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect((await check(c)).verdict).toBe('closable');
  });
});

// 435 (two authorized worktrees, near-identical task text) is NOT tested: the mission graph is keyed by mission/session only;
// worktree binding (runtime/mission/worktree-binding.mjs, safe-patch-core.mjs) scopes edit targets, not requirements or evidence,
// so there is no deterministic requirement/evidence-to-worktree binding to assert. Edit-target binding is covered by a25AdhocWorktree.test.js.
