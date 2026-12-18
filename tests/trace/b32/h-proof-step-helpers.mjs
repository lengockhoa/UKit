// @test-size small
// Shared helpers for the b32 proof-lane tests (records + per-row closure files). All read-only over
// the committed tree: the ledger rows, the committed renderer proof JSON, and git ls-files. The
// closure bar (batch 32): a row closes ONLY if (1) the committed proof JSON carries a record for the
// row's item, (2) every one of the record's refs resolves to a tracked repo path (+#L<n> within EOF),
// and (3) the record's textSha equals the row's ledger textSha — plus (4) the record cites the
// process-step family's committed driving test + batch closure evidence. Never loosened to hit a
// count; evidence is never invented.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const PROOF = 'docs/release/v5-owner-summary-proof.json';
export const TRACE_DIR = 'docs/release/v5-trace';
export const RENDERER = 'scripts/release/owner-report-from-proof.mjs';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The five process-step family sentences, sha-verified against the untracked master capture
// docs/UKit-v5-ALL-PROMPTS.txt (requirement NNN of workstream W = its '========== BEGIN <W>' marker
// line + NNN; the Dec-14 backup .ukit/storage/w21/*.before56 was NOT used). Identical text in every
// workstream master carrying the number; one 16-hex textSha per family.
export const STEP_SENTENCES = {
  '005': { step: 'join-task', text: 'Join the existing v5 integration task when this assignment belongs to it and its recorded ownership matches.' },
  '006': { step: 'root-task', text: 'Start a scoped root task through the normal runtime when the owner delegated this work independently.' },
  '032': { step: 'disposable-consumer', text: 'Use a clean or disposable authorized consumer for mutations and failure injection that would disturb a real setup.' },
  '033': { step: 'source-versions', text: 'Record source commits, candidate inputs, tool and host versions, and actual executed scope where they affect proof.' },
  '038': { step: 'handoff-representation', text: 'Use the existing task or handoff representation for crosswalk, progress, evidence, and blockers.' },
};

// The batch-32 proof-lane candidate set (73 rows, all partial at the b31/int base): workstream ×
// process-step requirement. Rows already done in earlier batches (V5-05/07:005/006 via batch-29
// e3-oc closures, and the other 25 via batches 23-25) are excluded — nothing to close.
export const CANDIDATES = {
  '005': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-06', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '006': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-06', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '032': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-09', 'V5-10', 'V5-12', 'V5-14', 'V5-15', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '033': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-06', 'V5-08', 'V5-09', 'V5-10', 'V5-12', 'V5-14', 'V5-15', 'V5-17', 'V5-20'],
  '038': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-09', 'V5-10', 'V5-12', 'V5-14', 'V5-15', 'V5-17', 'V5-18', 'V5-20'],
};

export const ROWS = Object.entries(CANDIDATES).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

// The committed shared driving test + batch closure evidence the renderer cites for each
// process-step family (mirrors PROCESS_EVIDENCE in scripts/release/owner-report-from-proof.mjs).
export const PROCESS_EVIDENCE = {
  '005': ['tests/trace/b29/e3-oc-tasks.test.js', 'docs/release/evidence/v5-batch29-closures.json'],
  '006': ['tests/trace/b29/e3-oc-tasks.test.js', 'docs/release/evidence/v5-batch29-closures.json'],
  '032': ['tests/trace/b25/d-fault-seam-disposable.test.js', 'docs/release/evidence/v5-batch25-closures.json'],
  '033': ['tests/release/w132RunRecord.test.js', 'docs/release/evidence/impact-bench.json', 'docs/release/evidence/v5-batch25-closures.json'],
  '038': ['tests/trace/b25/task-representation.test.js', 'docs/release/evidence/v5-batch25-closures.json'],
};

export const proofDoc = JSON.parse(fs.readFileSync(path.join(ROOT, PROOF), 'utf8'));

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Every cited ref must be a TRACKED repo path that exists (+#L<n> within EOF) — mechanical
// resolution over the committed tree, mirroring the renderer's --check ref walk.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
export const refResolves = (refStr) => {
  const p = String(refStr).replace(/^ref:/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  if (!trackedFiles.has(filePart) || !fs.existsSync(path.join(ROOT, filePart))) return false;
  if (hashIdx >= 0) {
    const m = /^L(\d+)$/.exec(p.slice(hashIdx + 1));
    if (!m) return false;
    const lines = fs.readFileSync(path.join(ROOT, filePart), 'utf8').split('\n').length;
    if (Number(m[1]) > lines) return false;
  }
  return true;
};

// The full closure bar for one candidate row (clauses 1-4 above). Used by every per-row it() in
// h-proof-step-rows-a/b.test.js.
export const closeRow = (ws, id) => {
  const item = `${ws}:${id}`;
  const row = ledgerRow(ws, id);
  const rec = proofDoc.proof.find((r) => r.item === item);
  expect(rec, `${item}: committed proof record exists (closure-bar clause 1)`).toBeTruthy();
  expect(rec.textSha, `${item}: record textSha === ledger textSha (clause 3)`).toBe(row.textSha);
  expect(Array.isArray(rec.refs) && rec.refs.length > 0, `${item}: cites refs (clause 2)`).toBe(true);
  for (const r of rec.refs) {
    expect(refResolves(r), `${item}: ref ${r} is a tracked repo path that resolves (clause 2)`).toBe(true);
  }
  for (const req of PROCESS_EVIDENCE[id]) {
    expect(rec.refs.some((r) => String(r).replace(/^ref:/, '').split('#')[0] === req),
      `${item}: cites the family driving test / batch closure evidence ${req} (clause 4)`).toBe(true);
  }
};
