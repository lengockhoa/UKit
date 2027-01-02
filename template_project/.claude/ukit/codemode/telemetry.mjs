// Code Mode diagnostics: allowlisted, redacted, bounded JSONL. Only enumerated fields survive and every string must look like a
// code/identifier (never free text), so program source cannot leak here. Retention (24 h default) and the byte ceiling
// (50 MiB default) are enforced on every emit by stat-ing the few segment files — no index to corrupt.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { redactText } from '../runtime/sensitive-value-scanner.mjs';
import { readCodeModeConfig, storageDir } from './policy.mjs';

export const TELEMETRY_SEGMENT_BYTES = 1024 * 1024;
const CODE = /^[A-Za-z0-9._:/-]{1,64}$/;
const NUMERIC = ['durationMs', 'queueMs', 'toolCalls', 'resultBytes', 'intermediateBytes', 'peakMemory', 'ownedProcesses', 'programBytes', 'validationMs', 'initUs', 'runUs', 'roundTripsSaved'];
const CODES = ['event', 'strategy', 'fallbackCategory', 'cleanupOutcome', 'recoveryOutcome', 'executionId'];
export const TELEMETRY_FIELDS = Object.freeze(['ts', ...CODES, 'sessionHash', 'reasonCodes', ...NUMERIC, 'programSha256']);

export const telemetryDir = (projectRoot) => path.join(storageDir(projectRoot), 'telemetry');

/** Reduce a record to the allowlist; anything else (including program text) is dropped. */
export function sanitizeRecord(record, now = Date.now()) {
  const r = record && typeof record === 'object' ? record : {};
  const out = { ts: now };
  for (const k of CODES) if (typeof r[k] === 'string' && CODE.test(r[k])) out[k] = r[k];
  for (const k of NUMERIC) if (Number.isFinite(r[k]) && r[k] >= 0) out[k] = Math.min(Math.round(r[k]), Number.MAX_SAFE_INTEGER);
  if (Array.isArray(r.reasonCodes)) out.reasonCodes = r.reasonCodes.filter((c) => typeof c === 'string' && CODE.test(c)).slice(0, 16);
  if (typeof r.programSha256 === 'string' && /^[a-f0-9]{16,64}$/.test(r.programSha256)) out.programSha256 = r.programSha256.slice(0, 16);
  if (r.sessionId != null) out.sessionHash = createHash('sha256').update(String(r.sessionId)).digest('hex').slice(0, 12); // never the raw id
  return out;
}

function segments(dir) {
  try {
    return fs.readdirSync(dir).filter((n) => /^t-\d+-\d+\.jsonl$/.test(n)).map((n) => {
      const f = path.join(dir, n); const st = fs.statSync(f);
      return { f, n, size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => a.n.localeCompare(b.n, 'en', { numeric: true }));
  } catch { return []; }
}

/** Drop expired segments, then oldest segments until `incoming` bytes fit under the ceiling. Returns remaining segments. */
function enforce(dir, { now, retentionMs, maxBytes, incoming }) {
  let segs = segments(dir);
  for (const s of segs) if (now - s.mtime > retentionMs) { try { fs.unlinkSync(s.f); } catch { /* gone */ } }
  segs = segs.filter((s) => now - s.mtime <= retentionMs);
  let total = segs.reduce((n, s) => n + s.size, 0);
  while (segs.length > 1 && total + incoming > maxBytes) { const s = segs.shift(); try { fs.unlinkSync(s.f); } catch { /* gone */ } total -= s.size; }
  if (segs.length === 1 && total + incoming > maxBytes) { try { fs.unlinkSync(segs[0].f); } catch { /* gone */ } segs = []; }
  return segs;
}

/** Append one diagnostic record. Never throws. Returns {ok, bytes} or {ok:false, reason}. */
export function emitCodeMode(projectRoot, record, opts = {}) {
  try {
    const cfg = readCodeModeConfig(projectRoot);
    const now = Number.isFinite(opts.now) ? opts.now : Date.now();
    const retentionMs = opts.retentionMs ?? cfg.diagnostics.retentionHours * 3600_000;
    const maxBytes = opts.maxBytes ?? cfg.diagnostics.maxBytes;
    const segBytes = opts.segmentBytes ?? TELEMETRY_SEGMENT_BYTES;
    const line = `${redactText(JSON.stringify(sanitizeRecord(record, now))).text}\n`;
    const bytes = Buffer.byteLength(line);
    if (bytes > maxBytes) return { ok: false, reason: 'too-large' };
    const dir = telemetryDir(projectRoot);
    fs.mkdirSync(dir, { recursive: true });
    const segs = enforce(dir, { now, retentionMs, maxBytes, incoming: bytes });
    const last = segs[segs.length - 1];
    let file = last && last.size + bytes <= segBytes ? last.f : null;
    if (!file) {
      const seq = last ? Number(/^t-(\d+)-/.exec(last.n)?.[1] || 0) + 1 : 1;
      file = path.join(dir, `t-${String(seq).padStart(6, '0')}-${now}.jsonl`);
    }
    fs.appendFileSync(file, line);
    return { ok: true, bytes };
  } catch { return { ok: false, reason: 'io' }; }
}

export function readTelemetry(projectRoot) {
  const out = [];
  for (const s of segments(telemetryDir(projectRoot))) {
    let raw = ''; try { raw = fs.readFileSync(s.f, 'utf8'); } catch { continue; }
    for (const l of raw.split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch { /* torn */ } }
  }
  return out;
}
