// @test-size small
// Lane O (batch 33) — driving tests for the workstream outcome DoD template family 481.
// Master sentence per workstream: "[Definition of done and Vietnamese report] Verify all mandatory
// applicable V5-xx outcomes against the current integrated candidate." — each row's record must
// quote its OWN sentence sha (template family: 16 distinct ledger textShas).
//
// Quantifier honesty (audit F1): "all mandatory applicable V5-xx outcomes" = the workstream's whole
// mandatory applicable set, done ∪ na. The driving test COUNTS the partial mandatory outcomes of
// each workstream from the ledger at runtime and enforces the closure invariant: while any remain
// partial, the :481 row may not claim done. All 16 lane-O rows are keep-partial this batch
// (148–304 partial mandatory outcomes per workstream) — the test asserts the machinery drive and
// the HONEST [MỘT PHẦN] + "Còn thiếu" rendering for that PARTIAL state, never a completed DoD line.
//
// Flip safety (audit F2): NO assertion depends on pre-flip ledger state. The expected status line,
// evidence line, gap note and tallies are DERIVED from the row's CURRENT ledger status at runtime,
// and a simulated done-state clone of the row is driven through the SAME real renderReport in-test
// to prove the derivation holds at any ledger state.
//
// Mechanism: the REAL trace-master machinery (scripts/release/trace-master.mjs), driven exactly as
// the closure mechanics run it — `verify` re-resolves every ref of the whole ledger (exit 1 on any
// failure) and `reconcile --row V5-xx` exits 1 on any stale done row. Both are spawned here as
// child processes over the committed candidate tree at HEAD (bounded timeout, no sleeps).
//
// Cases: 2 (machinery drive 1 · per-workstream DoD verification record 1). The per-row closure
// tests were rescoped away (0 accepted rows this batch — audit CHANGES-REQUESTED): every lane-O
// row stays keep-partial until its workstream's mandatory applicable set is done ∪ na.
import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { renderReport, reconcileRows } from '../../../scripts/release/trace-master.mjs';
import {
  ROOT, LANED_WS, FAMILY_ID, ROWS, SENTENCE, DRIVING_TITLE,
  sha16, ledgerRow, ledgerDoc, mandatoryApplicableOutcomes, REPORT_STATUS_LABEL,
} from './o-outcome-dod-helpers.mjs';

// The driving it() title literal. BYTE-EXACT with the helpers DRIVING_TITLE and with every laneO
// map ref `test:tests/trace/b33/o-outcome-dod-records.test.js#<title>`: the ledger machinery
// resolves test refs by raw substring match against THIS file, so the literal must live here
// verbatim — an import alone would never match. Drift against the helpers copy is pinned at run
// time by the guard inside the driving it().
const DRIVING_TITLE_LIT =
  '[V5-xx:481] DoD verification record: trace-master verify + per-workstream reconcile drive the current integrated candidate green and assert every clause of its own master sentence';

const runTraceMaster = (args) => spawnSync(process.execPath, ['scripts/release/trace-master.mjs', ...args], {
  cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024,
});

// Flip-safe runtime derivation of the exact row line the REAL renderReport emits for a row
// (mirrors renderReport's body line: status label from the CURRENT ledger status + the ledger
// evidence refs). Never hardcoded to the pre-flip partial state.
const expectedRowLine = (row, refs) => {
  const ev = (row.evidence ?? []).map((k) => refs[k]).filter(Boolean);
  return `↳ [${REPORT_STATUS_LABEL[row.status]}]${ev.length ? ` Bằng chứng: ${ev.slice(0, 3).join(' ; ')}${ev.length > 3 ? ` (+${ev.length - 3})` : ''}` : ''}`;
};

// Flip-safe tally expectation: the row is tallied exactly once, under its CURRENT ledger status.
const expectedTotals = (row) => ({ done: 0, partial: 0, open: 0, na: 0, unmatched: 0, [row.status]: 1 });

// The row's own master sentence renders through the real renderReport (one-row fragment).
const renderRow = (ws, doc, commit) =>
  renderReport(`========== BEGIN ${ws}\n${FAMILY_ID}. ${SENTENCE(ws)}\n`, [doc], { commit });

// Every rendering clause, derived from the row's CURRENT ledger status — passes at ANY ledger
// state (partial today; done/na/open if a later batch legitimately moves the row).
const assertRowRendering = (item, report, row, refs) => {
  const label = REPORT_STATUS_LABEL[row.status];
  expect(report.text, `${item}: Vietnamese owner-report header present`).toContain('BÁO CÁO TRẠNG THÁI UKit v5');
  expect(report.text, `${item}: the row renders its CURRENT ledger status [${label}] as a real row line (evidence derived at runtime — not the legend literal)`).toContain(expectedRowLine(row, refs));
  if (row.status === 'done') {
    // closed state: the DoD line is complete — [ĐÃ XONG] + evidence line, no Còn thiếu gap line
    expect(report.text, `${item}: a done row renders no Còn thiếu gap line`).not.toContain(`Còn thiếu: ${row.gap}`);
  } else {
    const noteLabel = row.status === 'na' ? 'Lý do' : 'Còn thiếu';
    expect(report.text, `${item}: the row renders ${noteLabel} with the RUNTIME ledger gap`).toContain(`${noteLabel}: ${row.gap}`);
  }
  expect(report.text, `${item}: the row's own sentence is never unmatched`).not.toContain('KHÔNG ĐỐI CHIẾU ĐƯỢC');
  expect(report.totals, `${item}: report tallies the row by its CURRENT ledger status (${row.status})`).toEqual(expectedTotals(row));
};

describe('b33 lane O — workstream outcome DoD template records (family 481)', () => {
  it('real trace-master machinery drive on the current integrated candidate: verify re-resolves every ref with 0 errors and reconcile reports zero stale done rows for every lane-O workstream', () => {
    // candidate identity: the machinery runs over the committed candidate tree at HEAD
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    expect(head, 'current integrated candidate = a real commit at HEAD').toMatch(/^[0-9a-f]{40}$/);
    // (a) whole-ledger verify: every ref of every row re-resolves, exit 0
    const verify = runTraceMaster(['verify']);
    expect(verify.status, `verify exit code (stderr: ${verify.stderr})`).toBe(0);
    expect(verify.stdout, 'verify PASS line with 0 errors').toContain('PASS trace:');
    expect(verify.stdout, 'verify reports 0 errors').toContain(' 0 errors');
    // (b) per-workstream reconcile on the current candidate: every done outcome of the
    // workstream still reconciles — exit 0 and literal stale-done 0 for all 16 lane-O workstreams
    for (const ws of LANED_WS) {
      const rec = runTraceMaster(['reconcile', '--row', ws]);
      expect(rec.status, `${ws}: reconcile exit code (stderr: ${rec.stderr})`).toBe(0);
      expect(rec.stdout, `${ws}: reconcile ran over the workstream ledger`).toContain(`${ws}: total`);
      expect(rec.stdout, `${ws}: zero stale done rows on the current integrated candidate`).toContain('stale-done 0');
    }
  }, 30_000);

  it(DRIVING_TITLE_LIT, () => {
    // title identity: the map-cited title literal === the helpers DRIVING_TITLE used by the laneO map refs
    expect(DRIVING_TITLE_LIT, 'driving it() title drift vs helpers DRIVING_TITLE (laneO map refs must stay byte-exact)').toBe(DRIVING_TITLE);
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim().slice(0, 12);
    const shas = new Set();
    for (const { item, ws } of ROWS) {
      const row = ledgerRow(ws, FAMILY_ID);
      const doc = ledgerDoc(ws);
      // clause 1 — the row quotes its OWN master sentence sha (template family: rebuilt sentence,
      // sha256-normalized-prefix equality with the ledger textSha; 16 distinct shas, never shared)
      expect(sha16(SENTENCE(ws)), `${item}: sha256(master sentence) === the row's own ledger textSha`).toBe(row.textSha);
      shas.add(row.textSha);
      // clause 2 — the quantifier "all mandatory applicable V5-xx outcomes" is counted HONESTLY
      // from the ledger at runtime (audit F1): the mandatory applicable set is done ∪ na, and the
      // partition covers the whole ledger. While ANY mandatory outcome is partial, the :481 DoD
      // row may NOT claim done — this invariant is what a dishonest flip would violate.
      const outcomes = mandatoryApplicableOutcomes(ws);
      expect(outcomes.done.length + outcomes.partial.length + outcomes.na.length + outcomes.open.length,
        `${item}: the status buckets partition the whole ${ws} ledger`).toBe(outcomes.total);
      // closure invariant (flip-safe): partial mandatory outcomes > 0 ⇒ the :481 row MUST stay
      // partial (a done claim here is a quantifier drop); only when the mandatory applicable set
      // is done ∪ na may the row be closed. Current state: all 16 workstreams still carry
      // 148–304 partial mandatory outcomes, so every row must render [MỘT PHẦN] below.
      if (outcomes.partial.length > 0) {
        expect(row.status, `${item}: ${outcomes.partial.length} mandatory ${ws} outcomes still partial (${outcomes.done.length} done, ${outcomes.na.length} na) — the :481 DoD row closes only when its mandatory applicable set is done ∪ na, so it may not claim done while these remain`).toBe('partial');
      } else {
        expect(['done', 'na'], `${item}: the ${ws} mandatory applicable set is done ∪ na, so the :481 row must be closed`).toContain(row.status);
      }
      for (const naRow of outcomes.na) {
        expect(String(naRow.gap ?? '').trim(), `${item}: na outcome ${ws}/${naRow.id} carries its scope reason`).not.toBe('');
      }
      // clause 3 — verified against the current integrated candidate via the machinery's exported
      // reconcile: every done outcome of this workstream still reconciles (zero stale)
      const rep = reconcileRows([doc], ROOT);
      expect(rep, `${item}: reconcile covers exactly ${ws}`).toHaveLength(1);
      expect(rep[0].stale, `${item}: all done outcomes of ${ws} reconcile on the current candidate (zero stale)`).toEqual([]);
      // clause 4 — the "[Definition of done and Vietnamese report]" clause: the row's OWN
      // sha-matched sentence renders through the machinery's Vietnamese owner-report path with the
      // honest status for its CURRENT ledger state ([MỘT PHẦN] + "Còn thiếu: <runtime gap>" while
      // partial — the current state), never KHÔNG ĐỐI CHIẾU ĐƯỢC (audit F2: flip-safe derivation)
      assertRowRendering(item, renderRow(ws, doc, head), row, doc.refs);
      // flip-safety PROOF (audit F2): the same runtime-derived expectations hold for a simulated
      // post-flip clone of this row through the SAME real renderReport — status done, evidence
      // extended with the closures doc, gap cleared (exactly what the apply step does on an
      // accepted row). The assertions above are derived, so both states render honestly.
      const flipped = {
        ...doc,
        refs: { ...doc.refs, b33sim: 'doc:docs/release/evidence/v5-batch33-closures.json' },
        requirements: doc.requirements.map((r) => (r.id === FAMILY_ID ? { ...r, status: 'done', evidence: [...new Set([...(r.evidence ?? []), 'b33sim'])], gap: '' } : r)),
      };
      assertRowRendering(`${item} (simulated done state — flip-safety proof)`, renderRow(ws, flipped, head), flipped.requirements.find((r) => r.id === FAMILY_ID), flipped.refs);
    }
    // template family property: 16 rows, 16 distinct textShas (one per workstream, never shared)
    expect(ROWS, 'lane O pool is exactly the 16 mandated rows').toHaveLength(16);
    expect(shas.size, 'template family 481: every row carries its OWN textSha (16 distinct)').toBe(16);
  }, 30_000);
});
