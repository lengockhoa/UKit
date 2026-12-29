#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const USAGE = `Usage: reset-auto-permissions.mjs [--dry-run] [--quiet] [--sanitize] [--help]

Run from the project root. A bare run is a REAL reset: it removes every
UKit-managed auto-permission allow rule from .claude/settings.local.json and
clears managedRules in .claude/ukit/permission-usage.json.

Options:
  --dry-run    Report what would be removed; write nothing.
  --sanitize   Remove only proven UKit-minted denylist rules (not a full reset).
  --quiet      Suppress the report output.
  -h, --help   Print this help and exit without touching anything.
`;

const KNOWN_FLAGS = new Set(['--dry-run', '--quiet', '--sanitize', '--help', '-h']);

// Strict: any argument that is not a known flag aborts BEFORE any state is read
// or written — an unknown/typo'd flag must never fall through to a real reset.
function parseArgs(argv) {
  const unknown = argv.filter((arg) => !KNOWN_FLAGS.has(arg));
  return {
    unknown,
    help: argv.includes('--help') || argv.includes('-h'),
    dryRun: argv.includes('--dry-run'),
    quiet: argv.includes('--quiet'),
    sanitize: argv.includes('--sanitize'),
  };
}

// LA-02: the sanitizer removes ONLY rules that satisfy BOTH gates:
//   (a) the rule token is in the SAME denylist the auto-allow hook enforces,
//       and (b) the rule has proven UKit provenance: present in managedRules
//       AND (record.added === true OR an audit-log auto_add event).
// The denylist is parsed out of runtime/auto-allow-bash-core.mjs (the marked
// UKIT:AUTO-ALLOW:DENYLIST block) so hook and sanitizer share ONE definition.
const DENYLIST_BEGIN_MARKER = 'UKIT:AUTO-ALLOW:DENYLIST:BEGIN';
const DENYLIST_END_MARKER = 'UKIT:AUTO-ALLOW:DENYLIST:END';

function hookPathForScript() {
  return path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'runtime',
    'auto-allow-bash-core.mjs',
  );
}

async function loadHookDenyTokens() {
  const hookPath = hookPathForScript();
  let source;
  try {
    source = await fs.readFile(hookPath, 'utf8');
  } catch {
    throw new Error(
      `auto-allow hook not found (${hookPath}) — refusing to sanitize without the shared denylist`,
    );
  }
  const start = source.indexOf(DENYLIST_BEGIN_MARKER);
  const end = source.indexOf(DENYLIST_END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(
      `${DENYLIST_BEGIN_MARKER} block not found in auto-allow-bash-core.mjs — refusing to sanitize`,
    );
  }
  const block = source.slice(start, end);
  const tokens = new Set();
  const assignment = /^(?:export const )?UKIT_DENY_[A-Z_]+\s*=\s*'([^']*)';?$/gm;
  let match;
  while ((match = assignment.exec(block)) !== null) {
    for (const token of match[1].split(/\s+/)) {
      if (token) tokens.add(token);
    }
  }
  if (tokens.size === 0) {
    throw new Error('auto-allow denylist block parsed as empty — refusing to sanitize');
  }
  return tokens;
}

// The audit log rotates, so an absent/unreadable file simply yields no
// audit-side proof; record.added === true remains the other provenance path.
async function loadAuditAutoAddRules(auditPath) {
  let raw;
  try {
    raw = await fs.readFile(auditPath, 'utf8');
  } catch {
    return new Set();
  }
  const rules = new Set();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line);
      if (event?.event === 'auto_add' && typeof event.rule === 'string') {
        rules.add(event.rule);
      }
    } catch {
      // Unparseable lines carry no proof — skipped, never fatal.
    }
  }
  return rules;
}

// Classify each allow rule as REMOVE (both gates pass) or SKIP (with reason).
function classifyAllowRules({ allow, managedRules, auditRules, denyTokens }) {
  const removals = [];
  const skips = [];
  for (const rule of allow) {
    const parsed = /^Bash\(([^:]+):\*\)$/.exec(String(rule));
    if (!parsed) {
      skips.push({ rule, reason: 'not a simple Bash(<token>:*) rule — left in place' });
      continue;
    }
    const token = parsed[1];
    const base = token.includes('/') ? token.slice(token.lastIndexOf('/') + 1) : token;
    // A token starting with `-` is an option fragment, never a binary (leftover of the
    // old whitespace tokenizer); it is junk by shape. Provenance gates below still apply.
    if (!token.startsWith('-') && !denyTokens.has(base)) {
      skips.push({ rule, reason: 'not a UKit auto-allow denylist token — left in place' });
      continue;
    }
    const meta = managedRules[rule];
    const hasManaged = Boolean(meta) && typeof meta === 'object';
    const proven = hasManaged && (meta.added === true || auditRules.has(rule));
    if (proven) {
      removals.push({
        rule,
        via: meta.added === true ? 'managedRules added:true' : 'audit-log auto_add',
      });
    } else {
      skips.push({
        rule,
        reason:
          'unproven, left in place — no managedRules record with added:true and no audit-log '
          + 'auto_add event. NOTE: rules minted before UKit recorded provenance cannot be '
          + 'proven; run the full reset (this script without --sanitize) to clear ALL '
          + 'managed rules.',
      });
    }
  }
  return { removals, skips };
}

// Preserve the original file's indent and trailing-newline style; JSON.parse
// already preserves key order, so stringify only replaces the removed array
// entries.
function serializeLike(originalText, value) {
  if (typeof originalText !== 'string') {
    return JSON.stringify(value, null, 2) + '\n';
  }
  const indentMatch = /^[ \t]+/m.exec(originalText);
  const indent = indentMatch ? Math.min(indentMatch[0].length, 10) : 2;
  const trailing = originalText.endsWith('\n') ? '\n' : '';
  // Keep CRLF, never write a BOM: nothing shows that a host reads settings.json with one.
  const text = JSON.stringify(value, null, indent) + trailing;
  return originalText.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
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
    return { value: JSON.parse(raw.replace(/^\uFEFF/, '')), corrupt: false };
  } catch {
    return { value: null, corrupt: true };
  }
}

// Same atomic shape as the auto-allow hook's writeJsonAtomic: tmp + rename so
// readers (Claude Code re-parses settings.local.json to grant permissions)
// see old-or-new, never a torn file. `text` (optional) overrides the default
// 2-space serialization — the sanitizer passes serializeLike(...) output to
// preserve the file's original indent and key order.
async function writeJsonAtomic(filePath, value, text) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.writeFile(tempPath, typeof text === 'string' ? text : JSON.stringify(value, null, 2) + '\n');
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
    const before = await fs.readFile(settingsLocalPath, 'utf8').catch(() => null);
    await writeJsonAtomic(settingsLocalPath, settings, serializeLike(before, settings));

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

// LA-02 sanitizer. Reports every decision; writes settings.local.json ONLY
// when at least one proven denylist rule is removed, so untouched state stays
// byte-identical. Dry-run lists planned removals and writes nothing.
function reportSanitizePlan({ mode, removals, skips }) {
  if (removals.length === 0) {
    console.log('[UKit] Sanitize: no proven UKit-minted denylist rule(s) to remove.');
  } else {
    console.log(
      `[UKit] Sanitize: ${mode} ${removals.length} auto-minted denylist rule(s) `
      + 'from .claude/settings.local.json.',
    );
    console.log(`${mode === 'Would remove' ? 'Would remove' : 'Removed'}:`);
    for (const { rule, via } of removals) {
      console.log(`- ${rule} (provenance: ${via})`);
    }
  }
  if (skips.length > 0) {
    console.log('Kept (skipped):');
    for (const { rule, reason } of skips) {
      console.log(`- ${rule}: ${reason}`);
    }
  }
}

async function sanitizePlanFromState({ settings, usage, auditPath, denyTokens }) {
  const auditRules = await loadAuditAutoAddRules(auditPath);
  const allow = Array.isArray(settings?.permissions?.allow) ? settings.permissions.allow : [];
  const managedRules =
    usage?.managedRules && typeof usage.managedRules === 'object' ? usage.managedRules : {};
  return classifyAllowRules({ allow, managedRules, auditRules, denyTokens });
}

async function applySanitize({ settingsLocalPath, usagePath, auditPath, denyTokens }) {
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
  await fs.mkdir(path.dirname(usagePath), { recursive: true });

  const outcome = await lockModule.withAsyncLock(usagePath, {}, async () => {
    // Re-read BOTH state files inside the critical section — a racing
    // hook write may have landed between preflight and lock acquisition.
    const settingsState = await readJson(settingsLocalPath, {});
    if (settingsState.corrupt) {
      throw new Error(
        `settings.local.json exists but is not valid JSON (${settingsLocalPath}) — refusing to overwrite it`,
      );
    }
    const usageState = await readJson(usagePath, {});
    if (usageState.corrupt) {
      throw new Error(
        `permission-usage.json exists but is not valid JSON (${usagePath}) — refusing to guess managed rules`,
      );
    }
    const settings = settingsState.value && typeof settingsState.value === 'object' ? settingsState.value : {};
    const usage = usageState.value && typeof usageState.value === 'object' ? usageState.value : {};

    const { removals, skips } = await sanitizePlanFromState({ settings, usage, auditPath, denyTokens });
    if (removals.length === 0) {
      return { removals, skips, changed: false };
    }

    const removalSet = new Set(removals.map((entry) => entry.rule));
    settings.permissions =
      settings.permissions && typeof settings.permissions === 'object' ? settings.permissions : {};
    settings.permissions.allow = (Array.isArray(settings.permissions.allow)
      ? settings.permissions.allow
      : []
    ).filter((rule) => !removalSet.has(rule));

    let originalText = null;
    try {
      originalText = await fs.readFile(settingsLocalPath, 'utf8');
    } catch {
      originalText = null;
    }
    await fs.mkdir(path.dirname(settingsLocalPath), { recursive: true });
    await writeJsonAtomic(settingsLocalPath, settings, serializeLike(originalText, settings));

    const managedRules =
      usage.managedRules && typeof usage.managedRules === 'object' ? usage.managedRules : {};
    for (const { rule } of removals) {
      delete managedRules[rule];
    }
    usage.lastSanitizedAt = new Date().toISOString();
    await writeJsonAtomic(usagePath, usage);

    const lines = removals
      .map(({ rule, via }) =>
        JSON.stringify({ ts: new Date().toISOString(), event: 'sanitize_remove', rule, via }))
      .join('\n');
    await fs.mkdir(path.dirname(auditPath), { recursive: true });
    await fs.appendFile(auditPath, lines + '\n', 'utf8');

    return { removals, skips, changed: true };
  });

  if (!outcome.ok) {
    // Fail closed (TASK-028 policy): a contended lock means a hook write is in
    // flight — never write permission state unlocked. Nothing was mutated.
    throw new Error(
      `could not acquire the permission-state lock (${outcome.reason}) — sanitize aborted, nothing was changed`,
    );
  }
  return outcome.value;
}

async function runSanitize({ rootDir, dryRun, quiet }) {
  // Fail closed BEFORE any state is touched: without the shared denylist the
  // sanitizer must not guess what is removable.
  const denyTokens = await loadHookDenyTokens();

  const settingsLocalPath = path.join(rootDir, '.claude', 'settings.local.json');
  const usagePath = path.join(rootDir, '.claude', 'ukit', 'permission-usage.json');
  const auditPath = path.join(rootDir, '.claude', 'ukit', 'permission-audit.log');

  if (dryRun) {
    // Preflight reads for the report only; nothing is written in dry-run.
    const settingsState = await readJson(settingsLocalPath, {});
    if (settingsState.corrupt) {
      throw new Error(
        `settings.local.json exists but is not valid JSON (${settingsLocalPath}) — refusing to plan against it`,
      );
    }
    const usageState = await readJson(usagePath, {});
    if (usageState.corrupt) {
      throw new Error(
        `permission-usage.json exists but is not valid JSON (${usagePath}) — refusing to guess managed rules`,
      );
    }
    const { removals, skips } = await sanitizePlanFromState({
      settings: settingsState.value,
      usage: usageState.value,
      auditPath,
      denyTokens,
    });
    if (!quiet) {
      reportSanitizePlan({ mode: 'Would remove', removals, skips });
    }
    return;
  }

  const { removals, skips } = await applySanitize({ settingsLocalPath, usagePath, auditPath, denyTokens });
  if (!quiet) {
    reportSanitizePlan({ mode: 'Removed', removals, skips });
  }
}

async function main() {
  const { unknown, help, dryRun, quiet, sanitize } = parseArgs(process.argv.slice(2));
  if (unknown.length > 0) {
    console.error(`[UKit] Unrecognised argument(s): ${unknown.join(' ')} — nothing was changed.\n`);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  if (help) {
    console.log(USAGE);
    return;
  }
  const rootDir = process.cwd();
  if (sanitize) {
    await runSanitize({ rootDir, dryRun, quiet });
    return;
  }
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
