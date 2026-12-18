// @test-size small
// Shared helpers for the batch-33 measured-comparison lane (Lane M, families 018 + 028). Mirrors the
// b32 proof-lane helper shape (tests/trace/b32/h-proof-step-helpers.mjs): ledger row lookup over
// docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master sentence, mechanical
// ref resolution over the tracked tree, and the closeRow closure bar used by every per-row it().
// Read-only over the committed tree; the real drives live in the family driving test
// m-measured-records.test.js (never source-only reads).
//
// Closure bar (batch 33, measured-comparison lane): a row closes ONLY if the committed batch
// evidence docs/release/evidence/v5-batch33-closures.json carries an entry for the row's item with
// (1) the row's ledger textSha, (2) lane 'measured-comparison', outcome 'accepted' and a non-empty
// audit basis, (3) a ref that resolves to a tracked repo path, and (4) that ref cites the family's
// committed driving test tests/trace/b33/m-measured-records.test.js with an it() title that really
// exists there (the batch evidence doc itself is clause 4's closure evidence — it is the file being
// read, and its batch field must be 'b33'). Never loosened to hit a count; evidence is never invented.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const CLOSURES = 'docs/release/evidence/v5-batch33-closures.json';
export const DRIVING = 'tests/trace/b33/m-measured-records.test.js';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The two measured-comparison family master sentences, identical in every pooled workstream's master
// capture; the 16-hex sha256 prefix is what the ledger records per row (the driving test sha-verifies
// this against every pooled row's recorded textSha).
export const MEASURED_SENTENCES = {
  '018': 'Prefer a measured fast path that meets the same correctness, compatibility, and verification criteria.',
  '028': 'Capture a representative failure or gap through the most direct supported baseline.',
};

// The lane-M candidate set (37 rows, all partial at the b33 base): workstream x measured-comparison
// requirement. Family 018 pools all 20 workstreams; family 028 excludes V5-02/V5-04/V5-20 (their
// baseline-shaped gaps are the recurring live-artifact obstacle named in the plan).
export const FAMILIES = {
  '018': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '028': ['V5-01', 'V5-03', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
};

// The 028 rows the lane's real captures do NOT represent (investigated, honest keep-partial): their
// ledger gaps name workstream-specific failure classes — V5-11 the upgrade graph from a real v4
// predecessor via ukit update, V5-17 a recorded memory baseline failure before the V5-17 change —
// that neither the recorded verifier-baseline artifact, nor the reviewer-unavailable, nor the
// recovery/denial captures reproduce. Closing them would misrepresent representativeness; they stay
// partial with the precise basis in the lane map. The per-row closure files it() only the ACCEPTED
// rows below; the driving test still sha-verifies the sentence identity of every pooled row.
export const KEEP_PARTIAL = ['V5-11:028', 'V5-17:028'];
export const ACCEPTED_FAMILIES = Object.fromEntries(Object.entries(FAMILIES).map(([id, wsList]) => [id, wsList.filter((w) => !KEEP_PARTIAL.includes(`${w}:${id}`))]));

export const ROWS = Object.entries(FAMILIES).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Every cited ref must be a TRACKED repo path that exists (+#L<n> within EOF when the fragment is a
// line anchor; a title fragment is resolved by itTitleExists by the caller). Mirrors the b32 helper's
// mechanical resolution walk.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
export const refResolves = (refStr) => {
  const p = String(refStr).replace(/^ref:/, '').replace(/^test:/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  if (!trackedFiles.has(filePart) || !fs.existsSync(path.join(ROOT, filePart))) return false;
  if (hashIdx >= 0) {
    const m = /^L(\d+)$/.exec(p.slice(hashIdx + 1));
    if (!m) return true; // title fragment — resolved mechanically by itTitleExists
    const lines = fs.readFileSync(path.join(ROOT, filePart), 'utf8').split('\n').length;
    if (Number(m[1]) > lines) return false;
  }
  return true;
};

// A cited it() title must exist in the cited file (single- or double-quoted title only; the lane
// never writes backtick titles, so a template-literal title in a cited file is cite-breaking drift).
export const itTitleExists = (file, title) => {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\bit\\((['"])${esc}\\1`).test(src);
};

// Lazy loader for the batch-33 closure evidence. The file does NOT exist until apply-b33 commits it;
// loading it before then is the rows files' DESIGNED RED (a clear missing-file error, never a silent
// pass). The family driving test never calls this, so it stays green either way.
let closuresDoc;
export const closuresEvidence = () => {
  if (closuresDoc !== undefined) return closuresDoc;
  const abs = path.join(ROOT, CLOSURES);
  if (!fs.existsSync(abs)) {
    throw new Error(`${CLOSURES} is not committed yet — apply-b33 lands the batch-33 closure evidence; the lane-M per-row closure cases are RED by design until then (this is the only allowed failure)`);
  }
  closuresDoc = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return closuresDoc;
};

// The family driving test + batch closure evidence every accepted row record must cite (clause 4).
export const MEASURED_EVIDENCE = {
  '018': [DRIVING, CLOSURES],
  '028': [DRIVING, CLOSURES],
};

// The full closure bar for one candidate row (clauses 1-4 above). Used by every per-row it() in
// m-measured-rows-a/b.test.js.
export const closeRow = (ws, id) => {
  const item = `${ws}:${id}`;
  const row = ledgerRow(ws, id);
  const doc = closuresEvidence();
  expect(doc.batch, `${CLOSURES} is the batch-33 closure evidence`).toBe('b33');
  const rec = doc.entries?.find((e) => e.item === item);
  expect(rec, `${item}: committed closure record exists in ${CLOSURES} (closure-bar clause 1)`).toBeTruthy();
  expect(rec.textSha, `${item}: record textSha === ledger textSha (clause 3)`).toBe(row.textSha);
  expect(rec.lane, `${item}: lane is measured-comparison`).toBe('measured-comparison');
  expect(rec.outcome, `${item}: outcome accepted`).toBe('accepted');
  expect(typeof rec.basis === 'string' && rec.basis.trim().length > 0, `${item}: carries its audit basis`).toBe(true);
  expect(refResolves(rec.ref), `${item}: ref ${rec.ref} is a tracked repo path that resolves (clause 2)`).toBe(true);
  expect(rec.ref.startsWith(`test:${DRIVING}#`), `${item}: cites the family driving test ${DRIVING} (clause 4)`).toBe(true);
  const title = rec.ref.slice(rec.ref.indexOf('#') + 1);
  expect(itTitleExists(DRIVING, title), `${item}: the cited driving-test title exists in ${DRIVING} (clause 4)`).toBe(true);
};
