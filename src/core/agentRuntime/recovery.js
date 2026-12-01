/**
 * agentRuntime/recovery.js — decision-first-runtime G2 (DR-04), SPEC §5.
 *
 * Restart reconciliation: replay journals + guarded state on supervisor start
 * and resolve every recorded operation exactly once. The journal is truth;
 * the state file is a cache consulted only for launch metadata the journal
 * cannot carry yet (PID, processStartTime, exitStatus, fencing/lease epochs).
 *
 * Hard invariants (SPEC §5, G2-FR05/06):
 *  - never spawns: a crash cannot produce a second side-effecting action;
 *  - never kills: a PID not provably ours (start-time/lease match) is foreign;
 *  - non-terminal ops with no live owned process → `recovery_required`
 *    (typed code per crash window) — never silently re-spawned or replayed;
 *  - a provably exited process whose terminal event was never committed gets
 *    exactly one terminal append — idempotent on seq (double reconcile = 0);
 *  - stale fencingEpoch → `stale_owner` reject before any durable write.
 *
 * Resolution codes:
 *  'start_unconfirmed'  journal has no start proof — never re-spawn
 *  'orphan_possible'    spawn committed but PID record lost — do not kill
 *  'live_mismatch'      recorded PID live but (pid,startTime) mismatched —
 *                       PID reuse: foreign process, never signal it
 *  'exited_unconfirmed' provably gone/exited without outcome → terminal append
 *                       when exitStatus is known, else recovery_required
 *  'launch_disabled'    kill switch active at restart — zero launches
 *  'stale_owner'        fencingEpoch below recorded owner epoch
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  CONTRACT_VERSION,
  isTerminal,
  validateTransition,
} from './contract.js';
import {
  appendEvent,
  deriveOperationState,
  writeOperationState,
} from './eventStore.js';

const JOURNAL_DIR = 'events';
const STATE_DIR = 'state';
const PRODUCER_VERSION = '3.0.8';

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readJsonSafe(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Enumerate operation ids from both journal and guarded-state dirs. */
async function listOperationIds(runtimeDir) {
  const ids = new Set();
  for (const [sub, ext] of [[JOURNAL_DIR, '.jsonl'], [STATE_DIR, '.json']]) {
    const dir = path.join(runtimeDir, sub);
    let entries;
    try {
      entries = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (name.endsWith(ext)) ids.add(name.slice(0, -ext.length));
    }
  }
  return [...ids].sort();
}

function ownerEpochFor(stateRec, ctx) {
  const epochs = [ctx?.ownerEpoch, stateRec?.fencingEpoch, stateRec?.leaseEpoch]
    .filter((n) => Number.isInteger(n) && n >= 0);
  return epochs.length ? Math.max(...epochs) : 0;
}

function makeEvent(operationId, seq, eventType, safePayload, now) {
  return {
    eventId: `recovery-${operationId}-${seq}`,
    operationId,
    seq,
    eventType,
    observedAt: now(),
    producerVersion: PRODUCER_VERSION,
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload,
  };
}

/**
 * Reconcile all recorded operations once on supervisor start.
 *
 * @param {object} ctx
 * @param {string} ctx.runtimeDir eventStore root (events/, state/)
 * @param {object} [ctx.processTable] `{ pid: { alive, startTime, exitStatus? } }`
 *   injected snapshot — reconcile never probes or signals processes itself
 * @param {number} ctx.fencingEpoch this owner's monotonic epoch
 * @param {number} [ctx.ownerEpoch] epoch floor when state records lack one
 * @param {boolean} [ctx.launchDisabled] kill switch active at restart
 * @param {() => string} [ctx.now] ISO timestamp source (injectable clock)
 * @returns {Promise<{results: Array<{operationId, resolution, code}>}>}
 */
export async function reconcileOwnedOperations(ctx) {
  const runtimeDir = ctx?.runtimeDir;
  if (typeof runtimeDir !== 'string' || runtimeDir === '') {
    throw new TypeError('reconcileOwnedOperations: runtimeDir is required');
  }
  const processTable = ctx?.processTable && typeof ctx.processTable === 'object'
    ? ctx.processTable
    : {};
  const fencingEpoch = Number.isInteger(ctx?.fencingEpoch) ? ctx.fencingEpoch : 0;
  const launchDisabled = ctx?.launchDisabled === true;
  const now = typeof ctx?.now === 'function' ? ctx.now : () => new Date().toISOString();

  const results = [];
  for (const operationId of await listOperationIds(runtimeDir)) {
    try {
      results.push(await reconcileOne({
        runtimeDir,
        operationId,
        processTable,
        fencingEpoch,
        ownerEpoch: undefined,
        launchDisabled,
        ctxOwnerEpoch: ctx?.ownerEpoch,
        now,
      }));
    } catch (err) {
      // W2-B2 follow-on: ids are enumerated from on-disk filenames — a stale
      // entry the store now rejects (e.g. a legacy `..` name) must not abort
      // the whole reconcile; record it skipped and move on.
      results.push({
        operationId,
        resolution: 'skipped',
        code: typeof err?.code === 'string' ? err.code : 'reconcile_error',
      });
    }
  }
  return { results };
}

async function reconcileOne({
  runtimeDir,
  operationId,
  processTable,
  fencingEpoch,
  launchDisabled,
  ctxOwnerEpoch,
  now,
}) {
  const stateRec = await readJsonSafe(path.join(runtimeDir, STATE_DIR, `${operationId}.json`));
  const derived = await deriveOperationState(runtimeDir, operationId);
  const journalState = derived.state; // truth
  const journalHasEvents = derived.lastSeq > 0;
  const stateFileState = typeof stateRec?.state === 'string' ? stateRec.state : null;
  const effectiveState = journalState ?? stateFileState;
  const lastSeq = derived.lastSeq;
  const ownerEpoch = ownerEpochFor(stateRec, { ownerEpoch: ctxOwnerEpoch });
  const fenced = { fencingEpoch, ownerEpoch };

  const result = (resolution, code) => ({ operationId, resolution, code });

  const persistRecovery = async (from, code) => {
    const t = validateTransition(from, 'recovery_required', fenced);
    if (!t.ok) return result('stale_owner', t.code);
    const event = makeEvent(operationId, lastSeq + 1, 'operation.transition', {
      from,
      to: 'recovery_required',
      resolution: 'recovery_required',
      code,
    }, now);
    await appendEvent(runtimeDir, event);
    await writeOperationState(runtimeDir, operationId, {
      ...(stateRec ?? {}),
      state: 'recovery_required',
      resolution: code,
    });
    return result('recovery_required', code);
  };

  const persistTerminal = async (from, to, code) => {
    const t = validateTransition(from, to, fenced);
    if (!t.ok) return result('stale_owner', t.code);
    const event = makeEvent(operationId, lastSeq + 1, 'operation.transition', {
      from,
      to,
      resolution: 'terminal_appended',
      code,
    }, now);
    await appendEvent(runtimeDir, event);
    await writeOperationState(runtimeDir, operationId, {
      ...(stateRec ?? {}),
      state: to,
      resolution: code,
    });
    return result('terminal_appended', code);
  };

  // --- resolved already -----------------------------------------------------
  if (isTerminal(journalState)) return result('already_terminal', journalState);
  if (journalState === 'recovery_required') {
    return result('already_recovery_required', 'recovery_required');
  }
  if (isTerminal(effectiveState)) {
    // state cache recorded a terminal outcome but the journal never got the
    // commit — backfill exactly one terminal event (idempotent on seq).
    // no journal events yet (journalState null): validateTransition rejects a null
    // `from` as unknown_state, so the backfill would be reported stale_owner forever.
    return persistTerminal(journalState ?? 'recovery_required', stateFileState, 'exited_unconfirmed');
  }
  // --- fencing: never mutate under a stale owner ----------------------------
  // Any durable resolution below re-validates via validateTransition; check
  // eagerly so a stale owner rejects before ANY write attempt.
  if (fencingEpoch < ownerEpoch) {
    return result('stale_owner', 'stale_owner');
  }

  // --- crash window: journal has no start proof -----------------------------
  if (!journalHasEvents) {
    if (stateRec?.spawned === true || Number.isInteger(stateRec?.pid)) {
      // spawn committed but the PID/handle record was lost — a live foreign
      // PID cannot be proven ours; never kill, never re-spawn.
      return persistRecovery('starting', 'orphan_possible');
    }
    return persistRecovery('starting', 'start_unconfirmed');
  }

  // --- kill switch at restart: zero launches --------------------------------
  if (launchDisabled) {
    return persistRecovery(effectiveState ?? 'starting', 'launch_disabled');
  }

  // --- liveness fence: (pid, processStartTime) must both match --------------
  const pid = Number.isInteger(stateRec?.pid) ? stateRec.pid : null;
  const entry = pid != null ? processTable[pid] ?? processTable[String(pid)] : null;
  const alive = entry?.alive === true;

  if (pid != null && alive) {
    const recordedStart = stateRec?.processStartTime;
    const matches = recordedStart != null && entry.startTime === recordedStart;
    if (!matches) {
      // PID reuse: the live process is foreign — never signal it.
      return persistRecovery(effectiveState, 'live_mismatch');
    }
    // Provably ours and alive → resume observation only; durable state stays
    // non-terminal so a second reconcile keeps resuming (idempotent).
    return result('resumed', 'alive_owned');
  }

  // --- no live owned process ------------------------------------------------
  if (Number.isInteger(stateRec?.exitStatus)) {
    const to = stateRec.exitStatus === 0 ? 'completed' : 'failed';
    return persistTerminal(effectiveState, to, 'exited_unconfirmed');
  }
  // Gone without outcome (or still starting): ambiguous — recovery_required,
  // never a guessed terminal state, never a re-spawn. A `starting` op whose
  // PID record never landed may have left an orphan we cannot prove is ours.
  const tailCode = effectiveState === 'starting' && pid == null
    ? 'orphan_possible'
    : 'exited_unconfirmed';
  return persistRecovery(effectiveState ?? 'starting', tailCode);
}
