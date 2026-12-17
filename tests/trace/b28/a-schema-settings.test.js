// @test-size medium
// b28 lane A (V5-18:206 schema migration policy, V5-17:150 / V5-17:120 custom settings):
// real refresh-index / query-index CLI processes on temp projects. A predecessor-schema
// managed index is rebuilt (never silently reused) under the shipped schema policy, and
// project-owned custom settings (index.fusion, compact tiers, legacy keys, capacity record)
// stay effective along incremental builds, updates, queries and compact context construction.
// Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { INDEX_SCHEMA_VERSION } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import {
  BASE_FILES, cleanTmp, field, filesById, idx, indexDir, indexFingerprint, makeRepo, query,
  refresh, sha256, symbolNames, write,
} from './_a28-helpers.js';

afterEach(cleanTmp);

const ARTIFACTS = ['meta', 'files', 'symbols', 'imports', 'calls', 'tests-map', 'hotspots', 'archetypes', 'relations'];

/** Well-formed artifacts rewritten as the previous release would have written them.
 * Optional artifacts (testsMap/hotspots/...) may be absent in a repo without such files. */
function downgradeSchema(root, version) {
  const dir = indexDir(root);
  for (const name of ARTIFACTS) {
    const p = path.join(dir, `${name}.json`);
    if (!fs.existsSync(p)) continue;
    const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
    doc.schemaVersion = version;
    fs.writeFileSync(p, JSON.stringify(doc));
  }
}

/** The artifacts this repo actually has on disk. */
const presentArtifacts = (root) => ARTIFACTS.filter((name) => fs.existsSync(path.join(indexDir(root), `${name}.json`)));

const primed = () => {
  const root = makeRepo(BASE_FILES);
  expect(refresh(root).status).toBe(0);
  return root;
};

describe('b28 lane A: schema migration policy and project-owned custom settings', () => {
  it('[V5-18:206] predecessor-schema managed index state is rebuilt to the shipped schema, never silently reused or merged', () => {
    const root = primed();
    expect(idx(root, 'meta').schemaVersion).toBe(INDEX_SCHEMA_VERSION);
    // the managed index must migrate because the shipped owner policy (INDEX_SCHEMA_VERSION)
    // moved: simulate the previous release's state, then edit a file under it
    write(root, 'src/alpha.js', 'export function parseWidgetTurbo() {\n  return 11;\n}\n');
    downgradeSchema(root, INDEX_SCHEMA_VERSION - 1);
    const r = refresh(root, ['--changed', 'src/alpha.js']);
    expect(r.status).toBe(0);
    expect(field(r.out, 'mode')).toBe('full'); // the old-schema state is rebuilt, not merged
    expect(field(r.out, 'incrementalFallbackReason')).toBe('previous-artifacts-unusable');
    // every artifact now carries the CURRENT shipped schema version
    for (const name of presentArtifacts(root)) expect(idx(root, name).schemaVersion).toBe(INDEX_SCHEMA_VERSION);
    // rebuilt from the current bytes, not from the predecessor's items
    expect(symbolNames(root)).toContain('parseWidgetTurbo');
    expect(symbolNames(root)).not.toContain('parseWidget');
    const migrated = indexFingerprint(root);
    expect(Object.keys(filesById(root))).toEqual(['src/alpha.js', 'src/beta.js', 'src/delta.js', 'src/gamma.js']);
    // the migrated state equals a genuinely clean rebuild of the same tree
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
    expect(refresh(root, ['--force']).status).toBe(0);
    expect(indexFingerprint(root)).toEqual(migrated);
    // the query CLI honours the same policy: a downgraded set is stale and is rebuilt
    downgradeSchema(root, INDEX_SCHEMA_VERSION - 1);
    const q = query(root, 'parseWidgetTurbo');
    expect(q.out).toContain('stale index refreshed');
    for (const name of presentArtifacts(root)) expect(idx(root, name).schemaVersion).toBe(INDEX_SCHEMA_VERSION);
    expect(q.out).toContain('src/alpha.js');
    expect(filesById(root)['src/alpha.js'].sha256).toBe(sha256(fs.readFileSync(path.join(root, 'src/alpha.js'), 'utf8')));
  }, 30000);

  it('[V5-17:150] the project-owned index.fusion setting stays effective along an incremental update and its queries, and never leaks across projects', () => {
    const a = primed();
    fs.mkdirSync(path.join(a, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(a, '.ukit', 'storage', 'config.json'), JSON.stringify({ index: { fusion: true } }));
    const weakQuery = 'beta module overview details please';
    // control: project B runs the same workload with NO stored setting
    const b = primed();
    const qB0 = query(b, weakQuery);
    expect(qB0.status).toBe(0);
    expect(fs.existsSync(path.join(b, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'))).toBe(false);
    // project A: an incremental update absorbs an edit, and the custom setting still drives the query
    write(a, 'src/beta.js', 'export function renderGadget() {\n  return 22;\n}\n');
    const inc = refresh(a, ['--changed', 'src/beta.js']);
    expect(field(inc.out, 'mode')).toBe('incremental');
    const qA = query(a, weakQuery);
    expect(qA.status).toBe(0);
    const lanesPath = path.join(a, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');
    expect(fs.existsSync(lanesPath)).toBe(true);
    const events = fs.readFileSync(lanesPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const last = events.at(-1);
    expect(last.mode).toBe('index-query');
    expect(last.query).toBe(createHash('sha256').update(weakQuery).digest('hex'));
    expect(last.lanes.vector.hits).toBeGreaterThanOrEqual(1);
    expect(last.merge).toBe('rrf');
    // the same query in project B (no fusion setting) still writes no fusion telemetry
    query(b, weakQuery);
    expect(fs.existsSync(path.join(b, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'))).toBe(false);
  }, 30000);

  it('[V5-17:120] custom settings drive both query fusion and compact context construction; legacy keys and the stored capacity record stay effective', async () => {
    const root = primed();
    const configDir = path.join(root, '.ukit', 'storage');
    fs.mkdirSync(configDir, { recursive: true });
    const config = { index: { fusion: true }, compact: { bestTokens: 40000, okTokens: 60000, mandatoryTokens: 80000, stopTokens: 90000 } };
    fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify(config));
    // query side: the project's own config.json keeps steering the real query CLI
    const q = query(root, 'gamma module overview details please');
    expect(q.status).toBe(0);
    const events = fs.readFileSync(path.join(configDir, 'cache', 'retriever-lanes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(events.at(-1).mode).toBe('index-query');
    // compact side: the same project config.json steers compact context construction
    const { buildCompactThresholds } = await import('../../../template_project/.claude/ukit/runtime/compact-threshold.mjs');
    const loaded = JSON.parse(fs.readFileSync(path.join(configDir, 'config.json'), 'utf8'));
    const custom = await buildCompactThresholds({ ...loaded, projectRoot: root });
    expect(custom.tiers).toEqual({ bestTokens: 40000, okTokens: 60000, mandatoryTokens: 80000, stopTokens: 90000 });
    expect(custom.softThreshold).toBe(40000);
    expect(custom.hardCapTokens).toBe(90000);
    // baseline: with no stored settings the shipped tiers are unchanged
    const shipped = await buildCompactThresholds({});
    expect(shipped.tiers).toEqual({ bestTokens: 100000, okTokens: 150000, mandatoryTokens: 200000, stopTokens: 250000 });
    // settings written by earlier versions keep working: legacy keys map to the same tiers
    const legacy = await buildCompactThresholds({ compact: { tokenThreshold: 40000, hardCapTokens: 90000, okTokens: 60000, mandatoryTokens: 80000 } });
    expect(legacy.tiers).toEqual(custom.tiers);
    expect(legacy.softThreshold).toBe(custom.softThreshold);
    // an earlier generated copy (.ukit/storage/cache/context-capacity.json) feeds the current construction
    fs.mkdirSync(path.join(configDir, 'cache'), { recursive: true });
    fs.writeFileSync(path.join(configDir, 'cache', 'context-capacity.json'), JSON.stringify({ model: 'gpt-4.1' }));
    const withRecord = await buildCompactThresholds({ compact: { bestTokens: 40000, okTokens: 60000, mandatoryTokens: 80000, stopTokens: 90000 }, projectRoot: root });
    if (process.env.UKIT_CONTEXT_WINDOW_TOKENS === undefined) {
      expect(withRecord.capacitySource).toBe('model');
      expect(withRecord.capacityTokens).toBe(1000000);
    } else {
      expect(withRecord.capacitySource).toBe('env'); // documented precedence, not a broken read
    }
  }, 30000);
});
