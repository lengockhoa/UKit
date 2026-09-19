import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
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
