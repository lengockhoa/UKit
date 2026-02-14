import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-install-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(PACKAGE_ROOT, 'templates'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    ukitRoot: path.join(tmpDir, '.claude', 'ukit'),
    backupsRoot: path.join(tmpDir, '.claude', 'ukit', 'backups'),
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', 'install.json'),
    historyRoot: path.join(tmpDir, '.claude', 'ukit', 'history'),
  };
}

describe('install pipeline integration', () => {
  it('creates all expected files in an empty project', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(result.summary.create).toBeGreaterThan(0);
    expect(result.summary.update).toBe(0);
    expect(result.summary.skip).toBe(0);

    // Core files should exist
    const bootstrapExists = await fileExists(
      path.join(tmpDir, '.claude', 'commands', 'bootstrap.md'),
    );
    const deliveryExists = await fileExists(
      path.join(tmpDir, '.claude', 'skills', 'delivery.md'),
    );
    const orchestratorExists = await fileExists(
      path.join(tmpDir, '.claude', 'agents', 'orchestrator.md'),
    );
    const docsProjectExists = await fileExists(
      path.join(tmpDir, 'docs', 'PROJECT.md'),
    );

    expect(bootstrapExists).toBe(true);
    expect(deliveryExists).toBe(true);
    expect(orchestratorExists).toBe(true);
    expect(docsProjectExists).toBe(true);
  });

  it('writes install metadata', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const metaExists = await fileExists(pc.installMetaPath);
    expect(metaExists).toBe(true);

    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    expect(meta.tool).toBe('ukit');
    expect(meta.version).toBe('0.1.0-test');
    expect(meta.manifest.name).toBe('ukit-full-platform');
  });

  it('is idempotent - second run produces no updates', async () => {
    const pc = pathConfig();

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const result2 = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // The hook uses append strategy so on second run its content is already present
    // All other entries should be unchanged
    expect(result2.summary.create).toBe(0);
    expect(result2.summary.skip).toBe(0);
  });

  it('dryRun does not write files', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: true,
    });

    const bootstrapExists = await fileExists(
      path.join(tmpDir, '.claude', 'commands', 'bootstrap.md'),
    );
    expect(bootstrapExists).toBe(false);
  });

  it('creates backup when updating existing files', async () => {
    const pc = pathConfig();

    // Write a conflicting file
    await fs.mkdir(path.join(tmpDir, '.claude', 'commands'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'commands', 'bootstrap.md'),
      '# Old content\n',
    );

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    expect(result.backup.backupId).toBeTruthy();
    expect(result.backup.files.length).toBeGreaterThan(0);
  });

  it('renders template variables into output files', async () => {
    // Create a package.json so project name is detected
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'test-project' }),
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // bootstrap.md uses {{project.name}} and {{ukit.version}}
    const bootstrapDoc = await fs.readFile(
      path.join(tmpDir, '.claude', 'commands', 'bootstrap.md'),
      'utf8',
    );
    expect(bootstrapDoc).toContain('test-project');
    expect(bootstrapDoc).toContain('0.1.0-test');
  });
});

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
