// degrade.js — the one warn-and-skip path. Every failure maps to a code with a cause and a fix.
// Nothing here throws; warnings are redacted, one line, and always say we continue source-first.
import fs from 'node:fs/promises';
import path from 'node:path';

import { redactText } from '../sensitiveValueScanner.js';

export const DEGRADE_TABLE = Object.freeze({
  'node-unsupported': { cause: 'Node.js version is outside the REA engine range (^22.19.0 || ^24.11.0 || >=26.0.0)', fix: 'Switch this shell to a supported Node (for example with nvm or fnm); UKit never upgrades Node for you' },
  'platform-unsupported': { cause: 'this platform is not verified for the REA provider', fix: 'Use a verified platform (darwin-arm64) or continue without technical intelligence' },
  'host-unsupported': { cause: 'this host has no process-group kill, so a run could not be cancelled safely', fix: 'Run on macOS/Linux, or investigate the artifact manually' },
  'npm-missing': { cause: 'npm was not found on PATH', fix: 'Install Node.js with npm, then run `ukit rea setup`' },
  'provider-missing': { cause: 'the managed REA provider is not installed', fix: 'Run `ukit rea setup` (explicit, downloads rea-agents@6.7.0)' },
  'provider-corrupt': { cause: 'the managed REA provider failed verification', fix: 'Run `ukit rea setup --repair`' },
  'selftest-failed': { cause: 'the REA self-test on the bundled fixture failed', fix: 'Run `ukit rea setup --repair`; if it persists, report it and continue source-first' },
  'setup-failed': { cause: 'provider setup failed', fix: 'Re-run `ukit rea setup --repair` and read the detail' },
  'setup-network': { cause: 'the npm registry was unreachable', fix: 'Check network/proxy, then re-run `ukit rea setup`' },
  'setup-permission': { cause: 'no permission to write ~/.ukit/providers', fix: 'Fix directory permissions for ~/.ukit, then re-run `ukit rea setup`' },
  'setup-disk': { cause: 'not enough free disk space', fix: 'Free at least 300 MB, then retry' },
  'target-unsupported': { cause: 'the target kind is not supported by this operation', fix: 'Use a directory or .asar with `analyze`, or a single file with `inspect`' },
  'bad-output': { cause: 'REA produced output UKit could not parse', fix: 'Retry once; if it repeats, continue source-first and report it' },
  timeout: { cause: 'the analysis exceeded its deadline', fix: 'Analyze a smaller target, or raise techIntel.timeoutMs' },
  'budget-exceeded': { cause: 'the target or output exceeds a size budget', fix: 'Analyze a smaller subdirectory' },
  'oom-or-killed': { cause: 'the provider was killed (out of memory or external signal)', fix: 'Analyze a smaller target or raise techIntel.maxHeapMb' },
  'spawn-error': { cause: 'the provider process could not be started', fix: 'Run `ukit rea status --verify`, then `ukit rea setup --repair`' },
  'knowledge-unavailable': { cause: 'project memory was unavailable', fix: 'Run `ukit doctor`; analysis result is still valid' },
  'target-changed': { cause: 'the target changed while it was being analyzed', fix: 'Re-run once the target is stable' },
  disabled: { cause: 'technical intelligence is disabled (techIntel.enabled=false)', fix: 'Run `ukit rea enable`' },
  'stop-active': { cause: 'an owner STOP is active for this session', fix: 'Nothing to do; the owner must resume the task' },
  busy: { cause: 'another analysis is already running for this project', fix: 'Wait for it to finish, then retry' },
  cancelled: { cause: 'the run was cancelled', fix: 'Re-run if still needed' },
  'low-disk': { cause: 'free disk is under 300 MB', fix: 'Free disk space, then retry' },
});

const DENY_FIX = {
  'denied:outside-allowed-roots': 'Allow the path in an interactive terminal with `ukit rea allow <path>`',
  'denied:symlink-escape': 'Remove the symlink that leaves the target, or analyze a copy',
  'denied:sensitive-file': 'Remove or exclude the sensitive file from the target directory',
  'denied:bad-argument': 'Pass a path that does not start with "-"',
  'denied:not-found': 'Check that the target path exists',
  'denied:operation': 'Only js-app, artifact and compare operations are available',
  'denied:unsupported-depth': 'Only the standard depth is available in this release',
};

export function oneLine(text, max = 300) {
  return redactText(String(text ?? '')).text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** degrade(code, details) -> {status:'skipped', code, warning, fix} (pure, redacted). */
export function degrade(code, details = '') {
  const entry = DEGRADE_TABLE[code];
  const cause = entry ? entry.cause : code.startsWith('denied:') ? `request denied (${code.slice(7)})` : `unexpected failure (${code})`;
  const fix = entry ? entry.fix : (DENY_FIX[code] ?? 'Run `ukit rea status` for details');
  const detail = details ? ` [${oneLine(details, 160)}]` : '';
  const warning = oneLine(`[UKit rea] skipped: ${code} - ${cause}${detail}. Fix: ${fix}. Continuing source-first.`, 600);
  return { status: 'skipped', code, warning, fix };
}

/** Distinct non-error states still surface as skipped results but are not "problems". */
export const NON_ERROR_CODES = new Set(['disabled', 'stop-active', 'busy', 'cancelled']);

/** Per-session de-dup of warnings: true when this code+node should be printed. */
export async function shouldWarn(storageDir, { sessionId = 'manual', code, nodeVersion = process.versions.node }) {
  const file = path.join(storageDir, 'warned.json');
  let doc = {};
  try { doc = JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* first warning */ }
  const key = `${code}@${nodeVersion}`;
  const seen = Array.isArray(doc[sessionId]) ? doc[sessionId] : [];
  if (seen.includes(key)) return false;
  try {
    await fs.mkdir(storageDir, { recursive: true, mode: 0o700 });
    const keep = Object.fromEntries(Object.entries(doc).slice(-9));
    keep[sessionId] = [...seen, key];
    await fs.writeFile(file, JSON.stringify(keep), { mode: 0o600 });
  } catch { /* best-effort */ }
  return true;
}
