// @test-size small
// Shared helpers for batch-33 Lane O (workstream outcome DoD template records, family 481).
// Master sentence per workstream: "[Definition of done and Vietnamese report] Verify all mandatory
// applicable V5-xx outcomes against the current integrated candidate." — TEMPLATE family: the V5-xx
// tail varies per workstream, so each row carries its OWN 16-hex textSha in the ledger (16 distinct
// shas across the pool — never a shared sha). All helpers are read-only over the committed tree.
// Closure bar (batch-33 mechanics, mirroring tests/trace/b32): a :481 row closes ONLY if
// (1) the committed batch-33 closures evidence carries an accepted outcome-dod record for the row's
//     item,
// (2) the record quotes the row's OWN ledger textSha (per-row, template family),
// (3) every cited ref resolves to a tracked repo path,
// (4) the record cites the family's committed driving test (title verbatim in that file) + the
//     batch-33 closure evidence doc in its basis,
// (5) the record carries a precise audit basis.
// Never loosened to hit a count; evidence is never invented.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const CLOSURES_DOC = 'docs/release/evidence/v5-batch33-closures.json';
export const DRIVING_TEST = 'tests/trace/b33/o-outcome-dod-records.test.js';

// The single driving it() title of the records test, byte-exact everywhere it is cited
// (records test title, helpers clause-4 check, laneO map refs).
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

// Every cited ref must be a TRACKED repo path that exists (+#L<n> within EOF). Tolerates the
// ledger ref kinds (test:/doc:/file:) and a bare "ref:" prefix; for test:<path>#<name> only the
// path part is mechanically resolved here (name-in-file is checked separately where required).
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
export const refResolves = (refStr) => {
  const p = String(refStr).replace(/^(ref|test|doc|file):/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  if (!trackedFiles.has(filePart) || !fs.existsSync(path.join(ROOT, filePart))) return false;
  if (hashIdx >= 0) {
    const m = /^L(\d+)$/.exec(p.slice(hashIdx + 1));
    if (m) {
      const lines = fs.readFileSync(path.join(ROOT, filePart), 'utf8').split('\n').length;
      if (Number(m[1]) > lines) return false;
    }
  }
  return true;
};

// Lazy evidence loader for the batch-33 closures doc — does NOT exist until apply-b33 commits it.
// The records test (machinery drive) never touches it, so the family stays green before the flip;
// the per-row rows tests call closeRow, which surfaces this exact error while RED.
let closuresCache = null;
export const closuresDoc = () => {
  if (closuresCache) return closuresCache;
  const p = path.join(ROOT, CLOSURES_DOC);
  if (!fs.existsSync(p)) {
    throw new Error(`batch-33 closure evidence not committed yet: ${CLOSURES_DOC} is missing — apply-b33 must commit the independently audited lane records before any :${FAMILY_ID} row may close (lane O rows stay RED by design until then)`);
  }
  closuresCache = JSON.parse(fs.readFileSync(p, 'utf8'));
  return closuresCache;
};

// Mandatory applicable outcomes of one workstream, identified from the ledger itself:
// every 'done' row is a verified outcome that must still reconcile on the current candidate;
// every 'na' row must carry its scope reason. Used by the driving record.
export const mandatoryApplicableOutcomes = (ws) => {
  const reqs = ledgerDoc(ws).requirements;
  const done = reqs.filter((r) => r.status === 'done');
  const na = reqs.filter((r) => r.status === 'na');
  return { done, na, total: reqs.length };
};

// The full closure bar for one lane O row (clauses 1-5 above). Used by every per-row it() in
// o-outcome-dod-rows.test.js.
export const closeRow = (ws, id) => {
  const item = `${ws}:${id}`;
  const row = ledgerRow(ws, id);
  const doc = closuresDoc();
  expect(doc.batch, `${item}: closures doc is the batch-33 evidence`).toBe('b33');
  const rec = (doc.entries ?? []).find((e) => e.item === item);
  expect(rec, `${item}: committed outcome-dod closure record exists (closure-bar clause 1)`).toBeTruthy();
  expect(rec.lane, `${item}: record lane is outcome-dod (clause 1)`).toBe('outcome-dod');
  expect(rec.outcome, `${item}: independently audited and accepted (clause 1)`).toBe('accepted');
  expect(rec.textSha, `${item}: record textSha === the row's OWN ledger textSha (clause 2 — template family ${FAMILY_ID}, one sha per workstream)`).toBe(row.textSha);
  const refs = [rec.ref, ...(Array.isArray(rec.refs) ? rec.refs : [])].filter(Boolean);
  expect(refs.length > 0, `${item}: cites refs (clause 3)`).toBe(true);
  for (const r of refs) {
    expect(refResolves(r), `${item}: ref ${r} is a tracked repo path that resolves (clause 3)`).toBe(true);
  }
  const driving = refs.find((r) => String(r).startsWith(`test:${DRIVING_TEST}#`));
  expect(driving, `${item}: cites the batch-33 driving test (clause 4)`).toBeTruthy();
  const citedTitle = String(driving).slice(`test:${DRIVING_TEST}#`.length);
  const src = fs.readFileSync(path.join(ROOT, DRIVING_TEST), 'utf8');
  // raw substring, or the unescaped string-literal content (titles containing quotes are escaped
  // inside JS literals — same fallback scripts/release/trace-master.mjs makeResolver uses)
  const unescaped = [...src.matchAll(/(['"])(?:\\.|(?!\1)[^\\])*?\1/gs)].map((m) => m[0].slice(1, -1).replace(/\\(['"`\\])/g, '$1'));
  expect(src.includes(citedTitle) || unescaped.some((t) => t.includes(citedTitle)),
    `${item}: cited driving-test title exists verbatim in the records test (clause 4)`).toBe(true);
  expect(String(rec.basis ?? '').includes(CLOSURES_DOC),
    `${item}: basis cites the batch-33 closure evidence doc ${CLOSURES_DOC} (clause 4)`).toBe(true);
  expect(String(rec.basis ?? '').trim().length > 40, `${item}: carries a precise audit basis (clause 5)`).toBe(true);
};
