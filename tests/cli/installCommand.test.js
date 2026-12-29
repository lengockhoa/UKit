import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/core/paths.js', () => ({
  buildPathConfig: vi.fn().mockReturnValue({
    projectRoot: '/proj',
    templatesRoot: '/pkg/templates',
    manifestPath: '/pkg/manifests/platform.full.yaml',
    installMetaPath: '/proj/.claude/ukit/.ukit/install.json',
  }),
}));

vi.mock('../../src/core/runInstallPipeline.js', () => ({
  runInstallPipeline: vi.fn().mockResolvedValue({
    summary: { create: 1, update: 0, unchanged: 0, skip: 0 },
    projectContext: { project: { name: 'demo-project' } },
    manifest: { name: 'ukit-full-platform', version: 1 },
    stackContext: { detectedPacks: ['core'] },
    providerContext: { allSupported: true, providers: { openai: { supported: true } } },
  }),
}));

vi.mock('../../src/index/buildIndex.js', () => ({
  buildCodeIndex: vi.fn().mockResolvedValue({
    fileCount: 10,
    symbolCount: 8,
    indexDir: '/proj/.cache/index',
  }),
  buildDerivedIndexArtifacts: vi.fn().mockResolvedValue({ cochange: null, codegraph: null }),
}));

vi.mock('../../src/index/gitHooks.js', () => ({
  installIndexRefreshHooks: vi.fn().mockResolvedValue({ installed: 3, unchanged: 0 }),
}));

vi.mock('../../src/core/observability/support/provision.js', () => ({
  provisionSupportDir: vi.fn().mockResolvedValue({ status: 'created', dir: '/home/u/Documents/UKit Support' }),
}));

vi.mock('../../src/core/fileOps.js', () => ({
  pathExists: vi.fn().mockResolvedValue(true),
  removeFileOrLinkOnly: vi.fn().mockResolvedValue(false),
  readJsonIfExists: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../src/core/metadata.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    removeTrackedPathsFromMetadata: vi.fn().mockResolvedValue(undefined),
  };
});

import { runInstall } from '../../src/cli/commands/install.js';
import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { installIndexRefreshHooks } from '../../src/index/gitHooks.js';
import { pathExists } from '../../src/core/fileOps.js';
import { provisionSupportDir } from '../../src/core/observability/support/provision.js';

describe('runInstall', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathExists.mockResolvedValue(true);
    provisionSupportDir.mockResolvedValue({ status: 'created', dir: '/home/u/Documents/UKit Support' });
  });

  it('says which hooks it left alone because they are not shell scripts', async () => {
    installIndexRefreshHooks.mockResolvedValueOnce({ installed: 2, unchanged: 0, skipped: 1 });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await runInstall({ packageRoot: '/pkg', projectRoot: '/proj', packageVersion: '1.4.0', argv: [] });

    expect(log.mock.calls.flat().join('\n')).toContain('skipped=1: an existing hook is not a shell script');
    log.mockRestore();
  });

  it('builds index cache and installs auto-refresh hooks after install', async () => {
    await runInstall({
      packageRoot: '/pkg',
      projectRoot: '/proj',
      packageVersion: '1.4.0',
      argv: [],
    });

    expect(buildCodeIndex).toHaveBeenCalledWith({ rootDir: '/proj' });
    expect(installIndexRefreshHooks).toHaveBeenCalledWith({ projectRoot: '/proj' });
  });

  it('does not fail install when hook setup is unavailable', async () => {
    installIndexRefreshHooks.mockRejectedValueOnce(new Error('No .git/hooks directory found.'));

    await expect(runInstall({
      packageRoot: '/pkg',
      projectRoot: '/proj',
      packageVersion: '1.4.0',
      argv: [],
    })).resolves.toBeUndefined();
  });

  it('prints the single-command team workflow guidance instead of pointing teams at doctor', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runInstall({
        packageRoot: '/pkg',
        projectRoot: '/proj',
        packageVersion: '1.4.0',
        argv: [],
      });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('remember only `ukit install`');
    expect(combined).not.toContain('ukit doctor');
    expect(combined).toContain('Docs baseline ready');
    expect(combined).toContain('docs/AI_HANDOFF/');
    expect(combined).toContain('Fill them once');
  });

  it('includes docs/AI_HANDOFF/ in the missing docs baseline warning', async () => {
    pathExists.mockImplementation(async (filePath) => filePath !== '/proj/docs/AI_HANDOFF/ACTIVE.md');
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runInstall({
        packageRoot: '/pkg',
        projectRoot: '/proj',
        packageVersion: '1.4.0',
        argv: [],
      });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Missing docs');
    expect(combined).toContain('docs/AI_HANDOFF/');
    expect(combined).not.toContain('Docs baseline ready');
  });

  it('does not claim install completed before the required source index succeeds', async () => {
    const output = [];
    const failure = new Error('synthetic index failure');
    buildCodeIndex.mockRejectedValueOnce(failure);

    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await expect(runInstall({
        packageRoot: '/pkg',
        projectRoot: '/proj',
        packageVersion: '1.4.0',
        argv: [],
      })).rejects.toThrow('synthetic index failure');
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Install files synced, but source index build failed.');
    expect(combined).not.toContain('Install completed.');
  });


describe('runInstall support-folder provisioning (TASK-010)', () => {
  async function captureInstallOutput() {
    const output = [];
    const warnings = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
      warnings.push(args.join(' '));
    });
    try {
      await runInstall({
        packageRoot: '/pkg',
        projectRoot: '/proj',
        packageVersion: '1.4.0',
        argv: [],
      });
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
    }
    return { output: output.join('\n'), warnings: warnings.join('\n') };
  }

  it('prints the provisioned support folder line in the summary', async () => {
    const { output } = await captureInstallOutput();

    expect(provisionSupportDir).toHaveBeenCalledOnce();
    expect(output).toContain('[UKit] Support folder: /home/u/Documents/UKit Support');
    expect(output).toContain('Install completed.');
  });

  it('degrades to a deferred warning and still completes install', async () => {
    provisionSupportDir.mockResolvedValueOnce({ status: 'degraded', reason: 'documents_not_found' });

    const { output, warnings } = await captureInstallOutput();

    expect(warnings).toContain('[UKit] Support folder: deferred (documents_not_found)');
    expect(output).toContain('Install completed.');
  });

  it('a throwing provision call degrades to a warning, never a failure', async () => {
    provisionSupportDir.mockRejectedValueOnce(new Error('io_boom'));

    const { output, warnings } = await captureInstallOutput();

    expect(warnings).toContain('[UKit] Support folder: deferred (io_boom)');
    expect(output).toContain('Install completed.');
  });
});
});

describe('install CLI error surface (W2-C2)', () => {
  // A corrupt install.json must reach the operator as a typed, named error —
  // bin/ukit prints `[UKit] <message>` — never a bare SyntaxError crash.
  it('corrupt install.json surfaces as InstallMetadataError from runInstall', async () => {
    const { readJsonIfExists } = await import('../../src/core/fileOps.js');
    readJsonIfExists.mockRejectedValueOnce(new SyntaxError('Unexpected token i in JSON at position 1'));

    // Deselect adapters so pruneDeselectedAdapters reads install.json.
    await expect(
      runInstall({
        packageRoot: '/pkg',
        projectRoot: '/proj',
        packageVersion: '1.4.0',
        argv: ['--tools=claude'],
      }),
    ).rejects.toMatchObject({
      name: 'InstallMetadataError',
      code: 'install_metadata_corrupt',
    });
  });
});


// TASK-002 (M06-02) — the packaged runtime config the installer ships must
// leave the memory store functional on a fresh install: memoryV2.enabled is
// not false and autoMigrate is not disabled, so the first `mutateMemory` call
// can create + write the v2 store without operator intervention.
describe('install leaves the memory store functional (TASK-002)', () => {
  it('ships a runtime config that keeps memoryV2 enabled', async () => {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const packageRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)), '..', '..',
    );
    const config = JSON.parse(await fs.readFile(
      path.join(packageRoot, 'template_project', 'ukit', 'storage', 'config.json'),
      'utf8',
    ));
    expect(config.memoryV2?.enabled).not.toBe(false);
    expect(config.memoryV2?.autoMigrate).not.toBe(false);
  });
});
