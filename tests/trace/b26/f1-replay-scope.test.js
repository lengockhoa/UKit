// @test-size medium
// b26 F1 product fixes, part 1 (real `ukit mission` CLI, capture hook and mission runtime on temp projects; the drift case
// uses a real git repo and executes its check with `--run`). Proves: a verification replay after candidate drift or owner
// steering records fresh proof or is refused with a reason, never reported verified silently (V5-08:355); a milestone
// result for unadmitted expanded scope is refused with its reason and credited once the owner accepts it (V5-15:309);
// re-applying an unchanged prompt record reuses its stored requirement mapping (V5-01:097); an open side-effect intent
// keeps the mission not closable with a named reason until its receipt lands (V5-10:097). 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { cleanRoots, mkRoot, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { send, check, record, MASTER, STEER } from '../../mission/w84MissionJourneyHarness.js';
import { ensureMission, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { getPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { candidateOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { setPlan, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const cli = async (c, ...argv) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, sessionKey: c.sessionKey, log: (l) => lines.push(String(l)) });
  const code = process.exitCode || 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
const closeCheck = async (c) => JSON.parse((await cli(c, 'close-check', '--json')).out);
const evs = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);
const ac = async (c, id) => (await loadGraph(c)).state.acs[id];
const auditOf = (rep, id) => rep.audit.find((a) => a.id === id);
// A check command that passes on every platform shell (sh and cmd.exe).
const RUN = 'node -e "process.exit(0)"';

describe('b26 F1: replay, scope expansion, mapping reuse and open intents', () => {
  it('[V5-08:355] candidate drift and owner steering: a replayed result is refused with a reason, a check run now on the current candidate and revision is recorded', async () => {
    const root = mkRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.claude/\n');
    fs.writeFileSync(path.join(root, 'src', 'csv.js'), 'export const sep = ",";\n');
    seedGitRepo(root);
    const c = { projectRoot: root, missionId: ensureMission({ projectRoot: root, sessionKey: 's1' }).missionId, sessionKey: 's1' };
    await send(c, MASTER);
    const cand0 = candidateOf(root);

    // Real case selection: the check is run for AC-1 only, and its result scope is the current candidate and revision 1.
    const first = await cli(c, 'verify', 'AC-1', 'test', RUN, '--run');
    expect(first).toEqual({ out: `[UKit] mission: verified AC-1 by test ${RUN}`, code: 0 });
    expect((await ac(c, 'AC-1')).evidence).toEqual([expect.objectContaining({ kind: 'test', ref: RUN, taskRevision: 1, candidate: cand0, runBound: expect.objectContaining({ via: 'run', exitCode: 0 }) })]);
    expect(auditOf(await check(c), 'R-1')).toMatchObject({ outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: RUN, taskRevision: 1 }] });
    // Unchanged candidate: the same replay is a no-op on proof that still covers it (no second record).
    expect((await cli(c, 'verify', 'AC-1', 'test', RUN, '--run')).code).toBe(0);
    expect((await ac(c, 'AC-1')).evidence).toHaveLength(1);

    // Candidate drift: the working tree changes, so the recorded result no longer covers the current candidate.
    fs.writeFileSync(path.join(root, 'src', 'csv.js'), 'export const sep = ";";\n');
    const cand1 = candidateOf(root);
    expect(cand1.dirtySha).not.toBe(cand0.dirtySha);
    expect((await check(c)).stale).toEqual([{ id: 'R-1', files: [], reason: 'candidate-changed' }]);
    // A ledger receipt of the same command is a replay that may predate the change: refused with the reason, nothing recorded.
    const ledger = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', 's1.json');
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    fs.writeFileSync(ledger, JSON.stringify({ receipts: [{ kind: 'verification', success: true, exitCode: 0, ts: Date.now(), command: RUN }] }));
    const replay = await cli(c, 'verify', 'AC-1', 'test', RUN);
    expect(replay).toEqual({ out: '[UKit] mission: refused AC-1 (replayed-stale-evidence)', code: 1 });
    expect((await ac(c, 'AC-1')).evidence).toHaveLength(1);
    expect((await check(c)).stale).toEqual([{ id: 'R-1', files: [], reason: 'candidate-changed' }]);
    // The check executed now is fresh proof for the drifted candidate: recorded and R-1 is satisfied again.
    expect(await cli(c, 'verify', 'AC-1', 'test', RUN, '--run')).toEqual({ out: `[UKit] mission: verified AC-1 by test ${RUN}`, code: 0 });
    const afterDrift = (await ac(c, 'AC-1')).evidence;
    expect(afterDrift).toHaveLength(2);
    expect(afterDrift[1]).toMatchObject({ candidate: cand1, taskRevision: 1 });
    const repDrift = await check(c);
    expect(repDrift.stale).toEqual([]);
    expect(auditOf(repDrift, 'R-1').outcome).toBe('satisfied');

    // Owner steering revises T-1: proof recorded for revision 1 does not cover revision 2.
    await send(c, STEER);
    const t1 = (await loadGraph(c)).state.tasks['T-1'];
    expect(t1.revision).toBe(2);
    const steered = await check(c);
    expect(auditOf(steered, 'R-1')).toMatchObject({ outcome: 'unverified', results: [] });
    expect(steered.unverified).toContainEqual({ id: 'R-1', reason: 'unverified-ac' });
    expect(await cli(c, 'verify', 'AC-1', 'test', RUN)).toEqual({ out: '[UKit] mission: refused AC-1 (replayed-stale-evidence)', code: 1 });
    expect((await ac(c, 'AC-1')).evidence).toHaveLength(2);
    expect(await cli(c, 'verify', 'AC-1', 'test', RUN, '--run')).toEqual({ out: `[UKit] mission: verified AC-1 by test ${RUN}`, code: 0 });
    const rep = await check(c);
    expect(auditOf(rep, 'R-1')).toMatchObject({ outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: RUN, taskRevision: 2 }] });

    // Case selection stayed exact: AC-2 (the other requirement) was never credited by these runs, and every executed run
    // is journaled with its target, the AC it was selected for and the candidate it ran on.
    const ac2 = await ac(c, 'AC-2');
    expect(ac2.status).not.toBe('verified');
    expect(ac2.evidence ?? []).toEqual([]);
    expect(auditOf(rep, 'R-2').outcome).toBe('unverified');
    const runs = evs(c, 'verify.run').map((e) => e.data);
    expect(runs).toHaveLength(4);
    expect(runs.every((d) => d.target === 'AC-1' && d.status === 'passed' && d.expected.map((x) => x.ac).join() === 'AC-1')).toBe(true);
    expect(runs.map((d) => d.candidate.dirtySha)).toEqual([cand0.dirtySha, cand0.dirtySha, cand1.dirtySha, cand1.dirtySha]);
  });

  it('[V5-15:309] scope expansion handling: a milestone result for unadmitted expanded scope is refused with its reason; after the owner accepts it the same result is credited', async () => {
    const c = await setup('s1');
    await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'csv export' }] });
    expect((await cli(c, 'plan', 'expansion', 'propose', 'cache', 'Add a report cache')).code).toBe(0);
    expect((await cli(c, 'plan', 'expansion', 'propose', 'pdf', 'Add a PDF export')).code).toBe(0);
    const updates = () => evs(c, 'milestone.update').length;
    const u0 = updates();

    // Unadmitted (proposed) and declined expansions: refused with the exact reason, no milestone recorded or credited.
    expect(await cli(c, 'plan', 'milestone', 'x-cache', 'done')).toEqual({ out: '[UKit] mission: plan milestone x-cache -> done failed (unadmitted-expansion (proposed)).', code: 1 });
    expect((await cli(c, 'plan', 'expansion', 'declined', 'pdf')).code).toBe(0);
    expect(await cli(c, 'plan', 'milestone', 'x-pdf', 'done')).toEqual({ out: '[UKit] mission: plan milestone x-pdf -> done failed (unadmitted-expansion (declined)).', code: 1 });
    // A result for a milestone that is not in scope at all is refused too.
    expect(await cli(c, 'plan', 'milestone', 'M9', 'done')).toEqual({ out: '[UKit] mission: plan milestone M9 -> done failed (unknown-milestone).', code: 1 });
    expect(updates()).toBe(u0);
    expect(readPlan(c.projectRoot, c.missionId).milestones.map((m) => `${m.id}:${m.status}`)).toEqual(['M1:pending']);

    // Owner accepts the expansion: it becomes an in-scope milestone, and the same result is now recorded for it only.
    expect((await cli(c, 'plan', 'expansion', 'accepted', 'cache')).code).toBe(0);
    expect(await cli(c, 'plan', 'milestone', 'x-cache', 'done')).toEqual({ out: '[UKit] mission plan: milestone x-cache -> done.', code: 0 });
    expect(updates()).toBe(u0 + 1);
    expect(readPlan(c.projectRoot, c.missionId).milestones.map((m) => `${m.id}:${m.status}`)).toEqual(['M1:pending', 'x-cache:done']);
  });

  it('[V5-01:097] requirement mapping and applicability: re-applying an unchanged prompt record reuses the stored mapping; a changed record is mapped anew', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    const g0 = (await loadGraph(c)).state;
    const mapping = (st) => ({ reqs: st.reqs, tasks: st.tasks, acs: st.acs });
    const before = JSON.stringify(mapping(g0));
    const reqIds = Object.values(g0.reqs).filter((r) => r.promptId === 'P-1').map((r) => r.id);
    expect(reqIds).toEqual(['R-1', 'R-2']);
    expect(Object.values(g0.reqs).map((r) => r.status)).toEqual(['active', 'active']);
    const n0 = readEvents(c.projectRoot, c.missionId).length;

    // Unchanged evidence (the journaled P-1 record, as a retried graph mutation re-applies it): the stored mapping is reused.
    const p1 = getPrompt(c.projectRoot, c.missionId, 'P-1');
    const again = await mutateGraph(lib(c), (g) => g.applyPrompt(p1));
    expect(again.value).toEqual({ relation: { type: 'reused', targets: [], method: 'stored-mapping' }, reqIds: ['R-1', 'R-2'], taskIds: ['T-1', 'T-2'], acIds: ['AC-1', 'AC-2'], workstream: g0.reqs['R-1'].ws, reused: true });
    expect(readEvents(c.projectRoot, c.missionId)).toHaveLength(n0);
    expect(JSON.stringify(mapping((await loadGraph(c)).state))).toBe(before);

    // Changed evidence: the same record id with a different requirement is not reused; it is mapped to a new requirement.
    const changed = await mutateGraph(lib(c), (g) => g.applyPrompt({ ...p1, text: 'Add a PDF export to the invoices page.' }));
    expect(changed.value.reused).toBeUndefined();
    expect(changed.value.relation.type).not.toBe('reused');
    expect(changed.value.reqIds).toEqual(['R-3']);
    expect((await loadGraph(c)).state.reqs['R-3']).toMatchObject({ status: 'active', text: 'Add a PDF export to the invoices page' });
  });

  it('[V5-10:097] operation effect reconciliation and no false completion: an intent without a receipt keeps the mission not closable with a named reason; the receipt closes it', async () => {
    const c = await setup('s1');
    await send(c, 'Add a CSV export to the reports page.');
    await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'csv export', status: 'done' }] });
    expect((await record(c, 'AC-1', { ref: 'vitest#csv' })).ok).toBe(true);
    expect(await closeCheck(c)).toMatchObject({ verdict: 'closable', openIntents: [], items: [] });

    expect((await cli(c, 'plan', 'intent', 'tag-1', 'tag', 'v1.0.0')).code).toBe(0);
    const open = await closeCheck(c);
    expect(open).toMatchObject({ verdict: 'not-closable', status: 'open', openIntents: [{ id: 'tag-1', action: 'tag', target: 'v1.0.0' }] });
    expect(open.items).toEqual(['open-intent-unreceipted: tag-1 (tag -> v1.0.0) has an intent but no receipt; check the target, then record its receipt (success|failure|absent) before closing']);
    // Unchanged evidence: the same finding is reported again, never flipped to closable.
    expect(await closeCheck(c)).toEqual(open);

    // The receipt reconciles the effect: the finding is re-evaluated and the mission is closable.
    expect((await cli(c, 'plan', 'receipt', 'tag-1', 'success', 'git tag v1.0.0')).code).toBe(0);
    expect(readPlan(c.projectRoot, c.missionId).mutations).toEqual([expect.objectContaining({ id: 'tag-1', action: 'tag', status: 'success' })]);
    expect(await closeCheck(c)).toMatchObject({ verdict: 'closable', openIntents: [], items: [] });
  });
});
