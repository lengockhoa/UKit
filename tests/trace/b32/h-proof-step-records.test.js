// @test-size small
// Lane h (batch 32, proof lane) — the committed owner-summary proof records must carry real,
// resolving evidence for a row's process-step sentence before that ledger row may close.
//
// Mechanism: scripts/release/owner-report-from-proof.mjs renders docs/release/v5-owner-summary-vi.md
// + docs/release/v5-owner-summary-proof.json (both committed). The proof JSON carries per-row records
// {item, textSha, section, refs}. Closure bar (batch 32): a row closes ONLY if (1) the cited proof
// record for the row EXISTS in the committed proof JSON, (2) every one of its refs resolves to a
// tracked repo path (+#L<n> within EOF), (3) the record's textSha equals the row's ledger textSha,
// and (4) the record cites the process-step family's committed driving test + batch closure evidence.
// Tests here are read-only over the committed JSON; the renderer is never executed.
//
// State: the renderer extension (commit 4285b986 on b32/int) added the five process-step families
// (005 join-task / 006 root-task / 032 disposable-consumer / 033 source-versions / 038
// handoff-representation) to the FAMILIES table — each record cites the committed shared driving
// test for its family (batch-29 e3-oc-tasks for 005/006, batch-25 d-fault-seam-disposable for 032,
// batch-25 w132RunRecord + impact-bench for 033, batch-25 task-representation for 038) plus the
// batch closure evidence that independently audited it. The proof JSON now carries 264 records
// (was 164) — one per rendered checklist + process-step row.
//
// Cases: 3 (identity 1 · artifact-realness 1 · aggregate closure guard 1). The original honest-gap
// tripwire (case 3 of the pre-extension file) fired as designed when the extension committed records
// for the candidate rows; the demanded follow-up — one literal it() per row over the full closure
// bar — lives in h-proof-step-rows-a.test.js (37 rows) and h-proof-step-rows-b.test.js (36 rows).
// Case 3 here stays as the aggregate guard with teeth: a future re-render that drops any candidate
// row's record (or changes its textSha away from the ledger) re-fails it.
import { describe, expect, it } from 'vitest';
import {
  PROOF, RENDERER, STEP_SENTENCES, CANDIDATES, ROWS, PROCESS_EVIDENCE,
  sha16, ledgerRow, refResolves, proofDoc,
} from './h-proof-step-helpers.mjs';

describe('b32 proof lane — committed owner-summary proof records for the process-step rows', () => {
  it('sentence identity: every candidate row’s ledger textSha is the sha of the exact process-step master sentence (73/73, sha-verified against the untracked master capture)', () => {
    expect(ROWS.length, 'candidate rows').toBe(73);
    for (const { item, ws, id } of ROWS) {
      const fam = STEP_SENTENCES[id];
      expect(fam, `${item}: candidate id has a verified family sentence`).toBeTruthy();
      const row = ledgerRow(ws, id);
      expect(sha16(fam.text), `${item}: sha256(master sentence) prefix === ledger textSha`).toBe(row.textSha);
    }
    // one distinct sentence text per family across all its workstreams (the family texts are the
    // shared process-step masters; a drifted workstream copy would change its ledger textSha)
    for (const [id, fam] of Object.entries(STEP_SENTENCES)) {
      const shas = new Set(CANDIDATES[id].map((w) => ledgerRow(w, id).textSha));
      expect([...shas], `:${id} (${fam.step}) single textSha across workstreams`).toEqual([sha16(fam.text)]);
    }
  });

  it('the committed proof JSON is the real renderer artifact: 264 records (160 final-report family rows + 4 V5-20 report-from-proof rows + 100 process-step rows), every record’s textSha matches its own ledger row, every cited ref is a tracked path that resolves', () => {
    expect(proofDoc.kind).toBe('ukit-v5-owner-summary-proof');
    expect(proofDoc.generatedFrom).toBe(RENDERER);
    const records = proofDoc.proof ?? [];
    expect(records.length, 'committed proof records').toBe(264);
    const seenItems = new Set();
    for (const rec of records) {
      expect(seenItems.has(rec.item), `${rec.item}: record appears once`).toBe(false);
      seenItems.add(rec.item);
      expect(Array.isArray(rec.refs) && rec.refs.length > 0, `${rec.item}: cites refs`).toBe(true);
      expect(typeof rec.section, `${rec.item}: carries its rendered section`).toBe('string');
      const [ws, id] = String(rec.item).split(':');
      expect(rec.textSha, `${rec.item}: record textSha matches its own ledger row`).toBe(ledgerRow(ws, id).textSha);
      for (const r of rec.refs) {
        expect(refResolves(r), `${rec.item}: ref ${r} is a tracked repo path that resolves`).toBe(true);
      }
    }
    // every candidate row now has its committed record (the extension closed the coverage gap),
    // and each record cites its family's driving test + batch closure evidence
    for (const { item, id } of ROWS) {
      expect(seenItems.has(item), `${item}: committed record exists`).toBe(true);
      const rec = records.find((r) => r.item === item);
      for (const req of PROCESS_EVIDENCE[id]) {
        expect(rec.refs.some((r) => String(r).replace(/^ref:/, '').split('#')[0] === req),
          `${item}: cites family backing artifact ${req}`).toBe(true);
      }
    }
  });

  it('aggregate closure guard: every candidate row carries a committed proof record whose textSha matches its ledger row — the per-row closure cases (rows-a/b) enforce the full bar', () => {
    const records = proofDoc.proof ?? [];
    const byItem = new Map(records.map((r) => [r.item, r]));
    const missing = [];
    const shaDrift = [];
    for (const { item, ws, id } of ROWS) {
      const rec = byItem.get(item);
      if (!rec) { missing.push(item); continue; }
      if (rec.textSha !== ledgerRow(ws, id).textSha) shaDrift.push(item);
    }
    // Guard with teeth: a re-render that drops a candidate row's record or changes its sentence
    // away from the ledger fails here — fix the renderer/family before closing rows, never close
    // on an absent or drifted record.
    expect(missing, `records now MISSING for ${missing.join(', ')} — the renderer family coverage regressed; re-run the proof lane per-row (closure bar) before these ledger rows may close`).toEqual([]);
    expect(shaDrift, `record textShas drifted from the ledger for ${shaDrift.join(', ')} — sentence identity broke; re-run the proof lane per-row (closure bar) before these ledger rows may close`).toEqual([]);
  });
});
