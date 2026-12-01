import { spawnSync as defaultSpawnSync } from 'node:child_process';
import { resolveGlobalUkitBin } from './update.js';

export const REA_SYNC_TIMEOUT_MS = 10 * 60 * 1000;

/** Spawn the NEW global ukit with `rea sync --after-update`. Never throws; returns {ran, reason}. */
export function runReaSyncAfterUpdate({
  projectRoot = process.cwd(), spawnSync = defaultSpawnSync, resolveBin = resolveGlobalUkitBin, execPath = process.execPath,
} = {}) {
  try {
    const binPath = resolveBin();
    const args = ['rea', 'sync', '--after-update'];
    const opts = { cwd: projectRoot, stdio: 'inherit', timeout: REA_SYNC_TIMEOUT_MS, killSignal: 'SIGKILL', shell: false };
    const r = binPath ? spawnSync(execPath, [binPath, ...args], opts) : spawnSync('ukit', args, opts);
    if (r?.error) return { ran: false, reason: r.error.code === 'ETIMEDOUT' ? 'timeout' : r.error.message };
    if (r?.status !== 0) return { ran: false, reason: `exit ${r?.status ?? r?.signal}` };
    return { ran: true, reason: null };
  } catch (e) {
    return { ran: false, reason: e?.message ?? 'error' };
  }
}
