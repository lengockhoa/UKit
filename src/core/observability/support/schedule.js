/**
 * schedule.js (TASK-012) — automatic support-projection scheduling. Gates, each with its own typed skip reason:
 *   1. no_project_root   2. stage_off (still delegates to projectSupport so owned material is scrubbed)
 *   3. min_interval: the stamp last-projection.json holds the last SUCCESSFUL projection; config can lengthen the gap,
 *      never below 15 min; a missing/corrupt stamp means refresh once
 *   4. evidence_unchanged: the previous view is reused while evidence, rules and the view on disk are identical (≤ 24 h)
 *   5. projectSupport: 'written' re-stamps; degraded/skipped is reported as skipped, never promoted to an error
 * Queued recorder records are flushed with a bounded deadline first; a flush failure is never an exception.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { writeFileAtomic } from '../../fileOps.js';
import { resolveStage } from '../emit/config.js';
import { CRASH_DIR_NAME } from '../emit/crash.js';
import { resolveSeamConfig } from '../rollout.js';
import { listSegments } from '../segments/internal.js';
import { REDACTION_VERSION } from '../privacy/allowlist.js';
import { resolveSupportDir } from './paths.js';
import { DEFAULT_CAPS, SUPPORT_FORMAT, projectDirName, projectSupport } from './projector.js';

export const MIN_PROJECTION_INTERVAL_MS = 15 * 60 * 1000;
// Unchanged evidence is reused past the interval, but not forever: the view drops records older than its age cap, so it
// is rebuilt at least daily even when nothing new was recorded.
export const MAX_EVIDENCE_REUSE_MS = 24 * 60 * 60 * 1000;
export const STAMP_FORMAT = 'ukit-last-projection/1';
const STAMP_FILE_NAME = 'last-projection.json';
const PRE_PROJECTION_FLUSH_DEADLINE_MS = 10_000;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** `<projectRoot>/.ukit/storage/observability/last-projection.json`. */
export function lastProjectionStampPath(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'observability', STAMP_FILE_NAME);
}

/**
 * Effective minimum gap between scheduled writes: the configured override
 * lengthens the interval but never beats the 15min floor; malformed values
 * degrade to the floor itself.
 */
export function projectionMinIntervalMs(config) {
  const node = isPlainObject(config) ? config.observability : undefined;
  const raw = isPlainObject(node) && isPlainObject(node.projector)
    ? node.projector.min_interval_ms
    : undefined;
  const interval = Number.isFinite(raw) && raw > 0 ? raw : MIN_PROJECTION_INTERVAL_MS;
  return Math.max(interval, MIN_PROJECTION_INTERVAL_MS);
}

async function readStamp(stampPath) {
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(stampPath, 'utf8'));
  } catch {
    return null; // missing, corrupt, unreadable — all mean "no stamp"
  }
  if (!isPlainObject(parsed) || !Number.isFinite(parsed.projected_at)) return null;
  return { at: parsed.projected_at, evidenceId: typeof parsed.evidence_id === 'string' ? parsed.evidence_id : null };
}

/**
 * Identity of everything the projection is built from: the segment files (name, size, mtime), the crash reports and the
 * projection rules. null = cannot tell, which never counts as unchanged.
 */
async function evidenceIdentity(segRoot) {
  const listing = await listSegments(segRoot);
  if (!listing.ok || listing.skipped.length > 0) return null;
  try {
    const parts = [SUPPORT_FORMAT, REDACTION_VERSION, JSON.stringify(DEFAULT_CAPS)];
    for (const seg of [...listing.sealed, ...(listing.active ? [listing.active] : [])]) {
      const st = await fs.stat(seg.path);
      parts.push(`${path.basename(seg.path)}:${st.size}:${st.mtimeMs}`);
    }
    const crashDir = path.join(path.dirname(segRoot), CRASH_DIR_NAME);
    const crashes = await fs.readdir(crashDir).catch((err) => { if (err.code === 'ENOENT') return []; throw err; });
    for (const name of crashes.sort()) {
      const st = await fs.stat(path.join(crashDir, name));
      parts.push(`crash:${name}:${st.size}:${st.mtimeMs}`);
    }
    return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
  } catch {
    return null;
  }
}

/** The view written at `projectedAt` is still the one on disk (not deleted, not replaced). */
async function projectionStillPresent(root, projectedAt, opts) {
  try {
    const resolved = await resolveSupportDir({ homeDir: opts.homeDir, env: opts.env, platform: opts.platform });
    if (!resolved.ok) return false;
    const manifest = JSON.parse(await fs.readFile(path.join(resolved.dir, projectDirName(root), 'manifest.json'), 'utf8'));
    return manifest?.format === SUPPORT_FORMAT && manifest.generated_at === new Date(projectedAt).toISOString();
  } catch {
    return false;
  }
}

async function writeStamp(stampPath, stamp) {
  try {
    await fs.mkdir(path.dirname(stampPath), { recursive: true });
    await writeFileAtomic(
      stampPath,
      JSON.stringify({ format: STAMP_FORMAT, ...stamp }) + '\n',
    );
    return true;
  } catch {
    return false; // the stamp is scheduler memory — a write failure skips, never throws
  }
}

/**
 * @param {{ projectRoot?: string, config?: object, recorder?: object,
 *           homeDir?: string|null, env?: object, platform?: string,
 *           now?: number }} opts
 * @returns {Promise<{status:'refreshed'|'skipped', reason?:string}>}
 */
export async function maybeRefreshSupport(opts = {}) {
  const { projectRoot, config } = isPlainObject(opts) ? opts : {};
  if (typeof projectRoot !== 'string' || projectRoot.length === 0) {
    return { status: 'skipped', reason: 'no_project_root' };
  }
  const root = path.resolve(projectRoot);
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();

  // Seam config view: resolveStage(view) is the projector seam's effective
  // stage — below the seam's 'canary' minimum it resolves 'off', which is
  // the value projectSupport already treats as its kill switch.
  const seamConfig = resolveSeamConfig(config, 'projector');
  const seamStage = resolveStage(seamConfig);
  if (seamStage === 'off') {
    try {
      await projectSupport(
        { root: path.join(root, '.ukit', 'storage', 'observability', 'segments') },
        { config: seamConfig, projectRoot: root, homeDir: opts.homeDir, env: opts.env, platform: opts.platform },
      );
    } catch {
      // invalidation is best-effort even on a dead projector path
    }
    return { status: 'skipped', reason: 'stage_off' };
  }

  const stampPath = lastProjectionStampPath(root);
  const last = await readStamp(stampPath);
  const lastAt = last?.at ?? null;
  // A stamp ahead of `now` (clock moved back / bad write) is not a valid
  // "recent projection" — treat it as absent instead of blocking indefinitely.
  if (lastAt !== null && lastAt <= now && now - lastAt < projectionMinIntervalMs(config)) {
    return { status: 'skipped', reason: 'min_interval' };
  }

  // In-process collect lane: drain queued records before the snapshot read
  // so the projection reflects this collect. Bounded — a stuck writer eats
  // only the deadline, never the caller's lifetime.
  const recorder = opts.recorder;
  if (recorder && typeof recorder.flush === 'function') {
    try {
      await recorder.flush({ deadlineMs: PRE_PROJECTION_FLUSH_DEADLINE_MS });
    } catch {
      // degrade: project whatever is already durable
    }
  }

  // Taken before the projection reads the store: a record landing during the read makes the next call refresh.
  const segRoot = path.join(root, '.ukit', 'storage', 'observability', 'segments');
  const evidenceId = await evidenceIdentity(segRoot);
  if (
    lastAt !== null && lastAt <= now && now - lastAt < MAX_EVIDENCE_REUSE_MS
    && evidenceId !== null && evidenceId === last.evidenceId
    && await projectionStillPresent(root, lastAt, opts)
  ) {
    await writeStamp(stampPath, { projected_at: lastAt, evidence_id: evidenceId, confirmed_at: now });
    return { status: 'skipped', reason: 'evidence_unchanged' };
  }

  let result;
  try {
    result = await projectSupport(
      { root: path.join(root, '.ukit', 'storage', 'observability', 'segments') },
      {
        config: seamConfig,
        projectRoot: root,
        homeDir: opts.homeDir,
        env: opts.env,
        platform: opts.platform,
        now,
      },
    );
  } catch {
    return { status: 'skipped', reason: 'projector_error' };
  }

  if (result && result.status === 'written') {
    const stamped = await writeStamp(stampPath, { projected_at: now, ...(evidenceId ? { evidence_id: evidenceId } : {}) });
    return { status: 'refreshed', projected_at: now, stamped, bytes: result.bytes ?? 0 };
  }
  return { status: 'skipped', reason: (result && result.reason) || 'projection_skipped' };
}
