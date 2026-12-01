// sync.js — `ukit rea sync`: move the managed REA provider to the pin shipped with this UKit.
// Never throws, never touches Node/npm global. Existing install: stage-install new pin, switch
// active.json atomically only after self-test PASS, keep previous version as rollback, prune to 2.
// No install yet: install the pin unless disabled / Node unsupported / low disk (warn + skip).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { loadRuntimeConfig } from '../runtimeConfig.js';
import { degrade } from './degrade.js';
import { REA_VERSION, activePath, checkNode, providersRoot, readProfile, setupRea } from './provider.js';

export const DISK_FLOOR_BYTES = 300 * 1024 * 1024;
const VERSION_DIR = /^\d+\.\d+\.\d+-[0-9a-f]{8}$/;

async function readActive(homeDir) {
  try { return JSON.parse(await fs.readFile(activePath(homeDir), 'utf8')); } catch { return null; }
}

async function writeActiveAtomic(homeDir, data) {
  const root = providersRoot(homeDir);
  const tmp = path.join(root, `.active-sync-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await fs.rename(tmp, activePath(homeDir));
}

async function defaultFreeBytes(dir) {
  try { const s = await fs.statfs(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}

/** Keep only the active and rollback version dirs. Returns removed names. */
export async function pruneVersionDirs(homeDir, keep) {
  const root = providersRoot(homeDir);
  const removed = [];
  let names = [];
  try { names = await fs.readdir(root); } catch { return removed; }
  for (const n of names) {
    if (!VERSION_DIR.test(n) || keep.includes(n)) continue;
    await fs.rm(path.join(root, n), { recursive: true, force: true }).catch(() => {});
    removed.push(n);
  }
  return removed;
}

const skip = (code, detail, extra = {}) => ({ ...degrade(code, detail), ...extra });

/**
 * Returns {status:'noop'|'up-to-date'|'installed'|'upgraded'|'skipped', message, ...}.
 * 'skipped' carries code/warning/fix (degrade shape); the caller prints it and exits 0.
 */
export async function syncRea({
  homeDir = os.homedir(), projectRoot = process.cwd(), nodeVersion = process.versions.node,
  freeBytes = defaultFreeBytes, setupOptions = {}, config = null,
} = {}) {
  try {
    const active = await readActive(homeDir);
    const { profileId } = await readProfile();
    const hasInstall = active && typeof active.dir === 'string';

    if (!hasInstall) {
      let cfg = config;
      if (!cfg) { try { cfg = (await loadRuntimeConfig(projectRoot, { homeDir })).techIntel ?? {}; } catch { cfg = {}; } }
      if (cfg.enabled === false) return { status: 'noop', message: 'REA disabled — skipped' };
    } else if (active.version === REA_VERSION && active.profileId === profileId) {
      return { status: 'up-to-date', message: `REA ${REA_VERSION} up to date` };
    }

    const node = checkNode(nodeVersion);
    if (!node.ok) {
      return skip('node-unsupported', hasInstall ? `${node.detail}; keeping REA ${active.version ?? 'previous'}` : node.detail, { fix: 'Upgrade Node, then run `ukit rea setup`' });
    }

    await fs.mkdir(providersRoot(homeDir), { recursive: true, mode: 0o700 }).catch(() => {});
    const free = await freeBytes(providersRoot(homeDir));
    if (typeof free === 'number' && free < DISK_FLOOR_BYTES) return skip('low-disk', `${Math.floor(free / 1048576)} MB free`);

    process.stdout.write(hasInstall
      ? `[UKit] Updating REA ${active.version ?? '?'} -> ${REA_VERSION} (staged, switched only after self-test)\n`
      : `[UKit] Installing REA ${REA_VERSION} (~133 MB, one-time; disable with \`ukit rea disable\`)\n`);
    const r = await setupRea({ homeDir, nodeVersion, ...setupOptions });
    if (!r.ok) {
      const d = degrade(r.code, hasInstall ? `${r.detail}; previous REA stays active` : r.detail);
      return { ...d, fix: hasInstall ? 'Run `ukit rea setup --repair`' : d.fix };
    }
    if (r.alreadyInstalled) return { status: 'up-to-date', message: `REA ${REA_VERSION} up to date` };

    let rollback = null;
    if (hasInstall && active.dir !== path.basename(r.dir)) {
      const prevOk = await fs.stat(path.join(providersRoot(homeDir), active.dir)).then(() => true, () => false);
      if (prevOk) rollback = { dir: active.dir, version: active.version ?? null };
    }
    const now = (await readActive(homeDir)) ?? {};
    await writeActiveAtomic(homeDir, { ...now, rollback, lastSync: { at: new Date().toISOString(), from: active?.version ?? null, to: REA_VERSION } });
    await pruneVersionDirs(homeDir, [path.basename(r.dir), rollback?.dir].filter(Boolean));
    return hasInstall
      ? { status: 'upgraded', message: `REA ${active.version ?? '?'} -> ${REA_VERSION} verified`, rollback }
      : { status: 'installed', message: `REA ${REA_VERSION} installed and verified` };
  } catch (e) {
    return skip('setup-failed', e?.message ?? 'unexpected');
  }
}

/** Hard guard: tests/CI never download. Returns a reason string or null. */
export function reaSkipReason({ env = process.env, argv = [] } = {}) {
  if (argv.includes('--no-rea')) return '--no-rea';
  if (env.UKIT_SKIP_REA === '1') return 'UKIT_SKIP_REA=1';
  if (env.VITEST || env.NODE_ENV === 'test') return 'test environment';
  return null;
}

export function formatReaWarningBox(skipped) {
  const cause = String(skipped.warning ?? skipped.code).replace(/^\[UKit rea\] skipped: /, '').replace(/\s*Continuing source-first\.?$/, '');
  return [
    '[UKit] ================================================================',
    '[UKit] WARNING: UKit Technical Intelligence (REA) is not active.',
    `[UKit] Cause: ${cause}`,
    `[UKit] To enable: ${skipped.fix}, then run \`ukit rea setup\`.`,
    '[UKit] UKit works normally without it.',
    '[UKit] ================================================================',
  ];
}

/**
 * Shared by `ukit install` (in-process) and `ukit rea sync --after-update`. Never throws, never
 * changes the exit code. `context`: 'install' | 'update'. Env UKIT_REA_SYNC_DONE=1 (set by
 * `ukit update` after its own sync) suppresses the second run in the child `ukit install`.
 */
export async function ensureReaProvider({
  context = 'install', log = (l) => console.log(l), warn = (l) => console.warn(l),
  homeDir = os.homedir(), projectRoot = process.cwd(), argv = [], env = process.env, sync = syncRea, syncOptions = {},
} = {}) {
  try {
    const why = reaSkipReason({ env, argv });
    if (why) { log(`[UKit] REA sync skipped (${why})`); return { status: 'guarded', reason: why }; }
    if (context === 'install' && env.UKIT_REA_SYNC_DONE === '1') return { status: 'already-synced' };
    const r = await sync({ homeDir, projectRoot, ...syncOptions });
    if (r.status === 'skipped') { for (const l of formatReaWarningBox(r)) warn(l); }
    else if (r.status !== 'noop') log(`[UKit] ${r.message}`);
    return r;
  } catch (e) {
    const r = skip('setup-failed', e?.message ?? 'unexpected');
    for (const l of formatReaWarningBox(r)) warn(l);
    return r;
  }
}
