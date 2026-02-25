import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { restoreLatestBackup } from '../../src/core/restore.js';
import { uninstallUkit } from '../../src/core/uninstall.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-lifecycle-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(PACKAGE_ROOT, 'templates'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    ukitRoot: path.join(tmpDir, 'ukit', '.ukit'),
    backupsRoot: path.join(tmpDir, 'ukit', '.ukit', 'backups'),
    installMetaPath: path.join(tmpDir, 'ukit', '.ukit', 'install.json'),
    historyRoot: path.join(tmpDir, 'ukit', '.ukit', 'history'),
  };
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

describe('restore integration', () => {
  it('returns empty result when no backups exist', async () => {
    const pc = pathConfig();
    const result = await restoreLatestBackup({
      backupsRoot: pc.backupsRoot,
      projectRoot: tmpDir,
    });
    expect(result.restored).toBe(0);
    expect(result.backupId).toBeNull();
  });

  it('restores files from backup after update', async () => {
    const pc = pathConfig();

    // Create a conflicting file
    await fs.mkdir(path.join(tmpDir, '.claude', 'commands'), { recursive: true });
    const ukitCommandPath = path.join(tmpDir, '.claude', 'commands', 'ukit.md');
    await fs.writeFile(ukitCommandPath, '# Original user content\n');

    // Install (creates backup of the conflicting file)
    const installResult = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    expect(installResult.backup.backupId).toBeTruthy();

    // Command should now have rendered content
    const afterInstall = await fs.readFile(ukitCommandPath, 'utf8');
    expect(afterInstall).not.toBe('# Original user content\n');

    // Restore
    const restoreResult = await restoreLatestBackup({
      backupsRoot: pc.backupsRoot,
      projectRoot: tmpDir,
    });

    expect(restoreResult.restored).toBeGreaterThan(0);

    // Original content should be back
    const afterRestore = await fs.readFile(ukitCommandPath, 'utf8');
    expect(afterRestore).toBe('# Original user content\n');
  });

  it('reports missing backup id', async () => {
    const pc = pathConfig();

    // Do an install so backups dir exists with at least one backup
    await fs.mkdir(path.join(tmpDir, '.claude', 'commands'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'commands', 'ukit.md'),
      '# old\n',
    );
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const result = await restoreLatestBackup({
      backupsRoot: pc.backupsRoot,
      projectRoot: tmpDir,
      requestedBackupId: 'not-a-real-id',
    });

    expect(result.restored).toBe(0);
    expect(result.missingBackupId).toBe('not-a-real-id');
    expect(result.availableBackupIds.length).toBeGreaterThan(0);
  });
});

describe('uninstall integration', () => {
  it('removes all managed files after install', async () => {
    const pc = pathConfig();

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // Verify some files exist before uninstall
    expect(await fileExists(path.join(tmpDir, '.claude', 'commands', 'ukit.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, 'docs', 'PROJECT.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, 'CLAUDE.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, 'AGENTS.md'))).toBe(true);

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.removed).toBeGreaterThan(0);

    // All managed files should be gone
    expect(await fileExists(path.join(tmpDir, '.claude', 'commands', 'ukit.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'agents', 'orchestrator.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, 'docs', 'PROJECT.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, 'docs', 'MEMORY.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, 'CLAUDE.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, 'AGENTS.md'))).toBe(false);
    // Multi-tool adapter symlinks should be gone
    expect(await fileExists(path.join(tmpDir, '.agents', 'skills'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.kilocode', 'skills'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'skills'))).toBe(false);
  });

  it('cleans up empty parent directories', async () => {
    const pc = pathConfig();

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    await uninstallUkit({ projectRoot: tmpDir });

    // .claude subdirectories should be cleaned up if empty
    const commandsDirExists = await fileExists(path.join(tmpDir, '.claude', 'commands'));
    const agentsDirExists = await fileExists(path.join(tmpDir, '.claude', 'agents'));
    const skillsDirExists = await fileExists(path.join(tmpDir, '.claude', 'skills'));

    expect(commandsDirExists).toBe(false);
    expect(agentsDirExists).toBe(false);
    expect(skillsDirExists).toBe(false);
  });

  it('returns zero removed when no files present', async () => {
    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(result.removed).toBe(0);
  });
});
