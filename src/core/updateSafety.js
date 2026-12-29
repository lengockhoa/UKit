import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync as defaultSpawnSync } from 'node:child_process';
import { readInstallMetadata } from './metadata.js';
import { createdPathFor, describeInterruption, readJournal, rewindJournalPrunes, settleRolledBackJournal } from './installJournal.js';
import { spawnNpm } from './npmCommand.js';
import { linkedFileInProject, writeFileAtomic } from './fileOps.js';

// F5: safety net around `ukit update`.
//
//   preflight  -> before ANY change: npm answers, project metadata readable and project
//                 writable. A failed preflight aborts with nothing modified.
//   snapshot   -> copies every UKit-managed regular file (install.json ledger + the known
//                 user-edited configs) plus a sha256 manifest, BEFORE `npm install -g`.
//   restore    -> if the project refresh fails, puts the project back and VERIFIES hashes.
//
// Honest scope: the snapshot covers PROJECT files only. The global npm package is never
// rolled back automatically — after a failed refresh the global CLI stays on the new
// version while the project is back on the old files. The report says so and prints the
// exact npm command to pin the previous version; it never claims a full rollback.

const SNAPSHOT_REL_DIR = path.join('.claude', 'ukit', '.ukit', 'update-snapshots');
const INSTALL_META_REL = path.join('.claude', 'ukit', '.ukit', 'install.json');
const EXTRA_SNAPSHOT_PATHS = [
  '.claude/settings.json',
  '.ukit/storage/config.json',
  '.omp/config.yml',
  '.gitignore',
  'CLAUDE.md',
  'AGENTS.md',
];
export const SNAPSHOT_KEEP = 3;

const toPosix = (p) => p.replace(/\\/g, '/');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function insideProject(projectRoot, rel) {
  const abs = path.resolve(projectRoot, rel);
  const relBack = path.relative(path.resolve(projectRoot), abs);
  return relBack !== '' && relBack !== '..' && !relBack.startsWith(`..${path.sep}`) && !path.isAbsolute(relBack) ? abs : null;
}

// Lexical containment is not enough: a tracked rel path under a symlinked directory
// would read/write/delete outside the project. Resolve the PARENT through realpath
// (the leaf itself may be a link — it is only ever replaced/unlinked, never followed).
async function parentInsideProject(projectRoot, abs) {
  try {
    const realRoot = await fs.realpath(path.resolve(projectRoot));
    let cursor = path.dirname(abs);
    for (;;) {
      try {
        const real = await fs.realpath(cursor);
        const rel = path.relative(realRoot, real);
        return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
      } catch (error) {
        if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') return false;
        const up = path.dirname(cursor);
        if (up === cursor) return false;
        cursor = up;
      }
    }
  } catch {
    return false;
  }
}

export async function preflightUpdate({ projectRoot, spawnSync = defaultSpawnSync, checkNpm = true } = {}) {
  const problems = [];
  if (checkNpm) {
    const r = spawnNpm(['--version'], { encoding: 'utf8', timeout: 15_000, killSignal: 'SIGKILL' }, { spawnSync });
    const detail = typeof r.stderr === 'string' ? r.stderr.trim().split(/\r?\n/)[0] : '';
    if (r.error || r.status !== 0) problems.push(`npm is not runnable (${r.error?.message ?? `exit ${r.status}`}${detail ? `: ${detail}` : ''})`);
  }
  try {
    await readInstallMetadata(path.join(projectRoot, INSTALL_META_REL));
  } catch (error) {
    problems.push(`install metadata unreadable: ${error.message}`);
  }
  try {
    await fs.access(projectRoot, fs.constants.W_OK);
  } catch {
    problems.push(`project directory is not writable: ${projectRoot}`);
  }
  return { ok: problems.length === 0, problems };
}

async function listManagedFiles(projectRoot) {
  const rels = new Set(EXTRA_SNAPSHOT_PATHS.map(toPosix));
  rels.add(toPosix(INSTALL_META_REL));
  try {
    const meta = await readInstallMetadata(path.join(projectRoot, INSTALL_META_REL));
    for (const entry of Array.isArray(meta?.files) ? meta.files : []) {
      const p = typeof entry === 'string' ? entry : entry?.p;
      if (typeof p === 'string' && p.trim()) rels.add(toPosix(p.trim()));
    }
  } catch {
    // preflight already reported unreadable metadata
  }
  return [...rels].filter((rel) => !rel.startsWith(`${toPosix(SNAPSHOT_REL_DIR)}/`));
}

export async function createUpdateSnapshot({ projectRoot, previousGlobalVersion = null, now = Date.now(), prune = true }) {
  const dir = path.join(projectRoot, SNAPSHOT_REL_DIR, String(now));
  try {
    const snapshot = await writeSnapshot(projectRoot, dir, previousGlobalVersion, now);
    if (prune) await pruneUpdateSnapshots(projectRoot, dir);
    return snapshot;
  } catch (error) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); // half a snapshot must not take a slot
    throw error;
  }
}

async function writeSnapshot(projectRoot, dir, previousGlobalVersion, now) {
  const filesDir = path.join(dir, 'files');
  await fs.mkdir(filesDir, { recursive: true });
  const files = [];
  const ownerLinks = []; // links with no file in the project behind them: nothing to keep, but not new either
  for (const rel of await listManagedFiles(projectRoot)) {
    const abs = insideProject(projectRoot, rel);
    if (!abs || !(await parentInsideProject(projectRoot, abs))) continue;
    let stat;
    try {
      stat = await fs.lstat(abs);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        files.push({ rel, existed: false });
        continue;
      }
      throw new Error(`snapshot failed: cannot stat ${rel}: ${error.message}`);
    }
    // Install writes through a link that stays inside the project, so the file it leads to is what has to be kept.
    let linked = null;
    if (stat.isSymbolicLink()) {
      const real = await linkedFileInProject(projectRoot, abs);
      if (!real) {
        ownerLinks.push(rel);
        continue;
      }
      linked = { link: await fs.readlink(abs), target: toPosix(path.relative(await fs.realpath(projectRoot), real)) };
      stat = await fs.stat(real);
    }
    if (!stat.isFile()) continue; // other links and directories are re-created by install
    const content = await fs.readFile(abs);
    const dest = path.join(filesDir, rel);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, content, { mode: (stat.mode & 0o777) | 0o400 });
    files.push({ rel, existed: true, sha256: sha256(content), mode: stat.mode & 0o777, ...linked });
  }
  // Paths an earlier interrupted run already deleted: they stay deleted-once even if this update is rolled back.
  const journal = await readJournal(path.join(projectRoot, INSTALL_META_REL));
  const prunedBefore = (Array.isArray(journal?.pruned) ? journal.pruned : []).filter((e) => e?.done && typeof e.p === 'string').map((e) => e.p);
  const manifest = { version: 1, createdAt: new Date(now).toISOString(), previousGlobalVersion, files, prunedBefore };
  manifest.interruptedBefore = describeInterruption(journal) !== null;
  manifest.ownerLinks = ownerLinks;
  await fs.writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { dir, manifest };
}

// `made`: the snapshot of this update. It stays, also when a clock set back makes it look like the oldest.
export async function pruneUpdateSnapshots(projectRoot, made = null) {
  const root = path.join(projectRoot, SNAPSHOT_REL_DIR);
  const own = made && path.basename(made);
  try {
    const names = (await fs.readdir(root)).filter((n) => /^\d+$/.test(n))
      .sort((a, b) => (b === own) - (a === own) || Number(b) - Number(a));
    for (const name of names.slice(SNAPSHOT_KEEP)) await fs.rm(path.join(root, name), { recursive: true, force: true });
  } catch {
    // advisory
  }
}

// Puts the owner's link back if the refresh replaced it, and returns the file it leads to.
async function relink(projectRoot, abs, file) {
  const target = insideProject(projectRoot, file.target);
  if (!target || !(await parentInsideProject(projectRoot, target))) throw new Error('the link target is outside the project');
  if (await fs.readlink(abs).catch(() => null) !== file.link) {
    await fs.rm(abs, { force: true });
    await fs.symlink(file.link, abs);
  }
  return target;
}

// Restore the project to the snapshot and verify every file by hash. Files the failed
// install created (tracked in the NEW ledger but absent from the snapshot ledger) are removed.
export async function restoreUpdateSnapshot({ projectRoot, snapshotDir }) {
  const manifest = JSON.parse(await fs.readFile(path.join(snapshotDir, 'manifest.json'), 'utf8'));
  const failures = [];
  let restored = 0;

  // Read the NEW ledger (written by the failed install) before the loop below restores
  // the snapshot's install.json over it — afterwards it no longer lists the new files.
  const failedLedger = await readInstallMetadata(path.join(projectRoot, INSTALL_META_REL)).catch(() => null);

  for (const file of manifest.files) {
    const abs = insideProject(projectRoot, file.rel);
    if (!abs || !(await parentInsideProject(projectRoot, abs))) continue;
    try {
      if (file.existed) {
        const content = await fs.readFile(path.join(snapshotDir, 'files', file.rel));
        const dest = file.link ? await relink(projectRoot, abs, file) : abs;
        await writeFileAtomic(dest, content);
        if (typeof file.mode === 'number') await fs.chmod(dest, file.mode).catch(() => {});
        restored += 1;
      } else {
        await fs.rm(abs, { force: true }); // created by the failed refresh
      }
    } catch (error) {
      failures.push(`${file.rel}: ${error.message}`);
    }
  }

  // New files. The failed install lists what it was about to create before writing anything: remove those that
  // still hold exactly those bytes, and name the rest. Without that list (an installer that does not write it),
  // fall back to what its ledger tracks and the snapshot did not know.
  const known = new Set(manifest.files.map((f) => f.rel));
  const remaining = [];
  const record = await fs.readFile(createdPathFor(path.join(projectRoot, INSTALL_META_REL)), 'utf8')
    .then((text) => JSON.parse(text), () => null)
    .catch(() => null);
  const createdList = record?.startedAt >= manifest.createdAt && Array.isArray(record.created) ? record.created : null;
  for (const { p: rel, h } of createdList ?? []) {
    const abs = typeof rel === 'string' && !known.has(rel) ? insideProject(projectRoot, rel) : null;
    if (!abs || !(await parentInsideProject(projectRoot, abs))) continue;
    try {
      const stat = await fs.lstat(abs).catch(() => null);
      if (!stat || (stat.isSymbolicLink() && manifest.ownerLinks?.includes(rel))) continue;
      if (h && stat.isFile() && sha256(await fs.readFile(abs)) === h) await fs.rm(abs, { force: true });
      else remaining.push(rel);
    } catch {
      remaining.push(rel);
    }
  }
  try {
    for (const entry of !createdList && Array.isArray(failedLedger?.files) ? failedLedger.files : []) {
      const rel = toPosix(typeof entry === 'string' ? entry : entry?.p ?? '');
      if (!rel || known.has(rel)) continue;
      const abs = insideProject(projectRoot, rel);
      if (!abs || !(await parentInsideProject(projectRoot, abs))) continue;
      const stat = await fs.lstat(abs).catch(() => null);
      if (stat?.isFile()) await fs.rm(abs, { force: true });
    }
  } catch {
    // ledger itself was restored above; nothing more to reconcile
  }

  await rewindJournalPrunes(path.join(projectRoot, INSTALL_META_REL), manifest.prunedBefore ?? []);

  const mismatches = [];
  for (const file of manifest.files) {
    const abs = insideProject(projectRoot, file.rel);
    if (!abs || !(await parentInsideProject(projectRoot, abs))) continue;
    if (file.existed) {
      const now = await fs.readFile(abs).catch(() => null);
      const linkOk = !file.link || await fs.readlink(abs).then((to) => to === file.link, () => false);
      if (!linkOk || !now || sha256(now) !== file.sha256) mismatches.push(file.rel);
    } else if (await fs.lstat(abs).then(() => true, () => false)) {
      mismatches.push(file.rel);
    }
  }
  const ok = failures.length === 0 && mismatches.length === 0;
  if (ok && remaining.length === 0 && manifest.interruptedBefore === false) {
    await settleRolledBackJournal(path.join(projectRoot, INSTALL_META_REL));
  }
  return {
    ok,
    restored,
    remaining,
    failures,
    mismatches,
    previousGlobalVersion: manifest.previousGlobalVersion ?? null,
  };
}
