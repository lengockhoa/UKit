import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { fileExists } from '../helpers.js';
import { toSelectedAdapterItemIds, resolveOptionalToolKeys } from '../../src/cli/adapters.js';
import { installFromGolden, disposeGoldens } from '../helpers/installGolden.js';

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

// Install-once: first call per file installs into a golden dir, later calls clone it (tests/helpers/installGolden.js).
async function installOnce(tools) {
  const variant = tools ?? 'default';
  const extra = tools
    ? { selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(tools)) }
    : {};
  if (!(await installFromGolden(tmpDir, variant, extra))) {
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pathConfig(), dryRun: false, ...extra });
  }
}

afterAll(() => disposeGoldens());

describe('install pipeline integration (7/7)', { timeout: 60_000 }, () => {

  it('P0: ignores stray non-ukit install metadata on fresh install and preserves user-owned files', async () => {
    const pc = pathConfig();
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
    await fs.mkdir(path.dirname(pc.installMetaPath), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'delivery.md'), '# user-owned notes\n', 'utf8');
    await fs.writeFile(
      pc.installMetaPath,
      JSON.stringify({
        tool: 'someone-else',
        files: [{ p: '.claude/skills/delivery.md', t: 'skill' }],
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'delivery.md'))).toBe(true);

    const metadata = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    const trackedPaths = (metadata.files ?? [])
      .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
      .filter(Boolean);

    expect(metadata.tool).toBe('ukit');
    expect(trackedPaths).not.toContain('.claude/skills/delivery.md');
  });

  it('P1: runs legacy cleanup on reinstall (when install.json exists)', async () => {
    // First install — creates install.json
    await installOnce();

    // Simulate legacy files that would appear after an older UKit version
    await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'delivery.md'), '# legacy flat');
    // Second install — install.json now exists, so cleanup runs
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Legacy files should be cleaned up on reinstall
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'delivery.md'))).toBe(false);
  });

  it('preserves real directories at symlink paths (user content protected, not replaced)', async () => {
    const pc = pathConfig();

    // Create regular directory where symlink would go — simulates user content
    await fs.mkdir(path.join(tmpDir, '.codex', 'skills'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.codex', 'skills', 'user-content.txt'), 'important');

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // Real directory must NOT be replaced — user content preserved
    const stat = await fs.lstat(path.join(tmpDir, '.codex', 'skills'));
    expect(stat.isDirectory()).toBe(true);
    expect(stat.isSymbolicLink()).toBe(false);
    const content = await fs.readFile(
      path.join(tmpDir, '.codex', 'skills', 'user-content.txt'),
      'utf8',
    );
    expect(content).toBe('important');
  });

});
