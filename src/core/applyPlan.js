import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic, writeFileExclusive, copyFileSafe, createDirectoryLink, removeLinkOnly } from './fileOps.js';

// legacy: '.antigravity/' stays TCC-protected — Antigravity adapter removed in v2.2.0, but a
// stale install may still have the dir and must not lose TCC protection.
const TCC_PROTECTED_PREFIXES = ['.codex/', '.antigravity/', '.omp/'];

// Exported for tests: the prefix boundary is security-relevant and worth asserting directly.
export function isTccProtectedPath(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  return TCC_PROTECTED_PREFIXES.some((prefix) => {
    const idx = normalized.indexOf(`/${prefix}`);
    return idx !== -1 || normalized.startsWith(prefix);
  });
}

export async function applyDiffResults(diffResults, { backupRoot, projectRoot } = {}) {
  const writes = [];
  let skippedUpdates = 0;
  const skippedByAction = { create: 0, update: 0 };

  for (const entry of diffResults) {
    if (entry.action !== 'create' && entry.action !== 'update') {
      continue;
    }

    if (entry.type === 'link') {
      if (entry.action === 'update') {
        const removed = await removeLinkOnly(entry.targetPath);
        if (!removed) {
          let existingKind = 'unknown path';
          try {
            const stat = await fs.lstat(entry.targetPath);
            existingKind = stat.isDirectory() ? 'real directory' : 'regular file';
          } catch {
            existingKind = 'unknown path';
          }
          console.warn(
            `[UKit] Warning: skipping link update for ${entry.targetPath} — exists as a ${existingKind} (possible user content). Remove it manually if intended.`,
          );
          skippedUpdates += 1;
          skippedByAction[entry.action] += 1;
          continue;
        }
      }
      try {
        await createDirectoryLink(entry.linkTarget, entry.targetPath);
      } catch (linkError) {
        if (linkError.code === 'EPERM' || linkError.code === 'EACCES') {
          console.warn(
            `[UKit] Warning: skipping link creation for ${entry.targetPath} — permission denied. Run 'ukit install' from within the target tool to create it.`,
          );
          skippedUpdates += 1;
          skippedByAction[entry.action] += 1;
          continue;
        }
        throw linkError;
      }
      writes.push({
        id: entry.id,
        targetPath: entry.targetPath,
        action: entry.action,
        type: entry.type,
      });
      continue;
    }

    // Back up the existing file before overwriting
    if (
      entry.action === 'update' &&
      (entry.mergeStrategy === 'overwrite_with_backup' || entry.mergeStrategy === 'merge_env_overwrite_with_backup') &&
      backupRoot &&
      projectRoot
    ) {
      const relPath = path.relative(projectRoot, entry.targetPath);
      const timestamp = Date.now();
      const backupPath = path.join(backupRoot, `${relPath}.${timestamp}.bak`);
      try {
        await copyFileSafe(entry.targetPath, backupPath);
      } catch (backupError) {
        if (backupError.code === 'EPERM' || backupError.code === 'EACCES') {
          console.warn(
            `[UKit] Warning: skipping backup for ${entry.targetPath} — permission denied.`,
          );
          skippedUpdates += 1;
          skippedByAction.update += 1;
          continue;
        }
        throw backupError;
      }
    }

    const binaryEntry = Buffer.isBuffer(entry.renderedContent);
    const nextContent =
      entry.mergeStrategy === 'append' && entry.exists && entry.existingContent !== null
        ? (
          binaryEntry
            ? Buffer.concat([entry.existingContent, entry.renderedContent])
            : `${entry.existingContent}${entry.renderedContent}`
        )
        : entry.mergeStrategy === 'prepend' && entry.exists && entry.existingContent !== null
          ? (
            binaryEntry
              ? Buffer.concat([entry.renderedContent, entry.existingContent])
              : `${entry.renderedContent}${entry.existingContent}`
          )
          : entry.renderedContent;

    // Race-safe seed: a `create` entry with `mergeStrategy: skip` must not overwrite a
    // target that appeared after the diff ran. Exclusive 'wx' create fails with EEXIST
    // instead — that becomes a skipped create (no rewrite, no chmod, no tracked write),
    // and install continues. Temp+rename is NOT used here because rename overwrites.
    const exclusiveSkipCreate = entry.action === 'create' && entry.mergeStrategy === 'skip';

    try {
      if (exclusiveSkipCreate) {
        await writeFileExclusive(entry.targetPath, nextContent);
      } else {
        await writeFileAtomic(entry.targetPath, nextContent);
      }
    } catch (writeError) {
      if (writeError.code === 'EEXIST' && exclusiveSkipCreate) {
        skippedUpdates += 1;
        skippedByAction.create += 1;
        continue;
      }
      if (
        (writeError.code === 'EPERM' || writeError.code === 'EACCES') &&
        isTccProtectedPath(entry.targetPath)
      ) {
        console.warn(
          `[UKit] Warning: skipping write for ${entry.targetPath} — permission denied (macOS TCC). Run 'ukit install' from within the owning tool to update it.`,
        );
        skippedUpdates += 1;
        skippedByAction[entry.action] += 1;
        continue;
      }
      throw writeError;
    }
    if (typeof entry.mode === 'number') {
      await fs.chmod(entry.targetPath, entry.mode);
    }
    writes.push({
      id: entry.id,
      targetPath: entry.targetPath,
      action: entry.action,
      type: entry.type,
    });
  }

  return { writes, skippedUpdates, skippedByAction };
}
