// read-advisory.mjs — C100 O4: advisory note when the SAME unchanged file region is read again.
//
// Evidence (docs/analysis/c100): implementer sessions re-read one file up to 31 times; every
// repeat enlarges the context that is re-billed on all later calls. This module only REMINDS —
// it never blocks, never alters tool output, never touches the verdict.
//
// A read counts as a repeat only when path, mtimeMs, size AND offset/limit all match the previous
// read in the same (session, agent). Any Edit/Write by the agent changes mtime/size, a different
// region has a different offset/limit, so a legitimate re-read is never flagged.
//
// Contract: advisory end-to-end (every failure returns ''), bounded state, metadata only (no file
// content, no raw paths on disk: paths are sha1-hashed), kill switch UKIT_READ_ADVISORY=0.
//
// KNOWN LIMITS (A5 review): (1) emitted as `systemMessage`; on Claude Code that is documented as
// user-visible, model visibility is UNVERIFIED (the model-visible channel is
// hookSpecificOutput.additionalContext, but the chain runner treats any hookSpecificOutput as a
// permission-verdict owner, so it is not used here). omp surfaces hook output in the tool result;
// Codex is not wired. (2) One fingerprint per path: alternating regions A,B,A resets the count.
// (3) Per-session state files are not pruned.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_ENTRIES = 200;
const MAX_STATE_BYTES = 64 * 1024;

function safeName(value) {
  return String(value || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'unknown';
}

function hash12(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);
}

function intOrNull(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

// Emit on the 2nd identical read, then at 4, 8, 16, ... so a loop cannot flood the channel.
function shouldNotify(count) {
  return count >= 2 && (count & (count - 1)) === 0;
}

export function readAdvisoryMessage({ payload, projectRoot, env = process.env } = {}) {
  try {
    if (env.UKIT_READ_ADVISORY === '0') return '';
    if (!payload || payload.tool_name !== 'Read') return '';
    const input = payload.tool_input;
    const rawPath = input && typeof input.file_path === 'string' ? input.file_path : '';
    if (!rawPath || !projectRoot) return '';
    const response = payload.tool_response;
    if (response && (response.isError === true || response.is_error === true)) return '';

    const abs = path.resolve(projectRoot, rawPath);
    const st = fs.statSync(abs);
    if (!st.isFile()) return '';

    const fingerprint = [st.mtimeMs, st.size, intOrNull(input.offset), intOrNull(input.limit), input.pages ?? null].join(':');
    const key = hash12(abs);
    const scope = `${safeName(payload.session_id)}.${safeName(payload.agent_id || 'main')}`;
    const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'read-advisory');
    const file = path.join(dir, `${scope}.json`);

    let state = {};
    try {
      if (fs.statSync(file).size <= MAX_STATE_BYTES) state = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch { state = {}; }
    if (!state || typeof state !== 'object' || Array.isArray(state)) state = {};

    const prev = state[key];
    const count = prev && prev.fp === fingerprint ? prev.count + 1 : 1;
    state[key] = { fp: fingerprint, count, at: Date.now() };

    const keys = Object.keys(state);
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => (state[a].at || 0) - (state[b].at || 0));
      for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete state[k];
    }
    fs.mkdirSync(dir, { recursive: true });
    // temp + rename: parallel Reads must never leave a torn state file.
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, file);

    if (!shouldNotify(count)) return '';
    const name = path.basename(abs);
    return `UKit read-advisory: ${name} was read ${count}x unchanged (same region) in this session — reuse the earlier read instead of re-reading.`;
  } catch {
    return '';
  }
}
