// @test-size small
// Lane O (batch 33) — driving tests for the workstream outcome DoD template family 481.
// Master sentence per workstream: "[Definition of done and Vietnamese report] Verify all mandatory
// applicable V5-xx outcomes against the current integrated candidate." — each row's record must
// quote its OWN sentence sha (template family: 16 distinct ledger textShas) and verify the
// mandatory applicable outcomes of its workstream against the current integrated candidate.
//
// Mechanism: the REAL trace-master machinery (scripts/release/trace-master.mjs), driven exactly as
// the closure mechanics run it — `verify` re-resolves every ref of the whole ledger (exit 1 on any
// failure) and `reconcile --row V5-xx` exits 1 on any stale done row. Both are spawned here as
// child processes over the committed candidate tree at HEAD (bounded timeout, no sleeps). The
// Vietnamese-report clause of the master sentence is asserted per row by driving the machinery's
// owner-report path (renderReport) over the row's own sha-matched sentence: it must render the
// Vietnamese status line [MỘT PHẦN] + "Còn thiếu: <gap>" and never KHÔNG ĐỐI CHIẾU ĐƯỢC.
//
// Cases: 2 (machinery drive 1 · per-workstream DoD verification record 1). The per-row closure
// bar over the committed batch-33 evidence (docs/release/evidence/v5-batch33-closures.json, absent
// until apply-b33) lives in o-outcome-dod-rows.test.js — RED by design until the flip, with the
// missing-file error as the only failure.
import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { renderReport, reconcileRows } from '../../../scripts/release/trace-master.mjs';
import {
  ROOT, LANED_WS, FAMILY_ID, ROWS, SENTENCE, DRIVING_TITLE,
  sha16, ledgerRow, ledgerDoc, mandatoryApplicableOutcomes,
} from './o-outcome-dod-helpers.mjs';

// The driving it() title literal. BYTE-EXACT with the helpers DRIVING_TITLE and with every laneO
// map ref `test:tests/trace/b33/o-outcome-dod-records.test.js#<title>`: the ledger machinery
// resolves test refs by raw substring match against THIS file, so the literal must live here
// verbatim — an import alone would never match. Drift against the helpers copy is pinned at run
// time by the guard inside the driving it(), and again by the rows-test closure bar after apply-b33.
const DRIVING_TITLE_LIT =
  '[V5-xx:481] DoD verification record: trace-master verify + per-workstream reconcile drive the current integrated candidate green and assert every clause of its own master sentence';

const runTraceMaster = (args) => spawnSync(process.execPath, ['scripts/release/trace-master.mjs', ...args], {
  cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024,
});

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
  });

  it(DRIVING_TITLE_LIT, () => {
    // title identity: the map-cited title literal === the helpers DRIVING_TITLE used by closeRow
    expect(DRIVING_TITLE_LIT, 'driving it() title drift vs helpers DRIVING_TITLE (laneO map refs must stay byte-exact)').toBe(DRIVING_TITLE);
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim().slice(0, 12);
    const shas = new Set();
    for (const { item, ws } of ROWS) {
      const row = ledgerRow(ws, FAMILY_ID);
      // clause 1 — the row quotes its OWN master sentence sha (template family: rebuilt sentence,
      // sha256-normalized-prefix equality with the ledger textSha; 16 distinct shas, never shared)
      expect(sha16(SENTENCE(ws)), `${item}: sha256(master sentence) === the row's own ledger textSha`).toBe(row.textSha);
      shas.add(row.textSha);
      // clause 2 — mandatory applicable outcomes identified per workstream, from the ledger itself:
      // >=1 verified done outcome (the DoD bar is non-vacuous) and every na row carries its scope reason
      const outcomes = mandatoryApplicableOutcomes(ws);
      expect(outcomes.done.length, `${item}: >=1 mandatory applicable done outcome identified for ${ws}`).toBeGreaterThan(0);
      for (const naRow of outcomes.na) {
        expect(String(naRow.gap ?? '').trim(), `${item}: na outcome ${ws}/${naRow.id} carries its scope reason`).not.toBe('');
      }
      // clause 3 — verified against the current integrated candidate via the machinery's exported
      // reconcile: every done outcome of this workstream still reconciles (zero stale)
      const rep = reconcileRows([ledgerDoc(ws)], ROOT);
      expect(rep, `${item}: reconcile covers exactly ${ws}`).toHaveLength(1);
      expect(rep[0].stale, `${item}: all mandatory applicable done outcomes of ${ws} reconcile on the current candidate (zero stale)`).toEqual([]);
      // clause 4 — the "[Definition of done and Vietnamese report]" clause: the row's OWN sha-matched
      // sentence renders through the machinery's Vietnamese owner-report path with the correct
      // Vietnamese status line and gap note, and is never unmatched
      const fragment = `========== BEGIN ${ws}\n${FAMILY_ID}. ${SENTENCE(ws)}\n`;
      const report = renderReport(fragment, [ledgerDoc(ws)], { commit: head });
      expect(report.text, `${item}: Vietnamese owner-report header present`).toContain('BÁO CÁO TRẠNG THÁI UKit v5');
      expect(report.text, `${item}: the row's own sentence renders [MỘT PHẦN] with its recorded gap`).toContain('[MỘT PHẦN]');
      expect(report.text, `${item}: the row's own sentence renders the Còn thiếu gap note`).toContain(`Còn thiếu: ${row.gap}`);
      expect(report.text, `${item}: the row's own sentence is never unmatched`).not.toContain('KHÔNG ĐỐI CHIẾU ĐƯỢC');
      expect(report.totals, `${item}: report tallies the workstream row as matched partial`).toEqual({ done: 0, partial: 1, open: 0, na: 0, unmatched: 0 });
    }
    // template family property: 16 rows, 16 distinct textShas (one per workstream, never shared)
    expect(ROWS, 'lane O pool is exactly the 16 mandated rows').toHaveLength(16);
    expect(shas.size, 'template family 481: every row carries its OWN textSha (16 distinct)').toBe(16);
  });
});
