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

// BUG-C22-19: every `overwrite_with_backup` write adds a timestamped `.bak` under
// backupRoot and nothing ever removed them (239 live files at census, still
// growing). Bound the dir: keep at most BACKUP_MAX_FILES of the newest `.bak`
// files and nothing older than BACKUP_MAX_AGE_MS. The listing itself is capped
// (BACKUP_SCAN_LIMIT) so a huge pre-existing dir can't stall install on a slow
// external mount; a backlog beyond the cap drains over successive installs.
export const BACKUP_MAX_FILES = 100;
export const BACKUP_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const BACKUP_SCAN_LIMIT = 5000;

async function collectBackupFiles(dir, out, budget) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return; // unreadable/missing dir — nothing to prune here
  }
  for (const entry of entries) {
    if (out.length >= budget) return;
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectBackupFiles(entryPath, out, budget);
    } else if (entry.isFile() && entry.name.endsWith('.bak')) {
      let mtimeMs = 0;
      try {
        ({ mtimeMs } = await fs.stat(entryPath));
      } catch {
        // Vanished or unstat-able — keep mtimeMs 0 so it is treated as oldest.
      }
      out.push({ path: entryPath, mtimeMs });
    }
  }
}

export async function pruneOldBackups(backupRoot, {
  maxFiles = BACKUP_MAX_FILES,
  maxAgeMs = BACKUP_MAX_AGE_MS,
  scanLimit = BACKUP_SCAN_LIMIT,
  now = Date.now(),
} = {}) {
  const files = [];
  await collectBackupFiles(backupRoot, files, scanLimit);

  // Newest first — survivors are the newest maxFiles that are also within the age bound.
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let removed = 0;
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const overCount = i >= maxFiles;
    const overAge = now - file.mtimeMs > maxAgeMs;
    if (!overCount && !overAge) continue;
    try {
      await fs.rm(file.path, { force: true }); // force:true — ENOENT under a concurrent reader is fine
      removed += 1;
    } catch {
      // Advisory prune — a stubborn file is retried next install, never a hard failure.
    }
  }

  if (removed > 0) {
    console.log(`[UKit] Pruned ${removed} old backup file(s) under ${backupRoot} (kept ≤${maxFiles}, ≤${Math.round(maxAgeMs / 86400000)}d old).`);
  }
  return { scanned: files.length, removed };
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
    // W2-C8: the content write already committed (atomic rename / wx create), so a
    // chmod failure here must NOT abort the install — the same error-tolerance
    // policy as write-fallback warns. The file exists with correct content at
    // default mode; skipping the entry would misreport a committed write.
    if (typeof entry.mode === 'number') {
      try {
        await fs.chmod(entry.targetPath, entry.mode);
      } catch (chmodError) {
        console.warn(
          `[UKit] Warning: chmod ${entry.mode.toString(8)} failed for ${entry.targetPath} — ${chmodError?.code ?? chmodError?.message ?? chmodError}. File content was written; adjust permissions manually if needed.`,
        );
      }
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
