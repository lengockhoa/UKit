import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { runInstallAfterUpdate } from '../../src/core/update.js';
import { fileExists } from '../helpers.js';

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

describe('update markers + corrupt install.json (W2-C1/W2-C2)', { timeout: 60_000 }, () => {
  it('regression: post-update install never scaffolds a plain Claude Code repo', () => {
    // A repo that uses Claude Code but was never `ukit install`ed: .claude/ +
    // CLAUDE.md + AGENTS.md + .codex are NOT UKit-specific.
    fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
    fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), '# my project');
    fs.writeFile(path.join(tmpDir, 'AGENTS.md'), '# agents');
    fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });

    const spawnSync = vi.fn();
    const result = runInstallAfterUpdate({ projectRoot: tmpDir, spawnSync });

    expect(result).toEqual({ ran: false, reason: 'not-a-ukit-project' });
    expect(spawnSync).not.toHaveBeenCalled();
  });

  it('edge: corrupt install.json aborts the pipeline with a typed error, nothing written', async () => {
    const metaDir = path.join(tmpDir, '.claude', 'ukit', '.ukit');
    await fs.mkdir(metaDir, { recursive: true });
    await fs.writeFile(path.join(metaDir, 'install.json'), '{invalid', 'utf8');

    await expect(
      runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      }),
    ).rejects.toMatchObject({
      name: 'InstallMetadataError',
      code: 'install_metadata_corrupt',
    });

    // The metadata read is the pipeline's first act — a half-applied plan would
    // have scaffolded CLAUDE.md before the write phase.
    expect(await fileExists(path.join(tmpDir, 'CLAUDE.md'))).toBe(false);
  });

  it('edge: corrupt install.json aborts `ukit diff` (dry-run pipeline) the same way', async () => {
    const metaDir = path.join(tmpDir, '.claude', 'ukit', '.ukit');
    await fs.mkdir(metaDir, { recursive: true });
    await fs.writeFile(path.join(metaDir, 'install.json'), '{invalid', 'utf8');

    await expect(
      runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: true,
      }),
    ).rejects.toMatchObject({ code: 'install_metadata_corrupt' });
  });
});
