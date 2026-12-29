/**
 * projector.js (TASK-009) — sanitized, atomic `UKit Support` materialized view.
 * Pipeline: stage gate → Documents resolution → collect → validate + sanitize (default-deny) → age cap → pseudonyms →
 * per-trace digest (failures first) → byte cap → anomalies + crash reports → per-file temp-rename (manifest.json last =
 * commit point) → stale owned-file cleanup → prune. Stage 'off' skips AND invalidates this project's own material.
 * Project identity precedence: projectKey > project_key > projectRoot > 'unknown'.
 * Safety invariants:
 *   - Unresolved Documents degrades; nothing is written to a leakier location.
 *   - Symlinks and foreign files are never overwritten, deleted or traversed; a blocked file degrades with a reason.
 *   - Every identifier written is a bundle-local salted pseudonym; raw record/trace/project/session IDs never appear.
 *   - Material produced under an older redaction_version is invalidated and replaced.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { writeFileAtomic } from '../../fileOps.js';
import { ioReason } from '../segments/internal.js';
import { readSegments } from '../segments/readSegments.js';
import { sanitizeForSupport } from '../privacy/sanitizeForSupport.js';
import { REDACTION_VERSION } from '../privacy/allowlist.js';
import { validateSemanticRecord } from '../schema/validate.js';
import { summarizeTrace, METRIC_VERSION } from '../analytics/summary.js';
import { renderTraceDigest } from '../analytics/digest.js';
import { resolveStage } from '../emit/config.js';
import { detectAnomalies } from '../analytics/anomalies.js';
import { readCrashReports } from '../emit/crash.js';
import { resolveSupportDir } from './paths.js';
import { pruneSupportView, isOwnedName } from './retention.js';

export const SUPPORT_FORMAT = 'ukit-support/1';

export const DEFAULT_CAPS = Object.freeze({
  maxBytes: 8 * 1024 * 1024,
  maxAgeMs: 30 * 24 * 60 * 60 * 1000,
  maxDigests: 8,
  maxRecords: 2000,
});

const SUMMARY_TITLE = '# UKit Support — projection summary';
const GENERATED_MAX_BYTES = 16 * 1024 * 1024;
const REQUIRED_FILES = ['README.md', 'SUMMARY.md', 'manifest.json'];
const ID_FIELDS = [
  'record_id',
  'trace_id',
  'span_id',
  'parent_span_id',
  'execution_id',
  'session_id',
  'project_ref',
  'boot_id',
  'writer_id',
];
const IMPORTANCE_RANK = { low: 0, normal: 1, high: 2, critical: 3 };

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/** Bundle-local pseudonym: deterministic within one projection, salted per projection. */
function pseudonymizer(salt) {
  const cache = new Map();
  return (value) => {
    if (typeof value !== 'string' || value.length === 0) return value;
    let pseudo = cache.get(value);
    if (!pseudo) {
      pseudo = `ref-${sha256Hex(`${salt}:${value}`).slice(0, 16)}`;
      cache.set(value, pseudo);
    }
    return pseudo;
  };
}

function pseudonymizeRecord(record, pseudo) {
  const out = { ...record };
  for (const field of ID_FIELDS) {
    if (typeof out[field] === 'string') out[field] = pseudo(out[field]);
  }
  return out;
}

/** The goal a call belongs to leaves the project only as an opaque `ref`; the raw `goal_id` key stays default-denied. */
function goalAsRef(record, pseudo) {
  const goal = record?.payload?.goal_id;
  if (typeof goal !== 'string') return record;
  const { goal_id: _goal, ...payload } = record.payload;
  return { ...record, payload: { ...payload, ref: pseudo(goal) } };
}

function recordRank(record) {
  const imp = IMPORTANCE_RANK[record.importance] ?? 1;
  const name = typeof record.semantic_name === 'string' ? record.semantic_name : '';
  const failure = name.endsWith('.failed') || name.endsWith('.blocked') ? 1 : 0;
  const t = Date.parse(record.wall_time_utc);
  return { failure, imp, t: Number.isNaN(t) ? 0 : t };
}

function compareRecords(a, b) {
  const ra = recordRank(a);
  const rb = recordRank(b);
  return rb.failure - ra.failure || rb.imp - ra.imp || rb.t - ra.t;
}

function renderReadme() {
  return [
    '# UKit Support',
    '',
    'This folder is a sanitized, local-only materialized view of UKit execution',
    'telemetry. It exists so you can inspect what UKit recorded and, if you',
    'choose, zip it and share it with a maintainer for debugging.',
    '',
    '## What is inside',
    '',
    '- `manifest.json` — generation time, redaction version, coverage, caps,',
    '  and sha256 checksums for every file in this folder.',
    '- `SUMMARY.md` — projection summary: record/trace counts, freshness lag,',
    '  and declared coverage gaps.',
    '- `records.jsonl` — sanitized telemetry records: codes, counts, timings,',
    '  statuses only. No prompts, commands, output, feedback, paths, or raw IDs.',
    '- `digest-*.md` — per-trace digests, failures promoted first.',
    '',
    '## Limitations',
    '',
    '- All identifiers are bundle-local pseudonyms; they cannot be joined to',
    '  your project, session, or other exports.',
    '- Telemetry may be incomplete — gaps are declared in SUMMARY.md and the',
    '  manifest coverage section, never hidden.',
    '- Content is bounded by hard caps; oldest/lowest-priority material is',
    '  evicted first.',
    '',
    '## Inspect or delete',
    '',
    'Everything here is plain Markdown/JSON — read it before sharing. You may',
    'delete this folder at any time; UKit recreates it on the next projection.',
    'To disable projection entirely, set `observability.stage` to `off` in the',
    'project runtime config.',
    '',
  ].join('\n');
}

function renderSummary({ generatedAt, lagMs, coverage, caps, traces, anomalies }) {
  const lines = [
    SUMMARY_TITLE,
    '',
    `generated_at: ${generatedAt}`,
    `lag_ms: ${lagMs === null ? 'unknown' : lagMs}`,
    `redaction_version: ${REDACTION_VERSION}`,
    `metric_version: ${METRIC_VERSION}`,
    '',
    '## coverage',
    `records_in: ${coverage.records_in}`,
    `records_projected: ${coverage.records_projected}`,
    `rejected_records: ${coverage.rejected_records}`,
    `expired_records: ${coverage.expired_records}`,
    `truncated_records: ${coverage.truncated_records}`,
    `traces: ${traces.length}`,
    `digests_written: ${coverage.digests_written}`,
    `digests_dropped_by_cap: ${coverage.digests_dropped_by_cap}`,
    `anomalies_detected: ${coverage.anomalies_detected}`,
    `crash_count: ${coverage.crash_count === null ? 'unknown' : coverage.crash_count}`,
  ];
  if (coverage.store) {
    lines.push(
      `store: corrupt_lines=${coverage.store.corrupt_lines} quarantined=${coverage.store.quarantined_segments} partial_tail_bytes=${coverage.store.partial_tail_bytes}`,
    );
  }
  if (coverage.skipped_files.length > 0) {
    lines.push(`skipped_files: ${coverage.skipped_files.join(', ')}`);
  }
  lines.push('', '## caps', `max_bytes: ${caps.maxBytes}`, `max_age_ms: ${caps.maxAgeMs}`, `max_digests: ${caps.maxDigests}`, `max_records: ${caps.maxRecords}`, '');

  // Anomalies: failed digests first (existing promotion), then detector
  // hits (`- anomaly:<kind> <trace-ref>`). Deterministic — detectAnomalies
  // returns sorted records; anomaly counts are declared in coverage above.
  lines.push('## anomalies');
  const anomalyLines = [];
  for (const t of traces) {
    if (t.failed) anomalyLines.push(`- failed:${t.digestName}`);
  }
  for (const a of anomalies) {
    const owner = traces.find((t) => t.traceId === a.trace_id);
    const traceRef = a.trace_id === null ? 'untraced' : a.trace_id;
    anomalyLines.push(`- anomaly:${a.payload.kind} trace=${traceRef}${owner ? ` digest=${owner.digestName}` : ''}`);
  }
  if (anomalyLines.length === 0) anomalyLines.push('- none');
  lines.push(...anomalyLines);
  lines.push('');

  lines.push('## traces');
  for (const t of traces) {
    lines.push(`- ${t.digestName} failed=${t.failed} spans=${t.summary.coverage.spans} telemetry_complete=${t.summary.telemetry_complete}`);
  }
  lines.push('');
  return lines.join('\n');
}

function buildManifest({ generatedAt, pseudonym, coverage, caps, files, projectIdSource }) {
  const fileEntries = {};
  for (const [name, content] of Object.entries(files)) {
    if (name === 'manifest.json') continue;
    const buf = Buffer.from(content, 'utf8');
    fileEntries[name] = { sha256: `sha256:${sha256Hex(buf)}`, bytes: buf.length };
  }
  return {
    format: SUPPORT_FORMAT,
    generated_at: generatedAt,
    redaction_version: REDACTION_VERSION,
    metric_version: METRIC_VERSION,
    project_ref_pseudonym: pseudonym,
    coverage,
    caps,
    project_id_source: projectIdSource,
    files: fileEntries,
  };
}

async function collectRecords(snapshot, coverage) {
  if (Array.isArray(snapshot.records)) return snapshot.records;
  if (typeof snapshot.root === 'string' && snapshot.root.length > 0) {
    const out = [];
    const stream = readSegments(snapshot.root, snapshot.read || {});
    for await (const record of stream) out.push(record);
    coverage.store = stream.coverage;
    return out;
  }
  return [];
}

/**
 * Project-key precedence (TASK-001 / G4-FR05):
 *   options.projectKey > snapshot.project_key > options.projectRoot > 'unknown'
 * The literal 'unknown' key is never a repo basename — identity is the key,
 * never the pathname.
 */
function projectKeyFor(snapshot, options) {
  if (typeof options.projectKey === 'string' && options.projectKey.length > 0) {
    return { key: options.projectKey, source: 'project_key' };
  }
  if (typeof snapshot.project_key === 'string' && snapshot.project_key.length > 0) {
    return { key: snapshot.project_key, source: 'project_key' };
  }
  if (typeof options.projectRoot === 'string' && options.projectRoot.length > 0) {
    return { key: options.projectRoot, source: 'project_root' };
  }
  return { key: 'unknown', source: 'unknown' };
}

// True when the file at a static owned name carries what this projector writes there. It keeps a view that no
// manifest lists (an interrupted first projection, a deleted manifest) ours, and a user's own file theirs.
async function looksGenerated(target, name) {
  try {
    const st = await fs.promises.lstat(target);
    if (!st.isFile() || st.size > GENERATED_MAX_BYTES) return false;
    const text = await fs.promises.readFile(target, 'utf8');
    if (name === 'README.md') return text === renderReadme();
    if (name === 'SUMMARY.md') return text.startsWith(`${SUMMARY_TITLE}\n`);
    if (name === 'manifest.json') return text.startsWith(`{\n  "format": "${SUPPORT_FORMAT}"`);
    if (name !== 'records.jsonl') return false;
    if (text === '') return true;
    const first = JSON.parse(text.slice(0, text.indexOf('\n')));
    return typeof first.record_id === 'string' && typeof first.semantic_name === 'string';
  } catch {
    return false;
  }
}

// A manifest entry names a file; only its content says it is still ours. An older view's manifest can list a file
// the user wrote, so a listed file counts when it is the bytes that manifest recorded or visibly generated (a run
// that stopped before writing its manifest leaves newer files than the digests).
async function listedIsOurs(target, name, entry) {
  try {
    const st = await fs.promises.lstat(target);
    if (!st.isFile()) return false;
    const buf = await fs.promises.readFile(target);
    if (entry?.sha256 === `sha256:${sha256Hex(buf)}`) return true;
    if (name.startsWith('digest-')) return buf.toString('utf8').startsWith('# trace digest\n');
  } catch {
    return false;
  }
  return looksGenerated(target, name);
}

export function projectDirName(key) {
  return `proj-${sha256Hex(String(key)).slice(0, 12)}`;
}

/**
 * invalidateSupportView(dir) → { ok: true, removed: string[] }
 *                             | { ok: false, reason: string }
 *
 * Removes ONLY material this projector owns: names in a manifest that
 * carries our `format`, plus the retention `isOwnedName` allowlist and the
 * `digest-*` files whose content is a generated digest. Never follows symlinks, never touches foreign
 * files, never removes the directory itself. A missing dir is a clean
 * no-op; a symlinked or non-directory path is a typed refusal.
 */
export async function invalidateSupportView(dir) {
  if (typeof dir !== 'string' || dir.length === 0) {
    return { ok: false, reason: 'invalid_dir' };
  }
  let st;
  try {
    st = await fs.promises.lstat(dir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { ok: true, removed: [] };
    return { ok: false, reason: ioReason(err) };
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    return { ok: false, reason: 'unsupported_file_type' };
  }

  // Manifest-confirmed ownership set (our format only).
  let manifestOwned = null;
  try {
    const prev = JSON.parse(await fs.promises.readFile(path.join(dir, 'manifest.json'), 'utf8'));
    if (isPlainObject(prev) && prev.format === SUPPORT_FORMAT && isPlainObject(prev.files)) {
      manifestOwned = new Map(Object.entries(prev.files));
    }
  } catch {
    manifestOwned = null;
  }

  let entries;
  try {
    entries = await fs.promises.readdir(dir);
  } catch (err) {
    return { ok: false, reason: ioReason(err) };
  }

  const removed = [];
  for (const name of entries) {
    const owned =
      (manifestOwned !== null && (name === 'manifest.json'
        || (manifestOwned.has(name) && await listedIsOurs(path.join(dir, name), name, manifestOwned.get(name))))) ||
      (name.startsWith('digest-') && await listedIsOurs(path.join(dir, name), name)) ||
      (isOwnedName(name) && await looksGenerated(path.join(dir, name), name));
    if (!owned) continue;
    let target;
    try {
      target = await fs.promises.lstat(path.join(dir, name));
    } catch {
      continue;
    }
    // regular files only — a symlink or directory at an owned name is not
    // ours to unlink (never traverse, never rm -r).
    if (!target.isFile()) continue;
    try {
      await fs.promises.rm(path.join(dir, name), { force: true });
      removed.push(name);
    } catch {
      // already gone — best effort
    }
  }
  return { ok: true, removed };
}
/**
 * @param {object} snapshot
 * @param {object} [options]
 * @returns {Promise<{ status: string, reason?: string, bytes: number }>}
 */
export async function projectSupport(snapshot = {}, options = {}) {
  const none = { status: 'skipped', bytes: 0 };
  const snap = isPlainObject(snapshot) ? snapshot : {};
  const { key: projectKey, source: projectIdSource } = projectKeyFor(snap, options);
  const stageOff = resolveStage(options.config) === 'off';

  const resolved = await resolveSupportDir({
    homeDir: options.homeDir,
    env: options.env,
    platform: options.platform,
  });

  if (stageOff) {
    // Kill switch: previously-owned support material for this project must
    // not survive the switch. Best-effort — never blocks, never touches
    // foreign files, skips silently when Documents cannot resolve.
    if (resolved.ok) {
      try {
        await invalidateSupportView(path.join(resolved.dir, projectDirName(projectKey)));
      } catch {
        // invalidation is best-effort; the skip result is unchanged
      }
    }
    return { ...none, reason: 'stage_off' };
  }

  if (!resolved.ok) {
    return { status: 'degraded', reason: resolved.reason, bytes: 0 };
  }

  // The support path itself must be a real directory — never a symlink,
  // never a foreign file. Missing is fine; we create it.
  try {
    const st = await fs.promises.lstat(resolved.dir);
    if (st.isSymbolicLink()) {
      return { ...none, reason: 'support_path_symlink' };
    }
    if (!st.isDirectory()) {
      return { ...none, reason: 'support_path_not_directory' };
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      return { status: 'degraded', reason: ioReason(err), bytes: 0 };
    }
  }

  // Per-project isolation: this project's material lives in its own
  // proj-<sha256(key).slice(0,12)> subdirectory so alternating projections
  // from sibling projects never share or clobber a manifest.
  const dir = path.join(resolved.dir, projectDirName(projectKey));
  try {
    const st = await fs.promises.lstat(dir);
    if (st.isSymbolicLink()) {
      return { ...none, reason: 'support_path_symlink' };
    }
    if (!st.isDirectory()) {
      return { ...none, reason: 'support_path_not_directory' };
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      return { status: 'degraded', reason: ioReason(err), bytes: 0 };
    }
  }

  const caps = { ...DEFAULT_CAPS, ...(isPlainObject(options.caps) ? options.caps : {}) };
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const generatedAt = new Date(now).toISOString();

  const coverage = {
    records_in: 0,
    records_projected: 0,
    rejected_records: 0,
    expired_records: 0,
    truncated_records: 0,
    digests_written: 0,
    digests_dropped_by_cap: 0,
    anomalies_detected: 0,
    // null until readCrashReports resolves — unknown is declared, never 0.
    crash_count: null,
    skipped_files: [],
    store: null,
  };

  // Crash reports live beside the canonical segment root (<observability>/crashes); when the
  // snapshot is record-array-only the crash state is honestly unknown.
  if (typeof snap.root === 'string' && snap.root.length > 0) {
    const crashRead = readCrashReports(path.dirname(path.resolve(snap.root)));
    if (crashRead.ok) coverage.crash_count = crashRead.crashes.length;
  }

  // --- collect + double-gate ---
  const raw = await collectRecords(snap, coverage);
  coverage.records_in = raw.length;

  // bundle-local pseudonyms (raw IDs never reach written bytes)
  const salt = crypto.randomBytes(16).toString('hex');
  const pseudo = pseudonymizer(salt);

  const kept = [];
  for (const rawRecord of raw) {
    const record = goalAsRef(rawRecord, pseudo);
    const valid = validateSemanticRecord(record);
    if (!valid.ok) {
      coverage.rejected_records += 1;
      continue;
    }
    const gate = sanitizeForSupport(record);
    if (!gate.ok) {
      coverage.rejected_records += 1;
      continue;
    }
    const t = Date.parse(gate.record.wall_time_utc);
    if (Number.isFinite(t) && now - t > caps.maxAgeMs) {
      coverage.expired_records += 1;
      continue;
    }
    kept.push(gate.record);
  }

  // Important errors ahead of noisy traces; record cap drops the tail.
  kept.sort(compareRecords);
  if (kept.length > caps.maxRecords) {
    coverage.truncated_records += kept.length - caps.maxRecords;
    kept.length = caps.maxRecords;
  }

  const projected = kept.map((r) => pseudonymizeRecord(r, pseudo));
  coverage.records_projected = projected.length;

  const projectRef =
    typeof snap.project_ref === 'string' && snap.project_ref.length > 0
      ? snap.project_ref
      : (kept.find((r) => typeof r.project_ref === 'string') || {}).project_ref;
  const projectPseudonym = projectRef
    ? `proj-${sha256Hex(`${salt}:project:${projectRef}`).slice(0, 16)}`
    : 'proj-unknown';

  // --- per-trace summaries, failure-promoted ---
  const byTrace = new Map();
  for (const record of projected) {
    const key = typeof record.trace_id === 'string' ? record.trace_id : null;
    if (!byTrace.has(key)) byTrace.set(key, []);
    byTrace.get(key).push(record);
  }
  const traces = [];
  for (const [traceId, records] of byTrace) {
    const summary = summarizeTrace(records);
    const failed =
      (summary.retries && summary.retries.failed_spans > 0) ||
      records.some((r) => typeof r.semantic_name === 'string' && (r.semantic_name.endsWith('.failed') || r.semantic_name.endsWith('.blocked')));
    const maxImp = records.reduce((m, r) => Math.max(m, IMPORTANCE_RANK[r.importance] ?? 1), 0);
    const latest = records.reduce((m, r) => {
      const t = Date.parse(r.wall_time_utc);
      return Number.isNaN(t) ? m : Math.max(m, t);
    }, 0);
    const digestName = `digest-${traceId ? traceId.slice(4) : 'untraced'}.md`;
    traces.push({ traceId, records, summary, failed, maxImp, latest, digestName });
  }
  traces.sort((a, b) => (b.failed - a.failed) || (b.maxImp - a.maxImp) || (b.latest - a.latest));
  const shown = traces.slice(0, Math.max(0, caps.maxDigests));
  coverage.digests_dropped_by_cap += traces.length - shown.length;

  const latestRecordMs = kept.reduce((m, r) => {
    const t = Date.parse(r.wall_time_utc);
    return Number.isNaN(t) ? m : Math.max(m, t);
  }, 0);
  const lagMs = latestRecordMs > 0 ? Math.max(0, now - latestRecordMs) : null;

  // --- assemble file set under the byte cap ---
  // The fixed set is README + SUMMARY.md + manifest.json: all three are
  // mandatory outputs, so their EXACT bytes are charged against maxBytes
  // before any digest or record line claims budget. records.jsonl is
  // trimmed into whatever remains, with a small wobble reserve covering
  // the byte-count digits the final SUMMARY/manifest render gains.
  const files = {};
  files['README.md'] = renderReadme();
  // Pre-seed so the in-loop manifest already lists a records.jsonl
  // file-table entry — otherwise fixedBytes() under-sizes the manifest by
  // a whole entry (~80B) and the written bundle can exceed maxBytes.
  files['records.jsonl'] = '';
  const recordLines = projected.map((r) => JSON.stringify(r));
  for (const t of shown) {
    files[t.digestName] = renderTraceDigest(t.summary, { records: t.records, coverage: coverage.store });
  }

  // Ownership is settled before anything is rendered: a name we will not write must not be listed in the manifest,
  // or the next run takes the user's file for ours. Ours: listed in the previous manifest, or visibly generated.
  // Only a manifest carrying our format marker confers ownership — a foreign manifest.json must not make foreign
  // files overwritable.
  let prevFiles = null;
  try {
    const prev = JSON.parse(await fs.promises.readFile(path.join(dir, 'manifest.json'), 'utf8'));
    if (isPlainObject(prev) && prev.format === SUPPORT_FORMAT && isPlainObject(prev.files)) {
      prevFiles = new Map(Object.entries(prev.files));
    }
  } catch {
    prevFiles = null;
  }
  const skipped = new Set();
  for (const name of [...Object.keys(files), 'SUMMARY.md', 'manifest.json']) {
    const target = path.join(dir, name);
    let existing = null;
    try {
      existing = await fs.promises.lstat(target);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        return { status: 'degraded', reason: ioReason(err), bytes: 0 };
      }
    }
    if (!existing) continue;
    let owned = false;
    if (existing.isFile() && !existing.isSymbolicLink()) {
      owned = name === 'manifest.json'
        ? prevFiles !== null // a parseable manifest marks the folder as ours
        : prevFiles?.has(name)
          ? await listedIsOurs(target, name, prevFiles.get(name))
          : await looksGenerated(target, name);
    }
    if (!owned) skipped.add(name);
  }
  coverage.skipped_files.push(...skipped);
  const listed = () => Object.fromEntries(Object.entries(files).filter(([name]) => !skipped.has(name)));

  const digestBytes = () => shown.reduce((s, t) => s + Buffer.byteLength(files[t.digestName], 'utf8'), 0);
  const manifestBytes = (manifest) => Buffer.byteLength(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const fixedBytes = () =>
    Buffer.byteLength(files['README.md'], 'utf8') +
    Buffer.byteLength(files['SUMMARY.md'], 'utf8') +
    manifestBytes(files['manifest.json']);

  // Anomaly detection runs on the digest set it renders — every cited
  // trace has a digest the reader can open (no dangling citation).
  // Records are the projected/pseudonymized set, so evidence_refs stay
  // bundle-local. Span-less event-only traces are valid TraceSummaries
  // here — detectAnomalies still runs its event-level detectors on them.
  const renderSummaryCurrent = () => {
    const evidenceRecords = new Map(shown.map((t) => [t.traceId, t.records]));
    const anomalies = detectAnomalies(shown.map((t) => t.summary), { evidenceRecords });
    coverage.anomalies_detected = anomalies.length;
    return renderSummary({ generatedAt, lagMs, coverage, caps, traces: shown, anomalies });
  };

  const renderFixed = () => {
    coverage.digests_written = shown.length;
    files['SUMMARY.md'] = renderSummaryCurrent();
    files['manifest.json'] = buildManifest({ generatedAt, pseudonym: projectPseudonym, coverage, caps, files: listed(), projectIdSource });
  };

  // Drop lowest-ranked digests until the whole fixed set fits the cap.
  // Each drop shrinks SUMMARY.md and the manifest, so they are re-rendered
  // inside the loop rather than sized once against a reserve estimate.
  renderFixed();
  while (shown.length > 0 && fixedBytes() + digestBytes() > caps.maxBytes) {
    const dropped = shown.pop();
    delete files[dropped.digestName];
    coverage.digests_dropped_by_cap += 1;
    renderFixed();
  }

  // records.jsonl takes whatever budget the fixed set + digests leave;
  // tail (lowest-ranked) lines drop first. The final SUMMARY/manifest
  // re-render below can grow by a few bytes (records.jsonl byte count +
  // truncated_records digit width inside their own contents) — the wobble
  // is bounded by RECORDS_WOBBLE_RESERVE and charged up front, so the
  // written bundle never exceeds maxBytes.
  const RECORDS_WOBBLE_RESERVE = 64;
  const recordsBudget = Math.max(0, caps.maxBytes - fixedBytes() - digestBytes() - RECORDS_WOBBLE_RESERVE);
  let used = 0;
  let keptLines = 0;
  for (const line of recordLines) {
    const lineBytes = Buffer.byteLength(line, 'utf8') + 1;
    if (used + lineBytes > recordsBudget) break;
    used += lineBytes;
    keptLines += 1;
  }
  coverage.truncated_records += recordLines.length - keptLines;
  files['records.jsonl'] = keptLines > 0 ? `${recordLines.slice(0, keptLines).join('\n')}\n` : '';

  // Final render at true coverage: SUMMARY declares the real truncated
  // count, manifest carries checksums/sizes at written size.
  files['SUMMARY.md'] = renderSummaryCurrent();
  files['manifest.json'] = `${JSON.stringify(buildManifest({ generatedAt, pseudonym: projectPseudonym, coverage, caps, files: listed(), projectIdSource }), null, 2)}\n`;

  // --- write phase: per-file atomic temp-rename, manifest last ---
  await fs.promises.mkdir(dir, { recursive: true });

  let bytes = 0;
  const requiredBlocked = REQUIRED_FILES.some((name) => skipped.has(name));
  const writeOrder = [...Object.keys(files).filter((n) => n !== 'manifest.json'), 'manifest.json'];
  for (const name of writeOrder) {
    if (skipped.has(name)) continue;
    const target = path.join(dir, name);
    try {
      await writeFileAtomic(target, files[name]);
      bytes += Buffer.byteLength(files[name], 'utf8');
    } catch (err) {
      return { status: 'degraded', reason: ioReason(err), bytes };
    }
  }

  // Stale owned files: listed in the previous manifest but not re-written.
  // Files written above already replaced their older-redaction content.
  if (prevFiles !== null) {
    for (const [name, entry] of prevFiles) {
      if (Object.hasOwn(files, name)) continue;
      if (!isOwnedName(name) && !/^digest-/.test(name)) continue;
      const target = path.join(dir, name);
      try {
        const st = await fs.promises.lstat(target);
        if (!st.isFile() || st.isSymbolicLink() || !await listedIsOurs(target, name, entry)) continue;
        await fs.promises.rm(target, { force: true });
      } catch {
        // already gone or foreign — leave it
      }
    }
  }

  // Best-effort support-view retention (separate from canonical retention).
  try {
    await pruneSupportView(dir, { maxBytes: caps.maxBytes, maxAgeMs: caps.maxAgeMs, now });
  } catch {
    // pruning failure never fails the projection
  }

  if (requiredBlocked) {
    return { status: 'degraded', reason: 'required_file_blocked', bytes };
  }
  return { status: 'written', bytes };
}
