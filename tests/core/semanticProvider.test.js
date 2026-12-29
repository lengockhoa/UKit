import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  TypeScriptSemanticProvider,
  createSemanticProvider,
} from '../../src/core/codeintel/semanticProvider.js';
import { NullSemanticProvider } from '../../src/core/codeintel/providers.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-semantic-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// Minimal ts facade matching what semanticProvider.js consumes: a language
// service with getDefinitionAtPosition/findReferences returning textSpan entries.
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

describe('TypeScriptSemanticProvider', () => {
  it('happy path: loader stub → available, capabilities, contract-conformant edges', async () => {
    const file = path.join(tmpDir, 'a.ts');
    await fs.writeFile(file, 'const symb = 1;\nuse(symb);\n');
    const provider = new TypeScriptSemanticProvider({
      projectRoot: tmpDir,
      loader: async () => makeFakeTs(),
    });

    expect(await provider.available()).toBe(true);

    const caps = provider.capabilities();
    expect(caps).toEqual({ defs: true, refs: true, types: true });

    const edges = await provider.resolve('symb', { file });
    expect(Array.isArray(edges)).toBe(true);
    expect(edges.length).toBeGreaterThan(0);
    for (const edge of edges) {
      expect(edge.provider).toBe('typescript-semantic');
      expect(['def', 'ref']).toContain(edge.kind);
      expect(edge.confidence).toBe(1);
      expect(edge).toHaveProperty('from');
      expect(edge).toHaveProperty('to');
      expect(edge).toHaveProperty('evidence');
      expect(edge).toHaveProperty('snapshot');
    }
  });

  it.each(['.mjs', '.cjs'])('reads a %s file, named or from the file index', async (ext) => {
    const file = path.join(tmpDir, `a${ext}`);
    await fs.writeFile(file, 'const symb = 1;\nuse(symb);\n');
    await fs.mkdir(path.join(tmpDir, '.cache/index'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.cache/index/files.json'), JSON.stringify({ items: [{ filePath: `a${ext}` }] }));
    const provider = new TypeScriptSemanticProvider({ projectRoot: tmpDir, loader: async () => makeFakeTs() });
    expect((await provider.resolve('symb', { file })).length).toBeGreaterThan(0);
    expect((await provider.resolve('symb')).length).toBeGreaterThan(0);
  });

  it('degrades when loader rejects: available() false, resolve() null, capabilities all-false, no throw', async () => {
    const provider = new TypeScriptSemanticProvider({
      projectRoot: tmpDir,
      loader: () => Promise.reject(new Error('Cannot find module')),
    });

    await expect(provider.available()).resolves.toBe(false);
    await expect(provider.resolve('x', { file: 'a.ts' })).resolves.toBeNull();
    expect(provider.capabilities()).toEqual({ defs: false, refs: false, types: false });
  });

  it('createSemanticProvider returns NullSemanticProvider when config gates semantic to null', () => {
    const provider = createSemanticProvider({
      config: { codeIntel: { providers: { semantic: 'null' } } },
    });
    expect(provider).toBeInstanceOf(NullSemanticProvider);
    expect(provider.name).toBe('null');
  });

  it('createSemanticProvider returns TypeScriptSemanticProvider when semantic=typescript', () => {
    const provider = createSemanticProvider({
      config: { codeIntel: { providers: { semantic: 'typescript' } } },
      loader: async () => makeFakeTs(),
    });
    expect(provider).toBeInstanceOf(TypeScriptSemanticProvider);
    expect(provider.name).toBe('typescript-semantic');
  });

  it('malformed ctx never throws: resolve(null, undefined) and resolve("x", {}) → null when unavailable', async () => {
    const provider = new TypeScriptSemanticProvider({
      projectRoot: tmpDir,
      loader: () => Promise.reject(new Error('absent')),
    });
    await expect(provider.resolve(null, undefined)).resolves.toBeNull();
    await expect(provider.resolve('x', {})).resolves.toBeNull();
  });

  it('probe is memoized: loader called at most once across available() + resolve()', async () => {
    let calls = 0;
    const file = path.join(tmpDir, 'b.ts');
    await fs.writeFile(file, 'export const symb = 1;\n');
    const provider = new TypeScriptSemanticProvider({
      projectRoot: tmpDir,
      loader: async () => { calls += 1; return makeFakeTs(); },
    });

    await provider.available();
    await provider.available();
    await provider.resolve('symb', { file });
    expect(calls).toBe(1);
  });
});
