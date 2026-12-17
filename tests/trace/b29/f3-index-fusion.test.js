// @test-size medium
// b29 lane F3 CT row V5-01:120: legitimate custom settings stay effective along scope validation and source
// availability — the REAL `.ukit/storage/config.json` `index.fusion` toggle governs the real index query path
// (`query-index.mjs` CLI, fresh process per state): with fusion on, a weak scope query is re-ranked by the
// vector lane (rrf) and lane telemetry is recorded; with the setting absent, no vector lane runs and the
// result stays keyword-only. Config lives in a temp project and is removed afterwards.
// Cases: 1
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const QUERY_CLI = path.resolve(HERE, '..', '..', '..', 'template_project', '.claude', 'ukit', 'index', 'query-index.mjs');

const dirs = [];
const mkTmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const SOURCES = {
  'src/pdfSigner.js': `// Stamping pipeline for signed documents. Nothing in this module mentions paper sizes.\nexport function runStamping(doc) {\n  return { doc, stamped: true, label: 'stamped-by-runStamping' };\n}\n`,
  'src/auditTable.js': `// Paginated audit table rendering for the admin dashboard.\nexport function renderAuditTable(rows, page) {\n  return rows.slice(page * 20, page * 20 + 20);\n}\n`,
  'src/billing.js': `// Monthly invoice totals with tax handling for the finance module.\nexport function invoiceTotal(items, taxRate) {\n  return items.reduce((sum, it) => sum + it.amount, 0) * (1 + taxRate);\n}\n`,
};

describe('b29 F3: the config.json index.fusion toggle governs the real index query path', () => {
  it('[V5-01:120] fusion on runs the vector lane on a weak scope query and records lane telemetry; the setting absent keeps the result keyword-only', () => {
    const proj = mkTmp('ukit-b29f3-fusion-');
    for (const [rel, text] of Object.entries(SOURCES)) {
      fs.mkdirSync(path.join(proj, path.dirname(rel)), { recursive: true });
      fs.writeFileSync(path.join(proj, rel), text);
    }
    fs.mkdirSync(path.join(proj, '.ukit', 'storage'), { recursive: true });
    const cfgFile = path.join(proj, '.ukit', 'storage', 'config.json');
    const lanesFile = path.join(proj, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');
    const queryCache = path.join(proj, '.claude', 'ukit', 'query-index-cache.json');
    const runQuery = () => {
      fs.rmSync(queryCache, { force: true }); // the recent-query cache is fusion-blind: never reuse across states
      // a weak query (>= 4 tokens, no strong keyword hit) is exactly the scope the fusion setting governs
      return execFileSync('node', [QUERY_CLI, 'how does the document signer pipeline work', '--root', proj, '--no-outline', '--limit', '3'], { encoding: 'utf8' });
    };
    const resultPaths = (out) => [...out.matchAll(/([\w./-]+\.(?:js|mjs|ts))/g)].map((m) => m[1]);

    // setting absent: keyword-only scope — the query works, and no vector lane ever runs
    const off = runQuery();
    expect(resultPaths(off).length).toBeGreaterThan(0); // the keyword index lane answers the scope query
    expect(fs.existsSync(lanesFile)).toBe(false); // no vector lane ran, so no lane telemetry exists

    // the real config toggle in the real config.json: index.fusion = true
    fs.writeFileSync(cfgFile, JSON.stringify({ index: { fusion: true } }));
    const on = runQuery();
    expect(resultPaths(on).length).toBeGreaterThan(0); // the query still answers with fusion on
    const events = fs.readFileSync(lanesFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const ev = events[events.length - 1];
    expect(ev.mode).toBe('index-query');
    expect(ev.merge).toBe('rrf');
    expect(ev.lanes.index.paths.length).toBeGreaterThan(0);
    expect(ev.lanes.vector.weightUsed).toBeGreaterThan(0);
    expect(ev.lanes.vector.paths.length).toBeGreaterThan(0); // the vector lane participates
    expect(ev.mergedPaths.length).toBeGreaterThan(0); // the merged (rrf) scope is recorded
    // and the setting governs per query: the same scope is re-checked, not remembered
    const again = runQuery();
    expect(resultPaths(again).length).toBeGreaterThan(0);
    const events2 = fs.readFileSync(lanesFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(events2.length).toBe(events.length + 1); // one new telemetry event per fusion query
  });
});
