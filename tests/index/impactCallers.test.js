import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { resolveImpactContext } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-impact-callers-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeSharedFunctionFixture() {
  await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'tests'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, 'src/service.js'),
    'export function sharedHelper(value) { return value; }\n',
  );
  // Verified caller: imports the changed file, so the name match is proof-backed.
  await fs.writeFile(
    path.join(tmpDir, 'src/consumer.js'),
    "import { sharedHelper } from './service.js';\nexport function run(value) { return sharedHelper(value); }\n",
  );
  // Name-only "caller": an unrelated module with its own same-named function.
  await fs.writeFile(
    path.join(tmpDir, 'src/unrelated.js'),
    'function sharedHelper(value) { return value + 1; }\nexport function local(value) { return sharedHelper(value); }\n',
  );
  // Importer test files must surface as related tests.
  await fs.writeFile(
    path.join(tmpDir, 'tests/service.test.js'),
    "import { sharedHelper } from '../src/service.js';\n",
  );
  await buildCodeIndex({ rootDir: tmpDir });
}

describe('impact caller accuracy', () => {
  it('counts import-backed callers and reports same-name collisions as unverifiedImpact', async () => {
    await writeSharedFunctionFixture();

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/service.js'],
      changedSymbols: ['sharedHelper'],
    });

    expect(impact.callers).toContainEqual(expect.objectContaining({ filePath: 'src/consumer.js' }));
    expect(impact.callers.some((entry) => entry.filePath === 'src/unrelated.js')).toBe(false);
    expect(impact.unverifiedImpact).toContain('src/unrelated.js');
    expect(impact.importers).toContain('src/consumer.js');
  });

  it('lists files that import the changed file and live under test dirs as related tests', async () => {
    await writeSharedFunctionFixture();

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/service.js'],
      changedSymbols: ['sharedHelper'],
    });

    expect(impact.relatedTests).toContain('tests/service.test.js');
    expect(impact.recommendedTestFiles).toContain('tests/service.test.js');
  });

  it('treats a global-registered symbol as verified without any import edge', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/globals.js'), 'window.syncUi = () => 1;\n');
    // Calls syncUi with no import of globals.js — proof comes from the global
    // registration, not from an import edge.
    await fs.writeFile(path.join(tmpDir, 'src/widget.js'), 'export function render() { return syncUi(); }\n');
    await buildCodeIndex({ rootDir: tmpDir });

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/globals.js'],
      changedSymbols: ['syncUi'],
    });

    expect(impact.callers).toContainEqual(expect.objectContaining({ filePath: 'src/widget.js' }));
    expect(impact.unverifiedImpact).toEqual([]);
  });

  it('discovers a dependent view in another SQL file through the reference records', async () => {
    await fs.mkdir(path.join(tmpDir, 'db'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'db/base.sql'),
      'CREATE TABLE customer (\n  customer_code VARCHAR(20)\n);\n',
    );
    await fs.writeFile(
      path.join(tmpDir, 'db/views.sql'),
      'CREATE VIEW v_customer AS\n  SELECT customer_code FROM customer;\n',
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['db/base.sql'],
      changedSymbols: ['customer'],
    });

    expect(impact.callers).toContainEqual(expect.objectContaining({ filePath: 'db/views.sql' }));
    expect(impact.unverifiedImpact).toEqual([]);
  });

  it('keeps the caps but reports what was truncated', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/service.js'), 'export function helperTwo(value) { return value; }\n');
    for (let index = 0; index < 10; index += 1) {
      await fs.writeFile(
        path.join(tmpDir, `src/consumer${index}.js`),
        `import { helperTwo } from './service.js';\nexport function run${index}() { return helperTwo(${index}); }\n`,
      );
    }
    await buildCodeIndex({ rootDir: tmpDir });

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/service.js'],
      changedSymbols: ['helperTwo'],
    });

    expect(impact.callers.length).toBeLessThanOrEqual(8);
    expect(impact.importers.length).toBeLessThanOrEqual(8);
    expect(impact.truncated.callers).toBeGreaterThanOrEqual(2);
    expect(impact.truncated.importers).toBeGreaterThanOrEqual(2);
  });

  it('drops callers and importers whose files no longer exist (renamed/deleted)', async () => {
    await writeSharedFunctionFixture();
    await fs.rm(path.join(tmpDir, 'src/consumer.js'));

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/service.js'],
      changedSymbols: ['sharedHelper'],
    });

    expect(impact.callers.some((entry) => entry.filePath === 'src/consumer.js')).toBe(false);
    expect(impact.importers).not.toContain('src/consumer.js');
  });
});
