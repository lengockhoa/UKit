// Memory v1 → v2 migration — SPEC §4.
// Idempotent: marker v2/migrated-from-v1.json; re-run is a no-op.
// Backup-first: legacy memory dir copied to v1-backup-<ts>/ before writing.
// Legacy files are never mutated.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readJsonIfExists, writeJson } from '../fileOps.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { createRecord } from './records.js';

const MARKER_NAME = 'migrated-from-v1.json';
const DAY_MS = 24 * 60 * 60 * 1000;

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

// Returns { value, corrupt } — a parse failure is reported, never silently
// dropped: corrupt legacy files count toward runMigration's `skipped` total
// and keep needsMigration true so the loss is surfaced, not hidden.
async function readJsonTolerant(filePath) {
  try {
    return { value: await readJsonIfExists(filePath), corrupt: false };
  } catch {
    return { value: null, corrupt: true };
  }
}

async function listJsonFiles(dirPath) {
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name)
    .sort();
}

async function copyDirRecursive(srcDir, destDir) {
  await fs.mkdir(destDir, { recursive: true });
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(src, dest);
    } else if (entry.isFile()) {
      await fs.copyFile(src, dest);
    }
  }
}

function fingerprint(type, text) {
  const normalized = String(text).toLowerCase().replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha1').update(`v1:${type}:${normalized}`).digest('hex');
}

// Per-run skip counter — threaded explicitly so concurrent runMigration calls
// can never cross-report each other's skips (a module-level counter did).

function makeRecord({ type, scope, text, confidence, provenance, projectId = null, validUntil = null, createdAt = null, meta = {}, status = null }, skip) {
  try {
    const record = createRecord({
      type,
      scope,
      text,
      provenance,
      sourceFingerprint: fingerprint(type, text),
      confidence,
      createdBy: 'migration',
      projectId,
      validUntil,
      meta,
      trustTier: 'legacy-unverified',
      reason: 'migration',
    });
    if (createdAt != null && Number.isFinite(createdAt)) record.created_at = createdAt;
    if (status) record.status = status;
    return record;
  } catch {
    skip.count += 1;
    return null;
  }
}

function migrateUserMemory(user, records, skip) {
  if (!user || typeof user !== 'object') return;
  for (const rule of Array.isArray(user.rules) ? user.rules : []) {
    if (typeof rule !== 'string' || !rule) continue;
    const rec = makeRecord({
      type: 'project_rule', scope: 'user', text: rule,
      confidence: 1.0, provenance: 'legacy:user-rules',
      createdAt: user.updatedAt,
    }, skip);
    if (rec) records.push(rec);
  }
  const prefs = user.preferences && typeof user.preferences === 'object' ? user.preferences : {};
  for (const [key, value] of Object.entries(prefs)) {
    const text = `${key} = ${typeof value === 'string' ? value : JSON.stringify(value)}`;
    const rec = makeRecord({
      type: 'derived_fact', scope: 'user', text,
      confidence: 1.0, provenance: 'legacy:user-preferences',
      createdAt: user.updatedAt,
    }, skip);
    if (rec) records.push(rec);
  }
}

function migrateProjectMemory(project, projectId, records, skip) {
  if (!project || typeof project !== 'object') return;
  const createdAt = project.updatedAt;

  for (const text of Array.isArray(project.conventions) ? project.conventions : []) {
    if (typeof text !== 'string' || !text) continue;
    const rec = makeRecord({
      type: 'project_rule', scope: 'repo', text,
      confidence: 0.9, provenance: 'legacy:conventions',
      projectId, createdAt,
    }, skip);
    if (rec) records.push(rec);
  }

  for (const text of Array.isArray(project.activeRules) ? project.activeRules : []) {
    if (typeof text !== 'string' || !text) continue;
    const rec = makeRecord({
      type: 'project_rule', scope: 'repo', text,
      confidence: 1.0, provenance: 'legacy:activeRules',
      projectId, createdAt,
    }, skip);
    if (rec) records.push(rec);
  }

  for (const decision of Array.isArray(project.decisions) ? project.decisions : []) {
    if (!decision || typeof decision !== 'object') continue;
    const text = decision.why ? `${decision.what} — ${decision.why}` : String(decision.what ?? '');
    if (!text) continue;
    const rec = makeRecord({
      type: 'derived_fact', scope: 'repo', text,
      confidence: 0.9, provenance: 'legacy:decisions',
      projectId, createdAt: decision.when ?? createdAt,
    }, skip);
    if (rec) records.push(rec);
  }

  const profileEntries = [
    ...(typeof project.architecture === 'string' && project.architecture ? [project.architecture] : []),
    ...(Array.isArray(project.techStack) ? project.techStack.filter((t) => typeof t === 'string' && t) : []),
  ];
  for (const text of profileEntries) {
    const rec = makeRecord({
      type: 'derived_fact', scope: 'repo', text,
      confidence: 0.8, provenance: 'legacy:project-profile',
      projectId, createdAt,
    }, skip);
    if (rec) records.push(rec);
  }

  for (const pc of Array.isArray(project.patternCandidates) ? project.patternCandidates : []) {
    if (!pc || typeof pc !== 'object' || typeof pc.text !== 'string' || !pc.text) continue;
    const legacyStatus = pc.status ?? 'pending';
    const meta = { ...pc, legacyStatus };
    const base = {
      text: pc.text,
      scope: 'task', confidence: 0.4, provenance: 'legacy:pattern-candidate',
      projectId, createdAt: pc.detectedAt ?? createdAt, meta,
    };
    let rec = null;
    if (legacyStatus === 'approved') {
      rec = makeRecord({ ...base, type: 'project_rule', scope: 'repo', confidence: 0.9 }, skip);
    } else if (legacyStatus === 'rejected') {
      rec = makeRecord({ ...base, type: 'derived_fact', status: 'archived' }, skip);
    } else {
      rec = makeRecord({ ...base, type: 'derived_fact' }, skip);
    }
    if (rec) records.push(rec);
  }
}

function sessionText(session) {
  return [
    session.taskDescription,
    session.outcome ? `outcome: ${session.outcome}` : null,
    ...(Array.isArray(session.keyActions) ? session.keyActions : []),
  ].filter(Boolean).join(' — ');
}

function migrateSession(session, episodeTtlMs, records, skip) {
  if (!session || typeof session !== 'object') return;
  const text = sessionText(session);
  if (!text) return;
  const createdAt = session.startedAt ?? session.endedAt ?? null;
  const validUntil = createdAt != null ? createdAt + episodeTtlMs : null;
  const rec = makeRecord({
    type: 'episode', scope: 'session', text,
    confidence: 0.7, provenance: 'legacy:session',
    projectId: typeof session.projectId === 'string' ? session.projectId : null,
    createdAt, validUntil,
    meta: { legacyId: session.id ?? null },
  }, skip);
  if (rec) records.push(rec);
}

async function collectLegacySources(paths) {
  const sources = { user: null, projects: [], sessions: [], corruptFiles: 0 };

  const user = await readJsonTolerant(paths.userMemoryPath);
  if (user.corrupt) sources.corruptFiles += 1;
  if (user.value) sources.user = user.value;

  for (const name of await listJsonFiles(paths.projectsDir)) {
    const filePath = path.join(paths.projectsDir, name);
    const { value: content, corrupt } = await readJsonTolerant(filePath);
    if (corrupt) {
      sources.corruptFiles += 1;
      continue;
    }
    if (!content) continue;
    if (name.endsWith('.archive.json')) {
      for (const s of Array.isArray(content.sessions) ? content.sessions : []) {
        sources.sessions.push(s);
      }
      continue;
    }
    sources.projects.push({ id: content.id ?? name.replace(/\.json$/, ''), content });
  }

  for (const name of await listJsonFiles(paths.sessionsDir)) {
    const filePath = path.join(paths.sessionsDir, name);
    const { value: content, corrupt } = await readJsonTolerant(filePath);
    if (corrupt) {
      sources.corruptFiles += 1;
      continue;
    }
    if (!content) continue;
    if (name.endsWith('.archive.json') && Array.isArray(content.sessions)) {
      sources.sessions.push(...content.sessions);
    } else {
      sources.sessions.push(content);
    }
  }

  return sources;
}

function hasLegacyContent(sources) {
  return Boolean(sources.user) || sources.projects.length > 0
    || sources.sessions.length > 0 || sources.corruptFiles > 0;
}

async function buildRecords(projectRoot, paths, sources, skip) {
  const config = await loadRuntimeConfig(projectRoot);
  const ttlDays = Number.isFinite(config?.memoryV2?.episodeTtlDays) && config.memoryV2.episodeTtlDays > 0
    ? config.memoryV2.episodeTtlDays
    : 90;
  const episodeTtlMs = ttlDays * DAY_MS;

  const records = [];
  if (sources.user) migrateUserMemory(sources.user, records, skip);
  for (const { id, content } of sources.projects) migrateProjectMemory(content, id, records, skip);
  for (const session of sources.sessions) migrateSession(session, episodeTtlMs, records, skip);
  return records;
}

/**
 * needsMigration(projectRoot) → boolean
 * True when the marker is absent AND legacy memory files exist.
 */
export async function needsMigration(projectRoot) {
  const paths = buildRuntimePaths(projectRoot);
  const markerPath = path.join(paths.memoryV2Dir, MARKER_NAME);
  if (await pathExists(markerPath)) return false;
  const sources = await collectLegacySources(paths);
  return hasLegacyContent(sources);
}

/**
 * runMigration(projectRoot, { dryRun? } = {})
 * → { migrated, skipped, markerPath, backupDir }
 * No-op when the marker exists or no legacy files exist. dryRun reports
 * would-be counts without writing records/marker/backup.
 */
export async function runMigration(projectRoot, { dryRun = false } = {}) {
  const paths = buildRuntimePaths(projectRoot);
  const markerPath = path.join(paths.memoryV2Dir, MARKER_NAME);
  const empty = { migrated: 0, skipped: 0, markerPath, backupDir: null };

  if (await pathExists(markerPath)) return empty;

  const sources = await collectLegacySources(paths);
  if (!hasLegacyContent(sources)) return empty;

  const skip = { count: 0 };
  const records = await buildRecords(projectRoot, paths, sources, skip);
  const skipped = skip.count + sources.corruptFiles;
  if (dryRun) {
    return { migrated: records.length, skipped, markerPath, backupDir: null };
  }

  // Backup-first: copy legacy memory dir (excluding v2 + prior backups) before writing.
  const backupDir = path.join(paths.memoryRoot, `v1-backup-${Date.now()}`);
  const entries = await fs.readdir(paths.memoryRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'v2' || entry.name.startsWith('v1-backup-')) continue;
    const src = path.join(paths.memoryRoot, entry.name);
    const dest = path.join(backupDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(src, dest);
    } else if (entry.isFile()) {
      await fs.mkdir(backupDir, { recursive: true });
      await fs.copyFile(src, dest);
    }
  }

  // Merge into the existing store under the shared lock — never clobber.
  // records.json can already hold records when the marker is absent (a crash
  // between saveRecords and the marker write, or a manual re-run); overwriting
  // it would silently destroy post-migration data.
  // Merge into the existing store through mutateMemory's restore op — the
  // single guarded write entry. Tombstone precedence lives there, so a
  // purged record can never resurrect via re-migration; source_fingerprint
  // dedupe keeps the merge idempotent. A non-ok status (corrupt/disabled/
  // rejected) is fail-closed: surface it as an error rather than writing the
  // marker over a store that never received the records.
  const { mutateMemory } = await import('./mutateMemory.js');
  const restore = await mutateMemory(
    { kind: 'project', projectRoot },
    { op: 'restore', payload: { records } },
  );
  if (restore.status !== 'ok') {
    throw new Error(
      `runMigration: restore rejected — ${restore.status}${restore.reason ? `:${restore.reason}` : ''}`,
    );
  }
  const migrated = restore.added ?? 0;

  const counts = {
    total: records.length,
    skipped,
    byType: records.reduce((acc, r) => ({ ...acc, [r.type]: (acc[r.type] ?? 0) + 1 }), {}),
  };
  await writeJson(markerPath, {
    migratedAt: Date.now(),
    counts,
    backupDir,
  });

  return { migrated, skipped, markerPath, backupDir };
}
