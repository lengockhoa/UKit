import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { impactSet } from '../../src/core/codeintel/impact.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-impact-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

// A ← B ← C chain: B imports A, C imports B. Also A imports X for
// forward-direction tests.
async function writeChainIndex(rootDir, { cyclic = false } = {}) {
  const files = ['src/a.js', 'src/b.js', 'src/c.js', 'src/x.js'];
  const imports = [
    { from: 'src/b.js', to: './a.js', kind: 'import' },
    { from: 'src/c.js', to: './b.js', kind: 'import' },
    { from: 'src/a.js', to: './x.js', kind: 'import' },
  ];
  if (cyclic) {
    imports.push({ from: 'src/a.js', to: './b.js', kind: 'import' });
  }
  await writeArtifact(rootDir, 'files.json', {
    items: files.map((filePath) => ({ filePath })),
  });
  await writeArtifact(rootDir, 'imports.json', { items: imports });
}

function nodeMap(result) {
  return new Map(result.nodes.map((n) => [n.file, n]));
}

describe('impactSet', () => {
  it('dependents 2-hop: A←B←C → nodes B:hop1 C:hop2, import edges with via', async () => {
    await writeChainIndex(tmpDir);
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 2, direction: 'dependents' });

    const nodes = nodeMap(result);
    expect(nodes.get('src/b.js').hop).toBe(1);
    expect(nodes.get('src/c.js').hop).toBe(2);
    expect(nodes.has('src/a.js')).toBe(false);
    expect(nodes.has('src/x.js')).toBe(false);

    const bEdge = result.edges.find((e) => e.from === 'src/a.js' && e.to === 'src/b.js');
    expect(bEdge).toBeTruthy();
    expect(bEdge.kind).toBe('import');
    expect(nodes.get('src/b.js').via.length).toBeGreaterThan(0);
    expect(nodes.get('src/b.js').via[0].kind).toBe('import');
    expect(result.truncated).toBe(false);
  });

  it('depth:1 clamps hops — only B; truncated:true because C reachable beyond cap', async () => {
    await writeChainIndex(tmpDir);
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 1, direction: 'dependents' });

    const nodes = nodeMap(result);
    expect(nodes.has('src/b.js')).toBe(true);
    expect(nodes.has('src/c.js')).toBe(false);
    expect(result.truncated).toBe(true);
  });

  it("direction:'dependencies' → forward BFS only (A→X), no dependents", async () => {
    await writeChainIndex(tmpDir);
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 2, direction: 'dependencies' });

    const nodes = nodeMap(result);
    expect(nodes.has('src/x.js')).toBe(true);
    expect(nodes.has('src/b.js')).toBe(false);
    expect(nodes.has('src/c.js')).toBe(false);
    for (const edge of result.edges) {
      expect(edge.from).not.toBe('src/b.js');
      expect(edge.from).not.toBe('src/c.js');
    }
  });

  it("direction:'both' unions dependents and dependencies", async () => {
    await writeChainIndex(tmpDir);
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 1, direction: 'both' });
    const nodes = nodeMap(result);
    expect(nodes.has('src/b.js')).toBe(true);
    expect(nodes.has('src/x.js')).toBe(true);
  });

  it('empty seeds → empty result + omitted reason, never throws', async () => {
    await writeChainIndex(tmpDir);
    const empty = await impactSet(tmpDir, [], {});
    expect(empty.nodes).toEqual([]);
    expect(empty.edges).toEqual([]);
    expect(empty.truncated).toBe(false);
    expect(empty.omitted.length).toBeGreaterThan(0);

    const missing = await impactSet(tmpDir, ['src/nonexistent.js'], {});
    expect(missing.nodes).toEqual([]);
    expect(missing.edges).toEqual([]);
  });

  it('cyclic imports A↔B → each node once at smallest hop, terminates', async () => {
    await writeChainIndex(tmpDir, { cyclic: true });
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 4, direction: 'dependents' });

    const files = result.nodes.map((n) => n.file);
    expect(new Set(files).size).toBe(files.length);
    const nodes = nodeMap(result);
    expect(nodes.get('src/b.js').hop).toBe(1);
    expect(nodes.get('src/c.js').hop).toBe(2);
  });

  it('missing index artifacts → empty result + omitted index-missing', async () => {
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 2 });
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.truncated).toBe(false);
    expect(result.omitted).toContainEqual({ what: 'impact', why: 'index-missing' });
  });

  it("symbol seed matches calls.json → kind:'call' edges in dependencies direction", async () => {
    await writeArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/main.js' }, { filePath: 'src/helper.js' }],
    });
    await writeArtifact(tmpDir, 'calls.json', {
      items: [
        { filePath: 'src/main.js', symbol: 'main', exported: true, calls: ['helper'] },
        { filePath: 'src/helper.js', symbol: 'helper', exported: true, calls: [] },
      ],
    });

    const result = await impactSet(tmpDir, ['main'], { depth: 2, direction: 'dependencies' });
    const callEdge = result.edges.find((e) => e.kind === 'call');
    expect(callEdge).toBeTruthy();
    expect(callEdge.from).toBe('src/main.js');
    expect(callEdge.to).toBe('src/helper.js');
    expect(callEdge.symbol).toBe('helper');
    expect(nodeMap(result).has('src/helper.js')).toBe(true);
  });

  it('depth clamped to maxDepth and maxNodes caps set truncated', async () => {
    await writeChainIndex(tmpDir);
    const clamped = await impactSet(tmpDir, ['src/a.js'], { depth: 99, maxDepth: 1, direction: 'dependents' });
    const nodes = nodeMap(clamped);
    expect(nodes.has('src/b.js')).toBe(true);
    expect(nodes.has('src/c.js')).toBe(false);
    expect(clamped.truncated).toBe(true);

    const capped = await impactSet(tmpDir, ['src/a.js'], { depth: 2, maxNodes: 1, direction: 'dependents' });
    expect(capped.nodes.length).toBe(1);
    expect(capped.truncated).toBe(true);
  });

  it("unions kind:'cochange' edges + hop:0 peers for dependents direction", async () => {
    await writeChainIndex(tmpDir);
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.writeFile(
      path.join(indexDir, 'cochange.json'),
      JSON.stringify({
        schemaVersion: 1,
        generatedAt: '2026-09-19T00:00:00Z',
        headSha: 'abc123',
        pairs: [{ a: 'src/a.js', b: 'src/peer.js', count: 4, lastSha: 'abc123' }],
        fileCounts: { 'src/a.js': 4, 'src/peer.js': 4 },
        truncated: false,
      }),
    );

    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 2, direction: 'dependents' });
    const coEdge = result.edges.find((e) => e.kind === 'cochange');
    expect(coEdge).toBeTruthy();
    expect(coEdge.from).toBe('src/a.js');
    expect(coEdge.to).toBe('src/peer.js');
    expect(coEdge.provider).toBe('git-cochange');
    expect(coEdge.confidence).toBeCloseTo(0.4);
    expect(coEdge.snapshot).toBe('abc123');

    const nodes = nodeMap(result);
    expect(nodes.get('src/peer.js').hop).toBe(0);
    expect(nodes.get('src/peer.js').via).toEqual([]);
    // structural lanes still intact
    expect(nodes.get('src/b.js').hop).toBe(1);
  });

  it("direction:'dependencies' skips the co-change lane", async () => {
    await writeChainIndex(tmpDir);
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.writeFile(
      path.join(indexDir, 'cochange.json'),
      JSON.stringify({
        schemaVersion: 1,
        generatedAt: '2026-09-19T00:00:00Z',
        headSha: 'abc123',
        pairs: [{ a: 'src/a.js', b: 'src/peer.js', count: 4, lastSha: 'abc123' }],
        fileCounts: { 'src/a.js': 4, 'src/peer.js': 4 },
        truncated: false,
      }),
    );

    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 2, direction: 'dependencies' });
    expect(result.edges.every((e) => e.kind !== 'cochange')).toBe(true);
    expect(nodeMap(result).has('src/peer.js')).toBe(false);
  });

  it('missing cochange.json → unchanged result + omitted cochange-lane reason', async () => {
    await writeChainIndex(tmpDir);
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 2, direction: 'dependents' });
    expect(result.edges.every((e) => e.kind !== 'cochange')).toBe(true);
    expect(result.omitted).toContainEqual({ what: 'cochange-lane', why: 'index-missing' });
    const nodes = nodeMap(result);
    expect(nodes.get('src/b.js').hop).toBe(1);
  });
});
