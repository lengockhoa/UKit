// @test-size medium
// b29 lane A3 — V5-16:120: legitimate custom settings and ownership protections stay effective along
// real parsing, indexing, discovery, validation and runner workloads. The owner's index.fusion toggle
// drives the fusion lane over the built index (persisted lane telemetry, and it vanishes when the
// setting is removed); the project's packageManager pin drives the derived test-runner command; and
// index.semanticEmbed=false keeps the embed-consent protection in force even against an opt-in
// manifest. Real index build, real query and real triage paths. 4 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildCodeIndex,
  queryCodeIndex,
  clearIndexArtifactCache,
} from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { triageBug } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import {
  embedRevoked,
  embedOptedIn,
  semanticCacheSignature,
} from '../../../template_project/.claude/ukit/index/lib/semantic-lane.mjs';

let root;
beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-query-')));
  fs.mkdirSync(path.join(root, 'src/core'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src/ui'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests/core'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/core/reportView.js'),
    'export function renderReportView(rows) {\n  return rows.map((r) => r.label).join(",");\n}\n');
  fs.writeFileSync(path.join(root, 'src/ui/panelLegend.js'),
    'export function PanelLegend(items) {\n  return items.join(" | ");\n}\n');
  fs.writeFileSync(path.join(root, 'src/ui/sideDrawer.js'),
    'export function SideDrawer(open) {\n  return open ? "open" : "closed";\n}\n');
  fs.writeFileSync(path.join(root, 'tests/core/reportView.test.js'),
    'import { renderReportView } from "../../src/core/reportView.js";\ntest("renderReportView joins labels", () => {\n  expect(renderReportView([])).toBe("");\n});\n');
});
afterEach(async () => {
  clearIndexArtifactCache(root);
  fs.rmSync(root, { recursive: true, force: true });
});

const configPath = () => path.join(root, '.ukit', 'storage', 'config.json');
const writeConfig = (obj) => {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(obj));
};
const removeConfig = () => { try { fs.rmSync(configPath()); } catch { /* none */ } };
const laneEvents = () => {
  try {
    return fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
};

describe('V5-16:120 custom settings and ownership protections along parsing/indexing/discovery/validation/runner workloads', () => {
  it('[A3-V516120-fusion] the index.fusion toggle drives the fusion lane over the parsed and indexed corpus, and stops when the setting is removed', async () => {
    await buildCodeIndex({ rootDir: root });
    // weak natural-language query (>= 4 tokens): with the owner's setting the fused lane runs and
    // records the persisted telemetry event naming both lanes.
    writeConfig({ index: { fusion: true } });
    clearIndexArtifactCache(root);
    const fused = await queryCodeIndex({ rootDir: root, query: 'items joined labels open closed display render', limit: 5 });
    expect(Array.isArray(fused)).toBe(true);
    const events = laneEvents();
    expect(events.length).toBeGreaterThan(0);
    const event = events[events.length - 1];
    expect(event).toMatchObject({ mode: 'index-query', merge: 'rrf' });
    expect(event.lanes.index.hits).toBeGreaterThan(0);
    expect(event.lanes.vector.hits).toBeGreaterThan(0);
    expect(event.mergedPaths.length).toBeGreaterThan(0);
    // the merge really changed the output: a vector-lane-only hit carries the fusion marker
    expect(fused.some((x) => (x.reasons ?? []).includes('fusion:vector'))).toBe(true);

    // the setting removed: the same workload runs without the fusion lane — no new telemetry event.
    const before = laneEvents().length;
    removeConfig();
    clearIndexArtifactCache(root);
    const plain = await queryCodeIndex({ rootDir: root, query: 'items joined labels open closed display render', limit: 5 });
    expect(Array.isArray(plain)).toBe(true);
    expect(laneEvents().length).toBe(before);
    // restore: the owner setting takes effect again.
    writeConfig({ index: { fusion: true } });
    clearIndexArtifactCache(root);
    await queryCodeIndex({ rootDir: root, query: 'items joined labels open closed display render', limit: 5 });
    expect(laneEvents().length).toBe(before + 1);
  });

  it('[A3-V516120-runner] the project packageManager pin drives the derived runner command along the triage path', async () => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', packageManager: 'yarn@4.0.0' }));
    await buildCodeIndex({ rootDir: root });
    const pinned = await triageBug({ rootDir: root, signature: 'renderReportView throws on empty rows' });
    expect(pinned.recommendedTestCommand).toContain('yarn test');
    expect(pinned.recommendedTestCommand).toContain('reportView.test.js');

    // the pin removed: the same workload falls back to the default npm runner.
    fs.rmSync(path.join(root, 'package.json'));
    clearIndexArtifactCache(root);
    const fallback = await triageBug({ rootDir: root, signature: 'renderReportView throws on empty rows' });
    expect(fallback.recommendedTestCommand).toContain('npm test');
    // restore the owner pin: it takes effect again.
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', packageManager: 'yarn@4.0.0' }));
    clearIndexArtifactCache(root);
    const restored = await triageBug({ rootDir: root, signature: 'renderReportView throws on empty rows' });
    expect(restored.recommendedTestCommand).toContain('yarn test');
  });

  it('[A3-V516120-consent] index.semanticEmbed=false keeps the embed-consent protection in force even against an opt-in manifest', async () => {
    const env = { ...process.env, UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:1' };
    fs.mkdirSync(path.join(root, '.cache', 'index'), { recursive: true });
    fs.writeFileSync(path.join(root, '.cache', 'index', 'semantic.json'),
      JSON.stringify({ v: 2, optIn: true, gen: 'g1', contract: 'c1', dims: 256, sourceDims: 256, order: [] }));
    // opted in via the manifest: the lane is allowed and the query cache signature carries consent.
    expect(embedRevoked(root, env)).toBe(false);
    expect(embedOptedIn(root, env)).toBe(true);
    const consented = await semanticCacheSignature(root, env);
    expect(consented).not.toBe('no-consent');
    expect(consented).not.toBe('off');

    // the owner revokes: the explicit revocation beats the manifest marker — the consent gate holds.
    writeConfig({ index: { semanticEmbed: false } });
    expect(embedRevoked(root, env)).toBe(true);
    expect(embedOptedIn(root, env)).toBe(false);
    expect(await semanticCacheSignature(root, env)).toBe('no-consent');

    // revoke removed: consent returns via the manifest.
    removeConfig();
    expect(embedRevoked(root, env)).toBe(false);
    expect(embedOptedIn(root, env)).toBe(true);
  });

  it('[A3-V516120-pipeline] an unset fusion flag leaves the indexed ranking byte-stable while the toggle stays readable from real state', async () => {
    await buildCodeIndex({ rootDir: root });
    removeConfig();
    clearIndexArtifactCache(root);
    const a = await queryCodeIndex({ rootDir: root, query: 'items joined labels open closed display render', limit: 5 });
    const b = await queryCodeIndex({ rootDir: root, query: 'items joined labels open closed display render', limit: 5 });
    expect(a.map((x) => x.filePath)).toEqual(b.map((x) => x.filePath));
    // no config.json at all is the default-off state: no fusion telemetry was written.
    expect(laneEvents()).toEqual([]);
  });
});
