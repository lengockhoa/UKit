// @test-size small
// Shared helpers for the b33 process-step lane (P) tests — mirror of tests/trace/b32/h-proof-step-helpers.mjs
// (records + per-row closure files). All read-only over the committed tree: the ledger rows
// (docs/release/v5-trace/V5-xx.json), git ls-files, and the batch-33 closure evidence JSON. The
// closure bar for a lane-P row: (1) docs/release/evidence/v5-batch33-closures.json carries a record
// for the row's item with lane 'process-step' and outcome 'accepted' (an independent read-only audit
// accepted the row BEFORE the ledger flip), (2) every ref the record cites resolves to a tracked repo
// path (+#L<n> within EOF, or +#<exact text> present in the file), (3) the record's textSha equals the
// row's ledger textSha, and (4) the record cites its family's committed driving test under
// tests/trace/b33/ and the record carries a basis naming the real drive. Never loosened to hit a
// count; evidence is never invented.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE = 'docs/release/evidence/v5-batch33-closures.json';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The three lane-P family sentences (process-step requirements), sha-verified against the ledger
// (b33-lane-rows.json in the batch-33 tmp dir, 0 mismatches; identical text in every pooled
// workstream master carrying the number — one 16-hex textSha per family). The driving tests quote
// these sentences and assert each pooled row's ledger textSha is the sha of the exact text.
export const STEP_SENTENCES = {
  '036': {
    step: 'playbook-rule-action',
    text: 'Identify relevant Playbook rules and state which real action or proof obligation they govern.',
    drivingTest: 'tests/trace/b33/p-process-steps-records.test.js',
  },
  '037': {
    step: 'production-seam-slice',
    text: 'Select a small first integrated correction that can prove the production seam.',
    drivingTest: 'tests/trace/b33/p-process-steps-records.test.js',
  },
  '029': {
    step: 'expected-result-first',
    text: 'Define an independently observable expected result for the important cases before changing implementation.',
    drivingTest: 'tests/trace/b33/p-process-steps-records.test.js',
  },
};

// The lane-P pooled rows (54): workstream x process-step requirement, per the batch-33 plan §Lane P.
// V5-02 and V5-20 rows are excluded from every family (baseline-shaped live-artifact gaps — the
// recurring batch-33 obstacle; structurally keep-partial for test-only lanes).
export const CANDIDATES = {
  '036': ['V5-01', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
  '037': ['V5-01', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
  '029': ['V5-01', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
};

export const ROWS = Object.entries(CANDIDATES).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Every cited ref must be a TRACKED repo path that exists — the suffix after '#' is either a line
// pin (+#L<n> within EOF, mirroring the renderer's --check ref walk) or an exact quoted text anchor
// (+#<text> must appear in the file). Leading test:/doc:/ref: lane prefixes are stripped.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
export const refResolves = (refStr) => {
  const p = String(refStr).replace(/^(ref|test|doc):/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  if (!filePart || !trackedFiles.has(filePart) || !fs.existsSync(path.join(ROOT, filePart))) return false;
  if (hashIdx >= 0) {
    const frag = p.slice(hashIdx + 1);
    const linePin = /^L(\d+)$/.exec(frag);
    if (linePin) {
      const lines = fs.readFileSync(path.join(ROOT, filePart), 'utf8').split('\n').length;
      if (Number(linePin[1]) > lines) return false;
    } else if (!fs.readFileSync(path.join(ROOT, filePart), 'utf8').includes(frag)) {
      return false;
    }
  }
  return true;
};

// Lazy evidence loader. docs/release/evidence/v5-batch33-closures.json does NOT exist in the repo
// until apply-b33 commits it — the per-row closure cases stay RED on exactly this missing-file error
// path (the expected pre-apply state); the family driving tests never touch it and run green.
let evidenceDoc = null;
export const loadEvidence = () => {
  if (evidenceDoc) return evidenceDoc;
  const p = path.join(ROOT, EVIDENCE);
  if (!fs.existsSync(p)) {
    throw new Error(
      `batch-33 closure evidence not committed yet: ${EVIDENCE} is absent — the lane-P per-row closure cases stay RED until apply-b33 commits the audited per-row records (expected before apply-b33; not a test bug)`,
    );
  }
  evidenceDoc = JSON.parse(fs.readFileSync(p, 'utf8'));
  return evidenceDoc;
};

// The full closure bar for one lane-P row (clauses 1-4 above), parameterized over the row's own
// family tail (FAMILIES via STEP_SENTENCES[id] → driving test). Used by every per-row it() in
// p-process-steps-rows-a/b.test.js.
export const closeRow = (ws, id) => {
  const item = `${ws}:${id}`;
  const fam = STEP_SENTENCES[id];
  const row = ledgerRow(ws, id);
  const ev = loadEvidence();
  expect(ev.batch, `${item}: evidence is the batch-33 closure doc`).toBe('b33');
  expect(Array.isArray(ev.audits) && ev.audits.length > 0, `${item}: an independent audit accepted rows before the ledger flip`).toBe(true);
  const entries = ev.entries ?? [];
  const rec = entries.find((r) => r.item === item);
  expect(rec, `${item}: committed closure record exists (closure-bar clause 1)`).toBeTruthy();
  expect(rec.lane, `${item}: record lane is process-step (clause 1)`).toBe('process-step');
  expect(rec.outcome, `${item}: audit accepted the row (clause 1)`).toBe('accepted');
  expect(rec.textSha, `${item}: record textSha === ledger textSha (clause 3)`).toBe(row.textSha);
  expect(typeof rec.basis === 'string' && rec.basis.trim().length > 0, `${item}: basis names the real drive (clause 1)`).toBe(true);
  const refs = [rec.ref, ...(Array.isArray(rec.refs) ? rec.refs : [])].filter(Boolean);
  expect(refs.length > 0, `${item}: cites refs (clause 2)`).toBe(true);
  for (const r of refs) {
    expect(refResolves(r), `${item}: ref ${r} is a tracked repo path that resolves (clause 2)`).toBe(true);
  }
  expect(
    refs.some((r) => String(r).replace(/^(ref|test|doc):/, '').split('#')[0] === fam.drivingTest),
    `${item}: cites the family driving test ${fam.drivingTest} (clause 4)`,
  ).toBe(true);
};
