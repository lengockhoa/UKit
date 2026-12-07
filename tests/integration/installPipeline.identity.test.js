import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const execFileAsync = promisify(execFile);

let tmpDir;

function computeStructuredRouteFingerprint(state) {
  const payload = {
    // Mirror of buildStructuredRouteFingerprintPayload (route-task.mjs).
    // C85-018 removed the session-volatile continuation/next-action/helper/
    // command fields — same request emits a stable join key now.
    skills: (state.activeSkills ?? []).map((item) => item.id),
    adapter: state.routingContext?.adapter ?? null,
    taskType: state.routingContext?.taskType ?? null,
    previousContextLine: state.previousContext?.line ?? null,
    previousContextIds: [...new Set((state.previousContext?.selectedIds ?? []).filter(Boolean))],
    recentOutputLine: state.recentOutput?.line ?? null,
    policyMode: state.routeSummary?.policyMode ?? null,
    executionMode: state.routeSummary?.executionMode ?? null,
    approachRiskLevel: state.routeSummary?.approachSelector?.riskLevel ?? null,
    approachContextPolicy: state.routeSummary?.approachSelector?.contextPolicy ?? null,
    approachVerificationPolicy: state.routeSummary?.approachSelector?.verificationPolicy ?? null,
    approachCompletionRule: state.routeSummary?.approachSelector?.completionRule ?? null,
    completionRule: state.routeSummary?.executionContract?.completionRule ?? null,
    preferredOrder: [...new Set((state.routeSummary?.preferredOrder ?? []).filter(Boolean))],
  };

  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
  return `routefp-v3:${digest}`;
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-install-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
    // Mirrors buildPathConfig (src/core/paths.js): production always supplies a
    // backup root, so the suite exercises overwrite_with_backup and the
    // C92-C-02 prune-backup lane rather than the refusal fallback.
    backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
  };
}

describe('project identity registry — C92-C-03/C-04', { timeout: 60_000 }, () => {
  const registryPath = (homeDir) =>
    path.join(homeDir, '.ukit', 'storage', 'projects', 'registry.json');
  const pcFor = (root) => ({
    ...pathConfig(),
    projectRoot: root,
    installMetaPath: path.join(root, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(root, '.claude', 'ukit', '.ukit', 'backups'),
  });

  it('case 1: a real install still mints and re-resolves the same identity', async () => {
    const homeDir = path.join(tmpDir, 'install-home');
    // os.homedir stubbed to a third dir so a regressed pipeline can never leak
    // the mint into the real home registry (C92-C-04 trap).
    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(path.join(tmpDir, 'env-home'));
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
        homeDir,
      });
    } finally {
      homedirSpy.mockRestore();
    }

    const first = JSON.parse(await fs.readFile(registryPath(homeDir), 'utf8'));
    const realRoot = await fs.realpath(tmpDir);
    const idsFirst = Object.keys(first.projects);
    expect(idsFirst).toHaveLength(1);
    expect(first.projects[idsFirst[0]].roots).toContain(realRoot);

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      homeDir,
    });

    const second = JSON.parse(await fs.readFile(registryPath(homeDir), 'utf8'));
    expect(Object.keys(second.projects)).toEqual(idsFirst);
  });

  it('case 2: dryRun (ukit diff) writes nothing to the user layer', async () => {
    const homeDir = path.join(tmpDir, 'diff-home');
    // C92-C-04 guard: without stubbing os.homedir, a "no writes" assertion on
    // homeDir alone passes vacuously while the mint lands in the real home.
    const defaultHome = path.join(tmpDir, 'diff-default-home');
    await fs.mkdir(homeDir, { recursive: true });

    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(defaultHome);
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: true,
        homeDir,
      });
    } finally {
      homedirSpy.mockRestore();
    }

    // Auditor's repro: registry.json was the only file created in the whole
    // sandboxed home tree — assert the tree itself never appears.
    await expect(fs.stat(registryPath(homeDir))).rejects.toThrow();
    await expect(fs.stat(path.join(homeDir, '.ukit'))).rejects.toThrow();
    await expect(fs.stat(registryPath(defaultHome))).rejects.toThrow();
    await expect(fs.stat(path.join(defaultHome, '.ukit'))).rejects.toThrow();
  });

  it('case 6: homeDir isolates the identity write away from os.homedir()', async () => {
    const paramHome = path.join(tmpDir, 'param-home');
    const envHome = path.join(tmpDir, 'env-home');
    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(envHome);
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
        homeDir: paramHome,
      });
    } finally {
      homedirSpy.mockRestore();
    }

    await expect(fs.stat(registryPath(paramHome))).resolves.toBeDefined();
    await expect(fs.stat(registryPath(envHome))).rejects.toThrow();
  });

  it('case 8: two installs racing one registry do not lose an entry', async () => {
    const homeDir = path.join(tmpDir, 'race-home');
    const rootA = path.join(tmpDir, 'race-a');
    const rootB = path.join(tmpDir, 'race-b');
    await fs.mkdir(rootA, { recursive: true });
    await fs.mkdir(rootB, { recursive: true });

    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(path.join(tmpDir, 'race-env-home'));
    try {
      await Promise.all([
        runInstallPipeline({
          packageVersion: '0.1.0-test',
          pathConfig: pcFor(rootA),
          dryRun: false,
          homeDir,
        }),
        runInstallPipeline({
          packageVersion: '0.1.0-test',
          pathConfig: pcFor(rootB),
          dryRun: false,
          homeDir,
        }),
      ]);
    } finally {
      homedirSpy.mockRestore();
    }

    const registry = JSON.parse(await fs.readFile(registryPath(homeDir), 'utf8'));
    const roots = Object.values(registry.projects).flatMap((p) => p.roots ?? []);
    expect(roots).toEqual(
      expect.arrayContaining([await fs.realpath(rootA), await fs.realpath(rootB)]),
    );
  });
});
