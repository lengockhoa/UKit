import path from 'node:path';
import os from 'node:os';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { ensureDir, writeJson, readJsonIfExists } from './fileOps.js';

// M5-S4: install intent journal. Written BEFORE the first mutation of an install/update
// (backup -> write/prune) and removed only after install.json is recorded. A journal still
// on disk at the next run means the previous run was interrupted. Recovery is advisory and
// safe: installs are idempotent, prune stays hash-gated, and a path the journal proves was
// already deleted is never deleted again (an owner-recreated file there is preserved).

export const JOURNAL_SCHEMA_VERSION = 1;
export const journalPathFor = (installMetaPath) =>
  path.join(path.dirname(installMetaPath), 'install.journal.json');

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
    return data && typeof data === 'object' ? data : null;
  } catch {
    // Unreadable journal: treat as interrupted with no details rather than blocking install.
    return { corrupt: true, status: 'in-progress', phase: 'unknown', pruned: [], planned: [] };
  }
}

/** Summarise a leftover journal for the install result; null when the last run completed. */
export function describeInterruption(journal) {
  if (!journal || journal.status === 'complete') return null;
  return {
    interrupted: true,
    phase: journal.phase ?? 'unknown',
    startedAt: journal.startedAt ?? null,
    version: journal.version ?? null,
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

export class InstallJournal {
  constructor(installMetaPath, previous = null) {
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
    await writeJson(this.file, this.state);
    // Test-only fault seam: UKIT_TEST_FAULT_AT=<checkpoint> aborts right after that checkpoint is
    // durable, simulating a kill mid-apply. Checkpoints: intent, apply, prune, pruneIntent,
    // pruneDone, complete. Unset in production, so this is a no-op; ignored outside a disposable (temp-dir) consumer.
    if (checkpoint && process.env.UKIT_TEST_FAULT_AT === checkpoint && isDisposableConsumer(this.file)) {
      throw new Error(`UKIT_TEST_FAULT: interrupted at ${checkpoint}`);
    }
  }

  async begin({ version, planned }) {
    this.state = {
      schemaVersion: JOURNAL_SCHEMA_VERSION,
      status: 'in-progress',
      phase: 'intent',
      startedAt: new Date().toISOString(),
      version,
      planned,
      pruned: [...this.carried], // survives repeated interruptions
    };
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
