import path from 'node:path';
import fs from 'node:fs/promises';

// TASK-004 / SPEC §FR-005 — production-facing watch over the chain-runner
// failure taxonomy (report §7 residual risk). Scans recent
// `.ukit/storage/cache/hook-latency/*.jsonl` rows for `hook-chain-runner`
// entries and reports non-`ok` outcomes by failureKind.
//
// Posture: ADVISORY ONLY. A warning never enters doctor's blocking set —
// missing/clean telemetry is a pass, non-ok outcomes surface as
// severity:'warning' so doctor.js prints ✗ + (warning) without flipping the
// exit code (same convention as permissionDoctor drift checks).

const WINDOW_MS = 24 * 60 * 60 * 1000; // last 24h of telemetry files
const MAX_FILES = 32; // newest session files by mtime
const MAX_ROWS = 5000; // total rows parsed across all files
const MAX_BYTES_PER_FILE = 512 * 1024; // tail-read bound per file
const CHAIN_HOOK = 'hook-chain-runner';

// Row outcomes that mean a fail-closed gate tripped or a child script died.
const FAILURE_OUTCOMES = new Set([
  'timeout',
  'budget-exhausted',
  'output-overflow',
  'error',
  'signal',
  'spawn-unavailable',
]);

// The pre-O6 remedy, kept verbatim: a failure with no gate evidence must read
// exactly as it did before escalation existed (SPEC §FR-012).
// SPEC §FR-007: launch failures only arise on win32 (the runner emits
// `spawn-unavailable` from its bash-launcher path), so there is one remedy.
const LAUNCH_REMEDY = 'Windows cannot execute .sh hooks directly — install Git for Windows so C:\\Program Files\\Git\\bin\\bash.exe exists, or set UKIT_BASH_BIN to the full path of bash.exe, then restart the session.';

// Legacy pre-fix win32 rows recorded a failed .sh launch as a plain `error`
// that finished almost instantly.
const LEGACY_LAUNCH_FAILURE_MAX_MS = 10;

const BASE_REMEDY = 'Inspect recent rows in .ukit/storage/cache/hook-latency/ for the failing scriptName/failureKind and fix or widen the gate budget.';

function isLaunchFailure(entry, platform) {
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.scriptName !== 'string' || !entry.scriptName.toLowerCase().endsWith('.sh')) return false;
  if (entry.failureKind === 'spawn-unavailable') return true;
  return platform === 'win32'
    && entry.failureKind === 'error'
    && typeof entry.elapsedMs === 'number'
    && entry.elapsedMs < LEGACY_LAUNCH_FAILURE_MAX_MS;
}

function telemetryDirFor(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-latency');
}

async function recentTelemetryFiles(dir, now) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return []; // dir absent — unknown, not failure
  }
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
    const filePath = path.join(dir, entry.name);
    try {
      const stat = await fs.stat(filePath);
      candidates.push({ filePath, mtimeMs: stat.mtimeMs, size: stat.size });
    } catch {
      // vanished between readdir/stat — skip
    }
  }
  // Bound: only files touched inside the window, newest first, capped.
  return candidates
    .filter((f) => now - f.mtimeMs <= WINDOW_MS)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, MAX_FILES);
}

async function tailLines(filePath, size) {
  const handle = await fs.open(filePath, 'r');
  try {
    const length = Math.min(size, MAX_BYTES_PER_FILE);
    const start = Math.max(0, size - length);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    let text = buffer.toString('utf8');
    if (start > 0) {
      // Drop the first (probably partial) line of a tail-read.
      const nl = text.indexOf('\n');
      text = nl >= 0 ? text.slice(nl + 1) : '';
    }
    return text.split('\n').filter((line) => line.length > 0);
  } finally {
    await handle.close();
  }
}

export async function inspectHookChainHealth({ projectRoot, now = Date.now(), platform = process.platform } = {}) {
  const label = 'hook-chain health';

  // Never-fatal posture extends to malformed input: a missing projectRoot is
  // "unknown", not a TypeError (same contract as inspectProjectImportant).
  if (typeof projectRoot !== 'string' || projectRoot.length === 0) {
    return {
      label,
      passed: true,
      failed: false,
      severity: 'info',
      remediationClass: 'advisory',
      detail: 'no telemetry — invalid projectRoot (unknown, not failure)',
      counts: { rowsScanned: 0, filesScanned: 0, ok: 0 },
    };
  }

  const dir = telemetryDirFor(projectRoot);
  const files = await recentTelemetryFiles(dir, now);

  const counts = { rowsScanned: 0, filesScanned: files.length, ok: 0 };
  let rowsLeft = MAX_ROWS;
  // O6 (SPEC §FR-012): a failure that landed on a fail-closed gate is a
  // different signal from a generic timeout — it means a real budget is too
  // tight (or a gate broke), not that "something was slow". These are the two
  // evidence shapes that prove it, collected in the same pass that counts
  // outcomes so no second read of the rows is needed.
  const gateFailures = new Set();
  const launchFailures = new Set();
  let budgetExhaustedChains = 0;

  for (const file of files) {
    if (rowsLeft <= 0) break;
    let lines;
    try {
      lines = await tailLines(file.filePath, file.size);
    } catch {
      continue; // unreadable file — skip, never fatal
    }
    for (const line of lines) {
      if (rowsLeft <= 0) break;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue; // corrupt line ignored — regression guard
      }
      if (row?.hook !== CHAIN_HOOK) continue;
      rowsLeft -= 1;
      counts.rowsScanned += 1;
      const outcome = typeof row.outcome === 'string' && row.outcome.length > 0 ? row.outcome : 'ok';
      counts[outcome] = (counts[outcome] ?? 0) + 1;

      // .sh launch failures are collected from EVERY row (an exit-code row can
      // still carry one); they are a different signal from a gate that ran and failed.
      if (Array.isArray(row.scripts)) {
        for (const entry of row.scripts) {
          if (isLaunchFailure(entry, platform)) launchFailures.add(entry.scriptName);
        }
      }

      // Escalation evidence is only ever read off a FAILING row — a gate that
      // ran fine is not evidence of anything, and SPEC §FR-012 scopes the
      // budget signal to a non-ok row ("a non-ok row ... escalates only when
      // its own outcome is budget-exhausted").
      if (!FAILURE_OUTCOMES.has(outcome)) continue;
      // A row that exhausted the chain budget never ran its later steps; that is
      // the tight-budget signal whether or not any per-script detail survived
      // into `scripts[]`. Recorded alongside the per-script scan below, never
      // instead of it: one row can carry both a failed gate AND exhaustion
      // (a gate step is added with failureKind 'budget-exhausted' when the
      // budget ran out before it), and dropping either would lose signal.
      if (row.budgetExhausted === true || outcome === 'budget-exhausted') {
        budgetExhaustedChains += 1;
      }
      // Each failing entry names the step that failed. `failClosed` is the
      // runner's OWN verdict on which paths it gated — the doctor reads that
      // flag and never re-derives the gate list: a second copy of a
      // security-relevant registry is a drift hazard, and only the runner knows
      // which paths it treated as gates. Malformed entries are skipped, never
      // fatal (a liveness/doctor check must not throw on hostile telemetry).
      if (!Array.isArray(row.scripts)) continue;
      for (const entry of row.scripts) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.failClosed !== true) continue;
        if (typeof entry.failureKind !== 'string' || entry.failureKind === 'ok') continue;
        if (entry.failureKind === 'spawn-unavailable') continue; // reported as a launch failure
        gateFailures.add(typeof entry.scriptName === 'string' ? entry.scriptName : 'unknown');
      }
    }
  }


  if (counts.rowsScanned === 0) {
    return {
      label,
      passed: true,
      failed: false,
      severity: 'info',
      remediationClass: 'advisory',
      detail: 'no telemetry — no hook-chain-runner rows in .ukit/storage/cache/hook-latency/ (unknown, not failure)',
      counts,
    };
  }

  const failureKinds = Object.keys(counts)
    .filter((key) => FAILURE_OUTCOMES.has(key) && counts[key] > 0)
    .sort();

  if (failureKinds.length === 0 && launchFailures.size === 0) {
    return {
      label,
      passed: true,
      failed: false,
      severity: 'info',
      remediationClass: 'advisory',
      detail: `${counts.rowsScanned} chain row(s) scanned across ${counts.filesScanned} file(s) — all outcome:ok`,
      counts,
    };
  }

  const breakdown = failureKinds.map((kind) => `${kind}=${counts[kind]}`).join(', ');
  const baseDetail = failureKinds.length > 0
    ? `${counts.rowsScanned} chain row(s) scanned — fail-closed outcomes: ${breakdown}`
    : `${counts.rowsScanned} chain row(s) scanned`;

  // O6 (SPEC §FR-012): escalate only when a failure actually landed ON a gate —
  // a gate that merely ran is not evidence. The escalation is purely additive:
  // `baseDetail`/`BASE_REMEDY` stay the leading clause so the no-escalation
  // branch is still byte-identical to the pre-O6 output, and a warning still
  // never blocks (severity/remediationClass are unchanged), so doctor's exit
  // code is unaffected. This is a richer signal, not a new alert channel (§14).
  const gateList = [...gateFailures].sort();
  const escalations = [];
  const advices = [];
  if (gateList.length > 0) {
    escalations.push(`fail-closed gate(s) failed: ${gateList.join(', ')}`);
    advices.push(
      `A fail-closed gate actually failed (${gateList.join(', ')}) — that is a real budget or path problem, not a slow advisory hook; widen the failing gate's budget or fix that step.`,
    );
  }
  const launchList = [...launchFailures].sort();
  if (launchList.length > 0) {
    escalations.push(`.sh hook(s) could not be launched: ${launchList.join(', ')}`);
    advices.push(LAUNCH_REMEDY);
  }
  if (budgetExhaustedChains > 0) {
    escalations.push(`${budgetExhaustedChains} chain row(s) exhausted the total budget`);
    advices.push(
      `The chain total budget was exhausted before every step ran (${budgetExhaustedChains} row(s)) — raise it (UKIT_HOOK_CHAIN_BASE_MS or the per-script ":N" suffix) so the later steps, including any gate, still run.`,
    );
  }

  return {
    label,
    passed: false,
    failed: true,
    severity: 'warning',
    remediationClass: 'advisory',
    detail: escalations.length > 0 ? `${baseDetail}; escalated: ${escalations.join('; ')}` : baseDetail,
    remedy: [BASE_REMEDY, ...advices].join(' '),
    counts,
  };
}
