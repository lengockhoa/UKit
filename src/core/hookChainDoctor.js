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
]);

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

export async function inspectHookChainHealth({ projectRoot, now = Date.now() } = {}) {
  const dir = telemetryDirFor(projectRoot);
  const files = await recentTelemetryFiles(dir, now);

  const counts = { rowsScanned: 0, filesScanned: files.length, ok: 0 };
  let rowsLeft = MAX_ROWS;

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
    }
  }

  const label = 'hook-chain health';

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

  if (failureKinds.length === 0) {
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
  return {
    label,
    passed: false,
    failed: true,
    severity: 'warning',
    remediationClass: 'advisory',
    detail: `${counts.rowsScanned} chain row(s) scanned — fail-closed outcomes: ${breakdown}`,
    remedy: 'Inspect recent rows in .ukit/storage/cache/hook-latency/ for the failing scriptName/failureKind and fix or widen the gate budget.',
    counts,
  };
}
