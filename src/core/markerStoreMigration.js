// Migration of the OMP bridge UNKNOWN repeat-marker store (.ukit/storage/cache/omp-bridge-unknown-markers).
// Writers are bridge processes with no registry/lock, so a rewrite is only allowed when the owner attests the old
// writers are stopped AND this tool finds no process with the project as cwd and an unchanged store. Otherwise it
// refuses. Never kills processes, never deletes: the original store is renamed to a quarantine directory.
// Every block marker becomes a sticky release marker (a dead writer's block would only ever release on repeat);
// release markers are kept byte-for-byte, so STOP, session and task isolation (hashed names) are untouched.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const STORE_REL = path.join('.ukit', 'storage', 'cache', 'omp-bridge-unknown-markers');
const NAME = /^([0-9a-f]{64})\.([0-9a-f]{64})\.(block|release)$/;
const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });

export function scanStore(store) {
  const entries = [];
  const invalid = [];
  for (const name of fs.readdirSync(store)) {
    const m = NAME.exec(name);
    let body = null;
    try { body = JSON.parse(fs.readFileSync(path.join(store, name), 'utf8')); } catch { /* invalid */ }
    const ok = m && body && body.v === 2 && typeof body.p === 'string' && Number.isInteger(body.k);
    if (ok) entries.push({ name, kind: m[3], stem: `${m[1]}.${m[2]}`, text: fs.readFileSync(path.join(store, name), 'utf8') });
    else invalid.push(name);
  }
  return { entries, invalid };
}

const PROCESS_LIST_MAX = 64 * 1024 * 1024; // Node stops at 1 MB by default; a busy machine lists more

// Processes (other than this one) whose cwd is inside the project. null = could not be enumerated.
export function liveProjectProcesses(projectRoot) {
  const root = fs.realpathSync(projectRoot);
  const inside = (cwd) => cwd === root || cwd.startsWith(root + path.sep);
  const found = [];
  try {
    if (process.platform === 'linux') {
      for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n) && Number(n) !== process.pid)) {
        try { if (inside(fs.readlinkSync(`/proc/${pid}/cwd`))) found.push(pid); } catch { /* exited or not ours */ }
      }
      return found;
    }
    if (process.platform === 'win32') return null;
    const ps = spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', timeout: 20000, maxBuffer: PROCESS_LIST_MAX });
    if (ps.error || ps.status !== 0) return null;
    for (const line of ps.stdout.split('\n')) {
      const m = /^\s*(\d+)\s+(.*)$/.exec(line);
      if (m && Number(m[1]) !== process.pid && Number(m[1]) !== process.ppid && m[2].includes(root) && !m[2].includes('marker-store')) found.push(m[1]);
    }
    const r = spawnSync('lsof', ['-a', '-d', 'cwd', '-Fpn'], { encoding: 'utf8', timeout: 20000, maxBuffer: PROCESS_LIST_MAX });
    if (r.error || !r.stdout) return null;
    let pid = '';
    for (const line of r.stdout.split('\n')) {
      if (line[0] === 'p') pid = line.slice(1);
      else if (line[0] === 'n' && Number(pid) !== process.pid && Number(pid) !== process.ppid && inside(line.slice(1))) found.push(pid);
    }
    return found;
  } catch { return null; }
}

const fingerprint = (store) => crypto.createHash('sha256').update(fs.readdirSync(store).sort().map((n) => {
  const s = fs.statSync(path.join(store, n));
  return `${n}:${s.size}:${s.mtimeMs}`;
}).join('\n')).digest('hex');

export async function migrateMarkerStore({ projectRoot, apply = false, attestWritersStopped = false, observeMs = 2000, hooks = {} }) {
  const store = path.join(projectRoot, STORE_REL);
  const journal = `${store}.migration.json`;
  const stat = fs.existsSync(store) ? fs.statSync(store) : null;
  let pending = null;
  if (fs.existsSync(journal)) {
    try { pending = JSON.parse(fs.readFileSync(journal, 'utf8')); } catch { /* unreadable below */ }
    if (!pending || typeof pending !== 'object' || typeof pending.id !== 'string') {
      return refuse('migration journal is unreadable or corrupt; nothing was changed, keep the files and contact the maintainer');
    }
  }
  if (!pending && !stat) return { ok: true, status: 'no-store' };
  if (!pending && !stat.isDirectory()) return refuse('marker store path is not a directory');

  const plan = !pending ? scanStore(store) : { entries: [], invalid: [] };
  const blocks = plan.entries.filter((e) => e.kind === 'block').length;
  const summary = { releases: plan.entries.length - blocks, blocks, invalid: plan.invalid.length, tempFiles: plan.invalid.filter((n) => n.includes('.tmp-')).length };
  if (!pending && blocks === 0 && plan.invalid.length === 0) return { ok: true, status: 'already-migrated', ...summary };
  if (!apply) return { ok: true, status: 'plan', ...summary };

  if (!attestWritersStopped) return refuse('owner attestation missing: close every OMP/bridge session that uses this project, then pass --writers-stopped', summary);
  const live = liveProjectProcesses(projectRoot);
  if (live === null) return refuse('cannot verify that no process is using this project on this platform; migration refused (no automatic reclaim)', summary);
  if (live.length) return refuse(`processes still use this project (pids ${live.join(', ')}); close them yourself, UKit never stops processes`, summary);

  const id = pending?.id ?? crypto.randomBytes(6).toString('hex');
  const quarantine = `${store}.migrated-${id}`;
  const fresh = `${store}.new-${id}`;
  const step = (name) => { try { hooks.step?.(name); } catch (e) { e.fromHook = true; throw e; } };

  if (!pending) {
    if (summary.tempFiles) return refuse('writer temp files present (a writer may be active); retry after all sessions are closed', summary);
    const before = fingerprint(store);
    await new Promise((r) => setTimeout(r, observeMs));
    if (fingerprint(store) !== before) return refuse('marker store changed during the observation window; a writer is still active', summary);
    try { fs.mkdirSync(fresh); } catch (error) { return refuse(`cannot create the fresh marker directory (${error.code ?? error.message}); nothing was changed`, summary); }
    // A stem that already has a release keeps it byte-for-byte; its block adds nothing (a release is sticky).
    const released = new Set(plan.entries.filter((e) => e.kind === 'release').map((e) => e.stem));
    for (const e of plan.entries) {
      if (e.kind === 'block' && released.has(e.stem)) continue;
      fs.writeFileSync(path.join(fresh, `${e.stem}.release`), e.text, { flag: 'wx' });
    }
    // Last check before the store is touched: a writer arriving after the observation window aborts the run.
    if (fingerprint(store) !== before) { fs.rmSync(fresh, { recursive: true, force: true }); return refuse('marker store changed just before the swap; a writer is still active', summary); }
    fs.writeFileSync(journal, JSON.stringify({ v: 1, id }), { flag: 'wx' });
  }
  step('journaled');
  // Recovery-safe sequence: quarantine -> fence file at the store path -> unlink fence -> publish new directory.
  // A journal without its fresh directory is only valid after the final rename (quarantine kept, store a directory).
  if (pending && !fs.existsSync(fresh) && !(fs.existsSync(quarantine) && stat?.isDirectory())) return refuse('migration journal has no fresh directory to resume from; nothing was changed, keep the files and contact the maintainer', summary);
  try {
    if (!fs.existsSync(fresh) && fs.existsSync(quarantine)) { fs.rmSync(journal, { force: true }); return { ok: true, status: 'migrated', ...summary, quarantine }; }
    if (fs.existsSync(store) && fs.statSync(store).isDirectory()) { fs.renameSync(store, quarantine); step('quarantined'); }
    if (!fs.existsSync(store)) fs.writeFileSync(store, 'ukit marker store migrating', { flag: 'wx' });
    step('fenced');
    if (fs.statSync(store).isFile()) fs.unlinkSync(store);
    fs.renameSync(fresh, store);
  } catch (error) {
    if (error.fromHook) throw error;
    return refuse(`migration did not complete (${error.code ?? error.message}); rerun the same command to resume, nothing was deleted`, { ...summary, quarantine });
  }
  fs.rmSync(journal, { force: true });
  return { ok: true, status: 'migrated', ...summary, quarantine };
}
