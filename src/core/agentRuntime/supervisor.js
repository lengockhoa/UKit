/**
 * agentRuntime/supervisor.js — decision-first-runtime G2 (DR-03), SPEC §4.
 *
 * Owned-process supervisor call surface. The full spawn/lifecycle/observe/
 * cancel implementation lands with TASK-003 in the same wave; this module
 * freezes the exported shape both tasks program against:
 *   - `reconcile()` thin-delegates to recovery.js `reconcileOwnedOperations`;
 *   - the `decisionRuntime.supervisor` kill switch: when the config stage is
 *     'off' (absent/malformed → 'off'), `start()` returns the frozen
 *     `{ unsupported: true, code: 'launch_disabled' }` reject and nothing is
 *     written under the runtime dir.
 */

import { resolveConfigStage } from '../runtimeConfig.js';
import { reconcileOwnedOperations } from './recovery.js';

const SUPERVISOR_FLAG = 'decisionRuntime.supervisor.stage';

const unsupported = (code) => ({ unsupported: true, code });

/**
 * @param {object} opts
 * @param {string} opts.runtimeDir eventStore root (events/, state/, artifacts/)
 * @param {object} [opts.config] runtimeConfig — supervisor stage gate
 * @param {object} [opts.processTable] injected process snapshot for reconcile
 * @param {number} [opts.fencingEpoch] this owner's monotonic epoch
 * @param {() => string} [opts.now] injectable clock
 * @returns {object} Supervisor — see SPEC §4 for the frozen surface.
 */
export function createSupervisor(opts = {}) {
  const runtimeDir = opts.runtimeDir;
  const stage = () => resolveConfigStage(opts.config ?? null, SUPERVISOR_FLAG);

  let launchesDisabled = stage() === 'off';
  const enabledAtCreate = stage() !== 'off';

  const supervisor = {
    /**
     * Launch an owned operation. Kill switch (flag off or disableLaunches())
     * → typed `{ unsupported: true, code: 'launch_disabled' }`; full spawn
     * implementation is TASK-003's.
     */
    async start(/* spec, policy */) {
      if (launchesDisabled || !enabledAtCreate) {
        return unsupported('launch_disabled');
      }
      // TASK-003 owns the real spawn path; until it lands the launchable
      // surface is present but capability-limited.
      return unsupported('unsupported_capability');
    },

    async* observe(/* operationId */) {
      // TASK-003: async-iterable of SemanticEvent observations.
    },

    async cancel(/* operationId, reason */) {
      // TASK-003: descendant-aware cancel; nothing owned yet here.
      return { ok: false, code: 'unsupported_capability' };
    },

    /** One-shot restart reconciliation — thin delegate to recovery.js. */
    async reconcile() {
      if (typeof runtimeDir !== 'string' || runtimeDir === '') {
        return { results: [] };
      }
      return reconcileOwnedOperations({
        runtimeDir,
        processTable: opts.processTable ?? {},
        fencingEpoch: Number.isInteger(opts.fencingEpoch) ? opts.fencingEpoch : 0,
        ownerEpoch: opts.ownerEpoch,
        launchDisabled: launchesDisabled,
        now: opts.now,
      });
    },

    disableLaunches() {
      launchesDisabled = true;
    },

    enableLaunches() {
      if (enabledAtCreate) launchesDisabled = false;
    },

    async close() {
      // No live children owned by this stub; TASK-003 reaps real handles.
    },
  };

  return supervisor;
}
