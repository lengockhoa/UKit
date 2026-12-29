// legacyReaCleanup.js — one-time removal of the Full REA provider that UKit 3.6.x managed under
// ~/.ukit/providers/rea. Only a directory UKit itself created (marker: active.json or a
// <version>/ukit-provider.json receipt) is removed; symlinks, foreign content and anything
// outside ~/.ukit are never touched. Non-fatal: returns a status, never throws.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function legacyReaDir(homeDir = os.homedir()) {
  return path.join(homeDir, '.ukit', 'providers', 'rea');
}

async function isUkitManaged(dir) {
  try { await fs.access(path.join(dir, 'active.json')); return true; } catch { /* fall through */ }
  let entries = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return false; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try { await fs.access(path.join(dir, e.name, 'ukit-provider.json')); return true; } catch { /* next */ }
  }
  return false;
}

/** -> { status: 'absent'|'removed'|'skipped'|'failed', reason?, dir } */
export async function removeLegacyRea({ homeDir = os.homedir() } = {}) {
  const dir = legacyReaDir(homeDir);
  let st;
  try { st = await fs.lstat(dir); } catch { return { status: 'absent', dir }; }
  if (st.isSymbolicLink() || !st.isDirectory()) return { status: 'skipped', reason: 'not-a-plain-directory', dir };
  try {
    const realHome = await fs.realpath(path.join(homeDir, '.ukit'));
    const real = await fs.realpath(dir);
    if (/^\.\.(?=$|[\\/])/.test(path.relative(realHome, real)) || path.isAbsolute(path.relative(realHome, real))) {
      return { status: 'skipped', reason: 'outside-ukit-home', dir };
    }
    if (!(await isUkitManaged(real))) return { status: 'skipped', reason: 'not-ukit-managed', dir };
    await fs.rm(real, { recursive: true, force: true });
    const parent = path.dirname(real);
    try { if ((await fs.readdir(parent)).length === 0) await fs.rmdir(parent); } catch { /* keep parent */ }
    return { status: 'removed', dir };
  } catch (error) {
    return { status: 'failed', reason: error?.code || error?.message || 'error', dir };
  }
}

export function formatLegacyReaResult(res) {
  if (res?.status === 'removed') return `[UKit] Removed legacy REA provider (${res.dir}) — Technical Intelligence now runs lean, with no engine to download.`;
  if (res?.status === 'failed') return `[UKit] WARNING: could not remove legacy REA provider at ${res.dir} (${res.reason}); safe to delete manually.`;
  return null;
}
