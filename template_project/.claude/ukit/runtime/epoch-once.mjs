// Text that is given in full once per context epoch of a session; later turns only point at it.
// A context epoch is what the model still sees: it ends at compaction, /clear and a new session
// (reinject-context.mjs calls resetEpoch on PreCompact and on every SessionStart except resume) and at an omp
// branch/tree move (the omp bridge). Claude Code has no hook for /rewind, so every short form must carry its own way
// back: the full text is also kept on disk (givenFile) and the short form names that file.
// Fail-open towards MORE text: no session id, unreadable or missing state or text file, or changed text => full text.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PRUNE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
// A long id (omp falls back to the transcript path) keeps its start and gets a hash of the whole id instead of a
// plain cut, so two sessions whose ids share the first 80 characters never share a record.
const keyOf = (sessionId) => {
  const raw = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!raw) return null;
  const safe = raw.replace(/[^A-Za-z0-9_.-]/g, '_');
  return safe.length <= 80 ? safe : `${safe.slice(0, 63)}-${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16)}`;
};
const safeId = (id) => String(id).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
const dirOf = (projectRoot) => path.join(projectRoot, '.ukit', 'storage', 'cache', 'given');
const fileOf = (projectRoot, key) => path.join(dirOf(projectRoot), `${key}.json`);
const textOf = (projectRoot, key, id) => path.join(dirOf(projectRoot), key, `${safeId(id)}.md`);
const hashOf = (text) => crypto.createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 16);

function readGiven(projectRoot, key) {
  try {
    const map = JSON.parse(fs.readFileSync(fileOf(projectRoot, key), 'utf8'));
    return map && typeof map === 'object' && !Array.isArray(map) ? map : null;
  } catch { return null; }
}

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}
const writeGiven = (projectRoot, key, map) => writeAtomic(fileOf(projectRoot, key), JSON.stringify(map));

/** True only when this exact text was given under this id in the current epoch and its full text is still on disk. */
export function wasGiven(projectRoot, sessionId, id, text) {
  const key = keyOf(sessionId);
  if (!key || !id) return false;
  const map = readGiven(projectRoot, key);
  return Boolean(map && map[id] === hashOf(text) && fs.existsSync(textOf(projectRoot, key, id)));
}

/**
 * Record that the text was written to the model. Call only after it was written. `fullText` (default: `text`) is kept
 * on disk so a later short form can name it (givenFile); when it cannot be kept, nothing is recorded.
 */
export function markGiven(projectRoot, sessionId, id, text, fullText = text) {
  const key = keyOf(sessionId);
  if (!key || !id) return;
  try {
    writeAtomic(textOf(projectRoot, key, id), String(fullText ?? ''));
    writeGiven(projectRoot, key, { ...(readGiven(projectRoot, key) || {}), [id]: hashOf(text) });
  } catch { /* next turn gives it in full */ }
}

/** Project-relative path (forward slashes) of the full text a short form points at. */
export function givenFile(sessionId, id) {
  const key = keyOf(sessionId);
  return key && id ? `.ukit/storage/cache/given/${key}/${safeId(id)}.md` : '';
}

/** The record of a session before a hook run, so a run whose output was cut can take its marks back. */
export function snapshotGiven(projectRoot, sessionId) {
  const key = keyOf(sessionId);
  if (!key) return null;
  let raw = null;
  try { raw = fs.readFileSync(fileOf(projectRoot, key), 'utf8'); } catch { raw = null; }
  return { projectRoot, key, raw };
}

/** Put the record back as it was before the run: what the run marked was not shown whole. */
export function restoreGiven(snapshot) {
  if (!snapshot?.key) return;
  const file = fileOf(snapshot.projectRoot, snapshot.key);
  try {
    if (snapshot.raw === null) fs.rmSync(file, { force: true });
    else writeAtomic(file, snapshot.raw);
  } catch {
    try { fs.rmSync(file, { force: true }); } catch { /* the next turn may repeat a pointer; text files stay */ }
  }
}

/** Remove records and texts no session touched for 7 days. Bounded and best effort. */
export function pruneGiven(projectRoot, now = Date.now()) {
  try {
    const dir = dirOf(projectRoot);
    for (const name of fs.readdirSync(dir).slice(0, 500)) {
      const file = path.join(dir, name);
      try {
        if (now - fs.statSync(file).mtimeMs > PRUNE_AFTER_MS) fs.rmSync(file, { recursive: true, force: true });
      } catch { /* next prune */ }
    }
  } catch { /* no given dir yet */ }
}

/** A new context epoch: everything is given in full again. */
export function resetEpoch(projectRoot, sessionId) {
  pruneGiven(projectRoot);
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
