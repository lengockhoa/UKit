import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { applyDiffResults } from '../../src/core/applyPlan.js';
import { adjustSummaryForSkips } from '../../src/core/runInstallPipeline.js';
import { summarizeDiff } from '../../src/core/report.js';

let tmpDir;
let lockedDir;

const isRoot = process.getuid?.() === 0;
const canDenyWithChmod = process.platform !== 'win32' && !isRoot;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-summary-'));
});

afterEach(async () => {
  if (lockedDir) {
    await fs.chmod(lockedDir, 0o700).catch(() => {});
    lockedDir = undefined;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function assertCountsSumToLength(summary, diffResults) {
  expect(summary.create + summary.update + summary.unchanged + summary.skip).toBe(
    diffResults.length,
  );
  expect(summary.create).toBeGreaterThanOrEqual(0);
  expect(summary.update).toBeGreaterThanOrEqual(0);
  expect(summary.unchanged).toBeGreaterThanOrEqual(0);
  expect(summary.skip).toBeGreaterThanOrEqual(0);
}

describe('install summary accounting — skippedByAction buckets', () => {
  it('a denied link create is subtracted from create, not update', async () => {
    if (!canDenyWithChmod) {
      return;
    }

    lockedDir = path.join(tmpDir, 'locked-parent');
    await fs.mkdir(lockedDir);
    const linkTargetSrc = await fs.mkdtemp(path.join(tmpDir, 'src-skills-'));
    const linkPath = path.join(lockedDir, 'skills');
    await fs.chmod(lockedDir, 0o500);

    const diffResults = [
      { id: 'file-a', type: 'file', action: 'create', targetPath: path.join(tmpDir, 'a.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'a', requires: [] },
      { id: 'file-b', type: 'file', action: 'create', targetPath: path.join(tmpDir, 'b.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'b', requires: [] },
      { id: 'link-c', type: 'link', action: 'create', targetPath: linkPath, linkTarget: linkTargetSrc },
    ];

    const { skippedUpdates, skippedByAction } = await applyDiffResults(diffResults, {
      projectRoot: tmpDir,
    });

    expect(skippedByAction).toEqual({ create: 1, update: 0 });
    expect(skippedUpdates).toBe(1);

    const plannedSummary = summarizeDiff(diffResults);
    const adjusted = adjustSummaryForSkips(plannedSummary, skippedByAction, skippedUpdates);

    expect(adjusted).toEqual({ create: 2, update: 0, unchanged: 0, skip: 1 });
    assertCountsSumToLength(adjusted, diffResults);
  });

  it('a denied link update is subtracted from update', async () => {
    const realDir = path.join(tmpDir, 'skills');
    await fs.mkdir(realDir);
    await fs.writeFile(path.join(realDir, 'IMPORTANT.txt'), 'user content');
    const linkTargetSrc = await fs.mkdtemp(path.join(tmpDir, 'src-skills-'));

    const diffResults = [
      { id: 'link-update', type: 'link', action: 'update', targetPath: realDir, linkTarget: linkTargetSrc },
    ];

    const { skippedUpdates, skippedByAction } = await applyDiffResults(diffResults, {
      projectRoot: tmpDir,
    });

    expect(skippedByAction).toEqual({ create: 0, update: 1 });
    expect(skippedUpdates).toBe(1);

    const plannedSummary = summarizeDiff(diffResults);
    const adjusted = adjustSummaryForSkips(plannedSummary, skippedByAction, skippedUpdates);

    expect(adjusted).toEqual({ create: 0, update: 0, unchanged: 0, skip: 1 });
    assertCountsSumToLength(adjusted, diffResults);
  });

  it('zero skips leaves the planned summary untouched', async () => {
    const diffResults = [
      { id: 'file-a', type: 'file', action: 'create', targetPath: path.join(tmpDir, 'a.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'a', requires: [] },
      { id: 'file-b', type: 'file', action: 'create', targetPath: path.join(tmpDir, 'b.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'b', requires: [] },
    ];

    const { skippedUpdates, skippedByAction } = await applyDiffResults(diffResults, {
      projectRoot: tmpDir,
    });

    expect(skippedByAction).toEqual({ create: 0, update: 0 });
    expect(skippedUpdates).toBe(0);

    const plannedSummary = summarizeDiff(diffResults);
    const adjusted = adjustSummaryForSkips(plannedSummary, skippedByAction, skippedUpdates);

    expect(adjusted).toEqual(summarizeDiff(diffResults));
    expect(adjusted).toBe(plannedSummary);
    assertCountsSumToLength(adjusted, diffResults);
  });

  it('mixed create + update skips land in their own buckets', async () => {
    if (!canDenyWithChmod) {
      return;
    }

    lockedDir = path.join(tmpDir, 'locked-parent');
    await fs.mkdir(lockedDir);
    const linkTargetSrc = await fs.mkdtemp(path.join(tmpDir, 'src-skills-'));
    const linkCreatePath = path.join(lockedDir, 'skills');
    await fs.chmod(lockedDir, 0o500);

    const realDir = path.join(tmpDir, 'existing-skills');
    await fs.mkdir(realDir);
    await fs.writeFile(path.join(realDir, 'IMPORTANT.txt'), 'user content');
    const linkUpdateTargetSrc = await fs.mkdtemp(path.join(tmpDir, 'src-existing-'));

    const diffResults = [
      { id: 'link-create', type: 'link', action: 'create', targetPath: linkCreatePath, linkTarget: linkTargetSrc },
      { id: 'link-update', type: 'link', action: 'update', targetPath: realDir, linkTarget: linkUpdateTargetSrc },
    ];

    const { skippedUpdates, skippedByAction } = await applyDiffResults(diffResults, {
      projectRoot: tmpDir,
    });

    expect(skippedByAction).toEqual({ create: 1, update: 1 });
    expect(skippedUpdates).toBe(2);

    const plannedSummary = summarizeDiff(diffResults);
    const adjusted = adjustSummaryForSkips(plannedSummary, skippedByAction, skippedUpdates);

    expect(adjusted.create).toBe(plannedSummary.create - 1);
    expect(adjusted.update).toBe(plannedSummary.update - 1);
    expect(adjusted.skip).toBe(plannedSummary.skip + 2);
    assertCountsSumToLength(adjusted, diffResults);
  });

  it('counts always sum back to the number of diff entries', async () => {
    const scenarios = [];

    if (canDenyWithChmod) {
      const dir1 = path.join(tmpDir, 'scenario1-locked');
      await fs.mkdir(dir1);
      const linkTargetSrc1 = await fs.mkdtemp(path.join(tmpDir, 'src1-'));
      const linkPath1 = path.join(dir1, 'skills');
      await fs.chmod(dir1, 0o500);
      const diffResults1 = [
        { id: 'file-a', type: 'file', action: 'create', targetPath: path.join(tmpDir, 's1-a.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'a', requires: [] },
        { id: 'file-b', type: 'file', action: 'create', targetPath: path.join(tmpDir, 's1-b.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'b', requires: [] },
        { id: 'link-c', type: 'link', action: 'create', targetPath: linkPath1, linkTarget: linkTargetSrc1 },
      ];
      scenarios.push({ diffResults: diffResults1, cleanupDir: dir1 });
    }

    const realDir2 = path.join(tmpDir, 'scenario2-real');
    await fs.mkdir(realDir2);
    await fs.writeFile(path.join(realDir2, 'IMPORTANT.txt'), 'user content');
    const linkTargetSrc2 = await fs.mkdtemp(path.join(tmpDir, 'src2-'));
    const diffResults2 = [
      { id: 'link-update', type: 'link', action: 'update', targetPath: realDir2, linkTarget: linkTargetSrc2 },
    ];
    scenarios.push({ diffResults: diffResults2 });

    const diffResults3 = [
      { id: 'file-a', type: 'file', action: 'create', targetPath: path.join(tmpDir, 's3-a.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'a', requires: [] },
      { id: 'file-b', type: 'file', action: 'create', targetPath: path.join(tmpDir, 's3-b.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'b', requires: [] },
    ];
    scenarios.push({ diffResults: diffResults3 });

    for (const { diffResults } of scenarios) {
      const { skippedUpdates, skippedByAction } = await applyDiffResults(diffResults, {
        projectRoot: tmpDir,
      });
      const plannedSummary = summarizeDiff(diffResults);
      const adjusted = adjustSummaryForSkips(plannedSummary, skippedByAction, skippedUpdates);
      assertCountsSumToLength(adjusted, diffResults);
    }

    for (const { cleanupDir } of scenarios) {
      if (cleanupDir) {
        await fs.chmod(cleanupDir, 0o700).catch(() => {});
      }
    }
  });

  it('applyDiffResults still returns the same writes for a clean run', async () => {
    const diffResults = [
      { id: 'file-a', type: 'file', action: 'create', targetPath: path.join(tmpDir, 'a.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'a', requires: [] },
      { id: 'file-b', type: 'file', action: 'create', targetPath: path.join(tmpDir, 'b.txt'), mergeStrategy: 'overwrite_with_backup', renderedContent: 'b', requires: [] },
    ];

    const { writes } = await applyDiffResults(diffResults, { projectRoot: tmpDir });

    expect(writes).toEqual([
      { id: 'file-a', targetPath: path.join(tmpDir, 'a.txt'), action: 'create', type: 'file' },
      { id: 'file-b', targetPath: path.join(tmpDir, 'b.txt'), action: 'create', type: 'file' },
    ]);
  });
});
