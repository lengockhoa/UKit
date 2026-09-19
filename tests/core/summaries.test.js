import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { summarizeFile, summarizeSymbol } from '../../src/core/codeintel/summaries.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-summaries-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('summarizeFile', () => {
  it('extractive summary: docblock first sentence + top symbol names, deterministic', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'alpha.js'),
      [
        '/**',
        ' * Alpha module handles routing. It also does more things.',
        ' * Second line of docblock.',
        ' */',
        'export function alphaFn() { return 1; }',
        'export function betaFn() { return 2; }',
        'export const gamma = 3;',
        '',
      ].join('\n'),
    );

    const result = await summarizeFile(tmpDir, 'src/alpha.js');
    expect(result).toBeTruthy();
    expect(result.path).toBe('src/alpha.js');
    expect(result.summary).toContain('Alpha module handles routing');
    expect(result.summary).toContain('alphaFn');
    expect(result.summary).toContain('betaFn');
    expect(result.symbolCount).toBeGreaterThanOrEqual(3);
    expect(typeof result.bytes).toBe('number');
    expect(result.bytes).toBeGreaterThan(0);

    // deterministic: two calls produce identical output
    const again = await summarizeFile(tmpDir, 'src/alpha.js');
    expect(again).toEqual(result);
  });

  it('empty edge: file with no docblock/symbols still returns bounded fallback summary', async () => {
    await fs.mkdir(path.join(tmpDir, 'dist'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'dist', 'min.js'), 'var a=1,b=2,c=3;');

    const result = await summarizeFile(tmpDir, 'dist/min.js');
    // chosen contract: never null for readable files — falls back to path/bytes
    expect(result).toBeTruthy();
    expect(result.path).toBe('dist/min.js');
    expect(typeof result.summary).toBe('string');
    expect(result.summary.length).toBeLessThanOrEqual(240);
    expect(result.summary.length).toBeGreaterThan(0);
  });

  it('maxChars boundary: truncation cuts on word boundary, never mid-word', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    const longSentence = `/** ${'word '.repeat(80).trim()}. */\nexport const x = 1;\n`;
    await fs.writeFile(path.join(tmpDir, 'src', 'long.js'), longSentence);

    const result = await summarizeFile(tmpDir, 'src/long.js', { maxChars: 80 });
    expect(result).toBeTruthy();
    expect(result.summary.length).toBeLessThanOrEqual(80);
    // no trailing whitespace and the last token is a whole word from the
    // source (cut on a word boundary, never mid-word)
    expect(result.summary).toBe(result.summary.trimEnd());
    const tail = result.summary.split(' ').pop();
    expect(tail.length).toBeGreaterThan(0);
    expect(longSentence.split(/\s+/)).toContain(tail);
  });

  it('missing edge: nonexistent file → null, never throws', async () => {
    await expect(summarizeFile(tmpDir, 'no/such/file.js')).resolves.toBeNull();
    await expect(summarizeFile(tmpDir, '')).resolves.toBeNull();
  });
});

describe('summarizeSymbol', () => {
  it('returns docblock-above-decl + signature line, bounded by maxChars', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'beta.js'),
      [
        'export const helper = 0;',
        '',
        '/**',
        ' * Renders the beta panel for the dashboard.',
        ' */',
        'export function renderBeta(opts) {',
        '  return opts;',
        '}',
        '',
      ].join('\n'),
    );

    const result = await summarizeSymbol(tmpDir, 'src/beta.js', 'renderBeta');
    expect(result).toBeTruthy();
    expect(result.path).toBe('src/beta.js');
    expect(result.symbol).toBe('renderBeta');
    expect(result.summary).toContain('Renders the beta panel');
    expect(result.summary).toContain('renderBeta');
    expect(result.summary.length).toBeLessThanOrEqual(160);
  });

  it('unknown symbol → null, never throws', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'c.js'), 'export const c = 1;\n');
    await expect(summarizeSymbol(tmpDir, 'src/c.js', 'nopeSymbol')).resolves.toBeNull();
    await expect(summarizeSymbol(tmpDir, 'missing.js', 'x')).resolves.toBeNull();
  });
});
