import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { scanManifest } from '../../src/core/codeintel/manifest.js';
import { retrieve } from '../../src/core/codeintel/retriever.js';
import {
  registerProvider,
  listProviders,
  getSyntaxProvider,
  getSemanticProvider,
  IndexFileSyntaxProvider,
  NullSemanticProvider,
  UnsupportedOperation,
  createEdge,
} from '../../src/core/codeintel/providers.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-codeintel-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeSymbolsArtifact(rootDir, items) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, 'symbols.json'),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, items }, null, 2),
  );
}

describe('IndexFileSyntaxProvider', () => {
  it('symbols(path) returns symbol list from symbols.json artifact', async () => {
    await writeSymbolsArtifact(tmpDir, [
      { filePath: 'src/alpha.js', name: 'alphaFn', type: 'function', line: 3, signature: 'export function alphaFn()' },
      { filePath: 'src/alpha.js', name: 'AlphaClass', type: 'class', line: 10, signature: 'export class AlphaClass' },
    ]);

    const provider = new IndexFileSyntaxProvider({ rootDir: tmpDir });
    expect(provider.supports('src/alpha.js')).toBe(true);

    const symbols = await provider.symbols('src/alpha.js');
    expect(symbols.map((item) => item.name)).toEqual(['alphaFn', 'AlphaClass']);
    expect(symbols[0].kind).toBe('function');
    expect(symbols[0].line).toBe(3);
  });

  it('missing artifacts → supports() false / symbols() [], never throws', async () => {
    const provider = new IndexFileSyntaxProvider({ rootDir: tmpDir });
    expect(provider.supports('src/anything.js')).toBe(false);
    await expect(provider.symbols('src/anything.js')).resolves.toEqual([]);
    await expect(provider.outline('src/anything.js')).resolves.toEqual([]);
  });
});

describe('NullSemanticProvider', () => {
  it('capabilities() all false; resolve() null', async () => {
    const provider = new NullSemanticProvider();
    expect(provider.capabilities()).toEqual({ defs: false, refs: false, types: false });
    await expect(provider.resolve('anything', {})).resolves.toBeNull();
  });
});

describe('provider registry', () => {
  it('registerProvider + getSyntaxProvider dispatches by supports()', () => {
    const stubA = {
      name: 'stub-a',
      supports: (filePath) => filePath.endsWith('.a'),
      symbols: async () => [],
      outline: async () => [],
    };
    const stubB = {
      name: 'stub-b',
      supports: (filePath) => filePath.endsWith('.b'),
      symbols: async () => [],
      outline: async () => [],
    };
    registerProvider(stubA);
    registerProvider(stubB);

    expect(getSyntaxProvider('x/test.a')).toBe(stubA);
    expect(getSyntaxProvider('x/test.b')).toBe(stubB);
    expect(listProviders().map((p) => p.name)).toEqual(
      expect.arrayContaining(['stub-a', 'stub-b']),
    );
  });

  it('rejects a duplicate provider name', () => {
    const stub = {
      name: 'dup-provider',
      supports: () => true,
      symbols: async () => [],
      outline: async () => [],
    };
    registerProvider(stub);
    expect(() => registerProvider({ ...stub })).toThrow();
  });

  it('getSemanticProvider returns the null provider by default', () => {
    expect(getSemanticProvider()).toBeInstanceOf(NullSemanticProvider);
  });
});

describe('edge shape', () => {
  it('createEdge carries confidence+provider+evidence+snapshot', () => {
    const edge = createEdge({
      from: 'a.js#foo',
      to: 'b.js#bar',
      kind: 'calls',
      confidence: 0.8,
      provider: 'index-file',
      evidence: 'symbols.json',
      snapshot: 'abc123',
    });
    expect(edge).toMatchObject({
      from: 'a.js#foo',
      to: 'b.js#bar',
      kind: 'calls',
      confidence: 0.8,
      provider: 'index-file',
      evidence: 'symbols.json',
      snapshot: 'abc123',
    });
  });

  it('UnsupportedOperation is an Error subclass', () => {
    expect(new UnsupportedOperation('nope')).toBeInstanceOf(Error);
  });
});

async function writeIndexArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

describe('scanManifest', () => {
  it('lists repo files with sha1, skips .git/.cache/node_modules and respects .gitignore', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'a.js'), 'export const a = 1;\n');
    await fs.writeFile(path.join(tmpDir, 'src', 'b.js'), 'export const b = 2;\n');
    await fs.writeFile(path.join(tmpDir, 'README.md'), '# hi\n');
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'ignored.txt\n');
    await fs.writeFile(path.join(tmpDir, 'ignored.txt'), 'nope\n');
    await fs.mkdir(path.join(tmpDir, '.git'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    await fs.mkdir(path.join(tmpDir, '.cache'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.cache', 'tmp.json'), '{}');
    await fs.mkdir(path.join(tmpDir, 'node_modules', 'dep'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'node_modules', 'dep', 'index.js'), 'x\n');

    const manifest = await scanManifest(tmpDir);
    const paths = manifest.files.map((f) => f.path);

    expect(paths).toEqual(expect.arrayContaining(['src/a.js', 'src/b.js', 'README.md', '.gitignore']));
    expect(paths).not.toContain('ignored.txt');
    expect(paths.some((p) => p.startsWith('.git/'))).toBe(false);
    expect(paths.some((p) => p.startsWith('.cache/'))).toBe(false);
    expect(paths.some((p) => p.startsWith('node_modules/'))).toBe(false);

    const aEntry = manifest.files.find((f) => f.path === 'src/a.js');
    expect(aEntry.sha1).toMatch(/^[0-9a-f]{40}$/);
    expect(typeof aEntry.mtime).toBe('number');
    expect(typeof aEntry.size).toBe('number');
    expect(manifest.generatedAt).toBeTruthy();
  });

  it('reuses cache when unchanged; re-scans when a file mtime changes', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'a.js'), 'export const a = 1;\n');

    const first = await scanManifest(tmpDir);
    expect(first.fromCache).toBe(false);

    const second = await scanManifest(tmpDir);
    expect(second.fromCache).toBe(true);
    expect(second.files).toEqual(first.files);

    const target = path.join(tmpDir, 'src', 'a.js');
    const stat = await fs.stat(target);
    await fs.utimes(target, stat.atime, new Date(stat.mtimeMs + 5000));

    const third = await scanManifest(tmpDir);
    expect(third.fromCache).toBe(false);
  });
});

describe('retrieve', () => {
  it('exact filename query returns anchor with L1/index evidence', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/alpha.js', ext: '.js', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const result = await retrieve(tmpDir, 'alpha.js');
    const anchor = result.anchors.find((a) => a.path === 'src/alpha.js');
    expect(anchor).toBeTruthy();
    expect(result.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'L1', source: 'index' }),
      ]),
    );
  });

  it('query with no match returns empty lanes and documents no-match in omitted', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/alpha.js', ext: '.js', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const result = await retrieve(tmpDir, 'zzz-nonexistent-qqq');
    expect(result.anchors).toEqual([]);
    expect(result.evidence).toEqual([]);
    expect(result.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ why: 'no-match' })]),
    );
  });

  it('missing index artifacts → graceful empty result with index-missing omitted', async () => {
    const result = await retrieve(tmpDir, 'alpha.js');
    expect(result.anchors).toEqual([]);
    expect(result.evidence).toEqual([]);
    expect(result.relations).toEqual([]);
    expect(result.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ why: 'index-missing' })]),
    );
  });

  it("mode:'impact' adds 1-hop reverse-import edges carrying confidence+provider+evidence+snapshot", async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [
        { filePath: 'src/a.js', ext: '.js', mtimeMs: 1, size: 10 },
        { filePath: 'src/b.js', ext: '.js', mtimeMs: 1, size: 10 },
      ],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });
    await writeIndexArtifact(tmpDir, 'imports.json', {
      items: [{ from: 'src/a.js', to: './b', kind: 'import' }],
    });
    await writeIndexArtifact(tmpDir, 'meta.json', { headSha: 'abc123' });

    const result = await retrieve(tmpDir, 'b.js', { mode: 'impact' });
    expect(result.anchors.some((a) => a.path === 'src/b.js')).toBe(true);

    const edge = result.relations.find((r) => r.from === 'src/a.js' && r.to === 'src/b.js');
    expect(edge).toBeTruthy();
    expect(typeof edge.confidence).toBe('number');
    expect(edge.provider).toBeTruthy();
    expect(edge.evidence).toBeTruthy();
    expect('snapshot' in edge).toBe(true);
  });
});
