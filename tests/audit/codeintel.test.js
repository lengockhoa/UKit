// TASK-005 audit tests — codeintel plane (src/core/codeintel/*), output
// compression (src/core/output/index.js), token counting (src/core/token/index.js).
// Cases 1–5 from the task Test Cases table + one regression per defect fixed.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION, getArtifactPath } from '../../src/index/paths.js';
import { retrieve } from '../../src/core/codeintel/retriever.js';
import { buildGraphArtifact, JsonGraphStore } from '../../src/core/codeintel/graph.js';
import { TypeScriptSemanticProvider } from '../../src/core/codeintel/semanticProvider.js';
import { runDiagnostics } from '../../src/core/codeintel/diagnostics.js';
import { routeTask } from '../../src/core/codeintel/router.js';
import { summarizeFile } from '../../src/core/codeintel/summaries.js';
import { compileContext } from '../../src/core/codeintel/compiler.js';
import { findAnalogies } from '../../src/core/codeintel/analogy.js';
import { drainDirty, notifyEdit } from '../../src/core/codeintel/invalidation.js';
import { createPacket, packetToText } from '../../src/core/codeintel/packet.js';
import { resetProvidersForTest } from '../../src/core/codeintel/providers.js';
import { estimateTokenCount } from '../../src/core/token/index.js';
import { sweepTeeCache, appendOutputHistory, readOutputHistory } from '../../src/core/output/index.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-codeintel-'));
  resetProvidersForTest();
});

afterEach(async () => {
  resetProvidersForTest();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeIndexArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

const fileItem = (filePath) => ({ filePath, ext: path.extname(filePath), mtimeMs: 1, size: 10 });

// Minimal ts facade (same shape tests/core/semanticProvider.test.js stubs).
function makeFakeTs() {
  return {
    createLanguageService: () => ({
      getDefinitionAtPosition: (fileName) => [
        { fileName, textSpan: { start: 0, length: 4 } },
      ],
      findReferences: (fileName) => [
        {
          definition: { fileName, textSpan: { start: 0, length: 4 } },
          references: [{ fileName, textSpan: { start: 10, length: 4 } }],
        },
      ],
      dispose() {},
    }),
  };
}

// --- Case 1: RRF fusion ranks a dual-source doc above a single-source doc ---
describe('retrieve — RRF fusion (case 1)', () => {
  it('a doc in two lanes outranks a doc present in only one lane', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [fileItem('x/dual.js'), fileItem('y/solo.js'), fileItem('z/bm25only.js')],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ name: 'target.js', filePath: 'x/dual.js', kind: 'function', line: 3 }],
    });

    const result = await retrieve(tmpDir, 'target.js', { weights: { vector: 0, semantic: 0 } });
    const order = result.anchors.map((a) => a.path);

    // x/dual.js: exact#1 + symbol#1 (+bm25) must outrank y/solo.js (exact only).
    expect(order.indexOf('x/dual.js')).toBe(0);
    expect(order.indexOf('x/dual.js')).toBeLessThan(order.indexOf('y/solo.js'));
    expect(order.indexOf('x/dual.js')).toBeLessThan(order.indexOf('z/bm25only.js'));
  });
});

// --- Case 2: corrupt artifacts degrade, never throw ---
describe('corrupt index artifacts (case 2)', () => {
  it('truncated files.json → retrieve degrades to index-missing, no throw', async () => {
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(path.join(indexDir, 'files.json'), '{"schemaVersion":8,"items":[{"filePath":"src/a.js"');

    const result = await retrieve(tmpDir, 'a.js');
    expect(result.anchors).toEqual([]);
    expect(result.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ what: 'retrieval', why: 'index-missing' })]),
    );
  });

  it('truncated codegraph.json → JsonGraphStore yields empty results, no throw', async () => {
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(path.join(indexDir, 'codegraph.json'), '{"schemaVersion":1,"nodes":[{"id":"a"');

    const store = new JsonGraphStore(tmpDir);
    await expect(store.nodes()).resolves.toEqual([]);
    await expect(store.edgesFrom('a')).resolves.toEqual([]);
    await expect(store.query('a')).resolves.toBeNull();
  });
});

// --- Case 3: token counting boundaries ---
describe('estimateTokenCount (case 3)', () => {
  it('empty/blank input → 0; 1MB input stays bounded and positive', () => {
    expect(estimateTokenCount('')).toBe(0);
    expect(estimateTokenCount(null)).toBe(0);
    expect(estimateTokenCount('   \n  ')).toBe(0);

    const big = 'x'.repeat(1024 * 1024);
    const start = Date.now();
    const count = estimateTokenCount(big);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(count).toBe(Math.ceil((1024 * 1024) / 4));
    expect(count).toBeGreaterThan(0);
  });
});

// --- Case 4: every exported provider is reachable ---
describe('provider reachability (case 4)', () => {
  it('every export of providers.js is referenced outside its own module', async () => {
    const providersSrc = await fs.readFile(
      path.resolve(__dirname, '../../src/core/codeintel/providers.js'), 'utf8',
    );
    const exported = [...providersSrc.matchAll(/export\s+(?:async\s+)?(?:function|class|const)\s+([A-Za-z_$][\w$]*)/g)]
      .map((m) => m[1]);
    expect(exported.length).toBeGreaterThan(0);

    const srcDir = path.resolve(__dirname, '../../src');
    const testDir = path.resolve(__dirname, '..');
    const consumers = [];
    for (const dir of [srcDir, testDir]) {
      const walk = async (d) => {
        for (const entry of await fs.readdir(d, { withFileTypes: true })) {
          const p = path.join(d, entry.name);
          if (entry.isDirectory()) await walk(p);
          else if (/\.(js|mjs)$/.test(entry.name) && !p.endsWith('providers.js')) consumers.push(p);
        }
      };
      await walk(dir);
    }

    const orphans = [];
    for (const name of exported) {
      let found = false;
      for (const file of consumers) {
        const text = await fs.readFile(file, 'utf8');
        if (new RegExp(`\\b${name}\\b`).test(text)) { found = true; break; }
      }
      if (!found) orphans.push(name);
    }
    expect(orphans).toEqual([]);
  });
});

// --- Case 5: per-defect regressions ---
describe('defect regressions (case 5)', () => {
  it('D1: TypeScriptSemanticProvider reads files.json items — resolve() without ctx.file searches the index', async () => {
    await fs.writeFile(path.join(tmpDir, 'a.ts'), 'const symb = 1;\nuse(symb);\n');
    await writeIndexArtifact(tmpDir, 'files.json', { items: [fileItem('a.ts')] });
    const provider = new TypeScriptSemanticProvider({
      projectRoot: tmpDir,
      loader: async () => makeFakeTs(),
    });

    const edges = await provider.resolve('symb', {});
    expect(Array.isArray(edges)).toBe(true);
    expect(edges.length).toBeGreaterThan(0);
  });

  it('D2: buildGraphArtifact dedupes same-file call edges and adds callee file nodes', async () => {
    await writeIndexArtifact(tmpDir, 'calls.json', {
      items: [
        { filePath: 'src/a.js', symbol: 'foo', calls: ['bar', 'baz'] },
        { filePath: 'src/b.js', symbol: 'bar', calls: [] },
        { filePath: 'src/b.js', symbol: 'baz', calls: [] },
      ],
    });

    const artifact = await buildGraphArtifact(tmpDir);
    const callEdges = artifact.edges.filter((e) => e.kind === 'call');
    // a.js→b.js via 'bar' and via 'baz' are the same file-level edge — one row.
    expect(callEdges).toHaveLength(1);
    expect(`${callEdges[0].from}->${callEdges[0].to}`).toBe('src/a.js->src/b.js');
    // callee file must exist as a node even though it only appears via symbol map.
    expect(artifact.nodes.some((n) => n.kind === 'file' && n.id === 'src/b.js')).toBe(true);
  });

  it('D3: runDiagnostics surfaces the SyntaxError message, not the file-path line', async () => {
    await fs.writeFile(path.join(tmpDir, 'broken.js'), 'const x = ;\n');
    const diags = await runDiagnostics(tmpDir, ['broken.js']);
    expect(diags).toHaveLength(1);
    expect(diags[0].message).toContain('SyntaxError');
    expect(diags[0].message).not.toMatch(/^\/|^[A-Za-z]:[\\/]/);
    expect(diags[0].line).toBe(1);
  });

  it('D4: router ignores english slash-words — "and/or" does not force targeted mode', async () => {
    const routed = routeTask({ prompt: 'where is the config and/or docs handled' });
    expect(routed.mode).toBe('explore');
    // a real path mention still routes targeted
    const real = routeTask({ prompt: 'update src/core/router.js please' });
    expect(real.mode).toBe('targeted');
  });

  it('D5: summarizeFile uses the project index, not process.cwd(), for symbol names', async () => {
    await fs.writeFile(path.join(tmpDir, 'plain.js'), 'const x = 1;\n');
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ filePath: 'plain.js', name: 'helper', type: 'function', line: 1 }],
    });

    const result = await summarizeFile(tmpDir, 'plain.js');
    expect(result).not.toBeNull();
    // symbols.json has 'helper' for plain.js — the summary must surface it
    // instead of falling back to the path/bytes description.
    expect(result.summary).toContain('helper');
    expect(result.symbolCount).toBe(1);
  });

  it('D6: findAnalogies reports no-match when lanes searched but nothing matched', async () => {
    // memory enabled, empty records.json + an index that shares no features.
    const dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'records.json'), JSON.stringify({ records: [] }));
    await writeIndexArtifact(tmpDir, 'files.json', { items: [fileItem('src/zzz.js')] });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const result = await findAnalogies(tmpDir, 'qqqwww');
    expect(result.analogies).toEqual([]);
    expect(result.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ what: 'analogy-lane', why: 'no-match' })]),
    );
  });

  it('D7: drainDirty returns { paths, saturated } so callers see full-invalidation state', async () => {
    // saturated flag with no paths must not look like a clean drain.
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(path.join(indexDir, 'dirty.json'), JSON.stringify({
      schemaVersion: 1, paths: [], saturated: true, updatedAt: new Date().toISOString(),
    }));

    const drained = await drainDirty(tmpDir);
    expect(drained).toEqual({ paths: [], saturated: true });

    // The marker is latched on disk (C92-F-05): a drain does not launder it,
    // and a merge that stays under DIRTY_MAX_PATHS keeps it set.
    await notifyEdit(tmpDir, ['src/a.js']);
    const drained2 = await drainDirty(tmpDir);
    expect(drained2).toEqual({ paths: ['src/a.js'], saturated: true });
  });

  it('D8: packetToText renders packet.memory entries (analogy lane output)', () => {
    const packet = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'analogy', budget: { requested: 4000 } });
    packet.memory.push({ id: 'mem_abc123', score: 0.42 });
    const text = packetToText(packet);
    expect(text).toContain('## Memory');
    expect(text).toContain('mem_abc123');
  });

  it('D9: sweepTeeCache enforces maxFiles even when the dir exceeds the scan bound', async () => {
    const dir = path.join(tmpDir, 'tee');
    await fs.mkdir(dir, { recursive: true });
    const base = Date.now() - 1000;
    for (let i = 0; i < 150; i += 1) {
      const p = path.join(dir, `f${String(i).padStart(3, '0')}.log`);
      await fs.writeFile(p, 'x');
      await fs.utimes(p, new Date(base + i), new Date(base + i));
    }

    const result = await sweepTeeCache(dir, {
      now: () => Date.now(),
      maxAgeMs: 60 * 60 * 1000, // nothing age-expired
      maxFiles: 100,
      maxEntries: 128,
      maxRemovals: 64,
    });
    expect(result.removed).toBe(50);
    const remaining = await fs.readdir(dir);
    expect(remaining.length).toBe(100);
  });

  it('D10: appendOutputHistory keeps entries with an empty command string', async () => {
    await appendOutputHistory(tmpDir, {
      timestamp: Date.now(),
      command: '',
      summary: '- Recent command: unknown command',
      tokensBefore: 100,
      tokensAfter: 20,
      savedTokens: 80,
    });
    const history = await readOutputHistory(tmpDir);
    expect(history.entries).toHaveLength(1);
  });

  it('D11 (C92-F-03): out-of-tree file contents can never reach the packet', async () => {
    const outer = path.join(tmpDir, 'outer');
    const proj = path.join(outer, 'proj');
    await fs.mkdir(proj, { recursive: true });
    await fs.writeFile(path.join(outer, 'OUTSIDE_SECRET.txt'), 'TOP-SECRET-CONTENT-LINE-1\nline2\n');
    // Retriever-gate-down state: an escaping path reachable via files+symbols.
    await writeIndexArtifact(proj, 'files.json', { items: [fileItem('../OUTSIDE_SECRET.txt')] });
    await writeIndexArtifact(proj, 'symbols.json', {
      items: [{ filePath: '../OUTSIDE_SECRET.txt', name: 'gadget', type: 'function', line: 1 }],
    });

    const packet = await compileContext(proj, 'gadget', { read: true });
    const text = packetToText(packet);
    expect(text).not.toContain('TOP-SECRET-CONTENT-LINE-1');
    expect(JSON.stringify(packet)).not.toContain('TOP-SECRET-CONTENT-LINE-1');
    expect(packet.omitted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ what: '../OUTSIDE_SECRET.txt', why: 'out-of-tree' }),
      ]),
    );
  });
});
