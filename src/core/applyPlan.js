import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeFileAtomic, writeFileExclusive, copyFileSafe, createDirectoryLink, linkedFileInProject, removeLinkOnly } from './fileOps.js';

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
// Same-run protection: backups written by the current run are never pruned — a
// batch replacing more than BACKUP_MAX_FILES files writes that many `.bak`s in
// the same few ms, mtime ties make the newest-first sort order arbitrary, and
// the prune would silently delete backups it just created (the CI
// real-v3-upgrade e2e lost the fresh CLAUDE.md backup that way, 2026-12-21).
export const BACKUP_MAX_FILES = 100;
export const BACKUP_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const BACKUP_SCAN_LIMIT = 5000;
// The only copy of an owner's edit is not evicted by the count cap: one upgrade writes more than BACKUP_MAX_FILES backups of
// UKit's own content, and the next install would then drop the owner's copy at random. The age bound still applies to it.
export const OWNER_BACKUP_SUFFIX = '.edited.bak';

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
  protect = new Set(),
} = {}) {
  const files = [];
  await collectBackupFiles(backupRoot, files, scanLimit);

  // Newest first — survivors are the newest maxFiles that are also within the age bound.
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let removed = 0;
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const overCount = i >= maxFiles && !file.path.endsWith(OWNER_BACKUP_SUFFIX);
    const overAge = now - file.mtimeMs > maxAgeMs;
    if (!overCount && !overAge) continue;
    if (protect.has(path.resolve(file.path))) continue; // same-run backup — never prune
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

// Legacy `.ukit-new` cleanup (sidecars are no longer written). A leftover is removed only when
// UKit can attribute it: install.json recorded its hash, or its bytes equal a UKit template
// render for that file. Anything else is left in place and reported once.
async function removeLegacySidecar(sidecarPath, recordedSidecarHash, templateRender) {
  const state = await readSidecarState(sidecarPath);
  if (state.state === 'absent') {
    return true;
  }
  const templateHash = templateRender === undefined || templateRender === null
    ? null
    : sha256Hex(Buffer.isBuffer(templateRender) ? templateRender : Buffer.from(templateRender, 'utf8'));
  const recorded = typeof recordedSidecarHash === 'string' && recordedSidecarHash === state.hash;
  if (state.state === 'file' && (recorded || (templateHash !== null && templateHash === state.hash))) {
    await fs.rm(sidecarPath, { force: true });
    return true;
  }
  console.warn(
    `[UKit] Note: ${sidecarPath} is a leftover from an older UKit but its content is not UKit's own; left in place. Delete it when no longer needed.`,
  );
  return false;
}

export async function applyDiffResults(diffResults, { backupRoot, projectRoot, recordedSidecarHashes = null, recordedManagedHashes = null, packageVersion = null } = {}) {
  const writes = [];
  let skippedUpdates = 0;
  const skippedByAction = { create: 0, update: 0 };
  // V5-06: every managed file whose existing bytes were replaced, with where the previous bytes were kept (never silent).
  const replaced = [];

  for (const entry of diffResults) {
    // Managed templates: clean up attributable `.ukit-new` leftovers from older versions, and
    // surface section notices (the merge itself was computed in diffPlan).
    if (entry.mergeStrategy === 'managed_template' && entry.type !== 'link') {
      const sidecarPath = `${entry.targetPath}.ukit-new`;
      await removeLegacySidecar(
        sidecarPath,
        recordedSidecarHashes?.get(sidecarPath) ?? null,
        entry.templateRender ?? entry.renderedContent,
      );
      for (const notice of entry.mergeNotices ?? []) {
        if (notice.held) {
          console.log(
            `[UKit] ${path.basename(entry.targetPath)}: did not add the UKit section "${notice.heading}" because your file has an unclosed code fence (a line starting with \`\`\` or ~~~ that is never closed). Close it and run install again, or add the section by hand from the template.`,
          );
          continue;
        }
        if (notice.renamedTo) {
          console.log(
            `[UKit] ${path.basename(entry.targetPath)}: your section "${notice.heading}" was renamed to "${notice.renamedTo}" upstream; kept yours unchanged and did not add the new one. Merge them by hand if you want the new text.`,
          );
          continue;
        }
        console.log(
          `[UKit] ${path.basename(entry.targetPath)}: kept your edited section "${notice.heading}"; the UKit template for it changed${packageVersion ? ` in ${packageVersion}` : ''}.`,
        );
      }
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

    // A symlinked settings file stays a link: the file it leads to is rewritten, and only inside the project.
    let writePath = entry.targetPath;
    if (projectRoot && /^\.(claude|codex)\/settings(\.local)?\.json$/.test(path.relative(projectRoot, entry.targetPath).split(path.sep).join('/'))) {
      const linked = await linkedFileInProject(projectRoot, entry.targetPath);
      if (linked === null) {
        console.warn(`[UKit] Warning: ${path.relative(projectRoot, entry.targetPath)} is a symlink that leaves the project or leads nowhere — not written, so UKit's hooks are not active. Replace the link with a regular file, or point it at a file inside the project, then run \`ukit install\`.`);
        skippedUpdates += 1;
        skippedByAction[entry.action] += 1;
        continue;
      }
      writePath = linked ?? writePath;
    }

    // Back up the existing file before overwriting
    if (
      entry.action === 'update' &&
      (entry.mergeStrategy === 'overwrite_with_backup' || entry.mergeStrategy === 'merge_env_overwrite_with_backup' || entry.mergeStrategy === 'managed_template') &&
      backupRoot &&
      projectRoot
    ) {
      const relPath = path.relative(projectRoot, entry.targetPath);
      const timestamp = Date.now();
      // Owner-edited = the bytes on disk differ from what UKit last recorded for this file (no record: cannot prove untouched, so
      // it counts as edited). Reported separately and in full; an unedited upgrade replacement is only summarised.
      const existing = entry.existingContent;
      const recorded = recordedManagedHashes?.get(entry.targetPath);
      const ownerEdited = existing == null || !recorded || sha256Hex(Buffer.isBuffer(existing) ? existing : Buffer.from(String(existing), 'utf8')) !== recorded;
      const backupPath = path.join(backupRoot, `${relPath}.${timestamp}${ownerEdited ? OWNER_BACKUP_SUFFIX : '.bak'}`);
      try {
        await copyFileSafe(entry.targetPath, backupPath);
        replaced.push({ file: relPath.split(path.sep).join('/'), backup: backupPath, ownerEdited });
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
        await writeFileAtomic(writePath, nextContent);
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
        // An existing file keeps the mode its owner gave it (a 0600 settings.json must not widen); only the
        // executable bits the template ships are added.
        const mode = entry.action === 'update'
          ? ((await fs.stat(entry.targetPath)).mode & 0o777) | (entry.mode & 0o111)
          : entry.mode;
        await fs.chmod(entry.targetPath, mode);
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

  return { writes, skippedUpdates, skippedByAction, replaced };
}
