#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function parseArgs(argv) {
  return {
    dryRun: argv.includes('--dry-run'),
    quiet: argv.includes('--quiet'),
  };
}

// W3-03 fail-closed read: a state file that exists but will not parse must
// abort the reset — the previous `{}` fallback let a corrupt/JSONC
// settings.local.json be rewritten as an empty object, wiping the whole allow
// list. Missing files still map to `fallback` (a fresh project is fine).
async function readJson(filePath, fallback) {
  try {
    await fs.access(filePath);
  } catch {
    return { value: fallback, corrupt: false };
  }
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return { value: JSON.parse(raw), corrupt: false };
  } catch {
    return { value: null, corrupt: true };
  }
}

// Same atomic shape as the auto-allow hook's writeJsonAtomic: tmp + rename so
// readers (Claude Code re-parses settings.local.json to grant permissions)
// see old-or-new, never a torn file.
async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(value, null, 2) + '\n');
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {}
    throw error;
  }
}

function runtimeDirForScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'runtime');
}

// The whole mutation runs inside the shared async lock — the same
// `permission-usage.json` lock the auto-allow/auto-prune hooks take, so this
// CLI serializes against them instead of racing their writes. Returns null on
// a clean no-op, throws on fail-closed conditions.
async function applyReset({ settingsLocalPath, usagePath, auditPath }) {
  const lockModulePath = path.join(runtimeDirForScript(), 'async-lock.mjs');
  let lockModule = null;
  try {
    lockModule = await import(pathToFileURL(lockModulePath).href);
  } catch {
    lockModule = null;
  }
  if (!lockModule || typeof lockModule.withAsyncLock !== 'function') {
    throw new Error(
      'async-lock.mjs is unavailable — refusing to write permission state unlocked (degraded install)',
    );
  }

  // The lock dir lives beside the usage file; its parent must exist before
  // mkdir can acquire (same preflight the hooks do).
  await fs.mkdir(path.dirname(usagePath), { recursive: true });

  const outcome = await lockModule.withAsyncLock(usagePath, {}, async () => {
    // Re-read BOTH state files inside the critical section — a racing
    // auto-allow write may have landed between the preflight read and lock
    // acquisition, and deciding on the stale snapshot would drop its rule.
    const settingsState = await readJson(settingsLocalPath, {});
    if (settingsState.corrupt) {
      throw new Error(`settings.local.json exists but is not valid JSON (${settingsLocalPath}) — refusing to overwrite it`);
    }
    const usageState = await readJson(usagePath, {});
    if (usageState.corrupt) {
      throw new Error(`permission-usage.json exists but is not valid JSON (${usagePath}) — refusing to guess managed rules`);
    }
    const settings = settingsState.value && typeof settingsState.value === 'object' ? settingsState.value : {};
    const usage = usageState.value && typeof usageState.value === 'object' ? usageState.value : {};

    const managedRules = Object.keys(usage.managedRules || {});
    if (managedRules.length === 0) return null;

    const allow = Array.isArray(settings?.permissions?.allow) ? settings.permissions.allow : [];
    const removedRules = allow.filter((rule) => managedRules.includes(rule));

    settings.permissions = settings.permissions && typeof settings.permissions === 'object' ? settings.permissions : {};
    settings.permissions.allow = allow.filter((rule) => !managedRules.includes(rule));
    await fs.mkdir(path.dirname(settingsLocalPath), { recursive: true });
    await writeJsonAtomic(settingsLocalPath, settings);

    usage.managedRules = {};
    usage.lastResetAt = new Date().toISOString();
    await writeJsonAtomic(usagePath, usage);

    const lines = removedRules
      .map((rule) => JSON.stringify({ ts: new Date().toISOString(), event: 'manual_reset', rule }))
      .join('\n');
    await fs.mkdir(path.dirname(auditPath), { recursive: true });
    await fs.appendFile(auditPath, lines + '\n', 'utf8');

    return { managedRules, removedRules };
  });

  if (!outcome.ok) {
    // Fail closed (TASK-028 policy): a contended lock means a hook write is in
    // flight — never write permission state unlocked. Nothing was mutated.
    throw new Error(`could not acquire the permission-state lock (${outcome.reason}) — reset aborted, nothing was changed`);
  }
  return outcome.value;
}

async function main() {
  const { dryRun, quiet } = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const settingsLocalPath = path.join(rootDir, '.claude', 'settings.local.json');
  const usagePath = path.join(rootDir, '.claude', 'ukit', 'permission-usage.json');
  const auditPath = path.join(rootDir, '.claude', 'ukit', 'permission-audit.log');

  // Preflight reads (reporting only): a corrupt state file aborts before the
  // reset is even attempted — in --dry-run too, so the report never describes
  // state that is not really there.
  const settingsState = await readJson(settingsLocalPath, {});
  if (settingsState.corrupt) {
    throw new Error(`settings.local.json exists but is not valid JSON (${settingsLocalPath}) — refusing to overwrite it`);
  }
  const usageState = await readJson(usagePath, {});
  if (usageState.corrupt) {
    throw new Error(`permission-usage.json exists but is not valid JSON (${usagePath}) — refusing to guess managed rules`);
  }
  const settings = settingsState.value && typeof settingsState.value === 'object' ? settingsState.value : {};
  const usage = usageState.value && typeof usageState.value === 'object' ? usageState.value : {};

  const managedRules = Object.keys(usage.managedRules || {});
  const allow = Array.isArray(settings?.permissions?.allow) ? settings.permissions.allow : [];
  const removedRules = allow.filter((rule) => managedRules.includes(rule));
  if (managedRules.length === 0) {
    if (!quiet) {
      console.log('[UKit] No managed auto-permission rules to reset.');
    }
    return;
  }

  let resetResult = { managedRules, removedRules };
  if (!dryRun) {
    const applied = await applyReset({ settingsLocalPath, usagePath, auditPath });
    if (applied === null) {
      // A serialized writer cleared managedRules between preflight and lock
      // acquisition — nothing left to do, and that is a clean no-op.
      if (!quiet) {
        console.log('[UKit] No managed auto-permission rules to reset.');
      }
      return;
    }
    resetResult = applied;
  }

  if (!quiet) {
    const mode = dryRun ? 'Would remove' : 'Removed';
    console.log(`[UKit] ${mode} ${resetResult.managedRules.length} managed auto-permission rule(s).`);
    for (const rule of resetResult.removedRules) {
      console.log(`- ${rule}`);
    }
  }
}

main().catch((error) => {
  console.error('[UKit] Failed to reset auto permissions:', error?.message || String(error));
  process.exitCode = 1;
});
