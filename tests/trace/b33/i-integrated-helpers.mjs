// @test-size small
// Shared helpers for the b33 integrated-candidate lane (Lane I: families 030 / 460 / 455). All
// read-only over the committed tree: the ledger rows, the batch-33 closure evidence JSON, and git
// ls-files. The closure bar (batch 33, mirroring tests/trace/b32/h-proof-step-helpers.mjs): a row
// closes ONLY if (1) the committed closure evidence carries an entry for the row's item,
// (2) every cited ref resolves to a tracked repo path (+#L<n> within EOF, or an it() title present
// in the cited test file), (3) the entry's textSha equals the row's ledger textSha, and (4) the
// entry cites the family's committed batch-33 driving test + the batch closure evidence. Never
// loosened to hit a count; evidence is never invented.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const CLOSURES = 'docs/release/evidence/v5-batch33-closures.json';
export const DRIVING_TEST = 'tests/trace/b33/i-integrated-records.test.js';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256Full = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex');

// The three integrated-candidate family master sentences, sha-verified against the ledger textSha
// of every pooled row (the family tests assert the equality per row). One sentence per family,
// identical in every workstream master carrying the requirement number.
export const SENTENCES = {
  '030': 'Identify existing tests and fixtures that already distinguish a material failure.',
  '460': 'Review post-integration diff, operation effects, user-owned state, and claimed acceptance against scope.',
  '455': 'Distinguish real installed behavior from deterministic fixtures and source-only inspection.',
};

// The batch-33 Lane I pools (machine-verified textSha-exact against the ledger; see
// /Volumes/KHOA_EXTENAL/ukit-release-tmp/b33/b33-lane-rows.json key 'I'). 36 rows, 3 families.
// The excluded rows (V5-02:030 live baseline; six 460 + six 455 live-artifact/integrated-journey
// gaps) are NOT in the pools and are never claimed.
export const POOLS = {
  '030': ['V5-01', 'V5-03', 'V5-05', 'V5-06', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '460': ['V5-03', 'V5-04', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-13', 'V5-17', 'V5-18', 'V5-19'],
  '455': ['V5-03', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-15', 'V5-17', 'V5-18', 'V5-19'],
};

export const ROWS = Object.entries(POOLS).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

// The committed family driving it() titles in the shared driving test — the map refs cite these
// byte-exact, and closeRow asserts the entry's ref carries the family's title (clause 4).
export const DRIVING_TITLES = {
  '030': 'identifies the existing tests and fixtures that already distinguish a material failure over real drives, per pooled integrated-candidate row',
  '460': 'reviews the post-integration diff, the operation effects, the untouched user-owned state and the claimed acceptance against scope through the record entry point, per pooled integrated-candidate row',
  '455': 'drives the packaged installed artifact and the deterministic fixture path and records which was observed, per pooled integrated-candidate row',
};

// Lazy evidence loader: docs/release/evidence/v5-batch33-closures.json does NOT exist until the
// apply-b33 step commits it. The per-row closure cases (i-integrated-rows-a/b) are expected RED
// until then — and the missing evidence file must be the ONLY failure cause.
let closuresDoc = null;
export const loadClosures = () => {
  if (closuresDoc) return closuresDoc;
  const p = path.join(ROOT, CLOSURES);
  if (!fs.existsSync(p)) {
    throw new Error(`${CLOSURES} does not exist yet (it is committed by the apply-b33 step once every lane's evidence lands) — the per-row closure cases stay RED until then; this missing-file failure is the only expected failure`);
  }
  closuresDoc = JSON.parse(fs.readFileSync(p, 'utf8'));
  return closuresDoc;
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Every cited ref must resolve over the committed tree, mirroring the b32 renderer's --check walk:
// a tracked repo path that exists; `#L<n>` within EOF; `test:<file>#<title>` additionally requires
// the cited it() title (exact substring — b32's distinguishing-inventory convention) in the file.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
const resolveFileRef = (refStr) => {
  const p = String(refStr).replace(/^(?:test|doc|fixture|ref):/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  if (!trackedFiles.has(filePart) || !fs.existsSync(path.join(ROOT, filePart))) return false;
  if (hashIdx >= 0) {
    const frag = p.slice(hashIdx + 1);
    const line = /^L(\d+)$/.exec(frag);
    if (line) {
      const lines = fs.readFileSync(path.join(ROOT, filePart), 'utf8').split('\n').length;
      if (Number(line[1]) > lines) return false;
    } else if (!fs.readFileSync(path.join(ROOT, filePart), 'utf8').includes(frag)) {
      return false; // a cited it() title must be present in the cited test file
    }
  }
  return true;
};
export const refResolves = (refStr) => (refStr ? resolveFileRef(refStr) : false);

// True when rel is a REAL git-tracked repo path (the 030/460 drives assert their recommended
// test / diffed candidate are real tracked files, never a stub in a temp dir).
export const isTracked = (rel) => trackedFiles.has(String(rel)) && fs.existsSync(path.join(ROOT, String(rel)));

// The per-row closure-case it() titles in i-integrated-rows-a/b.test.js, parsed with the same
// regex the apply-b33 step uses (/\bit\((['"])((?:\\.|(?!\1).)*?)\1/gs, \' unescaped), so a lane
// map ref cites a byte-exact parsed it() title. Titles are literals in single quotes.
const ROWS_FILES = ['tests/trace/b33/i-integrated-rows-a.test.js', 'tests/trace/b33/i-integrated-rows-b.test.js'];
const ROW_TITLE_RE = /\bit\((['"])((?:\\.|(?!\1).)*?)\1/gs;
const rowTitles = new Map();
for (const rel of ROWS_FILES) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const m of text.matchAll(ROW_TITLE_RE)) rowTitles.set(m[2].replace(/\\(['"`])/g, '$1'), rel);
}
export const rowRefFor = (item) => {
  const title = [...rowTitles.entries()].find(([t]) => t.startsWith(`[${item}] closure bar met:`));
  if (!title) throw new Error(`no per-row closure it() for ${item} in ${ROWS_FILES.join(' / ')} — the rows files keep it()s only for rows that close`);
  return `test:${title[1]}#${title[0]}`;
};

// The full closure bar for one candidate row (clauses 1-4 above). Used by every per-row it() in
// i-integrated-rows-a/b.test.js.
export const closeRow = (ws, id) => {
  const item = `${ws}:${id}`;
  const doc = loadClosures();
  expect(doc.kind, 'closure evidence doc kind').toBe('ukit-v5-batch-closures');
  const rec = (doc.entries ?? []).find((e) => e.item === item);
  expect(rec, `${item}: committed closure record exists (closure-bar clause 1)`).toBeTruthy();
  expect(rec.lane, `${item}: lane is integrated-candidate`).toBe('integrated-candidate');
  expect(rec.outcome, `${item}: independently audited accepted before the ledger flip`).toBe('accepted');
  expect(rec.textSha, `${item}: record textSha === ledger textSha (clause 3)`).toBe(ledgerRow(ws, id).textSha);
  const refs = [rec.ref, ...(rec.refs ?? [])].filter(Boolean);
  expect(refs.length > 0, `${item}: cites refs (clause 2)`).toBe(true);
  for (const r of refs) {
    expect(refResolves(r), `${item}: ref ${r} is a tracked repo path that resolves (clause 2)`).toBe(true);
  }
  // clause 4: the record cites THIS row's per-row closure case in the rows file (byte-exact parsed
  // it() title), plus the family's committed batch-33 driving test (byte-exact family title) and
  // the batch closure evidence, with a substantive recorded basis.
  expect(rec.ref, `${item}: cites this row's per-row closure case (clause 4)`).toBe(rowRefFor(item));
  expect(refs.some((r) => r === `test:${DRIVING_TEST}#${DRIVING_TITLES[id]}`),
    `${item}: cites the batch-33 driving test (clause 4)`).toBe(true);
  expect(refs.some((r) => String(r).replace(/^doc:/, '') === CLOSURES),
    `${item}: cites the batch-33 closure evidence (clause 4)`).toBe(true);
  expect(typeof rec.basis === 'string' && rec.basis.length > 40, `${item}: carries a substantive basis`).toBe(true);
};
