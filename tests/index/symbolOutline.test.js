import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { extractSymbols, extractScriptContent, buildCodeIndex } from '../../src/index/buildIndex.js';
import { getFileOutline, queryCodeIndex } from '../../src/index/queryIndex.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('extractSymbols records line and signature', () => {
  it('computes the real 1-based line for export function, export class, arrow-const, and named-export', () => {
    const content = [
      'export function alpha() {',
      '  return 1;',
      '}',
      '',
      'export class Beta {',
      '  constructor() {}',
      '}',
      '',
      'const gamma = () => {',
      '  return 3;',
      '};',
      '',
      'const delta = gamma;',
      'export { delta as exportedDelta };',
      '',
    ].join('\n');

    const symbols = extractSymbols('src/fixtures/sample.js', content);

    const alpha = symbols.find((s) => s.name === 'alpha' && s.type === 'function');
    expect(alpha.line).toBe(1);

    const beta = symbols.find((s) => s.name === 'Beta' && s.type === 'class');
    expect(beta.line).toBe(5);

    const gamma = symbols.find((s) => s.name === 'gamma' && s.type === 'callable');
    expect(gamma.line).toBe(9);

    const exportedDelta = symbols.find((s) => s.name === 'exportedDelta' && s.type === 'named-export');
    expect(exportedDelta.line).toBe(14);
  });
});

describe('a barrel file that only forwards a name', () => {
  it('ranks the defining file ahead of the file that re-exports the name', async () => {
    const forwarded = extractSymbols('src/barrel.js', "export {\n  clampDistance,\n} from './deep/clamp.js';\n");
    expect(forwarded.map(({ name, type }) => [name, type])).toEqual([['clampDistance', 're-export']]);

    await fs.mkdir(path.join(tmpDir, 'src/deep'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/barrel.js'), "export {\n  clampDistance,\n  distanceLimit,\n} from './deep/clamp.js';\n");
    await fs.writeFile(path.join(tmpDir, 'src/deep/clamp.js'), 'export const distanceLimit = 9;\nexport function clampDistance(a) {\n  return Math.min(a, distanceLimit);\n}\n');
    await buildCodeIndex({ rootDir: tmpDir });
    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'clampDistance' });
    expect(results.slice(0, 2).map((row) => row.filePath)).toEqual(['src/deep/clamp.js', 'src/barrel.js']);
  });
});

describe('the .vue line-offset trap (S1a)', () => {
  it('reports the true file line for a symbol in the second <script> block', () => {
    const templateLines = Array.from({ length: 22 }, (_, i) => `  <div>filler ${i}</div>`).join('\n');
    const content = [
      '<script>',
      'export const firstBlockHelper = () => 1;',
      '</script>',
      '<template>',
      templateLines,
      '</template>',
      '<script setup>',
      'export function secondBlockHelper() {',
      '  return 2;',
      '}',
      '</script>',
      '',
    ].join('\n');

    const trueLine = content.split('\n').findIndex((line) => line.includes('export function secondBlockHelper')) + 1;
    expect(trueLine).toBeGreaterThan(20);

    const scriptContent = extractScriptContent('src/views/Sample.vue', content);
    const symbols = extractSymbols('src/views/Sample.vue', scriptContent);
    const secondBlockHelper = symbols.find((s) => s.name === 'secondBlockHelper');

    expect(secondBlockHelper).toBeTruthy();
    expect(secondBlockHelper.line).toBe(trueLine);
  });
});

describe('signature is a bounded single-line display string', () => {
  it('is single-line, at most 200 chars, and truncated with an ellipsis when long', () => {
    const longParamList = Array.from({ length: 40 }, (_, i) => `paramNumber${i}`).join(', ');
    const content = `export function longSignature(${longParamList}) {\n  return null;\n}\n`;

    const symbols = extractSymbols('src/fixtures/long.js', content);
    const longSignature = symbols.find((s) => s.name === 'longSignature');

    expect(longSignature.signature).not.toContain('\n');
    expect(longSignature.signature.length).toBeLessThanOrEqual(200);
    expect(longSignature.signature.endsWith('…')).toBe(true);
  });

  // Regression: a first-`)` scan cut this at the `)` of `process.cwd()`, so every
  // default-valued or destructured parameter list truncated mid-expression.
  it('keeps the whole parameter list when a default value contains a call', () => {
    const content = 'export async function build({ root = process.cwd(), depth = 2 } = {}) {\n  return null;\n}\n';

    const symbols = extractSymbols('src/fixtures/defaults.js', content);
    const build = symbols.find((s) => s.name === 'build');

    expect(build.signature).toBe('export async function build({ root = process.cwd(), depth = 2 } = {})');
  });

  it('keeps a trailing => so an arrow function stays identifiable', () => {
    const content = 'const handler = (req, res) => {\n  return null;\n};\n';

    const symbols = extractSymbols('src/fixtures/arrow.js', content);
    const handler = symbols.find((s) => s.name === 'handler' && s.type === 'callable');

    expect(handler.signature.endsWith('=>')).toBe(true);
  });

  it('gives the synthetic default-export symbol null line and signature', () => {
    const content = `const value = 1;\nexport default value;\n`;
    const symbols = extractSymbols('src/fixtures/def.js', content);
    const defaultExport = symbols.find((s) => s.type === 'default-export');

    expect(defaultExport.line).toBeNull();
    expect(defaultExport.signature).toBeNull();
  });
});

describe('getFileOutline', () => {
  beforeEach(async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/outlined.js'),
      [
        'export function second() {',
        '  return 2;',
        '}',
        '',
        'export function first_declared_later_in_scan_order() {',
        '  return 1;',
        '}',
        '',
        'export function second() {',
        '  return 2.5;',
        '}',
        '',
      ].join('\n'),
    );
    await buildCodeIndex({ rootDir: tmpDir });
  });

  it('sorts by line, dedupes by name, and respects limit', async () => {
    const outline = await getFileOutline({ rootDir: tmpDir, filePath: 'src/outlined.js', limit: 1 });
    expect(outline.length).toBe(1);
    expect(outline[0].name).toBe('second');
    expect(outline[0].line).toBe(1);
  });

  it('returns [] for an unknown file path', async () => {
    const outline = await getFileOutline({ rootDir: tmpDir, filePath: 'src/does-not-exist.js' });
    expect(outline).toEqual([]);
  });

  // The `callable` regex matches any `const x = (`, so plain parenthesised expressions land
  // in symbols.json. They are fine for fuzzy ranking but misleading in an outline.
  // 3.5.5: the extractor no longer emits them at all; the outline filter stays as a backstop
  // for indexes built by an older version.
  it('keeps non-function expressions out of the outline and out of symbols.json', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'src/noise.js'),
      [
        'const rows = (someInput ?? []);',
        'const handler = (req, res) => rows;',
        '',
      ].join('\n'),
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const outline = await getFileOutline({ rootDir: tmpDir, filePath: 'src/noise.js' });
    expect(outline.map((item) => item.name)).toEqual(['handler']);

    const artifact = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'symbols.json'), 'utf8'),
    );
    const names = artifact.items.filter((item) => item.filePath === 'src/noise.js').map((item) => item.name);
    expect(names).not.toContain('rows');
    expect(names).toContain('handler');
  });

  // The bounded scan can swallow body text when an expression's parens balance only after
  // several lines. Such a signature is a wall of code, not an API row: only a trailing `=>`
  // (which computeSignature appends solely after a balanced parameter list) marks a real
  // callable, so an arrow buried in the body must not qualify.
  it('drops expressions whose swallowed body merely contains an arrow', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'src/iife.js'),
      [
        'const queryPromise = (async () => {',
        '  const files = await loadQuerySearchBundle(absoluteRoot);',
        '  return files;',
        '})();',
        '',
        'const parsedBatch = (await Promise.all(batch.map(async (filePath) => {',
        '  const absolutePath = path.join(absoluteRoot, filePath);',
        '  return absolutePath;',
        '})));',
        '',
        'export function realFunction(input) {',
        '  return input;',
        '}',
        '',
      ].join('\n'),
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const outline = await getFileOutline({ rootDir: tmpDir, filePath: 'src/iife.js' });
    expect(outline.map((item) => item.name)).toEqual(['realFunction']);
  });

  it('returns [] when every symbol in the file is filtered out', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'src/only-noise.js'),
      'const rows = (someInput ?? []);\nconst other = (rows ?? []);\n',
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const outline = await getFileOutline({ rootDir: tmpDir, filePath: 'src/only-noise.js' });
    expect(outline).toEqual([]);
  });

  it('returns [] when the symbols artifact is still schema 6', async () => {
    const symbolsPath = path.join(tmpDir, '.cache', 'index', 'symbols.json');
    const artifact = JSON.parse(await fs.readFile(symbolsPath, 'utf8'));
    artifact.schemaVersion = 6;
    await fs.writeFile(symbolsPath, JSON.stringify(artifact, null, 2));

    const outline = await getFileOutline({ rootDir: tmpDir, filePath: 'src/outlined.js' });
    expect(outline).toEqual([]);
  });
});
