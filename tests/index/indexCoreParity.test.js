import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {
  extractSymbols as srcExtractSymbols,
  extractScriptContent as srcExtractScriptContent,
  buildCodeIndex as srcBuildCodeIndex,
} from '../../src/index/buildIndex.js';
import { getFileOutline as srcGetFileOutline } from '../../src/index/queryIndex.js';
import { INDEX_SCHEMA_VERSION as srcIndexSchemaVersion } from '../../src/index/paths.js';

import {
  extractSymbols as runtimeExtractSymbols,
  extractScriptContent as runtimeExtractScriptContent,
  buildCodeIndex as runtimeBuildCodeIndex,
  getFileOutline as runtimeGetFileOutline,
  INDEX_SCHEMA_VERSION as runtimeIndexSchemaVersion,
} from '../../templates/.claude/ukit/index/lib/index-core.mjs';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-core-parity-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('index-core mirror parity: schema version', () => {
  it('runtime mirror INDEX_SCHEMA_VERSION matches source', () => {
    expect(runtimeIndexSchemaVersion).toBe(srcIndexSchemaVersion);
  });
});

describe('index-core mirror parity: extractSymbols line/signature', () => {
  it('computes identical line and signature for export function, export class, arrow-const, and named-export', () => {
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

    const srcSymbols = srcExtractSymbols('src/fixtures/sample.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/sample.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
  });

  it('applies the same paren-depth signature scan to destructured defaults', () => {
    const content = 'export async function build({ root = process.cwd(), depth = 2 } = {}) {\n  return null;\n}\n';

    const srcSymbols = srcExtractSymbols('src/fixtures/defaults.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/defaults.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    expect(runtimeSymbols.find((s) => s.name === 'build').signature)
      .toBe('export async function build({ root = process.cwd(), depth = 2 } = {})');
  });

  it('collapses a multi-line parameter list identically in both', () => {
    const content = [
      'export async function resolveContext({',
      '  rootDir = process.cwd(),',
      '  intent = \'\',',
      '  taskType = null,',
      '} = {}) {',
      '  return null;',
      '}',
      '',
    ].join('\n');

    const srcSymbols = srcExtractSymbols('src/fixtures/multiline.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/multiline.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    expect(runtimeSymbols.find((s) => s.name === 'resolveContext').signature).toBe(
      'export async function resolveContext({ rootDir = process.cwd(), intent = \'\', taskType = null, } = {})',
    );
  });

  it('swallows the same body text in both when an expression balances only after several lines', () => {
    const content = [
      'const parsedBatch = (await Promise.all(batch.map(async (filePath) => {',
      '  const absolutePath = path.join(absoluteRoot, filePath);',
      '  return absolutePath;',
      '})));',
      '',
    ].join('\n');

    const srcSymbols = srcExtractSymbols('src/fixtures/body.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/body.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    // Not a callable signature, so it must not end with the arrow marker getFileOutline
    // filters on — that is what keeps it out of the rendered outline.
    expect(runtimeSymbols.find((s) => s.name === 'parsedBatch').signature.endsWith('=>')).toBe(false);
  });

  it('keeps the trailing => on arrow callables in both', () => {
    const content = 'const rows = (someInput ?? []);\nconst handler = (req, res) => rows;\n';

    const srcSymbols = srcExtractSymbols('src/fixtures/noise.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/noise.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    expect(runtimeSymbols.find((s) => s.name === 'handler').signature.endsWith('=>')).toBe(true);
  });

  it('gives the synthetic default-export symbol null line and signature in both', () => {
    const content = `const value = 1;\nexport default value;\n`;

    const srcSymbols = srcExtractSymbols('src/fixtures/def.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/def.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
  });
});

describe('index-core mirror parity: the .vue line-offset trap (S1a)', () => {
  it('reports the same true file line for a symbol in the second <script> block', () => {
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

    const srcScriptContent = srcExtractScriptContent('src/views/Sample.vue', content);
    const runtimeScriptContent = runtimeExtractScriptContent('src/views/Sample.vue', content);
    expect(runtimeScriptContent).toBe(srcScriptContent);

    const srcSymbols = srcExtractSymbols('src/views/Sample.vue', srcScriptContent);
    const runtimeSymbols = runtimeExtractSymbols('src/views/Sample.vue', runtimeScriptContent);
    expect(runtimeSymbols).toEqual(srcSymbols);

    const srcSecondBlockHelper = srcSymbols.find((s) => s.name === 'secondBlockHelper');
    const runtimeSecondBlockHelper = runtimeSymbols.find((s) => s.name === 'secondBlockHelper');
    expect(runtimeSecondBlockHelper.line).toBe(srcSecondBlockHelper.line);
  });
});

describe('index-core mirror parity: getFileOutline', () => {
  it('returns identical outline entries for the same built index', async () => {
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
      ].join('\n'),
    );

    await srcBuildCodeIndex({ rootDir: tmpDir });
    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/outlined.js' });

    // Rebuild with the runtime mirror's builder to exercise the mirror end-to-end too.
    await runtimeBuildCodeIndex({ rootDir: tmpDir });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/outlined.js' });

    expect(runtimeOutline).toEqual(srcOutline);
  });

  it('drops the same non-function callables from the outline in both', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/noise.js'),
      'const rows = (someInput ?? []);\nconst handler = (req, res) => rows;\n',
    );

    await srcBuildCodeIndex({ rootDir: tmpDir });
    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/noise.js' });

    await runtimeBuildCodeIndex({ rootDir: tmpDir });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/noise.js' });

    expect(runtimeOutline).toEqual(srcOutline);
    expect(runtimeOutline.map((item) => item.name)).toEqual(['handler']);
  });

  it('drops the same body-swallowing expressions from the outline in both', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/iife.js'),
      [
        'const queryPromise = (async () => {',
        '  const files = await loadQuerySearchBundle(absoluteRoot);',
        '  return files;',
        '})();',
        '',
        'export function realFunction(input) {',
        '  return input;',
        '}',
        '',
      ].join('\n'),
    );

    await srcBuildCodeIndex({ rootDir: tmpDir });
    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/iife.js' });

    await runtimeBuildCodeIndex({ rootDir: tmpDir });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/iife.js' });

    expect(runtimeOutline).toEqual(srcOutline);
    expect(runtimeOutline.map((item) => item.name)).toEqual(['realFunction']);
  });

  it('returns [] for an unknown file path in both', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/only.js'), 'export function only() {}\n');
    await srcBuildCodeIndex({ rootDir: tmpDir });

    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/does-not-exist.js' });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/does-not-exist.js' });

    expect(runtimeOutline).toEqual(srcOutline);
    expect(runtimeOutline).toEqual([]);
  });
});
