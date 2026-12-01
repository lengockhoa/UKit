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
import { pathExists } from '../../src/core/fileOps.js';
import { ensureReaProvider } from '../../src/core/techIntel/sync.js';
import { degrade } from '../../src/core/techIntel/degrade.js';

const base = { packageRoot: '/pkg', projectRoot: '/proj', packageVersion: '1.4.0' };
beforeEach(() => { vi.clearAllMocks(); pathExists.mockResolvedValue(true); });

describe('runInstall -> REA', () => {
  it('calls the injected ensureRea once with install context', async () => {
    const ensureRea = vi.fn(async () => ({ status: 'installed' }));
    await runInstall({ ...base, argv: [], ensureRea });
    expect(ensureRea).toHaveBeenCalledOnce();
    expect(ensureRea.mock.calls[0][0]).toMatchObject({ context: 'install', projectRoot: '/proj' });
  });
  it('--no-rea is accepted by install and passed through', async () => {
    const ensureRea = vi.fn(async () => ({ status: 'guarded' }));
    await runInstall({ ...base, argv: ['--no-rea'], ensureRea });
    expect(ensureRea.mock.calls[0][0].argv).toContain('--no-rea');
  });
  it('real helper: installs on missing via injected sync; warns (box) on node-unsupported; install resolves', async () => {
    const warns = []; const logs = [];
    const okSync = vi.fn(async () => ({ status: 'installed', message: 'REA 6.7.0 installed and verified' }));
    const badSync = async () => ({ ...degrade('node-unsupported', 'Node 20'), fix: 'Upgrade Node' });
    const call = (sync) => (opts) => ensureReaProvider({ ...opts, env: {}, sync, log: (l) => logs.push(l), warn: (l) => warns.push(l) });
    await expect(runInstall({ ...base, argv: [], ensureRea: call(okSync) })).resolves.toBeUndefined();
    expect(okSync).toHaveBeenCalledOnce();
    await expect(runInstall({ ...base, argv: [], ensureRea: call(badSync) })).resolves.toBeUndefined();
    expect(warns.join('\n')).toMatch(/not active/);
  });
  it('default helper is guarded in the test environment (no download)', async () => {
    const logs = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
    await runInstall({ ...base, argv: [] });
    spy.mockRestore();
    expect(logs.join('\n')).toMatch(/REA sync skipped \(test environment\)/);
  });
});
