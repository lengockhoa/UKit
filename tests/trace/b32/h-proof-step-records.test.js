// @test-size small
// Lane h (batch 32, proof lane) — the committed owner-summary proof records must carry real,
// resolving evidence for a row's process-step sentence before that ledger row may close.
//
// Mechanism: scripts/release/owner-report-from-proof.mjs renders docs/release/v5-owner-summary-vi.md
// + docs/release/v5-owner-summary-proof.json (both committed). The proof JSON carries per-row records
// {item, textSha, section, refs}. Closure bar (this batch): a row closes ONLY if (1) the cited proof
// record for the row EXISTS in the committed proof JSON, (2) every one of its refs resolves to a
// tracked repo path (+#L<n> within EOF), and (3) the record's textSha equals the row's ledger
// textSha. A row failing any clause stays partial (honest) — evidence is never invented and the bar
// is never loosened to hit a count. Tests here are read-only over the committed JSON; the renderer is
// never executed (the proof file is committed).
//
// Candidate set (73 rows, all `partial` in docs/release/v5-trace/ at this base): the process-step
// requirement numbers shared by the workstream masters —
//   :005 join-task (15 ws) · :006 root-task (15 ws) · :038 handoff-representation (14 ws)
//   :033 source-versions (13 ws) · :032 disposable-consumer (16 ws)
//
// Sha discipline (mandatory per row): every row was sha-verified out-of-band against the untracked
// master capture docs/UKit-v5-ALL-PROMPTS.txt (requirement NNN of workstream W = its
// `========== BEGIN <W>` marker line + NNN; the Dec-14 backup .ukit/storage/w21/*.before56 was NOT
// used): sha256(sentence.replace(/\s+/g,' ').trim()).slice(0,16) === ledger textSha for 73/73 rows,
// 0 mismatches. The five literals below are those verified sentences; case 1 re-pins their identity
// against the committed ledger for every candidate row.
//
// VERDICT (honest): 0 of 73 rows close. The committed proof JSON (164 records, candidate.head
// 4929522b5b651a2a8129c55334d0f108ca650816, generatedFrom the renderer) carries records ONLY for the
// final-report family rows :483/:484/:485/:486/:494/:497/:498/:499 plus V5-20's report-from-proof
// rows :203/:205/:211/:216 — the renderer's FAMILIES table has no family for any process-step
// sentence, so no record exists for any candidate item and no committed record's textSha matches any
// candidate row (case 2 proves the artifact is real and alive, case 3 proves the absence
// mechanically). Per-row it() cases: 0 — clause 1 of the closure bar fails for every candidate row,
// and clauses 2-3 (refs resolve / textSha match) cannot even be evaluated without a cited record.
// Case 3 is the honest-gap guard with teeth: the moment a committed record for any candidate item
// (or a textSha match) appears, it fails and forces the per-row closure cases to be written for real
// before the ledger row may flip.
//
// Remaining gap (recorded per-row in the lane map): extend scripts/release/owner-report-from-proof.mjs
// with the five process-step families (join/root-task via the batch-29 e3-oc closure entries, handoff
// representation via the batch-25 task-representation closure entries, source-versions via the
// candidate/commit identity + consumer ranAt + bench host fields, disposable consumer via the
// registry-consumer-evidence files), re-render and commit the proof JSON — then close rows per the
// closure bar.
// Cases: 3 (identity 1 · artifact-realness 1 · honest-gap guard 1; per-row closure cases 0).
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PROOF = 'docs/release/v5-owner-summary-proof.json';
const TRACE_DIR = 'docs/release/v5-trace';
const RENDERER = 'scripts/release/owner-report-from-proof.mjs';

const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The five process-step family sentences, sha-verified against the untracked master capture (see
// header). Identical text in every listed workstream master; one 16-hex textSha per family.
const STEP_SENTENCES = {
  '005': { step: 'join-task', text: 'Join the existing v5 integration task when this assignment belongs to it and its recorded ownership matches.' },
  '006': { step: 'root-task', text: 'Start a scoped root task through the normal runtime when the owner delegated this work independently.' },
  '032': { step: 'disposable-consumer', text: 'Use a clean or disposable authorized consumer for mutations and failure injection that would disturb a real setup.' },
  '033': { step: 'source-versions', text: 'Record source commits, candidate inputs, tool and host versions, and actual executed scope where they affect proof.' },
  '038': { step: 'handoff-representation', text: 'Use the existing task or handoff representation for crosswalk, progress, evidence, and blockers.' },
};

// The batch-32 proof-lane candidate set: workstream × process-step requirement.
const CANDIDATES = {
  '005': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-06', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '006': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-06', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '032': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-09', 'V5-10', 'V5-12', 'V5-14', 'V5-15', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '033': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-06', 'V5-08', 'V5-09', 'V5-10', 'V5-12', 'V5-14', 'V5-15', 'V5-17', 'V5-20'],
  '038': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-09', 'V5-10', 'V5-12', 'V5-14', 'V5-15', 'V5-17', 'V5-18', 'V5-20'],
};

const ROWS = Object.entries(CANDIDATES).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

const ledgerCache = new Map();
const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

const proofDoc = JSON.parse(fs.readFileSync(path.join(ROOT, PROOF), 'utf8'));

// Every cited ref must be a TRACKED repo path that exists (+#L<n> within EOF) — mechanical
// resolution over the committed tree, mirroring the renderer's --check ref walk.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
const refResolves = (refStr) => {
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

  it('the committed proof JSON is the real renderer artifact: 164 family records, every record’s textSha matches its own ledger row, every cited ref is a tracked path that resolves', () => {
    expect(proofDoc.kind).toBe('ukit-v5-owner-summary-proof');
    expect(proofDoc.generatedFrom).toBe(RENDERER);
    const records = proofDoc.proof ?? [];
    expect(records.length, 'committed proof records').toBe(164);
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
    // the renderer emits records only for its family rows — none of the process-step suffixes
    for (const id of Object.keys(CANDIDATES)) {
      expect([...seenItems].some((item) => item.endsWith(`:${id}`)), `no committed record exists for any :${id} row`).toBe(false);
    }
  });

  it('honest-gap guard: the committed proof JSON carries NO record for any of the 73 process-step candidate rows — closure-bar clause 1 fails for every row, so none may close (tripwire: a new record forces the per-row closure cases)', () => {
    const records = proofDoc.proof ?? [];
    const byItem = new Map(records.map((r) => [r.item, r]));
    const byTextSha = new Map(records.map((r) => [r.textSha, r.item]));
    const itemHits = [];
    const shaHits = [];
    for (const { item, ws, id } of ROWS) {
      if (byItem.has(item)) itemHits.push(item);
      const rec = byTextSha.get(ledgerRow(ws, id).textSha);
      if (rec) shaHits.push(`${item} -> committed record ${rec.item}`);
    }
    // Tripwire with teeth: when a committed record for a candidate row appears (renderer family
    // extension + re-render), this fails on purpose — write one literal it() per row asserting
    // record existence + every ref a tracked resolving path + record textSha === ledger row (the
    // closure bar) BEFORE the ledger row may flip to done. Never close on an absent record.
    expect(itemHits, `proof records now exist for ${itemHits.join(', ')} — re-run the proof lane per-row (closure bar) before closing these ledger rows`).toEqual([]);
    expect(shaHits, `proof record textShas now match candidate rows (${shaHits.join(', ')}) — re-run the proof lane per-row (closure bar) before closing these ledger rows`).toEqual([]);
  });
});
