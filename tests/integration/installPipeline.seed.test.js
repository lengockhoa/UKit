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

describe('PROJECT_IMPORTANT.md seed-once semantics (TASK-040)', { timeout: 60_000 }, () => {
  const SEED_PATH = 'PROJECT_IMPORTANT.md';

  async function install(pc = pathConfig()) {
    return runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });
  }

  async function trackedFiles(pc) {
    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    return (meta.files ?? [])
      .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
      .filter(Boolean);
  }

  it('fresh install creates the seed with exact template bytes, untracked in install.json', async () => {
    const pc = pathConfig();
    await install(pc);

    const expected = await fs.readFile(
      path.join(PACKAGE_ROOT, 'template_project', SEED_PATH),
    );
    const seeded = await fs.readFile(path.join(tmpDir, SEED_PATH));
    expect(seeded.equals(expected)).toBe(true);

    expect(await trackedFiles(pc)).not.toContain(SEED_PATH);
  });

  it('owner-deleted file is reseeded on the next install', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    await install(pc);

    const expected = await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', SEED_PATH));
    const reseeded = await fs.readFile(path.join(tmpDir, SEED_PATH));
    expect(reseeded.equals(expected)).toBe(true);
  });

  it('owner-modified file survives reinstall byte-identical with identical mode', async () => {
    const pc = pathConfig();
    await install(pc);

    const target = path.join(tmpDir, SEED_PATH);
    // BOM + CRLF + no trailing newline + custom mode — every preservation axis at once.
    const ownerBytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('# My Rules\r\n\r\nDo not touch.\r\nlast line no newline'),
    ]);
    await fs.writeFile(target, ownerBytes);
    await fs.chmod(target, 0o600);
    const beforeMode = (await fs.stat(target)).mode & 0o777;

    await install(pc);

    const after = await fs.readFile(target);
    expect(after.equals(ownerBytes)).toBe(true);
    expect((await fs.stat(target)).mode & 0o777).toBe(beforeMode);
  });

  it('pre-seeded owner file survives even a fresh install', async () => {
    const target = path.join(tmpDir, SEED_PATH);
    const ownerBytes = Buffer.from('# pre-existing owner file\n');
    await fs.writeFile(target, ownerBytes);

    await install();

    expect((await fs.readFile(target)).equals(ownerBytes)).toBe(true);
  });

  it('symlink at the seed path is not replaced or followed', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    const realFile = path.join(tmpDir, 'elsewhere.md');
    await fs.writeFile(realFile, '# real\n');
    const target = path.join(tmpDir, SEED_PATH);
    await fs.symlink(realFile, target);

    await install(pc);

    const stat = await fs.lstat(target);
    expect(stat.isSymbolicLink()).toBe(true);
    expect(await fs.readFile(realFile, 'utf8')).toBe('# real\n');
  });

  it('broken symlink at the seed path is not replaced', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    const target = path.join(tmpDir, SEED_PATH);
    await fs.symlink(path.join(tmpDir, 'gone.md'), target);

    await install(pc);

    expect((await fs.lstat(target)).isSymbolicLink()).toBe(true);
  });

  it('directory at the seed path is not replaced and install continues', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    const target = path.join(tmpDir, SEED_PATH);
    await fs.mkdir(target);
    await fs.writeFile(path.join(target, 'owner.txt'), 'keep me');

    await install(pc);

    expect((await fs.lstat(target)).isDirectory()).toBe(true);
    expect(await fs.readFile(path.join(target, 'owner.txt'), 'utf8')).toBe('keep me');
  });

  it('dry run creates nothing for the seed item', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: true,
    });

    expect(await fileExists(path.join(tmpDir, SEED_PATH))).toBe(false);
  });
});
