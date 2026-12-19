// @test-size medium — honest resource profile: three real mission drives (recordPrompt ->
// classify -> graph apply -> persist -> closureCheck) over throwaway mission roots, plus the
// journal reads and producer stamps; no spawns heavier than the runtime itself.
// Cases: 3.
import { afterAll, describe, expect, it } from 'vitest';

import { producerLabel, producerOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { getPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import {
  expectRowIdentity,
  loadGraph,
  missionCleanRoots,
  missionFeed,
  missionSetup,
  sentenceOf,
  sha256,
} from './lane5-helpers.mjs';

afterAll(() => { missionCleanRoots(); });

const closure = (ctx) => closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1' });

describe('b36 lane 5 — obligation/closure inventory rows (V5-10:041/042/045)', () => {
  it('[V5-10:041] "[Implement Obligation inventory] Establish the current implementation and expected effect of complete master, accepted steering, and canonical gate." — a mixed master inventories every obligation kind, steering extends it, and the canonical gate audits exactly the work orders', { timeout: 30_000 }, async () => {
    expectRowIdentity('041');
    expect(expect.getState().currentTestName, 'V5-10:041 the it() title carries the exact master sentence').toContain('[Implement Obligation inventory]');
    const ctx = await missionSetup('s1');
    // Complete mixed master: defect work order + suggestion + change request + pure prohibition.
    const MASTER = 'Fix the crash when the totals file is empty. Consider adding a cache for the report view. Move the export button to the toolbar. Do not ship the beta flag to production.';
    const first = await missionFeed(ctx, MASTER);
    const g = await loadGraph(ctx);
    const reqs = Object.values(g.state.reqs);
    const kinds = reqs.map((r) => r.kind);
    expect(kinds, 'V5-10:041 the complete master inventories multiple obligation kinds (defect, suggestion, prohibition)').toEqual(expect.arrayContaining(['defect', 'suggestion', 'prohibition']));
    expect(first.applied.reqIds.length, 'V5-10:041 every extracted requirement enters the inventory in one apply').toBe(reqs.length);

    // Pure prohibition: a restriction, not a work order — no task and no AC.
    const prohibition = reqs.find((r) => r.kind === 'prohibition');
    expect(prohibition?.text, 'V5-10:041 the prohibition clause is inventoried verbatim').toBe('Do not ship the beta flag to production');
    expect(Object.values(g.state.tasks).filter((t) => t.reqIds.includes(prohibition.id)), 'V5-10:041 the pure prohibition carries no task').toHaveLength(0);
    expect(Object.values(g.state.acs).filter((a) => a.reqId === prohibition.id), 'V5-10:041 the pure prohibition carries no acceptance criterion').toHaveLength(0);
    // Advisory suggestion: inventoried, but not a work order either — no task, no AC.
    const suggestion = reqs.find((r) => r.kind === 'suggestion');
    expect(suggestion?.text, 'V5-10:041 the suggestion clause is inventoried verbatim').toBe('Consider adding a cache for the report view');
    expect(Object.values(g.state.tasks).filter((t) => t.reqIds.includes(suggestion.id)), 'V5-10:041 the advisory suggestion carries no task').toHaveLength(0);
    // Work orders: defect requirements get their own task and AC.
    for (const r of reqs.filter((x) => x.kind === 'defect')) {
      expect(Object.values(g.state.tasks).some((t) => t.reqIds.includes(r.id)), `V5-10:041 work-order ${r.id} (${r.kind}) carries a task`).toBe(true);
      expect(Object.values(g.state.acs).some((a) => a.reqId === r.id), `V5-10:041 work-order ${r.id} (${r.kind}) carries an acceptance criterion`).toBe(true);
    }

    // Accepted steering extends the inventory: a new child requirement and a task revision bump.
    const steer = await missionFeed(ctx, 'Also fix the off-by-one in the totals rounding.');
    expect(steer.applied.reqIds.length, 'V5-10:041 the accepted steering contributes its own requirement').toBeGreaterThan(0);
    const g2 = await loadGraph(ctx);
    const steered = Object.values(g2.state.tasks).find((t) => t.revision > 1);
    expect(steered?.revision, 'V5-10:041 the steered task sits at revision 2').toBe(2);
    expect(steered?.revisedBy, 'V5-10:041 the revision names the steering prompt').toBe(steer.prompt.promptId);
    expect(steered?.revisionLog?.[0]?.reqIds, 'V5-10:041 the revision log names the steering child requirement').toEqual(steer.applied.reqIds);

    // Canonical gate: closureCheck audits exactly the work orders (prohibition stays out; the
    // steering child is in) and reports each as unverified without proof.
    const rep = await closure(ctx);
    const audited = rep.audit.map((a) => a.id);
    expect(audited, 'V5-10:041 the canonical gate audits the defect work order').toContain(reqs.find((r) => r.kind === 'defect').id);
    expect(audited, 'V5-10:041 the canonical gate audits the steering child requirement').toContain(steer.applied.reqIds[0]);
    expect(audited, 'V5-10:041 the pure prohibition is not audited as a work order').not.toContain(prohibition.id);
    expect(audited, 'V5-10:041 the advisory suggestion is not audited as a work order').not.toContain(suggestion.id);
    expect(rep.audit.every((a) => a.outcome === 'unverified' && Array.isArray(a.results)), 'V5-10:041 each audited work order reports unverified with its result list').toBe(true);
    expect(rep.requirements.total, 'V5-10:041 the gate total counts exactly the work-order requirements (prohibition excluded)').toBe(audited.length);
  });

  it('[V5-10:042] "Build from the immutable original and effective owner revision." — revisions keep the byte-exact original, the journal stays immutable, the revision chain is predecessor-linked, and an identical steering replay never double-bumps', { timeout: 30_000 }, async () => {
    expectRowIdentity('042');
    expect(expect.getState().currentTestName, 'V5-10:042 the it() title carries the exact master sentence').toContain(sentenceOf('042'));
    const ctx = await missionSetup('s1');
    const MASTER = 'Fix the rounding bug in src/totals.js.';
    const first = await missionFeed(ctx, MASTER);
    const g0 = await loadGraph(ctx);
    const r1 = Object.values(g0.state.reqs)[0];
    const t1 = Object.values(g0.state.tasks)[0];
    const originalText = r1.text;
    const originalPromptId = first.prompt.promptId;

    // Accepted steering: revision 2 on the owner task, linked back to its predecessor.
    const steer = await missionFeed(ctx, 'Also fix the negative rounding case in src/totals.js.');
    const g1 = await loadGraph(ctx);
    const steered = Object.values(g1.state.tasks).find((t) => t.id === t1.id);
    expect(steered.revision, 'V5-10:042 the effective owner revision is 2 after accepted steering').toBe(2);
    expect(steered.revisionLog, 'V5-10:042 the revision chain links revision 2 to predecessor 1 via the steering prompt').toEqual([
      { revision: 2, predecessor: 1, promptId: steer.prompt.promptId, reqIds: steer.applied.reqIds },
    ]);

    // The immutable original: the requirement's revision history keeps the byte-exact first text,
    // the journal text and its content sha never change, and the task identity is stable.
    const r1After = Object.values(g1.state.reqs).find((r) => r.id === r1.id);
    expect(r1After.revisions?.[0], 'V5-10:042 the original requirement revision is preserved byte-exact with its prompt id').toEqual({ promptId: originalPromptId, text: originalText });
    expect(r1After.text, 'V5-10:042 the original requirement text is unchanged after steering').toBe(originalText);
    const jp = getPrompt(ctx.projectRoot, ctx.missionId, originalPromptId);
    expect(jp.text, 'V5-10:042 the journal keeps the original master text byte-exact').toBe(MASTER);
    expect(jp.textSha256, 'V5-10:042 the journal content sha equals sha256 of the original master').toBe(sha256(MASTER));
    const steerJp = getPrompt(ctx.projectRoot, ctx.missionId, steer.prompt.promptId);
    expect(steerJp.textSha256, 'V5-10:042 the steering prompt has its own immutable content sha').toBe(sha256('Also fix the negative rounding case in src/totals.js.'));
    expect(steered.id, 'V5-10:042 the task id survives steering unchanged').toBe(t1.id);
    expect(steered.title, 'V5-10:042 the task title survives steering unchanged').toBe(t1.title);

    // Identical steering replay: deduped, no new requirement, no double revision bump.
    const replay = await missionFeed(ctx, 'Also fix the negative rounding case in src/totals.js.');
    expect(replay.applied.deduped, 'V5-10:042 the identical steering replay is deduped, not a new revision').toBe(true);
    expect(replay.applied.reqIds, 'V5-10:042 the replay contributes no requirement').toEqual([]);
    const g2 = await loadGraph(ctx);
    const after = Object.values(g2.state.tasks).find((t) => t.id === t1.id);
    expect(after.revision, 'V5-10:042 the effective owner revision stays 2 after the replay').toBe(2);
    expect(after.revisionLog, 'V5-10:042 the revision chain keeps exactly one entry after the replay').toHaveLength(1);
    expect(Object.values(g2.state.reqs).filter((r) => r.parent).length, 'V5-10:042 the replay adds no second child requirement').toBe(Object.values(g1.state.reqs).filter((r) => r.parent).length);
  });

  it('[V5-10:045] "Associate each requirement with intended behavior and evidence owner." — every requirement binds text + source span + task + AC, and evidence stamps its owner with a neutral label when unowned', { timeout: 30_000 }, async () => {
    expectRowIdentity('045');
    expect(expect.getState().currentTestName, 'V5-10:045 the it() title carries the exact master sentence').toContain(sentenceOf('045'));
    const ctx = await missionSetup('s1');
    const MASTER = 'Fix the export path in src/export.js. Add the toolbar button to the report view.';
    const first = await missionFeed(ctx, MASTER);
    const g = await loadGraph(ctx);
    const reqs = Object.values(g.state.reqs);
    expect(reqs.length, 'V5-10:045 the master associates more than one requirement').toBeGreaterThan(0);

    // Intended behavior: each requirement carries its text plus a real source span into the master.
    for (const r of reqs) {
      expect(r.text?.length, `V5-10:045 ${r.id} carries intended-behavior text`).toBeGreaterThan(0);
      expect(r.span, `V5-10:045 ${r.id} carries a source span`).toBeTruthy();
      expect(MASTER.slice(r.span.start, r.span.end), `V5-10:045 ${r.id} span slices the master to exactly its text`).toBe(r.text);
    }

    // Association: requirement -> task -> AC links are complete and consistent.
    const tasks = Object.values(g.state.tasks);
    const acs = Object.values(g.state.acs);
    expect(tasks.length, 'V5-10:045 the master yields tasks for its work orders').toBeGreaterThan(0);
    for (const t of tasks) {
      expect(t.reqIds.length, `V5-10:045 task ${t.id} names its requirements`).toBeGreaterThan(0);
      expect(t.reqIds.every((id) => Boolean(g.state.reqs[id])), `V5-10:045 task ${t.id} points at existing requirements`).toBe(true);
      expect(acs.some((a) => a.taskId === t.id), `V5-10:045 task ${t.id} has an acceptance criterion`).toBe(true);
    }
    for (const a of acs) {
      expect(g.state.reqs[a.reqId], `V5-10:045 AC ${a.id} points at an existing requirement`).toBeTruthy();
      expect(g.state.tasks[a.taskId], `V5-10:045 AC ${a.id} points at an existing task`).toBeTruthy();
    }

    // Evidence owner: a stamped record keeps the producer and the owner digest; an unowned record
    // gets the neutral provenance label (never a version guess).
    const acId = acs[0].id;
    const owned = producerOf({ sessionKey: 'worker-9', env: { UKIT_HOST: 'claude-code' } });
    expect(g.recordEvidence(acId, { kind: 'test', ref: 'vitest run tests/export.test.js', runBound: { exitCode: 0, via: 'run', ts: 1 }, producer: owned }), 'V5-10:045 the owned evidence record is accepted').toBe(true);
    expect(g.recordEvidence(acId, { kind: 'review', ref: 'unowned review note' }), 'V5-10:045 the unowned evidence record is accepted too').toBe(true);
    const acEvs = g.state.acs[acId].evidence;
    const ownedEv = acEvs.find((e) => e.ref === 'vitest run tests/export.test.js');
    const unownedEv = acEvs.find((e) => e.ref === 'unowned review note');
    expect(ownedEv.evidenceOwner, 'V5-10:045 the owned record stamps the session digest as evidence owner').toBe(owned.session);
    expect(ownedEv.producer, 'V5-10:045 the owned record keeps the full producer').toEqual(owned);
    expect(producerLabel(ownedEv), 'V5-10:045 the owned record labels its real engine').toBe('claude-code');
    expect(producerLabel(unownedEv), 'V5-10:045 the unowned record gets the neutral no-producer label').toBe('unknown (no producer recorded)');

    // Scope tooth: evidence naming a different requirement than the AC's own is refused.
    const otherReq = reqs.find((r) => r.id !== acs[0].reqId);
    expect(g.recordEvidence(acId, { kind: 'test', ref: 'vitest run tests/mismatched.test.js', reqId: otherReq.id }), 'V5-10:045 evidence for a foreign requirement is refused on the AC').toBe(false);
    expect(g.lastRejection, 'V5-10:045 the refusal reason is foreign-requirement').toBe('foreign-requirement');
    expect(first.applied.reqIds.length, 'V5-10:045 the association was built in the single master apply').toBe(reqs.length);
  });
});
