// Text that is given in full once per context epoch of a session; later turns only point at it.
// A context epoch is what the model still sees: it ends at compaction, /clear and a new session
// (reinject-context.mjs calls resetEpoch on PreCompact and on every SessionStart except resume).
// Fail-open towards MORE text: no session id, unreadable or missing state, or changed text => give it in full.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const keyOf = (sessionId) => {
  const raw = typeof sessionId === 'string' ? sessionId.trim() : '';
  return raw ? raw.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) : null;
};
const fileOf = (projectRoot, key) => path.join(projectRoot, '.ukit', 'storage', 'cache', 'given', `${key}.json`);
const hashOf = (text) => crypto.createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 16);

function readGiven(projectRoot, key) {
  try {
    const map = JSON.parse(fs.readFileSync(fileOf(projectRoot, key), 'utf8'));
    return map && typeof map === 'object' && !Array.isArray(map) ? map : null;
  } catch { return null; }
}

function writeGiven(projectRoot, key, map) {
  const file = fileOf(projectRoot, key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map));
  fs.renameSync(tmp, file);
}

/** True only when this exact text was given under this id in the current epoch of the session. */
export function wasGiven(projectRoot, sessionId, id, text) {
  const key = keyOf(sessionId);
  if (!key || !id) return false;
  const map = readGiven(projectRoot, key);
  return Boolean(map && map[id] === hashOf(text));
}

/** Record that the text was written to the model. Call only after it was written. */
export function markGiven(projectRoot, sessionId, id, text) {
  const key = keyOf(sessionId);
  if (!key || !id) return;
  try { writeGiven(projectRoot, key, { ...(readGiven(projectRoot, key) || {}), [id]: hashOf(text) }); } catch { /* next turn gives it in full */ }
}

/** A new context epoch: everything is given in full again. */
export function resetEpoch(projectRoot, sessionId) {
  const key = keyOf(sessionId);
  if (!key) return;
  const file = fileOf(projectRoot, key);
  if (!fs.existsSync(file)) return;
  try { writeGiven(projectRoot, key, {}); } catch {
    try { fs.rmSync(file, { force: true }); } catch { /* nothing more to do */ }
  }
}

/** Hook payloads that start a new context epoch for their session. */
export function startsEpoch(hookEvent, source) {
  return hookEvent === 'PreCompact' || (hookEvent === 'SessionStart' && source !== 'resume');
}
