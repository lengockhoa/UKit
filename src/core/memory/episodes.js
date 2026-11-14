// episodes.js — session episode records from exec-ledgers (SPEC §7b).
//
// One episode per exec-ledger file, keyed (and deduped) by the ledger file
// name. Shared by `ukit memory episode` (single session) and the self-improve
// cycle (backfill every idle ledger), so the record shape has one owner.
//
// Engine-agnostic by construction: the self-improve backfill walks the ledger
// directory instead of trusting a stop event's session id — omp's
// `session_stop` id and the session key its tool events write under can
// differ, and Codex has no stop event at all.

import fs from 'node:fs/promises';
import path from 'node:path';

import { loadRecords } from './storeV2.js';
import { mutateMemory } from './mutateMemory.js';
import { redactWritePayload } from './writeGuard.js';
import { detectProjectContext } from '../../context/detectProjectContext.js';
import { listLedgerFiles, LEDGER_DIR_REL } from '../../diagnostics/ledgerFiles.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Mirrors execution-ledger.mjs safeSegment — src/ cannot import the runtime
// module, so the segment rule is duplicated deliberately.
export function safeSegment(value) {
  return String(value || 'default')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96) || 'default';
}

async function readJsonIfExists(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

// Resolution order: explicit session id → most-recent ledger.
export async function resolveLedger(projectRoot, sessionId) {
  const dir = path.join(projectRoot, LEDGER_DIR_REL);
  if (sessionId) {
    const file = `${safeSegment(sessionId)}.json`;
    const ledger = await readJsonIfExists(path.join(dir, file));
    return { ledger, ledgerKey: file };
  }
  const [name] = await listLedgerFiles(dir, 1);
  if (!name) return { ledger: null, ledgerKey: null };
  return { ledger: await readJsonIfExists(path.join(dir, name)), ledgerKey: name };
}

// Template shape of the pre-3.5.1 content-free episode text. The archive
// migration (episodeArchive.js) detects stubs by this shape, not by age.
export const LEGACY_EPISODE_TEXT_RE = /^Session .+: (?:writeOk|writeFail), verify=(?:ok|fail|not-run), \d+ receipts, last command /;

const PROMPT_MAX = 240;
const FILES_MAX = 6;
const LINE_MAX = 160;

const oneLine = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export async function readRouteState(projectRoot, sessionKey) {
  if (!sessionKey) return null;
  return readJsonIfExists(path.join(
    projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safeSegment(sessionKey)}.json`,
  ));
}

// Project-relative path of a written file, or null when it falls outside the
// project (keeps home-directory paths out of the store).
function relativeWritten(projectRoot, file) {
  if (typeof file !== 'string' || !file.trim()) return null;
  const abs = path.isAbsolute(file) ? file : path.join(projectRoot, file);
  const rel = path.relative(projectRoot, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

// Strips a leading `cd <root>;|&&` and rewrites remaining occurrences of the
// absolute project root to `.`, so no machine path lands in the record.
export function normalizeCommand(command, projectRoot) {
  let text = String(command ?? '').trim();
  const root = projectRoot ? String(projectRoot).replace(/[\\/]+$/, '') : '';
  if (root) {
    const esc = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`^cd\\s+(?:"${esc}"|'${esc}'|${esc})\\s*(?:;|&&)\\s*`), '');
    text = text.split(root).join('.');
  }
  return text;
}

/**
 * buildEpisode(ledger, {routeState, projectRoot}) → {text, files, verify,
 * command, unfinished, hasTask} | null. Null = no successful write → no
 * episode. The task text is bounded data from the explicit user prompt,
 * attached only when route-state and ledger agree on taskInstanceId.
 * Transcript content is never read.
 */
export function buildEpisode(ledger, { routeState = null, projectRoot = '' } = {}) {
  if (!ledger || typeof ledger !== 'object') return null;
  const receipts = (Array.isArray(ledger.receipts) ? ledger.receipts : []).filter((r) => r && typeof r === 'object');
  const writes = receipts.filter((r) => r.kind === 'write' && r.success === true);
  if (ledger.writeSucceeded !== true && writes.length === 0) return null;

  const files = [];
  for (const r of writes) {
    const rel = relativeWritten(projectRoot, r.file);
    if (rel && !files.includes(rel)) files.push(rel);
  }
  const verifications = receipts.filter((r) => r.kind === 'verification');
  const lastVerification = verifications.length > 0 ? verifications[verifications.length - 1] : null;
  const command = oneLine(normalizeCommand(lastVerification?.command, projectRoot), LINE_MAX) || null;
  let verify = 'not-run';
  if (ledger.verificationAttempted === true || lastVerification) {
    verify = ledger.verificationSucceeded === true ? 'ok' : 'fail';
  }
  const unfinished = [];
  if (verify === 'not-run') unfinished.push('edits written but not verified');
  if (verify === 'fail') unfinished.push('last verification failed');
  if (ledger.blocker) {
    const b = typeof ledger.blocker === 'string' ? ledger.blocker : (ledger.blocker.reason ?? ledger.blocker.code);
    unfinished.push(`blocker: ${oneLine(b, 80) || 'recorded'}`);
  }

  // A prompt captured on the task itself (ledger.taskPrompt, set when the task's ledger
  // was created) is authoritative. Route-state only holds the LATEST prompt, so it is a
  // fallback that must prove the same taskInstanceId on both sides.
  const provenMatch = routeState && ledger.taskInstanceId && routeState.taskInstanceId
    && routeState.taskInstanceId === ledger.taskInstanceId;
  const legacyMatch = routeState && !ledger.taskInstanceId && !routeState.taskInstanceId;
  const task = oneLine(
    ledger.taskPrompt
      ?? (provenMatch || legacyMatch ? routeState?.routingContext?.lastExplicitUserPromptText : ''),
    PROMPT_MAX,
  );

  const parts = [];
  if (task) parts.push(`Task: ${task}`);
  const shown = files.slice(0, FILES_MAX);
  parts.push(`Wrote: ${shown.length > 0 ? shown.join(', ') : `${writes.length} file(s)`}${files.length > FILES_MAX ? ` (+${files.length - FILES_MAX} more)` : ''}`);
  parts.push(`Verify: ${verify}${command ? ` via ${command}` : ''}`);
  if (unfinished.length > 0) parts.push(`Unfinished: ${unfinished.join('; ')}`);
  return { text: parts.join('. ').slice(0, 900), files, verify, command, unfinished, hasTask: Boolean(task) };
}

export function episodeText(ledger, sessionId, opts = {}) {
  void sessionId;
  return buildEpisode(ledger, opts)?.text ?? null;
}

function ledgerSessionId(ledger, ledgerKey) {
  return ledger.sessionId ?? ledger.sessionKey
    ?? (ledgerKey ? ledgerKey.replace(/\.json$/, '') : 'unknown');
}

// Dedupe identity of one task's episode: session ledger key + taskInstanceId
// (the session key alone when the ledger has no task id).
export function taskKeyOf(ledgerKey, taskInstanceId) {
  return taskInstanceId ? `${ledgerKey}#${taskInstanceId}` : ledgerKey;
}

// Keys already recorded. Legacy records (ledgerKey only, no task id) keep the
// bare ledgerKey so they still dedupe a task-less ledger.
export function recordedEpisodeKeys(records) {
  const keys = new Set();
  for (const r of records) {
    const m = r?.meta;
    if (!m) continue;
    if (m.taskKey) keys.add(m.taskKey);
    else if (m.ledgerKey) keys.add(taskKeyOf(m.ledgerKey, m.taskInstanceId));
  }
  return keys;
}

export const SPOOL_SUFFIX = '.episodes';

async function readSpool(projectRoot, ledgerKey) {
  const list = await readJsonIfExists(path.join(projectRoot, LEDGER_DIR_REL, `${ledgerKey}${SPOOL_SUFFIX}`));
  return Array.isArray(list) ? list.filter((e) => e && typeof e === 'object' && e.taskInstanceId) : [];
}

// Writes the episodes for one ledger file: one per spooled outgoing task, then the
// ledger's current task. Returns the status of the CURRENT task's episode
//   { status: 'recorded', id, sessionId } | { status: 'duplicate' }
//   | { status: 'empty' } (no successful write → no episode)
//   | { status: 'rejected', result } | { status: 'failed', reason }
// plus `spooled` = number of spooled tasks newly recorded.
// `existingKeys` (Set from recordedEpisodeKeys) skips the store read when batching.
export async function writeEpisode(projectRoot, opts = {}) {
  const { ledger, ledgerKey, existingKeys } = opts;
  const keys = existingKeys ?? recordedEpisodeKeys(await loadRecords(projectRoot, { homeDir: opts.homeDir }));
  let spooled = 0;
  for (const entry of await readSpool(projectRoot, ledgerKey)) {
    if (entry.taskInstanceId === ledger?.taskInstanceId) continue;
    const res = await writeTaskEpisode(projectRoot, { ...opts, ledger: entry, existingKeys: keys });
    if (res.status === 'recorded') spooled += 1;
  }
  const res = await writeTaskEpisode(projectRoot, { ...opts, existingKeys: keys });
  return { ...res, spooled };
}

async function writeTaskEpisode(projectRoot, {
  ledger,
  ledgerKey,
  config,
  homeDir,
  projectId,
  existingKeys,
} = {}) {
  const sessionId = ledgerSessionId(ledger, ledgerKey);
  const taskKey = taskKeyOf(ledgerKey, ledger?.taskInstanceId);
  const keys = existingKeys;
  if (keys.has(taskKey)) return { status: 'duplicate' };

  // A spool entry carries its own prompt; only the live ledger falls back to route-state.
  const routeState = ledger?.taskPrompt !== undefined
    ? null
    : await readRouteState(projectRoot, ledger?.sessionKey ?? ledger?.sessionId ?? sessionId);
  const built = buildEpisode(ledger, { routeState, projectRoot });
  if (!built) return { status: 'empty' };
  const observedAt = Date.now();
  const ev = (kind, locator) => ({
    kind, locator: String(locator).slice(0, 512), observed_at: observedAt, fingerprint: null, trust_tier: 'verified',
  });
  // Prompt text can carry pasted secrets: redact with the shared write guard
  // before the add (mutateMemory's reject-mode guard then sees clean text).
  const { payload: guarded } = redactWritePayload({
    text: built.text,
    evidence: [
      ...built.files.slice(0, 6).map((f) => ev('file', f)),
      ...(built.command ? [ev('command', built.command)] : []),
      ev('ledger', ledgerKey),
    ],
    meta: { sessionId, ledgerKey, taskKey, taskInstanceId: ledger.taskInstanceId ?? null, verify: built.verify },
  }, { config });
  const ttlDays = Number(config?.memoryV2?.episodeTtlDays) || 90;
  const resolvedProjectId = projectId
    ?? (await detectProjectContext(projectRoot, { homeDir })).project.name;
  // FR-023: the ledger key is the idempotency key — a rerun is a journal
  // 'duplicate' even when the meta.ledgerKey fast path above is bypassed.
  const res = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    {
      op: 'add',
      idempotencyKey: taskKey,
      payload: {
        type: 'episode',
        scope: 'session',
        text: guarded.text,
        evidence: guarded.evidence,
        provenance: 'exec-ledger',
        confidence: 0.6,
        createdBy: 'episode-hook',
        projectId: resolvedProjectId,
        validUntil: Date.now() + ttlDays * DAY_MS,
        meta: guarded.meta,
      },
    },
  );
  if (res.status === 'duplicate') return { status: 'duplicate' };
  if (res.status === 'rejected') return { status: 'rejected', result: res };
  if (res.status !== 'ok') {
    return { status: 'failed', reason: `${res.status}${res.reason ? ` — ${res.reason}` : ''}` };
  }
  keys.add(taskKey);
  return { status: 'recorded', id: res.record.id, sessionId };
}

// Backfills an episode for every ledger that has been idle for `idleMs`
// (so a live session is never summarized mid-flight) and has none yet.
// Bounded by `limit` newest ledgers; never throws.
export async function backfillEpisodes(projectRoot, {
  config,
  homeDir,
  idleMs = 10 * 60 * 1000,
  limit = 50,
  now = Date.now(),
} = {}) {
  const summary = { scanned: 0, recorded: 0, skipped: 0, failed: 0 };
  try {
    if (config?.memoryV2?.enabled === false || config?.learning?.episodes?.autoWrite === false) {
      return { ...summary, reason: 'disabled' };
    }
    const dir = path.join(projectRoot, LEDGER_DIR_REL);
    const names = await listLedgerFiles(dir, limit);
    const existingKeys = recordedEpisodeKeys(await loadRecords(projectRoot, { homeDir }));
    const projectId = (await detectProjectContext(projectRoot, { homeDir })).project.name;
    for (const name of names) {
      summary.scanned += 1;
      let stat;
      try { stat = await fs.stat(path.join(dir, name)); } catch { summary.skipped += 1; continue; }
      if (now - stat.mtimeMs < idleMs) { summary.skipped += 1; continue; }
      const ledger = await readJsonIfExists(path.join(dir, name));
      if (!ledger) { summary.skipped += 1; continue; }
      const res = await writeEpisode(projectRoot, {
        ledger, ledgerKey: name, config, homeDir, projectId, existingKeys,
      });
      summary.recorded += res.spooled ?? 0;
      if (res.status === 'recorded') summary.recorded += 1;
      else if (res.status === 'duplicate' || res.status === 'empty') summary.skipped += 1;
      else summary.failed += 1;
    }
    // Orphan spools: the ledger file was evicted by the dir sweep but its spool
    // survived. Same dedupe keys, same idle rule (on the spool's mtime).
    let dirNames = [];
    try { dirNames = await fs.readdir(dir); } catch { /* none */ }
    const present = new Set(dirNames);
    for (const spoolName of dirNames) {
      if (!spoolName.endsWith(`.json${SPOOL_SUFFIX}`)) continue;
      const ledgerKey = spoolName.slice(0, -SPOOL_SUFFIX.length);
      if (present.has(ledgerKey)) continue;
      summary.scanned += 1;
      let stat;
      try { stat = await fs.stat(path.join(dir, spoolName)); } catch { summary.skipped += 1; continue; }
      if (now - stat.mtimeMs < idleMs) { summary.skipped += 1; continue; }
      for (const entry of await readSpool(projectRoot, ledgerKey)) {
        const res = await writeTaskEpisode(projectRoot, {
          ledger: entry, ledgerKey, config, homeDir, projectId, existingKeys,
        });
        if (res.status === 'recorded') summary.recorded += 1;
        else if (res.status === 'duplicate' || res.status === 'empty') summary.skipped += 1;
        else summary.failed += 1;
      }
    }
  } catch (error) {
    return { ...summary, reason: error?.message ?? String(error) };
  }
  return summary;
}
