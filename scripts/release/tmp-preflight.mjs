// release:verify preflight: keep os.tmpdir() small enough that hooks (3 s deadline) and `ls` stay fast.
// Older test runs leaked UKit fixtures into os.tmpdir(); above a threshold, prune the stale ones.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const TMP_ENTRY_THRESHOLD = 20_000;
export const TMP_MIN_AGE_MS = 2 * 60 * 60 * 1000;

// Never pruned, even when they match a prefix below: a live release run's evidence/lock, the shared
// test venv, long-lived UKit dirs that are not fixtures (release npm cache, the UVE shadow git worktree,
// captured omp stall diagnostics), and Claude's own state.
export const PROTECTED_PREFIXES = [
  'ukit-release-run-', 'ukit-release-verify-', 'ukit-test-venv-', 'ukit-npm-cache', 'ukit-uve-shadow-wt',
  'ukit-stall-captures', 'claude-',
];

// UKit-owned test fixture families (the generic `ukit-` covers the long tail of mkdtemp prefixes).
export const OWNED_PREFIXES = [
  'ukit-', 'doccontracts', 'chain-', 'recall-', 'c97-', 'c100-', 'wiring-', 'uvesem-', 'sec-gold-', 'sec-cli-',
];

export function isOwnedFixture(name) {
  if (PROTECTED_PREFIXES.some((p) => name.startsWith(p))) return false;
  return OWNED_PREFIXES.some((p) => name.startsWith(p));
}

// Pure: entries are { name, mtimeMs } -> names safe to delete.
export function selectPrunable(entries, { now = Date.now(), minAgeMs = TMP_MIN_AGE_MS } = {}) {
  return entries
    .filter((e) => isOwnedFixture(e.name) && Number.isFinite(e.mtimeMs) && now - e.mtimeMs >= minAgeMs)
    .map((e) => e.name);
}

// Orphans: reparented to launchd/init (ppid 1) and stuck in uninterruptible state (U) while running UKit work.
export function parseOrphans(psOutput) {
  const out = [];
  for (const line of String(psOutput).split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const [, pid, ppid, stat, command] = m;
    if (ppid === '1' && stat.includes('U') && /ukit|vitest/i.test(command)) out.push({ pid: Number(pid), stat, command: command.slice(0, 160) });
  }
  return out;
}

export function runTmpPreflight({
  dir = os.tmpdir(), threshold = TMP_ENTRY_THRESHOLD, budgetMs = 120_000, log = console.log, warn = console.warn,
  now = Date.now(), ps = () => spawnSync('ps', ['-axo', 'pid=,ppid=,stat=,command='], { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024 * 1024 }).stdout,
} = {}) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (error) { warn(`[release:verify] tmp preflight: cannot read ${dir}: ${error.code || error.message}`); }
  log(`[release:verify] tmp preflight: ${names.length} entries in ${dir} (prune threshold ${threshold})`);
  let removed = 0;
  if (names.length > threshold) {
    const entries = [];
    for (const name of names) {
      if (!isOwnedFixture(name)) continue;
      try { entries.push({ name, mtimeMs: fs.lstatSync(path.join(dir, name)).mtimeMs }); } catch { /* vanished */ }
    }
    const deadline = Date.now() + budgetMs;
    for (const name of selectPrunable(entries, { now })) {
      if (Date.now() > deadline) { warn('[release:verify] tmp preflight: prune time budget reached; remaining entries left for the next run'); break; }
      try { fs.rmSync(path.join(dir, name), { recursive: true, force: true, maxRetries: 2 }); removed += 1; } catch { /* in use: leave */ }
    }
    log(`[release:verify] tmp preflight: removed ${removed} UKit test fixtures older than ${TMP_MIN_AGE_MS / 3_600_000}h; ~${names.length - removed} entries remain`);
  }
  let orphans = [];
  if (process.platform !== 'win32') {
    try { orphans = parseOrphans(ps()); } catch { /* ps unavailable: advisory only */ }
    if (orphans.length) warn(`[release:verify] WARNING: ${orphans.length} orphaned UKit process(es) (ppid 1, state U): ${orphans.map((o) => o.pid).join(', ')} — they may hold the machine slow; consider killing them`);
  }
  return { count: names.length, removed, orphans };
}
