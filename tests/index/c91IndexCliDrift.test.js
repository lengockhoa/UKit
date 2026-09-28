import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { buildPathConfig } from '../../src/core/paths.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const TEMPLATE_INDEX_DIR = path.join(
  PACKAGE_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
);
const MIRROR_CLIS = [
  'query-index.mjs',
  'triage.mjs',
  'resolve-context.mjs',
  'impact-context.mjs',
];

let tmpDir;

function runQueryIndex(args, cwd) {
  return spawnSync(
    process.execPath,
    [path.join(TEMPLATE_INDEX_DIR, 'query-index.mjs'), ...args],
    { cwd, encoding: 'utf8', timeout: 120_000 },
  );
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c91-index-cli-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('C91 index CLI installed/template parity', { timeout: 120_000 }, () => {
  let installedRoot;

  beforeAll(async () => {
    installedRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c91-install-'));
    await runInstallPipeline({
      packageVersion: '0.0.0-test',
      pathConfig: buildPathConfig({ packageRoot: PACKAGE_ROOT, projectRoot: installedRoot }),
      dryRun: false,
    });
    return async () => {
      await fs.rm(installedRoot, { recursive: true, force: true });
    };
  });

  it.each(MIRROR_CLIS)('%s: installed copy is byte-identical to the template', async (name) => {
    const templatePath = path.join(TEMPLATE_INDEX_DIR, name);
    const installedPath = path.join(installedRoot, '.claude', 'ukit', 'index', name);

    const [templateSource, installedSource] = await Promise.all([
      fs.readFile(templatePath, 'utf8'),
      fs.readFile(installedPath, 'utf8'),
    ]);

    // Await-guard boundary: top-level awaits must sit inside a protected
    // try/catch — the C80 fix class must exist in both trees.
    expect(templateSource).toMatch(/try\s*\{/);
    expect(templateSource).toMatch(/catch\s*\(error\)/);
    expect(installedSource).toBe(templateSource);
  });
});

describe('C91 query-index flag parsing (W3-QI4)', { timeout: 120_000 }, () => {
  it('does not consume a following flag as the --root value', async () => {
    const result = runQueryIndex(['--root', '--limit', '5', 'term'], tmpDir);

    // Bug shape: rootDir resolved to './--limit' and the index was built
    // under a literal "--limit" directory inside the working tree.
    expect(fsSync.existsSync(path.join(tmpDir, '--limit'))).toBe(false);
    expect(result.status).toBe(0);
  });

  it('does not let an unknown flag value leak into the query string', () => {
    const result = runQueryIndex(['--foo', 'bar'], tmpDir);

    // `bar` was silently joined into the query, producing a successful run
    // for a query the user never typed.
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Usage:/);
  });

  it('parses a normal flag set and returns matches', async () => {
    await fs.writeFile(path.join(tmpDir, 'sample.js'), 'function sentinelToken() {}\n');

    const result = runQueryIndex(['--root', '.', '--limit', '5', 'sample'], tmpDir);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('sample.js');
  });
});
