import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { formatImpactConfidenceSummary, resolveImpactContext } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { INDEX_ARTIFACTS } from '../../src/index/paths.js';

describe('resolveImpactContext', () => {
  test('returns callees and callers for a changed symbol', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-impact-context-'));

    try {
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'tests'), { recursive: true });

      await fs.writeFile(
        path.join(tmpDir, 'src/math.js'),
        `
        export function addOne(value) {
          return normalize(value) + 1;
        }
        function normalize(value) { return Number(value); }
      `,
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/useMath.js'),
        `
        import { addOne } from './math.js';
        export function run() { return addOne(1); }
      `,
      );
      await fs.writeFile(
        path.join(tmpDir, 'tests/math.test.js'),
        `
        import { run } from '../src/useMath.js';
        test('run', () => expect(run()).toBe(2));
      `,
      );

      await buildCodeIndex({ rootDir: tmpDir });

      const impact = await resolveImpactContext({
        rootDir: tmpDir,
        changedFiles: ['src/math.js'],
        changedSymbols: ['addOne'],
      });

      expect(impact.changedFiles).toEqual(['src/math.js']);
      expect(impact.changedSymbols).toEqual(['addOne']);
      expect(impact.callees).toContainEqual(expect.objectContaining({ symbol: 'normalize', fromSymbol: 'addOne' }));
      expect(impact.callers).toContainEqual(expect.objectContaining({ filePath: 'src/useMath.js' }));
      expect(impact.importers).toContain('src/useMath.js');
      expect(impact.relatedTests).toContain('tests/math.test.js');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('dedupes callers by file and symbol and excludes changed-file self callers without symbol filters', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-impact-context-callers-'));

    try {
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });

      await fs.writeFile(
        path.join(tmpDir, 'src/service.js'),
        `
        export function target() { return true; }
        export function wrapper() { return target(); }
        export function changedSelf() { return wrapper(); }
      `,
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/consumer.js'),
        `
        import { target } from './service.js';
        export function caller() {
          target();
          return target();
        }
      `,
      );

      await buildCodeIndex({ rootDir: tmpDir });

      const impact = await resolveImpactContext({
        rootDir: tmpDir,
        changedFiles: ['src/service.js'],
      });
      const consumerCallers = impact.callers.filter((item) => item.filePath === 'src/consumer.js' && item.symbol === 'caller');

      expect(consumerCallers).toHaveLength(1);
      expect(impact.callers.some((item) => item.filePath === 'src/service.js')).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('returns mirror counterparts and risk labels for shared source files', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-impact-context-shared-'));

    try {
      await fs.mkdir(path.join(tmpDir, 'src/index'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'template_project/.claude/ukit/index/lib'), { recursive: true });

      await fs.writeFile(path.join(tmpDir, 'src/index/buildIndex.js'), 'export function buildCodeIndex() {}');
      await fs.writeFile(path.join(tmpDir, 'template_project/.claude/ukit/index/lib/index-core.mjs'), 'export function buildCodeIndex() {}');

      await buildCodeIndex({ rootDir: tmpDir });

      const impact = await resolveImpactContext({
        rootDir: tmpDir,
        changedFiles: ['src/index/buildIndex.js'],
      });

      expect(impact.riskLabels).toContain('shared-index-runtime');
      expect(impact.mirrorCounterparts).toContainEqual(expect.objectContaining({
        filePath: 'template_project/.claude/ukit/index/lib/index-core.mjs',
      }));
      expect(impact.requiresImpactCheck).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('formats compact confidence summary', () => {
    const summary = formatImpactConfidenceSummary({
      changedFiles: ['src/index/buildIndex.js'],
      changedSymbols: ['buildCodeIndex'],
      riskLabels: ['shared-index-runtime'],
      callees: [{ symbol: 'collectFiles' }],
      callers: [{ filePath: 'src/cli/commands/install.js' }],
      mirrorCounterparts: [{ filePath: 'template_project/.claude/ukit/index/lib/index-core.mjs' }],
      relatedTests: ['tests/index/indexing.test.js'],
      recommendedTestFiles: ['tests/index/indexing.test.js'],
    });

    expect(summary).toContain('Changed: src/index/buildIndex.js');
    expect(summary).toContain('Symbols: buildCodeIndex');
    expect(summary).toContain('Risk: shared-index-runtime');
    expect(summary).toContain('Mirrors: template_project/.claude/ukit/index/lib/index-core.mjs');
  });

  test('skips poisoned item rows in calls.json instead of throwing', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-impact-context-corrupt-calls-'));

    try {
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'src/math.js'),
        `export function addOne(value) { return value + 1; }`,
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/useMath.js'),
        `import { addOne } from './math.js';
         export function double(v) { return addOne(addOne(v)); }`,
      );
      await buildCodeIndex({ rootDir: tmpDir });

      const callsPath = path.join(tmpDir, '.cache', 'index', INDEX_ARTIFACTS.calls);
      const calls = JSON.parse(await fs.readFile(callsPath, 'utf8'));
      calls.items = [null, 'corrupted', 42, ...calls.items];
      await fs.writeFile(callsPath, JSON.stringify(calls));

      const impact = await resolveImpactContext({
        rootDir: tmpDir,
        changedFiles: ['src/math.js'],
        changedSymbols: ['addOne'],
      });

      expect(impact.callers).toContainEqual(expect.objectContaining({ filePath: 'src/useMath.js' }));
      expect(impact.importers).toContain('src/useMath.js');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('treats a non-array files.json items as empty instead of throwing', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-impact-context-corrupt-files-'));

    try {
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'src/math.js'),
        `export function addOne(value) { return value + 1; }`,
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/useMath.js'),
        `import { addOne } from './math.js';
         export function double(v) { return addOne(addOne(v)); }`,
      );
      await buildCodeIndex({ rootDir: tmpDir });

      const filesPath = path.join(tmpDir, '.cache', 'index', INDEX_ARTIFACTS.files);
      const files = JSON.parse(await fs.readFile(filesPath, 'utf8'));
      files.items = 'corrupted';
      await fs.writeFile(filesPath, JSON.stringify(files));

      const impact = await resolveImpactContext({
        rootDir: tmpDir,
        changedFiles: ['src/math.js'],
        changedSymbols: ['addOne'],
      });

      expect(impact.callers).toContainEqual(expect.objectContaining({ filePath: 'src/useMath.js' }));
      expect(impact.importers).toContain('src/useMath.js');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
