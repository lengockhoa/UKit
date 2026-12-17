// @test-size medium
// b28 lane A (baseline parity + earlier-data rechecks): real refresh-index / query-index CLIs
// on temp projects. Incremental build/update and queries match a clean-rebuild baseline
// (V5-17:356), the five index workloads (discovery, parsing, indexing, validation, runner)
// match the live tree (V5-16:310), repeated query and compact context construction stay on
// their baseline (V5-17:310), and earlier stored data / settings / generated copies are
// rechecked against the current query and compact behavior (V5-17:117). Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BASE_FILES, cleanTmp, field, filesById, hits, idx, indexDir, indexFingerprint, makeRepo,
  query, read, refresh, sha256, symbolNames, symbolRows, symbol, testsMapDoc, write,
} from './_a28-helpers.js';

afterEach(cleanTmp);

const PARITY_FILES = {
  ...BASE_FILES,
  'test/alpha.test.js': "import { parseWidget } from '../src/alpha.js';\nimport { test, expect } from 'vitest';\n\ntest('parseWidget', () => {\n  expect(parseWidget()).toBe(1);\n});\n",
};
const primed = (files = PARITY_FILES) => {
  const root = makeRepo(files);
  expect(refresh(root).status).toBe(0);
  return root;
};
const cacheDoc = (root) => JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'query-index-cache.json'), 'utf8'));

describe('b28 lane A: baseline parity and earlier-data rechecks', () => {
  it('[V5-17:356] an incremental build/update and the queries after it match a clean-rebuild baseline exactly', () => {
    const root = primed();
    // one hinted incremental update absorbing edit + rename + dependent + delete + add
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 20;\n}\n');
    fs.renameSync(path.join(root, 'src/alpha.js'), path.join(root, 'src/alphaMoved.js'));
    write(root, 'src/gamma.js', read(root, 'src/gamma.js').replace('./alpha.js', './alphaMoved.js'));
    fs.rmSync(path.join(root, 'src/delta.js'));
    write(root, 'src/epsilon.js', 'export function addedLater() {\n  return 5;\n}\n');
    const inc = refresh(root, ['--changed', 'src/beta.js,src/alpha.js,src/alphaMoved.js,src/gamma.js,src/delta.js,src/epsilon.js']);
    expect(field(inc.out, 'mode')).toBe('incremental');
    const incremental = indexFingerprint(root);
    const incrementalTestsMap = testsMapDoc(root).items;
    const incrementalQueries = ['renderGizmo', 'parseWidget', 'addedLater'].map((q) => hits(query(root, q).out));
    const incrementalSymbols = symbolRows(symbol(root, 'parseWidget').out);
    // clean rebuild of the identical tree = the baseline
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
    expect(refresh(root, ['--force']).status).toBe(0);
    const clean = indexFingerprint(root);
    expect(incremental.files).toEqual(clean.files);
    expect(incremental.symbols).toEqual(clean.symbols);
    expect(incremental.imports).toEqual(clean.imports);
    expect(incremental.calls).toEqual(clean.calls);
    expect(incremental.relations).toEqual(clean.relations);
    expect(incremental.fingerprintDigest).toBe(clean.fingerprintDigest);
    expect(incrementalTestsMap).toEqual(testsMapDoc(root).items);
    // queries answered the same against both generations
    expect(hits(query(root, 'renderGizmo').out)).toEqual(incrementalQueries[0]);
    expect(hits(query(root, 'parseWidget').out)).toEqual(incrementalQueries[1]);
    expect(hits(query(root, 'addedLater').out)).toEqual(incrementalQueries[2]);
    expect(symbolRows(symbol(root, 'parseWidget').out)).toEqual(incrementalSymbols);
  }, 60000);

  it('[V5-16:310] discovery, parsing, indexing, validation and runner workloads all match the live tree and a clean baseline', () => {
    const root = primed();
    // discovery: the files artifact is exactly the fixture's tracked file set with real domains
    const discovered = Object.keys(filesById(root)).sort();
    expect(discovered).toEqual(['src/alpha.js', 'src/beta.js', 'src/delta.js', 'src/gamma.js', 'test/alpha.test.js']);
    // parsing: extracted symbols/imports match the actual fixture source
    expect(symbolRows(symbol(root, 'mergeSprocket').out)).toEqual([{ name: 'mergeSprocket', file: 'src/gamma.js', line: 3 }]);
    expect(idx(root, 'imports').items).toEqual([
      { from: 'src/gamma.js', to: './alpha.js', kind: 'import' },
      { from: 'test/alpha.test.js', to: '../src/alpha.js', kind: 'import' },
      { from: 'test/alpha.test.js', to: 'vitest', kind: 'import' },
    ]);
    // validation: every stored digest equals the live working-tree bytes
    for (const [rel, rec] of Object.entries(filesById(root))) {
      expect(rec.sha256).toBe(sha256(fs.readFileSync(path.join(root, rel), 'utf8')));
    }
    // runner: the tests map binds the fixture test to its real source
    const runnerMap = testsMapDoc(root).items;
    const alphaRow = runnerMap.find((row) => row.sourceFile === 'src/alpha.js');
    expect(alphaRow.tests).toContain('test/alpha.test.js');
    for (const row of runnerMap) expect(discovered).toContain(row.sourceFile);
    // indexing: a change absorbed incrementally still equals a clean rebuild on every artifact
    write(root, 'src/beta.js', 'export function renderGadget() {\n  return 90;\n}\n');
    expect(field(refresh(root, ['--changed', 'src/beta.js']).out, 'mode')).toBe('incremental');
    const incremental = { fp: indexFingerprint(root), testsMap: testsMapDoc(root).items, archetypes: idx(root, 'archetypes').items };
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
    expect(refresh(root, ['--force']).status).toBe(0);
    expect(incremental.fp).toEqual(indexFingerprint(root));
    expect(incremental.testsMap).toEqual(testsMapDoc(root).items);
    expect(incremental.archetypes).toEqual(idx(root, 'archetypes').items);
  }, 60000);

  it('[V5-17:310] repeated query construction is byte-stable on its stored baseline and compact construction keeps parity for legacy and new keys', async () => {
    const root = primed();
    const first = query(root, 'mergeSprocket');
    expect(first.status).toBe(0);
    const entryAfterFirst = cacheDoc(root).entries[0].result;
    const second = query(root, 'mergeSprocket');
    expect(second.stdout).toBe(first.stdout); // identical construction on the repeat
    const doc = cacheDoc(root);
    expect(doc.entries).toHaveLength(1); // the same request did not grow a second entry
    expect(JSON.stringify(doc.entries[0].result)).toBe(JSON.stringify(entryAfterFirst)); // stored result byte-unchanged
    // the baseline moves with the input: a moved symbol is re-derived, not served stale
    write(root, 'src/gamma.js', `\n\n${read(root, 'src/gamma.js')}`);
    const moved = query(root, 'mergeSprocket');
    expect(moved.out).toContain('stale index refreshed');
    const liveLine = read(root, 'src/gamma.js').split('\n').findIndex((l) => l.includes('function mergeSprocket')) + 1;
    expect(liveLine).toBe(5);
    expect(moved.out).toContain(`${liveLine}: export function mergeSprocket()`);
    expect(cacheDoc(root).entries.length).toBeGreaterThanOrEqual(2); // the old generation entry is superseded, not reused
    // compact context construction: legacy and modern config keys build the identical thresholds
    const { buildCompactThresholds, resolveCompactPhase } = await import('../../../template_project/.claude/ukit/runtime/compact-threshold.mjs');
    const modern = await buildCompactThresholds({ compact: { bestTokens: 40000, okTokens: 60000, mandatoryTokens: 80000, stopTokens: 90000 } });
    const legacy = await buildCompactThresholds({ compact: { tokenThreshold: 40000, okTokens: 60000, mandatoryTokens: 80000, hardCapTokens: 90000 } });
    expect(modern.softThreshold).toBe(legacy.softThreshold);
    expect(modern.hardThreshold).toBe(legacy.hardThreshold);
    expect(modern.baselineTokens).toBe(legacy.baselineTokens);
    expect(modern.tiers).toEqual(legacy.tiers);
    // and both drive the same phase decision at the same token count
    expect(await resolveCompactPhase(modern.softThreshold, modern)).toBe(await resolveCompactPhase(legacy.softThreshold, legacy));
    expect(await resolveCompactPhase(modern.softThreshold - 1, modern)).not.toBe(await resolveCompactPhase(modern.softThreshold, modern));
  }, 60000);

  it('[V5-17:117] earlier stored data, stored settings and generated copies are rechecked against current query and compact behavior', async () => {
    const root = primed();
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ index: { fusion: true } }));
    // an earlier generated copy: the query cache entry from a previous index generation
    const before = query(root, 'renderGadget');
    const oldEntries = cacheDoc(root).entries;
    expect(oldEntries).toHaveLength(1);
    // the inputs the entry depended on move: the earlier copy must not be served for the new generation
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 20;\n}\n');
    const after = query(root, 'renderGadget');
    expect(after.out).toContain('stale index refreshed');
    expect(hits(after.out)[0]).toBe('src/beta.js');
    expect(after.out).toContain('renderGizmo');
    const newDoc = cacheDoc(root);
    expect(newDoc.entries.length).toBeGreaterThanOrEqual(2);
    expect(newDoc.entries[0].requestKey).not.toBe(oldEntries[0].requestKey); // bound to the new generation, not the old one
    // stored settings still steer the current behavior (fusion event written for this project)
    query(root, 'beta module overview details please');
    const lanes = fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lanes.at(-1).mode).toBe('index-query');
    // compact side: an earlier generated capacity record still drives current construction
    const { buildCompactThresholds } = await import('../../../template_project/.claude/ukit/runtime/compact-threshold.mjs');
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'context-capacity.json'), JSON.stringify({ model: 'claude-sonnet-4-5' }));
    const thresholds = await buildCompactThresholds({ projectRoot: root });
    if (process.env.UKIT_CONTEXT_WINDOW_TOKENS === undefined) {
      expect(thresholds.capacitySource).toBe('model');
      expect(thresholds.capacityTokens).toBe(200000);
    } else {
      expect(thresholds.capacitySource).toBe('env');
    }
    expect(thresholds.softThreshold).toBe(100000); // shipped tier baseline unchanged by the record read
  }, 60000);

  it('[V5-16:117] earlier stored data, a stored setting and generated copies are rechecked against the current parsing, indexing, discovery, validation and runner workloads', () => {
    const root = primed();
    // an earlier session left a stored setting behind, and generation 1 wrote the earlier data
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ index: { fusion: true } }));
    const unchangedBefore = { beta: idx(root, 'files').items.find((f) => f.filePath === 'src/beta.js'), delta: idx(root, 'files').items.find((f) => f.filePath === 'src/delta.js') };
    // discovery + parsing + indexing: a new file appears, an existing file's parse changes
    write(root, 'src/epsilon.js', 'export function lateDiscovery() {\n  return 7;\n}\n');
    write(root, 'src/alpha.js', 'export function parseWidgetPro() {\n  return 9;\n}\n');
    const inc = refresh(root, ['--changed', 'src/epsilon.js,src/alpha.js']);
    expect(field(inc.out, 'mode')).toBe('incremental');
    // discovery workload rechecked: the new file is in the tracked set, not a stale copy
    expect(Object.keys(filesById(root))).toContain('src/epsilon.js');
    // parsing workload rechecked: the edited file is re-parsed from current bytes, not reused
    expect(symbolNames(root)).toContain('parseWidgetPro');
    expect(symbolNames(root)).not.toContain('parseWidget');
    // validation workload rechecked: EVERY stored digest equals the live bytes right now
    for (const [rel, rec] of Object.entries(filesById(root))) {
      expect(rec.sha256).toBe(sha256(fs.readFileSync(path.join(root, rel), 'utf8')));
    }
    // earlier data for unchanged files is reused byte-identically (validated, then reused)
    const filesItems = idx(root, 'files').items;
    expect(filesItems.find((f) => f.filePath === 'src/beta.js')).toEqual(unchangedBefore.beta);
    expect(filesItems.find((f) => f.filePath === 'src/delta.js')).toEqual(unchangedBefore.delta);
    // runner workload rechecked: the generated tests-map copy binds the CURRENT parse
    const runnerMap = testsMapDoc(root);
    expect(runnerMap.schemaVersion).toBe(idx(root, 'meta').schemaVersion);
    const alphaRow = runnerMap.items.find((row) => row.sourceFile === 'src/alpha.js');
    expect(alphaRow.tests).toContain('test/alpha.test.js');
    // stored setting from the earlier session: still honoured by the query after this workload
    query(root, 'gamma module overview details please');
    const lanes = fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lanes.at(-1).mode).toBe('index-query');
    expect(lanes.at(-1).merge).toBe('rrf');
  }, 60000);
});
