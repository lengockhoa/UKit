import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {
  GRAPH_SCHEMA_VERSION,
  JsonGraphStore,
  NullGraphProvider,
  buildGraphArtifact,
  createGraphProvider,
} from '../../src/core/codeintel/graph.js';
import { INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION, getArtifactPath } from '../../src/index/paths.js';
import { writeJson } from '../../src/core/fileOps.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

let tmpDir;
let indexDir;

async function writeArtifact(name, data) {
  await writeJson(path.join(indexDir, name), data);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-graph-'));
  indexDir = path.join(tmpDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function seedIndexArtifacts() {
  await writeArtifact(INDEX_ARTIFACTS.imports, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    items: [
      { from: 'src/a.js', to: 'src/b.js' },
      { from: 'src/b.js', to: 'src/c.js' },
      { from: 'src/a.js', to: 'src/b.js' }, // duplicate — must dedupe
    ],
  });
  await writeArtifact(INDEX_ARTIFACTS.calls, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    items: [
      { filePath: 'src/a.js', symbol: 'foo', calls: ['bar'] },
      { filePath: 'src/b.js', symbol: 'bar', calls: [] },
    ],
  });
  await writeArtifact(INDEX_ARTIFACTS.cochange, {
    schemaVersion: 1,
    pairs: [{ a: 'src/a.js', b: 'src/c.js', count: 4, lastSha: 'a'.repeat(40) }],
    fileCounts: {},
    truncated: false,
  });
}

describe('buildGraphArtifact (CI-305)', () => {
  it('merges imports+calls (+cochange) into deduped nodes and edges, writes codegraph.json', async () => {
    await seedIndexArtifacts();

    const artifact = await buildGraphArtifact(tmpDir);

    expect(artifact).not.toBeNull();
    expect(artifact.schemaVersion).toBe(GRAPH_SCHEMA_VERSION);
    expect(typeof artifact.generatedAt).toBe('string');

    // nodes: file nodes deduped
    const fileIds = artifact.nodes.filter((n) => n.kind === 'file').map((n) => n.id);
    expect(new Set(fileIds).size).toBe(fileIds.length);
    expect(fileIds).toEqual(expect.arrayContaining(['src/a.js', 'src/b.js', 'src/c.js']));

    // symbol nodes from calls
    const symbolIds = artifact.nodes.filter((n) => n.kind === 'symbol').map((n) => n.id);
    expect(symbolIds.some((id) => id.includes('foo'))).toBe(true);

    // edges: import dedupe + call + cochange
    const importEdges = artifact.edges.filter((e) => e.kind === 'import');
    expect(importEdges).toHaveLength(2);
    expect(importEdges.map((e) => `${e.from}->${e.to}`)).toEqual(
      expect.arrayContaining(['src/a.js->src/b.js', 'src/b.js->src/c.js']),
    );
    expect(artifact.edges.some((e) => e.kind === 'call')).toBe(true);
    expect(artifact.edges.some((e) => e.kind === 'cochange')).toBe(true);

    // artifact persisted
    const onDisk = JSON.parse(
      await fs.readFile(getArtifactPath(tmpDir, INDEX_ARTIFACTS.codegraph), 'utf8'),
    );
    expect(onDisk.schemaVersion).toBe(GRAPH_SCHEMA_VERSION);
    expect(onDisk.nodes.length).toBe(artifact.nodes.length);
  });

  it('returns null when no source artifacts exist', async () => {
    expect(await buildGraphArtifact(tmpDir)).toBeNull();
  });
});

describe('JsonGraphStore queries', () => {
  it('nodes() returns indexed nodes; edgesFrom(id) returns matching createEdge-shaped edges; query(filePath) resolves node→edges', async () => {
    await seedIndexArtifacts();
    await buildGraphArtifact(tmpDir);
    const store = new JsonGraphStore(tmpDir);

    expect(store.name).toBe('json');
    expect(store.capabilities()).toEqual({ nodes: true, edges: true, queries: true });

    const nodes = await store.nodes();
    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.every((n) => n.id && (n.kind === 'file' || n.kind === 'symbol'))).toBe(true);

    const edges = await store.edgesFrom('src/a.js');
    expect(edges.length).toBeGreaterThan(0);
    for (const edge of edges) {
      expect(edge.from).toBe('src/a.js');
      expect(edge).toHaveProperty('to');
      expect(edge).toHaveProperty('kind');
      expect(edge).toHaveProperty('confidence');
      expect(edge).toHaveProperty('provider');
    }

    const queried = await store.query('src/a.js');
    expect(Array.isArray(queried)).toBe(true);
    expect(queried.length).toBe(edges.length);

    expect(await store.query('no/such/file.js')).toBeNull();
  });
});

describe('JsonGraphStore edge cases', () => {
  it('with no artifact: nodes()→[], edgesFrom→[], query→null; never throws', async () => {
    const store = new JsonGraphStore(tmpDir);
    await expect(store.nodes()).resolves.toEqual([]);
    await expect(store.edgesFrom('src/a.js')).resolves.toEqual([]);
    await expect(store.query('src/a.js')).resolves.toBeNull();
  });

  it('treats a wrong-schemaVersion artifact as absent', async () => {
    await writeArtifact(INDEX_ARTIFACTS.codegraph, {
      schemaVersion: GRAPH_SCHEMA_VERSION + 99,
      nodes: [{ id: 'ghost', kind: 'file' }],
      edges: [{ from: 'ghost', to: 'ghost', kind: 'import' }],
    });
    const store = new JsonGraphStore(tmpDir);
    await expect(store.nodes()).resolves.toEqual([]);
    await expect(store.edgesFrom('ghost')).resolves.toEqual([]);
    await expect(store.query('ghost')).resolves.toBeNull();
  });
});

describe('createGraphProvider modes (contract-only seam)', () => {
  it("'json'/unset → JsonGraphStore; 'scip'|'pdg'|'lsp'|'null' → NullGraphProvider", async () => {
    const config = buildDefaultRuntimeConfig();

    const byDefault = createGraphProvider({ projectRoot: tmpDir });
    expect(byDefault).toBeInstanceOf(JsonGraphStore);

    const byConfig = createGraphProvider({
      projectRoot: tmpDir,
      config: { codeIntel: { graph: { store: 'json' } } },
    });
    expect(byConfig).toBeInstanceOf(JsonGraphStore);

    for (const storeName of ['scip', 'pdg', 'lsp', 'null']) {
      const provider = createGraphProvider({
        projectRoot: tmpDir,
        config: { codeIntel: { graph: { store: storeName } } },
      });
      expect(provider).toBeInstanceOf(NullGraphProvider);
      expect(provider.capabilities()).toEqual({ nodes: false, edges: false, queries: false });
      await expect(provider.nodes()).resolves.toEqual([]);
      await expect(provider.edgesFrom('x')).resolves.toEqual([]);
      await expect(provider.query('x')).resolves.toBeNull();
    }

    expect(config.codeIntel.graph.store).toBe('json');
  });
});
