// @test-size small
// Shared helpers for batch-33 Lane O (workstream outcome DoD template records, family 481).
// Master sentence per workstream: "[Definition of done and Vietnamese report] Verify all mandatory
// applicable V5-xx outcomes against the current integrated candidate." — TEMPLATE family: the V5-xx
// tail varies per workstream, so each row carries its OWN 16-hex textSha in the ledger (16 distinct
// shas across the pool — never a shared sha). All helpers are read-only over the committed tree.
// Quantifier bar (audit F1): "all mandatory applicable V5-xx outcomes" = the workstream's whole
// mandatory applicable set, done ∪ na — NOT merely "some done rows exist". A :481 row may close
// only when its workstream has ZERO partial mandatory outcomes; the driving records test counts
// them from the ledger at runtime and refuses a done claim while any remain. All 16 lane-O rows
// are keep-partial this batch (reason quotes the real per-workstream counts).
// Never loosened to hit a count; evidence is never invented.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// The single driving it() title of the records test, byte-exact everywhere it is cited
// (records test title, laneO map refs).
export const DRIVING_TITLE =
  '[V5-xx:481] DoD verification record: trace-master verify + per-workstream reconcile drive the current integrated candidate green and assert every clause of its own master sentence';

// Lane O pool: 16 rows of template family 481 (V5-12/18/19 excluded by the batch-33 mandate —
// artifact-shaped gaps). Source of truth: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b33/b33-lane-rows.json key 'O'.
export const LANED_WS = ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17'];
export const FAMILY_ID = '481';
export const ROWS = LANED_WS.map((ws) => ({ item: `${ws}:${FAMILY_ID}`, ws, id: FAMILY_ID }));

// The row's master sentence, reconstructed per workstream (requirement 481 of workstream ws,
// without the "481. " number prefix). sha16() equality with the ledger textSha is asserted per row —
// a drifted reconstruction can never pass silently.
export const SENTENCE = (ws) =>
  `[Definition of done and Vietnamese report] Verify all mandatory applicable ${ws} outcomes against the current integrated candidate.`;

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

const ledgerCache = new Map();
export const ledgerDoc = (ws) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  return ledgerCache.get(ws);
};

export const ledgerRow = (ws, id) => {
  const req = ledgerDoc(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Mandatory applicable outcomes of one workstream, identified from the ledger itself at runtime:
// the mandatory applicable set is done ∪ na; 'partial' rows are mandatory outcomes NOT yet
// verified (the quantifier of the master sentence is not satisfied while any exist). Every status
// bucket is counted so the driving record can assert the partition covers the whole ledger and
// enforce the closure invariant (partial > 0 ⇒ the :481 row may not claim done).
export const mandatoryApplicableOutcomes = (ws) => {
  const reqs = ledgerDoc(ws).requirements;
  const by = (status) => reqs.filter((r) => r.status === status);
  return { done: by('done'), partial: by('partial'), na: by('na'), open: by('open'), total: reqs.length };
};

// Mirror of the report status labels in scripts/release/trace-master.mjs (REPORT_LABEL is not
// exported there). Used to derive — at runtime, from the row's CURRENT ledger status — the exact
// status line the real renderReport must emit (audit F2: flip-safe expectations, never hardcoded
// pre-flip state).
export const REPORT_STATUS_LABEL = { done: 'ĐÃ XONG', partial: 'MỘT PHẦN', open: 'CHƯA LÀM', na: 'KHÔNG ÁP DỤNG', unmatched: 'KHÔNG ĐỐI CHIẾU ĐƯỢC' };
