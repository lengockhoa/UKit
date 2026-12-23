// @test-size small
// Ranking regression (5.2.64 index fix): only strong direct matches (>= half the top direct score) propagate
// importer boosts. A weak incidental hit must not lend its importers an `imports_match:` boost; the strong
// owner still does. 2 cases, artifacts written to a temp index dir.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { clearIndexArtifactCache, queryCodeIndex } from '../../src/index/queryIndex.js';
import { clearRelatedTestArtifactCache } from '../../src/index/relatedTests.js';
import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';

let tmpDir;
let indexDir;
const writeArtifact = (name, value) => fs.writeFile(path.join(indexDir, name), JSON.stringify(value));

async function seed() {
  await writeArtifact('files.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [
    { filePath: 'src/billing/invoiceTotals.js' },
    { filePath: 'scripts/misc/totals.js' },
    { filePath: 'src/app/checkout.js' },
    { filePath: 'src/app/report.js' },
    { filePath: 'src/core/graph.js' },
    { filePath: 'src/runtime/graph.js' },
  ] });
  await writeArtifact('symbols.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [
    { filePath: 'src/billing/invoiceTotals.js', name: 'computeInvoiceTotals', type: 'callable', line: 1, signature: 'function computeInvoiceTotals(invoice)' },
    { filePath: 'src/core/graph.js', name: 'JsonGraphStore', type: 'class', line: 1 },
    { filePath: 'src/runtime/graph.js', name: 'loadGraphStore', type: 'callable', line: 1 },
  ] });
  await writeArtifact('imports.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [
    { from: 'src/app/checkout.js', to: '../billing/invoiceTotals.js' },
    { from: 'src/app/report.js', to: '../../scripts/misc/totals.js' },
  ] });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-boost-anchor-'));
  indexDir = path.join(tmpDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await seed();
});

afterEach(async () => {
  clearIndexArtifactCache();
  clearRelatedTestArtifactCache();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('importer boosts are anchored on strong direct matches', () => {
  it('prefers the explicitly named compound identifier over shared tokens', async () => {
    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'JsonGraphStore _load', limit: 10 });
    expect(results[0].filePath).toBe('src/core/graph.js');
    expect(results[0].reasons).toContain('symbol_named:JsonGraphStore');
  });
  it('the importer of the strong owner is boosted through it', async () => {
    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'computeInvoiceTotals invoice', limit: 10 });
    expect(results[0].filePath).toBe('src/billing/invoiceTotals.js');
    const checkout = results.find((r) => r.filePath === 'src/app/checkout.js');
    expect(checkout?.reasons).toContain('imports_match:src/billing/invoiceTotals.js');
  });

  it('a weak incidental match lends its importer no imports_match boost and never outranks the owner', async () => {
    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'computeInvoiceTotals invoice', limit: 10 });
    const weak = results.find((r) => r.filePath === 'scripts/misc/totals.js');
    expect(weak, 'fixture must produce a weak direct match').toBeTruthy();
    expect(weak.score).toBeLessThan(results[0].score / 2);
    const report = results.find((r) => r.filePath === 'src/app/report.js');
    expect(report?.reasons ?? []).not.toContain('imports_match:scripts/misc/totals.js');
    expect(results.findIndex((r) => r.filePath === 'src/app/report.js')).not.toBe(0);
  });
});
