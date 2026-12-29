// Durable task-to-run ownership. A transcript intent alone is never a binding.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { withAsyncLock } from './async-lock.mjs';

export function provenancePath(projectRoot, runId) {
  const run = String(runId || '').trim();
  const key = run && crypto.createHash('sha256').update(run).digest('hex');
  return key ? path.join(projectRoot, '.ukit', 'storage', 'runs', 'handoff-provenance', `${key}.json`) : null;
}

export function authorityPath(projectRoot, runId) {
  const file = provenancePath(projectRoot, runId);
  return file ? `${file}.authority` : null;
}

function identity(value) {
  return { sessionId: String(value.sessionId), taskInstanceId: String(value.taskInstanceId), routeGeneration: String(value.routeGeneration) };
}

function identityKey(value) { return JSON.stringify(identity(value)); }
function validIdentity(value) {
  return value && ['sessionId', 'taskInstanceId', 'routeGeneration'].every(key => typeof value[key] === 'string' && value[key].length > 0);
}

async function locked(file, callback) {
  const result = await withAsyncLock(file, {}, callback);
  if (!result.ok) throw new Error('handoff authority lock unavailable');
  return result.value;
}

// This protocol requires an fsync-able directory and atomic same-directory
// replacement. Failure is closed; remote filesystems and hardware may still
// offer weaker guarantees than local POSIX filesystems. Windows refuses to flush
// a directory handle at all, so there the synced file plus atomic rename is all
// the platform can give.
const NO_DIRECTORY_SYNC = new Set(['EPERM', 'EISDIR', 'EACCES']);
async function syncDirectory(dir) {
  try {
    const handle = await fs.open(dir, 'r');
    try { await handle.sync(); } finally { await handle.close(); }
  } catch (error) {
    if (process.platform !== 'win32' || !NO_DIRECTORY_SYNC.has(error.code)) throw error;
  }
}
// Volumes without hard links (exFAT/FAT, some network shares) answer with one of these.
const NO_LINK = new Set(['EPERM', 'EISDIR', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL']);
// Publishes tmp as file without overwriting. The rename fallback is safe because every writer of a binding holds the
// authority lock, so nothing can appear between the check and the rename.
async function publishNew(tmp, file) {
  try { await fs.link(tmp, file); }
  catch (error) {
    if (!NO_LINK.has(error.code)) throw error;
    try { await fs.lstat(file); }
    catch (missing) { if (missing.code !== 'ENOENT') throw missing; return fs.rename(tmp, file); }
    throw Object.assign(new Error('handoff binding exists'), { code: 'EEXIST' });
  }
}
async function writeSynced(file, bytes) {
  const handle = await fs.open(file, 'wx', 0o600);
  try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
}
async function commitAuthority(file, record) {
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await writeSynced(tmp, `${JSON.stringify(record)}\n`);
    // Refuse a failing directory sync before committing, rather than silently
    // claiming durability where the platform offers it and it did not work.
    await syncDirectory(path.dirname(file));
    await fs.rename(tmp, file); // sole ownership transfer commit point
    await syncDirectory(path.dirname(file));
  } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
}

async function readAuthority(projectRoot, runId) {
  const bindingFile = provenancePath(projectRoot, runId);
  for (const suffix of ['.transferred', '.active']) {
    try { await fs.access(`${bindingFile}${suffix}`); throw new Error('active resume claim missing or legacy state ambiguous'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const bytes = await fs.readFile(bindingFile);
  const binding = JSON.parse(bytes);
  if (binding.version !== 2 || binding.runId !== runId || !validIdentity(binding)) throw new Error('handoff binding invalid');
  const record = JSON.parse(await fs.readFile(authorityPath(projectRoot, runId), 'utf8'));
  const bindingHash = crypto.createHash('sha256').update(bytes).digest('hex');
  if (record.version !== 1 || record.runId !== runId || record.bindingHash !== bindingHash
    || !Number.isSafeInteger(record.generation) || record.generation < 0 || !validIdentity(record.owner)
    || !Array.isArray(record.history) || record.history.length !== record.generation + 1
    || record.history.some(item => !validIdentity(item))
    || new Set(record.history.map(identityKey)).size !== record.history.length
    || identityKey(record.history[0]) !== identityKey(binding)
    || identityKey(record.history[record.history.length - 1]) !== identityKey(record.owner)) throw new Error('handoff authority invalid');
  return { binding, record };
}

// Only a newly created binding may initialize authority. A missing authority on
// an existing binding is ambiguous, and is never reconstructed from the binding.
export async function bindHandoffRun({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration, cycle = null }) {
  if (!projectRoot || !sessionId || !taskInstanceId || !runId || !routeGeneration) throw new Error('handoff provenance requires project, session, task, run and route generation');
  const file = provenancePath(projectRoot, runId);
  const authority = authorityPath(projectRoot, runId);
  const binding = { version: 2, sessionId: String(sessionId), taskInstanceId: String(taskInstanceId), runId: String(runId), routeGeneration: String(routeGeneration), cycle: cycle == null ? null : String(cycle) };
  await fs.mkdir(path.dirname(file), { recursive: true });
  return locked(authority, () => bindWhileLocked({ projectRoot, runId, binding }));
}

async function bindWhileLocked({ projectRoot, runId, binding }) {
  const file = provenancePath(projectRoot, runId);
  const authority = authorityPath(projectRoot, runId);
  {
    try {
      await fs.access(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      // An authority (including corrupt or unreadable data) without its binding
      // may be a previously committed transfer, never a fresh run.
      for (const candidate of [authority, `${file}.transferred`, `${file}.active`]) {
        try { await fs.lstat(candidate); throw new Error('handoff state exists without binding'); }
        catch (stateError) { if (stateError.code !== 'ENOENT') throw stateError; }
      }
    }
    const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      await writeSynced(tmp, `${JSON.stringify(binding)}\n`);
      try { await publishNew(tmp, file); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const existing = JSON.parse(await fs.readFile(file, 'utf8'));
        if (JSON.stringify(existing) !== JSON.stringify(binding)) throw new Error('handoff provenance conflict');
        const current = await readAuthority(projectRoot, runId);
        if (identityKey(current.record.owner) !== identityKey(binding)) throw new Error('handoff binding no longer owns run');
        return existing;
      }
      await syncDirectory(path.dirname(file));
      const bytes = await fs.readFile(file);
      const owner = identity(binding);
      await commitAuthority(authority, { version: 1, runId, bindingHash: crypto.createHash('sha256').update(bytes).digest('hex'), generation: 0, owner, history: [owner] });
      return binding;
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {});
      // A crash or failure after binding creation deliberately leaves an
      // unowned, ambiguous binding; never recreate authority on retry.
    }
  }
}

// Legacy claim paths remain readable for diagnostics only, never as authority.
export function resumeClaimPath(projectRoot, { runId, sessionId, taskInstanceId, routeGeneration }) {
  const key = crypto.createHash('sha256').update(JSON.stringify([runId, sessionId, taskInstanceId, routeGeneration])).digest('hex');
  return path.join(projectRoot, '.ukit/storage/runs/handoff-resume-claims', `${key}.json`);
}

export async function currentHandoffRecovery({ projectRoot, sessionId, runId }) {
  if (!projectRoot || !sessionId || !runId) throw new Error('recovery requires complete identity');
  return locked(authorityPath(projectRoot, runId), async () => {
    const { record } = await readAuthority(projectRoot, runId);
    if (record.owner.sessionId !== sessionId) throw new Error('recovery authority mismatch');
    return { ...record.owner, generation: record.generation };
  });
}

export async function withHandoffRecovery({ projectRoot, sessionId, runId, generation }, callback) {
  if (!projectRoot || !sessionId || !runId || !Number.isSafeInteger(generation) || generation < 0) throw new Error('recovery requires complete identity');
  return locked(authorityPath(projectRoot, runId), async () => {
    const { record } = await readAuthority(projectRoot, runId);
    if (record.owner.sessionId !== sessionId || record.generation !== generation) throw new Error('recovery authority mismatch');
    return callback({ ...record.owner, generation: record.generation });
  });
}

export async function withHandoffOwner({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration }, callback) {
  return locked(authorityPath(projectRoot, runId), async () => {
    const { record } = await readAuthority(projectRoot, runId);
    if (identityKey(record.owner) !== identityKey({ sessionId, taskInstanceId, routeGeneration })) throw new Error('handoff owner changed');
    return callback();
  });
}

export async function claimHandoffResume({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration }) {
  if (!projectRoot || !sessionId || !taskInstanceId || !runId || !routeGeneration) throw new Error('resume claim requires complete identity');
  return locked(authorityPath(projectRoot, runId), () => claimWhileLocked({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration }));
}

async function claimWhileLocked({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration }) {
  const { record } = await readAuthority(projectRoot, runId);
  const owner = identity({ sessionId, taskInstanceId, routeGeneration });
  const key = identityKey(owner);
  if (key === identityKey(record.owner)) return { version: 1, runId, ...owner, bindingHash: record.bindingHash, generation: record.generation };
  if (record.history.some(item => identityKey(item) === key)) throw new Error('historical handoff generation cannot be replayed');
  if (!Number.isSafeInteger(record.generation + 1)) throw new Error('handoff generation exhausted');
  const next = { ...record, generation: record.generation + 1, owner, history: [...record.history, owner] };
  await commitAuthority(authorityPath(projectRoot, runId), next);
  return { version: 1, runId, ...owner, bindingHash: record.bindingHash, generation: next.generation };
}

// A legacy run is a live cursor with no RunId line (written before ownership authority existed).
// Its identity is the digest of the exact cursor bytes, so the owner names the snapshot they mean and
// any later change to the cursor makes the identity stale instead of silently adopting different state.
export function legacyHandoffRunId(cursorBytes) {
  return `handoff-${crypto.createHash('sha256').update(cursorBytes).digest('hex')}`;
}

export async function describeLegacyHandoffCursor({ runRoot }) {
  let bytes;
  try { bytes = await fs.readFile(path.join(runRoot, 'docs/AI_HANDOFF/RUN.md')); } catch { return null; }
  const text = bytes.toString('utf8');
  if ([...text.matchAll(/^RunId:[ \t]*(\S+)[ \t]*\r?$/gim)].length) return null;
  const phase = /^Phase:[ \t]*(\S+)/im.exec(text)?.[1]?.toLowerCase();
  if (phase === 'done' || !/^Command:/m.test(text)) return null;
  return { runId: legacyHandoffRunId(bytes) };
}

async function stampLegacyCursor({ cursorFile, snapshot, runId }) {
  const current = await fs.readFile(cursorFile);
  if (!current.equals(snapshot)) throw new Error('legacy cursor changed before RunId stamp');
  const text = snapshot.toString('utf8');
  const line = /^Command:[^\r\n]*(\r?\n)/m.exec(text);
  if (!line) throw new Error('legacy cursor has no Command line');
  const at = line.index + line[0].length;
  const next = `${text.slice(0, at)}RunId: ${runId}${line[1]}${text.slice(at)}`;
  const mode = (await fs.stat(cursorFile)).mode & 0o777;
  const tmp = `${cursorFile}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await writeSynced(tmp, next);
    await fs.chmod(tmp, mode);
    if (!(await fs.readFile(cursorFile)).equals(snapshot)) throw new Error('legacy cursor changed before RunId stamp');
    await fs.rename(tmp, cursorFile);
    await syncDirectory(path.dirname(cursorFile));
  } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
  if ((await fs.readFile(cursorFile, 'utf8')) !== next) throw new Error('legacy cursor stamp verification failed');
}

// Owner-invoked adoption of a legacy cursor. Never called from session start, Stop or any model-driven path.
// Authority is created by the same bindHandoffRun protocol (no second authority); the cursor stamp comes
// after the commit point. A crash in between leaves an owned run whose cursor is still the unstamped
// snapshot: only the same session may re-invoke, which finishes the stamp (re-claiming if its task changed).
export async function adoptLegacyHandoffRun({ projectRoot, runRoot = projectRoot, sessionId, taskInstanceId, routeGeneration, runId }) {
  if (!projectRoot || !sessionId || !taskInstanceId || !routeGeneration || !/^handoff-[a-f0-9]{64}$/.test(String(runId))) throw new Error('legacy adoption requires complete identity');
  const cursorFile = path.join(runRoot, 'docs/AI_HANDOFF/RUN.md');
  const file = provenancePath(projectRoot, runId);
  const authority = authorityPath(projectRoot, runId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  return locked(authority, async () => {
    const snapshot = await fs.readFile(cursorFile);
    const text = snapshot.toString('utf8');
    if (legacyHandoffRunId(snapshot) !== runId) throw new Error('legacy cursor changed since the run was identified');
    if ([...text.matchAll(/^RunId:[ \t]*(\S+)[ \t]*\r?$/gim)].length) throw new Error('cursor already carries a RunId; this is not a legacy run');
    if (/^Phase:[ \t]*done\b/im.test(text)) throw new Error('a completed run cannot be adopted');
    if (!/^Command:/m.test(text)) throw new Error('legacy cursor has no Command line');
    let present = false;
    for (const candidate of [file, authority, `${file}.transferred`, `${file}.active`]) {
      try { await fs.lstat(candidate); present = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!present) {
      await bindWhileLocked({ projectRoot, runId, binding: { version: 2, sessionId: String(sessionId), taskInstanceId: String(taskInstanceId), runId, routeGeneration: String(routeGeneration), cycle: null } });
    } else {
      // Interrupted adoption by this same session, or an owned/ambiguous run: only the former may continue.
      let record;
      try { ({ record } = await readAuthority(projectRoot, runId)); } catch { throw new Error('run has ambiguous or invalid ownership state; adoption refused'); }
      if (record.owner.sessionId !== String(sessionId)) throw new Error('run already has another owner; adoption refused');
      await claimWhileLocked({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration });
    }
    await stampLegacyCursor({ cursorFile, snapshot, runId });
    return { runId, ...(await readAuthority(projectRoot, runId)).record.owner };
  });
}

export async function resolveCursorApplicability({ projectRoot, runRoot = projectRoot, sessionId }) {
  if (!projectRoot) return { status: 'UNKNOWN', reason: 'missing project or session identity' };
  let text;
  try { text = await fs.readFile(path.join(runRoot, 'docs/AI_HANDOFF/RUN.md'), 'utf8'); }
  catch (error) { return { status: 'UNKNOWN', reason: error.code === 'ENOENT' ? 'run cursor absent' : 'run cursor unreadable' }; }
  if (!sessionId) return { status: 'UNKNOWN', reason: 'missing project or session identity' };
  const safeSession = String(sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  let route;
  try { route = JSON.parse(await fs.readFile(path.join(projectRoot, '.ukit/storage/cache/route-state', `${safeSession}.json`), 'utf8')); }
  catch { return { status: 'UNKNOWN', reason: 'route identity unavailable' }; }
  if (route?.routePublicationIncomplete || route?.sessionId !== sessionId || !route.taskInstanceId || !route.routeGeneration) return { status: 'UNKNOWN', reason: 'route identity unavailable or foreign' };
  const ids = [...text.matchAll(/^RunId:[ \t]*(\S+)[ \t]*\r?$/gim)];
  // A legacy cursor (no RunId at all) has no authority record, so nobody can own it until an
  // explicit --adopt-legacy-run stamps one. A session whose published route carries no handoff
  // binding provably never claimed a run: it is an ordinary session beside a stale cursor, not an
  // unproven owner. Reporting UNKNOWN there marked EVERY stop of the project BLOCKED (telemetry:
  // ~2500 advisories, one project 800+). A bound route or a duplicated RunId stays UNKNOWN.
  if (ids.length === 0 && !route.handoffRunId) return { status: 'NOT_OWNED', reason: 'legacy cursor without RunId; this session holds no handoff binding' };
  if (ids.length !== 1) return { status: 'UNKNOWN', reason: 'run cursor identity unavailable' };
  const runId = ids[0][1];
  const applicability = await resolveHandoffApplicability({ projectRoot, sessionId, taskInstanceId: route.taskInstanceId, routeGeneration: route.routeGeneration, runId });
  if (route.handoffRunId !== runId) return applicability.status === 'NOT_OWNED' ? applicability : { status: 'UNKNOWN', reason: 'route and cursor run identity not reconciled' };
  return applicability;
}

export async function resolveHandoffApplicability({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration, cycle = null }) {
  if (!projectRoot || !sessionId || !taskInstanceId || !runId || !routeGeneration) return { status: 'UNKNOWN', reason: 'missing task, run or route identity' };
  try {
    const { binding, record } = await readAuthority(projectRoot, runId);
    if (cycle != null && binding.cycle !== String(cycle)) return { status: 'NOT_OWNED', reason: 'cycle differs' };
    if (identityKey(record.owner) !== identityKey({ sessionId, taskInstanceId, routeGeneration })) return { status: 'NOT_OWNED', reason: 'another generation owns the run' };
    const claim = record.generation ? { version: 1, runId, ...record.owner, bindingHash: record.bindingHash, generation: record.generation } : undefined;
    return { status: 'OWNED', binding, ...(claim ? { claim } : {}), generation: record.generation };
  } catch { return { status: 'UNKNOWN', reason: 'handoff authority or binding unavailable or invalid' }; }
}
