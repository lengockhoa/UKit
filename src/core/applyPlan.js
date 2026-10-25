import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeFileAtomic, writeFileExclusive, copyFileSafe, createDirectoryLink, removeLinkOnly } from './fileOps.js';

// CR-13 provenance: a `<file>.ukit-new` sidecar is only UKit's when install.json
// records its sha256 (metadata.sidecars). The filename alone proves nothing — an
// owner-authored file at that path must never be overwritten or removed.
const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');

// lstat-first: a symlink/non-regular sidecar is never read through or replaced.
async function readSidecarState(sidecarPath) {
  let stat;
  try {
    stat = await fs.lstat(sidecarPath);
  } catch (error) {
    return error?.code === 'ENOENT' ? { state: 'absent' } : { state: 'unreadable', error };
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { state: 'non-regular' };
  }
  try {
    const bytes = await fs.readFile(sidecarPath);
    return { state: 'file', hash: sha256Hex(bytes) };
  } catch (error) {
    return { state: 'unreadable', error };
  }
}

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

// Writes the new template beside an owner-edited managed file. Returns the recorded
// sidecar hash when UKit created/refreshed it, or null when it was preserved as owner
// content. Absent sidecar → exclusive create (race-safe: an appearing owner file is
// never overwritten). Existing sidecar → update ONLY when install.json recorded its
// current hash; otherwise preserve and report a conflict.
async function writeManagedTemplateSidecar(sidecarPath, content, recordedSidecarHash) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  const nextHash = sha256Hex(bytes);
  const state = await readSidecarState(sidecarPath);

  if (state.state === 'absent') {
    try {
      await writeFileExclusive(sidecarPath, content);
      return nextHash;
    } catch (error) {
      if (error?.code === 'EEXIST') {
        // Lost the race to an owner file — never overwrite it.
        console.warn(`[UKit] Warning: ${sidecarPath} appeared during install; left untouched (possible owner content).`);
        return null;
      }
      throw error;
    }
  }
  if (state.state === 'file' && typeof recordedSidecarHash === 'string' && recordedSidecarHash === state.hash) {
    if (state.hash === nextHash) {
      return nextHash; // already the current template — nothing to write
    }
    // Re-verify immediately before the rename: an owner edit landing between the
    // first read and this write must not be silently replaced (TOCTOU window).
    const recheck = await readSidecarState(sidecarPath);
    if (recheck.state !== 'file' || recheck.hash !== recordedSidecarHash) {
      console.warn(`[UKit] Warning: ${sidecarPath} changed during install; left untouched (possible owner content).`);
      return null;
    }
    await writeFileAtomic(sidecarPath, content);
    return nextHash;
  }
  // Owner-authored, owner-modified, symlink, or unreadable sidecar: keep it.
  console.warn(
    `[UKit] Warning: ${sidecarPath} is not UKit-managed (${state.state === 'file' ? 'content changed since UKit wrote it' : state.state}); preserved. Review it manually.`,
  );
  return null;
}

// Removes a sidecar only when install.json recorded the hash that is on disk now.
// Unrecorded/owner-modified/symlink sidecars are preserved and reported.
async function removeManagedTemplateSidecar(sidecarPath, recordedSidecarHash) {
  const state = await readSidecarState(sidecarPath);
  if (state.state === 'absent') {
    return true;
  }
  if (state.state === 'file' && typeof recordedSidecarHash === 'string' && recordedSidecarHash === state.hash) {
    await fs.rm(sidecarPath, { force: true });
    return true;
  }
  console.warn(
    `[UKit] Warning: keeping ${sidecarPath} — ${state.state === 'file' ? 'its content no longer matches the UKit-written copy' : `it is ${state.state}`}; remove it manually if it is no longer needed.`,
  );
  return false;
}

export async function applyDiffResults(diffResults, { backupRoot, projectRoot, recordedSidecarHashes = null, sidecarHashes = {} } = {}) {
  const writes = [];
  let skippedUpdates = 0;
  const skippedByAction = { create: 0, update: 0 };

  for (const entry of diffResults) {
    // CR-13: owner-edited managed template — keep the file, write the new template beside it.
    // Provenance is the recorded sidecar hash, never the filename (see writeManagedTemplateSidecar).
    if (entry.action === 'sidecar') {
      const sidecarPath = `${entry.targetPath}.ukit-new`;
      const recorded = recordedSidecarHashes?.get(sidecarPath) ?? null;
      const writtenHash = await writeManagedTemplateSidecar(sidecarPath, entry.renderedContent, recorded);
      if (writtenHash) {
        sidecarHashes[sidecarPath] = writtenHash;
        console.log(`[UKit] Kept your edited ${path.basename(entry.targetPath)} unchanged; the new UKit template is at ${path.basename(sidecarPath)} — review and merge it.`);
      } else {
        console.log(`[UKit] Kept your edited ${path.basename(entry.targetPath)} unchanged; an owner file already exists at ${path.basename(sidecarPath)} and was preserved.`);
      }
      skippedUpdates += 1;
      skippedByAction.update += 1;
      continue;
    }
    if (entry.action === 'unchanged' && entry.removeSidecar) {
      // Only a UKit-generated, unmodified sidecar is cleaned up; owner files stay.
      await removeManagedTemplateSidecar(
        `${entry.targetPath}.ukit-new`,
        recordedSidecarHashes?.get(`${entry.targetPath}.ukit-new`) ?? null,
      );
    }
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

  return { writes, skippedUpdates, skippedByAction, sidecarHashes };
}
