// @test-size small
// Lane 3 / mission journey rows (V5-14:221, V5-14:230, V5-15:092).
// Every row drives the REAL mission plan runtime (template_project/.claude/ukit/runtime/mission/
// plan.mjs + store.mjs) over a real temp-root mission journal: normal entry, a candidate-bound
// decision, a side effect with intent -> receipt, verification evidence, a verified Next handoff
// and a blocker with a precise prerequisite. In-process; no child processes.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expectGapTie, finalAuditDrive, journeyDrive, ledgerRow, sentenceOf, sha16 } from './lane3-helpers.mjs';

beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const assertRowIdentity = (ws, id) => {
  const sentence = sentenceOf(ws, id);
  const row = ledgerRow(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  expectGapTie(ws, id, `${ws}:${id} row identity`);
  return sentence;
};

describe('b36 lane 3 — mission journey (V5-14:221/230, V5-15:092)', () => {
  it('V5-14:221 — "[Implement Complete four-case acceptance] Establish the current implementation and expected effect of normal entry to decision, side effect, and final verification." (four-case acceptance journey)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '221');
    const d = await journeyDrive();
    const { plan } = d;
    // Case 1 — normal entry: a real plan folded over a real mission journal with real milestones.
    expect(d.missionId).toBeTruthy();
    const st1Json = JSON.stringify(d.st1);
    expect(st1Json).toContain('b36 lane-3 four-case journey');
    expect(st1Json).toContain('decide and apply');
    expect(st1Json).toContain('handoff to the next caller');
    // Case 2 — decision: a real candidate-bound decision folded into the same state.
    expect(d.receipts.decision.ok).toBe(true);
    expect(st1Json).toContain('route the repair through local-fix; shared-edit rejected as out of scope');
    // Case 3 — side effect: real bytes written in the temp root; the mutation went intent ->
    // receipt and the receipt ref is the real content hash of the produced file.
    expect(d.receipts.intent.ok).toBe(true);
    expect(d.receipts.receipt.ok).toBe(true);
    const onDisk = createHash('sha256').update(fs.readFileSync(path.join(d.root, d.targetRel))).digest('hex');
    expect(onDisk).toBe(d.contentSha);
    expect(st1Json).toContain(d.contentSha);
    // Case 4 — final verification: verification evidence bound to the same ref, and the Next step
    // carries the actually-run verification command with result ok.
    expect(d.receipts.evidence.ok).toBe(true);
    expect(st1Json).toContain('yarn vitest run tests/store.test.js');
    expect(d.next1.kind).toBe('action');
    expect(d.next1.action).toBe('Continue m2: handoff to the next caller');
    expect(st1Json).toContain('"result":"ok"');
  });

  it('V5-14:230 — "Specify how normal entry to decision, side effect, and final verification hands off a verified result or precise outstanding prerequisite to the next real caller." (verified handoff vs precise prerequisite)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '230');
    const d = await journeyDrive();
    const { plan } = d;
    // Handoff of a verified result: the executed Next step is linked into the trace with what
    // actually ran (the verification command) and its result, readable by the next caller.
    const trace = Array.isArray(plan.renderTrace(d.st1)) ? plan.renderTrace(d.st1).join('\n') : String(plan.renderTrace(d.st1));
    expect(trace).toContain('executed: yarn vitest run tests/store.test.js');
    expect(trace).toContain('[ok]');
    // Handoff of a precise outstanding prerequisite: a blocker names cause AND prerequisite, and
    // nextStep switches the caller to the blocked state carrying it.
    expect(d.next2.kind).toBe('blocked');
    const blockersJson = JSON.stringify(d.next2.blockers ?? d.next2);
    expect(blockersJson).toContain('approval wait: publish permission for 1.2.3');
    expect(blockersJson).toContain('owner grants publish for 1.2.3');
    // The mutation-intent handoff: reconcile() returns the precise corrective action for the next
    // caller when a receipt is outstanding (driven on the final-audit fixture).
    const audit = await finalAuditDrive();
    const actions = JSON.stringify(audit.reconciled.actions ?? audit.reconciled);
    expect(actions).toContain('run ukit mission plan receipt mut-1 success|absent');
    expect(actions).toContain('never replay blindly');
  });

  it('V5-15:092 — "Establish small scoped change works through normal paths as observable proof for this workstream on the candidate it affects." (scoped change, observable proof)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-15', '092');
    const d = await journeyDrive();
    const { plan } = d;
    // Small scoped: the whole journey is scoped to exactly one file.
    expect(JSON.stringify(d.st1)).toContain('"scope":"src/store.js"');
    // Normal paths: intend -> confirm went through the real runtime fold, no shortcut.
    expect(d.receipts.intent.ok).toBe(true);
    expect(d.receipts.receipt.ok).toBe(true);
    // Observable proof: the receipt ref equals a fresh hash of the real file on disk.
    const onDisk = createHash('sha256').update(fs.readFileSync(path.join(d.root, d.targetRel))).digest('hex');
    expect(onDisk).toBe(d.contentSha);
    // On the candidate it affects: the plan's candidate is cand-1 and the evidence is bound to it.
    expect(JSON.stringify(d.st1)).toContain('cand-1');
    // Refusal teeth through the same normal path: an unknown mutation id is refused, and a
    // duplicate receipt for the same id is idempotent (no double fold, still ok).
    const unknown = await plan.confirmMutation({ projectRoot: d.root, missionId: d.missionId, sessionKey: d.sessionKey, id: 'mut-unknown', outcome: 'success', ref: d.contentSha });
    expect(unknown.ok).toBe(false);
    const duplicate = await plan.confirmMutation({ projectRoot: d.root, missionId: d.missionId, sessionKey: d.sessionKey, id: 'mut-1', outcome: 'success', ref: d.contentSha });
    expect(duplicate.ok).toBe(true);
  });
});
