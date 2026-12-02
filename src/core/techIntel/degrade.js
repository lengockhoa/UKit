// degrade.js — the one warn-and-skip path. Every failure maps to a code with a cause and a fix.
// Nothing here throws; warnings are redacted, one line, and always say we continue source-first.
import fs from 'node:fs/promises';
import path from 'node:path';

import { redactText } from '../sensitiveValueScanner.js';

export const DEGRADE_TABLE = Object.freeze({
  'host-unsupported': { cause: 'this host has no process-group kill, so a tool probe could not be cancelled safely', fix: 'Run on macOS/Linux, or investigate the artifact manually' },
  'target-unsupported': { cause: 'the target kind is not supported', fix: 'Pass a directory or a readable file' },
  'bad-output': { cause: 'evidence could not be found or read', fix: 'Check the evidence id with `ukit intel runs`' },
  timeout: { cause: 'the recon exceeded its deadline', fix: 'Recon a smaller target, or raise techIntel.timeoutMs' },
  'budget-exceeded': { cause: 'the target exceeds a size budget', fix: 'Recon a smaller subdirectory' },
  'spawn-error': { cause: 'recon failed unexpectedly', fix: 'Run `ukit intel status`; continue source-first and report it' },
  'knowledge-unavailable': { cause: 'project memory was unavailable', fix: 'Run `ukit doctor`; the recon result is still valid' },
  'target-changed': { cause: 'the target changed while it was being read', fix: 'Re-run once the target is stable' },
  disabled: { cause: 'technical intelligence is disabled (techIntel.enabled=false)', fix: 'Run `ukit intel enable`' },
  'stop-active': { cause: 'an owner STOP is active for this session', fix: 'Nothing to do; the owner must resume the task' },
  busy: { cause: 'another recon is already running for this project', fix: 'Wait for it to finish, then retry' },
  cancelled: { cause: 'the run was cancelled', fix: 'Re-run if still needed' },
  'low-disk': { cause: 'free disk is under 300 MB', fix: 'Free disk space, then retry' },
});

const DENY_FIX = {
  'denied:outside-allowed-roots': 'Allow the path in an interactive terminal with `ukit intel allow <path>`',
  'denied:symlink-escape': 'Remove the symlink that leaves the target, or analyze a copy',
  'denied:sensitive-file': 'Remove or exclude the sensitive file from the target directory',
  'denied:bad-argument': 'Pass a path that does not start with "-"',
  'denied:not-found': 'Check that the target path exists',
  'denied:operation': 'Only recon and compare operations are available',
  'denied:unsupported-depth': 'Only the standard depth is available in this release',
};

export function oneLine(text, max = 300) {
  return redactText(String(text ?? '')).text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** degrade(code, details) -> {status:'skipped', code, warning, fix} (pure, redacted). */
export function degrade(code, details = '') {
  const entry = DEGRADE_TABLE[code];
  const cause = entry ? entry.cause : code.startsWith('denied:') ? `request denied (${code.slice(7)})` : `unexpected failure (${code})`;
  const fix = entry ? entry.fix : (DENY_FIX[code] ?? 'Run `ukit intel status` for details');
  const detail = details ? ` [${oneLine(details, 160)}]` : '';
  const warning = oneLine(`[UKit intel] skipped: ${code} - ${cause}${detail}. Fix: ${fix}. Continuing source-first.`, 600);
  return { status: 'skipped', code, warning, fix };
}

/** Distinct non-error states still surface as skipped results but are not "problems". */
export const NON_ERROR_CODES = new Set(['disabled', 'stop-active', 'busy', 'cancelled']);

/** Per-session de-dup of warnings: true when this code+node should be printed. */
export async function shouldWarn(storageDir, { sessionId = 'manual', code, nodeVersion = process.versions.node }) {
  const file = path.join(storageDir, 'warned.json');
  let doc = {};
  try { doc = JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* first warning */ }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) doc = {};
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
