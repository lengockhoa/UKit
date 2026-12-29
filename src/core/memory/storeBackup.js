// storeBackup — operator lane over whole v2 store docs (SPEC §5 FR-008/FR-009).
// createBackup snapshots records.json copies + a sha256 manifest into a
// timestamped dir under <memoryRoot>/backups/ (or explicit outDir). Every
// restore write still commits through mutateMemory op 'restore', so guard
// redaction, fingerprint dedupe, and tombstone precedence are never
// duplicated here. diagnoseStore is strictly read-only — it never triggers
// the quarantine path that a mutation would.
//
// Backup copies may contain secrets → mode 0600, same boundary as the
// canonical store and quarantine copies (SPEC §14).

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { ensureDir, pathExists, readJsonIfExists, writeJson } from '../fileOps.js';
import { buildRuntimePaths } from '../runtimePaths.js';
import { buildUserPaths } from '../userPaths.js';
import { mutateMemory } from './mutateMemory.js';
import { readRecordStore } from './recordStore.js';

const MANIFEST_VERSION = 1;
const COPY_MODE = 0o600;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function resolveStores({ projectRoot, homeDir, includeUser } = {}) {
  const stores = [];
  if (projectRoot) {
    const paths = buildRuntimePaths(projectRoot);
    stores.push({
      kind: 'project',
      paths,
      recordsPath: paths.memoryV2RecordsPath,
      target: { kind: 'project', projectRoot, homeDir },
    });
  }
  if (includeUser || (homeDir && !projectRoot)) {
    const paths = buildUserPaths({ homeDir });
    stores.push({
      kind: 'user',
      paths,
      recordsPath: paths.memoryV2RecordsPath,
      target: { kind: 'user', homeDir },
    });
  }
  return stores;
}

function backupFileName(kind) {
  return `${kind}-records.json`;
}

// Another tool's manifest.json can have a `stores` list too: every entry must be one of ours.
const isManifest = (value) => Array.isArray(value?.stores) && value.stores.length > 0
  && value.stores.every((entry) => entry?.kind === 'project' || entry?.kind === 'user');

function stateHint(state) {
  switch (state) {
    case 'missing': return 'no v2 store yet — records appear after the first memory write or migration';
    case 'empty': return 'store exists but holds no usable records';
    case 'corrupt': return 'records.json failed to parse — restore from a backup; a mutation will quarantine the file first';
    case 'unsupported-schema': return 'written by a newer UKit build — upgrade before mutating';
    default: return null;
  }
}

/**
 * createBackup({projectRoot, homeDir?, outDir?, includeUser?}) → {backupDir, manifest}
 * Copies each store's records.json byte-identical (corrupt bytes included —
 * the manifest marks state:'corrupt' so restore skips it). Default location
 * `<projectMemoryRoot>/backups/<ts>/`; outDir is the explicit escape.
 */
export async function createBackup({ projectRoot, homeDir, outDir, includeUser } = {}) {
  const stores = resolveStores({ projectRoot, homeDir, includeUser });
  if (stores.length === 0) throw new Error('createBackup: projectRoot or homeDir required');

  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const backupDir = outDir ?? path.join(stores[0].paths.memoryRoot, 'backups', stamp);
  await ensureDir(backupDir);
  // An --out folder that is used again holds the last backup. Check every store before the
  // first write: a store that can no longer be read must not replace its good copy.
  // A manifest that cannot be read leaves unknown what the folder holds: write nothing.
  const previousPath = path.join(backupDir, 'manifest.json');
  const hasPrevious = Boolean(outDir) && await pathExists(previousPath);
  const previous = hasPrevious ? await readJsonIfExists(previousPath).catch(() => null) : null;
  if (hasPrevious && !isManifest(previous)) {
    throw new Error(`${previousPath} is not a readable backup manifest; nothing was written. Use another --out folder.`);
  }
  for (const store of previous ? stores : []) {
    if (!await pathExists(path.join(backupDir, backupFileName(store.kind)))) continue;
    const { state } = await readRecordStore(store.recordsPath);
    if (['missing', 'corrupt', 'unsupported-schema'].includes(state)) {
      throw new Error(`the ${store.kind} store is ${state}; ${backupDir} holds an earlier backup, which was kept. Use another --out folder.`);
    }
  }

  const manifest = { version: MANIFEST_VERSION, createdAt: new Date().toISOString(), stores: [] };
  try {
    for (const store of stores) {
      const doc = await readRecordStore(store.recordsPath);
      const entry = {
        kind: store.kind,
        state: doc.state,
        generation: doc.generation,
        recordCount: doc.records.length,
        tombstoneCount: doc.tombstones.length,
        sha256: null,
        file: null,
      };
      if (doc.state !== 'missing' && await pathExists(store.recordsPath)) {
        const bytes = await fs.readFile(store.recordsPath);
        const dest = path.join(backupDir, backupFileName(store.kind));
        await fs.writeFile(dest, bytes, { mode: COPY_MODE });
        await fs.chmod(dest, COPY_MODE).catch(() => {});
        entry.sha256 = sha256(bytes);
        entry.file = backupFileName(store.kind);
      }
      manifest.stores.push(entry);
    }
    // One folder may take the user store and the project store in turn: keep the other's entry.
    manifest.stores.push(...(previous?.stores ?? [])
      .filter((entry) => !stores.some((store) => store.kind === entry.kind)));
    const manifestPath = path.join(backupDir, 'manifest.json');
    await writeJson(manifestPath, manifest, { fsync: true });
    await fs.chmod(manifestPath, COPY_MODE).catch(() => {});
  } catch (error) {
    // Without a manifest the folder cannot be restored (full disk): drop it. A caller's
    // --out folder is left alone, it may hold other files.
    if (!outDir) await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }

  return { backupDir, manifest };
}

/**
 * restoreBackup(backupDir, {projectRoot, homeDir?, dryRun?}) →
 *   {restored, skipped, plan[]}
 * Each store file is verified against the manifest sha256 and parsed before
 * any write; a tampered/malformed backup file is a plan 'skip', never a
 * partial merge. Merges go through mutateMemory op 'restore' — a corrupt
 * target is quarantined inside that path (first call returns 'corrupt' after
 * the quarantine copy, the retry merges onto the now-missing doc).
 */
export async function restoreBackup(backupDir, { projectRoot, homeDir, dryRun, includeUser = true } = {}) {
  const plan = [];
  let restored = 0;
  let skipped = 0;

  const manifest = await readJsonIfExists(path.join(backupDir, 'manifest.json')).catch(() => null);
  if (!isManifest(manifest)) {
    return { restored, skipped, plan: [{ kind: 'manifest', action: 'skip', reason: 'manifest-missing-or-invalid' }] };
  }

  // includeUser false spares the user store only where the folder also holds a project store:
  // a user backup on its own restores without asking twice.
  const userAsked = includeUser || !manifest.stores.some((entry) => entry.kind === 'project');
  const stores = resolveStores({ projectRoot, homeDir, includeUser: userAsked });
  const byKind = new Map(stores.map((s) => [s.kind, s]));

  for (const entry of manifest.stores) {
    const store = byKind.get(entry.kind);
    if (!store) {
      skipped += 1;
      const reason = entry.kind === 'user' && !userAsked ? 'user store not restored; add --user' : 'no-target';
      plan.push({ kind: entry.kind, action: 'skip', reason });
      continue;
    }
    if (!entry.file) {
      skipped += 1;
      plan.push({ kind: entry.kind, action: 'skip', reason: `backup-state:${entry.state ?? 'missing'}` });
      continue;
    }
    // Boundary (SPEC §14): a manifest file entry must resolve inside
    // backupDir — a crafted '..' path is a skip, never a read outside.
    const backupRoot = path.resolve(backupDir);
    const filePath = path.resolve(backupRoot, String(entry.file));
    if (filePath !== backupRoot && !filePath.startsWith(backupRoot + path.sep)) {
      skipped += 1;
      plan.push({ kind: entry.kind, action: 'skip', reason: 'backup-file-out-of-boundary' });
      continue;
    }
    let bytes;
    try {
      bytes = await fs.readFile(filePath);
    } catch {
      skipped += 1;
      plan.push({ kind: entry.kind, action: 'skip', reason: 'backup-file-missing' });
      continue;
    }
    if (entry.sha256 && sha256(bytes) !== entry.sha256) {
      skipped += 1;
      plan.push({ kind: entry.kind, action: 'skip', reason: 'sha256-mismatch' });
      continue;
    }
    let doc;
    try {
      doc = JSON.parse(bytes.toString('utf8'));
    } catch {
      doc = null;
    }
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.records)) {
      skipped += 1;
      plan.push({ kind: entry.kind, action: 'skip', reason: 'corrupt-backup' });
      continue;
    }
    if (dryRun) {
      plan.push({ kind: entry.kind, action: 'dry-run', records: doc.records.length });
      continue;
    }

    let res = await mutateMemory(store.target, { op: 'restore', payload: { records: doc.records } });
    if (res?.status === 'corrupt') {
      // Quarantine already happened inside the locked RMW; retry merges onto
      // the now-missing doc. Never loop — a second 'corrupt' is a real failure.
      res = await mutateMemory(store.target, { op: 'restore', payload: { records: doc.records } });
    }
    if (res?.status === 'ok') {
      restored += res.added ?? 0;
      plan.push({ kind: entry.kind, action: (res.added ?? 0) > 0 ? 'restored' : 'noop', added: res.added ?? 0 });
    } else {
      skipped += 1;
      plan.push({ kind: entry.kind, action: 'skip', reason: `restore-status:${res?.status ?? 'null'}` });
    }
  }
  return { restored, skipped, plan };
}

/**
 * diagnoseStore({projectRoot, homeDir?}) → {stores:[StoreDiag]}
 * Read-only doctor: typed state + counts + quarantine listing + hint.
 * Never mutates — uses readRecordStore directly, not the mutate path.
 */
export async function diagnoseStore({ projectRoot, homeDir } = {}) {
  const stores = resolveStores({ projectRoot, homeDir, includeUser: Boolean(homeDir) });
  const out = [];
  for (const store of stores) {
    const doc = await readRecordStore(store.recordsPath);
    const quarantineDir = path.join(path.dirname(store.recordsPath), 'quarantine');
    let quarantine = [];
    try {
      quarantine = (await fs.readdir(quarantineDir)).map((n) => path.join(quarantineDir, n));
    } catch {
      quarantine = [];
    }
    out.push({
      kind: store.kind,
      state: doc.state,
      generation: doc.generation,
      recordCount: doc.records.length,
      tombstoneCount: doc.tombstones.length,
      invalidSkipped: doc.invalidSkipped,
      quarantine,
      hint: stateHint(doc.state),
    });
  }
  return { stores: out };
}
