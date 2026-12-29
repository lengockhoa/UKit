import path from 'node:path';
import os from 'node:os';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { ensureDir, writeJson, readJsonIfExists } from './fileOps.js';

// M5-S4: install intent journal. Written BEFORE the first mutation of an install/update
// (backup -> write/prune) and removed only after install.json is recorded. A journal still
// on disk at the next run means the previous run was interrupted. Recovery is advisory and
// safe: installs are idempotent, prune stays hash-gated, and a path the journal proves was
// already deleted is never deleted again (an owner-recreated file there is preserved).

export const JOURNAL_SCHEMA_VERSION = 1;
export const journalPathFor = (installMetaPath) =>
  path.join(path.dirname(installMetaPath), 'install.journal.json');

// What an update's install is about to create, with the bytes it will write. Unlike the journal it survives a
// completed install, because `ukit update` can still fail (and restore the project) after that point.
export const createdPathFor = (installMetaPath) => path.join(path.dirname(installMetaPath), 'update.created.json');

/** Exit code of an install refused because another live run owns this project's managed files. */
export const INSTALL_BUSY_EXIT = 75;
const LOCK_WAIT_MS = 180_000;

/**
 * Who is changing the project: one id per install/update run. `ukit update` hands its own id to the
 * install it starts, so the refresh is recorded as part of that update and not as a separate run.
 */
export function newOperation(env = process.env) {
  const handed = /^(update)-([0-9a-f-]{8,36})$/.exec(env.UKIT_UPDATE_OPERATION ?? '');
  const kind = handed ? 'update' : 'install';
  return { id: handed ? handed[0] : `install-${randomUUID().slice(0, 13)}`, kind, controllerPid: handed ? process.ppid : process.pid, pid: process.pid };
}

const pidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); } catch (error) { return error?.code === 'EPERM'; }
  // In a container whose first process does not collect ended children, a killed run keeps its pid for good. It holds
  // nothing any more: state Z, the field after the parenthesised name, which may itself contain ")".
  if (process.platform !== 'linux') return true;
  try { const stat = fsSync.readFileSync(`/proc/${pid}/stat`, 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z'; } catch { return true; }
};
const describeHolder = (h) => `${h?.operation?.id ?? 'an unidentified run'}${h?.pid ? `, pid ${h.pid}` : ''}`;

/**
 * One install/update at a time per project: two runs used to interleave their writes, prunes and journal.
 * A second run waits for the live holder, then works on the finished state. A lock left by a dead process
 * is taken over. If the lock itself cannot be kept (read-only or odd filesystem) the install still runs.
 */
export async function withInstallLock(installMetaPath, operation, fn, { waitMs = Number(process.env.UKIT_INSTALL_LOCK_WAIT_MS) || LOCK_WAIT_MS, pollMs = 200 } = {}) {
  const file = path.join(path.dirname(installMetaPath), 'install.lock');
  const deadline = Date.now() + waitMs;
  let held = false;
  let made;
  let vanished = 0;
  let told = false;
  let unreadable = 0;
  let stuck = 0;
  for (;;) {
    try {
      made = (await fs.mkdir(path.dirname(file), { recursive: true })) ?? made;
      await fs.writeFile(file, JSON.stringify({ pid: process.pid, operation, startedAt: new Date().toISOString() }), { flag: 'wx' });
      held = true;
      break;
    } catch (error) {
      // ENOENT: a refused install just removed the empty folder between our two calls; make it again.
      if (error?.code === 'ENOENT' && (vanished += 1) < 5) continue;
      if (error?.code !== 'EEXIST') break;
    }
    let holder = null;
    const text = await fs.readFile(file, 'utf8').catch(() => null);
    try { holder = JSON.parse(text); } catch { /* being written or torn */ }
    // An unreadable lock is given time to be written before it counts as abandoned.
    if (holder ? !pidAlive(holder.pid) : (unreadable += 1) > 10) {
      unreadable = 0;
      // One waiter at a time clears it, and only while it is still the dead one: another may already have taken it over.
      const clearing = `${file}.clearing`;
      try {
        await fs.writeFile(clearing, '', { flag: 'wx' });
        try {
          if (await fs.readFile(file, 'utf8').catch(() => null) === text) await fs.rm(file, { force: true });
        } finally { await fs.rm(clearing, { force: true }); }
      } catch (error) {
        if (error?.code !== 'EEXIST' && (stuck += 1) > 5) break;
        const age = await fs.stat(clearing).then((s) => Date.now() - s.mtimeMs, () => 0);
        if (age > 10_000) await fs.rm(clearing, { force: true }).catch(() => {});
        await new Promise((resolve) => { setTimeout(resolve, pollMs); });
      }
      continue;
    }
    if (Date.now() >= deadline) {
      const error = new Error(`another UKit install/update (${describeHolder(holder)}) is still changing this project. Nothing was changed by this run; wait for it to finish, then run \`ukit install\`.`);
      error.exitCode = INSTALL_BUSY_EXIT;
      throw error;
    }
    if (holder && !told) {
      told = true;
      console.log(`[UKit] Waiting for another install/update of this project (${describeHolder(holder)}) to finish.`);
    }
    await new Promise((resolve) => { setTimeout(resolve, pollMs); });
  }
  try {
    return await fn();
  } finally {
    if (held) await fs.rm(file, { force: true }).catch(() => {});
    // A refused install leaves no empty folders of its own behind (rmdir never removes a folder with content).
    for (let dir = path.dirname(file); held && made && dir.startsWith(made); dir = path.dirname(dir)) {
      try { await fs.rmdir(dir); } catch { break; }
    }
  }
}

// The fault seam may only fire in a disposable consumer: a project that lives under the OS temp dir. Anywhere else
// (a real checkout or setup) it is ignored, so an exported UKIT_TEST_FAULT_AT can never interrupt a real update.
export function isDisposableConsumer(file) {
  try {
    const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
    const root = norm(fsSync.realpathSync(os.tmpdir()));
    const real = norm(fsSync.realpathSync(file));
    return real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
  } catch {
    return false;
  }
}

export async function readJournal(installMetaPath) {
  try {
    const data = await readJsonIfExists(journalPathFor(installMetaPath));
    if (!data || typeof data !== 'object') return null;
    // A hand-damaged list must not crash install or uninstall.
    for (const key of ['pruned', 'planned']) if (key in data && !Array.isArray(data[key])) data[key] = [];
    return data;
  } catch {
    // Unreadable journal: treat as interrupted with no details rather than blocking install.
    return { corrupt: true, status: 'in-progress', phase: 'unknown', pruned: [], planned: [] };
  }
}

/** Summarise a leftover journal for the install result; null when the last run completed. */
export function describeInterruption(journal) {
  if (!journal || journal.status === 'complete' || journal.restored) return null;
  return {
    interrupted: true,
    phase: journal.phase ?? 'unknown',
    startedAt: journal.startedAt ?? null,
    version: journal.version ?? null,
    ...(journal.operation ? { operation: journal.operation } : {}),
    plannedWrites: Array.isArray(journal.planned) ? journal.planned.length : 0,
    prunedPaths: (journal.pruned ?? []).filter((e) => e?.done).map((e) => e.p),
  };
}

/**
 * Record a global-CLI rollback in the install journal. Written with a non-interrupted status so it
 * never reads as an interrupted install (describeInterruption ignores 'complete'); the next
 * install overwrites it. Advisory: never throws.
 */
export async function recordGlobalRollback(installMetaPath, { from, to, ok, reason = null }) {
  try {
    const file = journalPathFor(installMetaPath);
    const existing = (await readJsonIfExists(file).catch(() => null)) ?? {};
    await ensureDir(path.dirname(file));
    await writeJson(file, {
      ...existing,
      schemaVersion: JOURNAL_SCHEMA_VERSION,
      status: existing.status === 'in-progress' ? 'in-progress' : 'complete',
      globalRollback: { at: new Date().toISOString(), from, to, ok, reason },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * A rolled-back update put its deleted files back, so its prune records no longer describe the disk: left in place they
 * would make the retry skip those retired files for good. Keep only the records that predate the update. Never throws.
 */
export async function rewindJournalPrunes(installMetaPath, keepPaths = []) {
  try {
    const file = journalPathFor(installMetaPath);
    const data = await readJsonIfExists(file);
    if (!Array.isArray(data?.pruned) || data.pruned.length === 0) return false;
    const keep = new Set(keepPaths);
    await writeJson(file, { ...data, pruned: data.pruned.filter((e) => keep.has(e?.p)) });
    return true;
  } catch {
    return false;
  }
}

/**
 * The refresh this `ukit update` started failed and the project was put back exactly: nothing is half-installed. The
 * record of where it stopped stays, marked `restored` so it no longer reads as an interrupted run.
 * Only a journal written for this process's own child. Never throws.
 */
export async function settleRolledBackJournal(installMetaPath, { controllerPid = process.pid } = {}) {
  try {
    const file = journalPathFor(installMetaPath);
    const data = await readJsonIfExists(file);
    if (data?.status !== 'in-progress' || data.operation?.kind !== 'update' || data.operation.controllerPid !== controllerPid) return false;
    const { ompOwnership, settingsFormat, managed, ...rest } = data; // only an unfinished run needs them
    await writeJson(file, { ...rest, restored: true });
    return true;
  } catch {
    return false;
  }
}

export class InstallJournal {
  constructor(installMetaPath, previous = null) {
    this.interrupted = describeInterruption(previous) ? [...(previous.resumes ?? []), ...(previous.operation ? [previous.operation] : [])] : [];
    this.file = journalPathFor(installMetaPath);
    // Paths a prior interrupted run already unlinked: never unlink them again.
    this.alreadyPruned = new Set(
      (previous?.pruned ?? []).filter((e) => e?.done && typeof e.p === 'string').map((e) => e.p),
    );
    this.carried = (previous?.pruned ?? []).filter((e) => e?.done && typeof e.p === 'string');
    this.state = null;
  }

  async #flush(checkpoint) {
    await ensureDir(path.dirname(this.file));
    // The ownership record holds the owner's config file, which may carry secrets.
    await writeJson(this.file, this.state, this.state.ompOwnership ? { mode: 0o600 } : undefined);
    // Test-only fault seam: UKIT_TEST_FAULT_AT=<checkpoint> aborts right after that checkpoint is
    // durable, simulating a kill mid-apply. Checkpoints: intent, apply, prune, pruneIntent,
    // pruneDone, complete. Unset in production, so this is a no-op; ignored outside a disposable (temp-dir) consumer.
    if (checkpoint && process.env.UKIT_TEST_FAULT_AT === checkpoint && isDisposableConsumer(this.file)) {
      throw new Error(`UKIT_TEST_FAULT: interrupted at ${checkpoint}`);
    }
  }

  async begin({ version, planned, operation = null, provenance = null, created = null, ompOwnership = null, settingsFormat = null, managed = null }) {
    this.state = {
      schemaVersion: JOURNAL_SCHEMA_VERSION,
      status: 'in-progress',
      phase: 'intent',
      startedAt: new Date().toISOString(),
      version,
      operation,
      // Interrupted runs whose work this one finishes, oldest first: their writes stay attributable to them.
      ...(this.interrupted.length ? { resumes: this.interrupted } : {}),
      ...(provenance ? { provenance } : {}),
      ...(ompOwnership ? { ompOwnership } : {}),
      ...(settingsFormat ? { settingsFormat } : {}),
      ...(managed ? { managed } : {}),
      planned,
      pruned: [...this.carried], // survives repeated interruptions
    };
    if (created) {
      await ensureDir(path.dirname(this.file));
      await writeJson(createdPathFor(path.join(path.dirname(this.file), 'install.json')), { startedAt: this.state.startedAt, created });
    }
    await this.#flush('intent');
  }

  async phase(name) {
    if (!this.state) return;
    this.state.phase = name;
    await this.#flush(name);
  }

  /** Intent is persisted before the unlink; `done` is set after. */
  async pruneIntent(p, hash) {
    if (!this.state) return;
    this.state.pruned.push({ p, h: hash ?? null, done: false });
    await this.#flush('pruneIntent');
  }

  async pruneDone(p) {
    if (!this.state) return;
    const entry = this.state.pruned.find((e) => e.p === p);
    if (entry) entry.done = true;
    await this.#flush('pruneDone');
  }

  async complete() {
    if (!this.state) return;
    this.state.status = 'complete';
    this.state.phase = 'complete';
    await this.#flush('complete');
    await fs.rm(this.file, { force: true });
  }
}
