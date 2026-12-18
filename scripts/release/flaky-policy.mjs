import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';

// Failure policy for a release core batch.
//   infra  : the run itself broke (spawn error, signal, timeout, missing/corrupt JSON report,
//            vitest worker crash) -> at most ONE explicit, logged re-run of that batch only.
//   test   : the report shows failed assertions / failed suites -> never re-run for a PASS.
//   unknown: non-zero exit with a readable report but no failure evidence -> treated as test.
// A pass after an infra re-run is recorded in .cache/release-core/flaky.json and printed;
// a failing final status is always a failing batch.

export const INFRA_PATTERNS = [
  /Worker exited unexpectedly/i,
  /Channel closed/i,
  /ERR_IPC_CHANNEL_CLOSED/,
  /Worker terminated due to reaching memory limit/i,
  /Timeout calling "onTaskUpdate"/i,
  /Failed to terminate worker/i,
  /\bEMFILE\b|\bENOMEM\b|\bEAGAIN\b/,
];

export const FLAKY_FILE = ['.cache', 'release-core', 'flaky.json'];

function parseReport(report) {
  if (report == null) return null;
  if (typeof report === 'object') return report;
  try { const v = JSON.parse(String(report)); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

function failedTests(parsed) {
  const out = [];
  for (const suite of parsed.testResults ?? []) {
    for (const a of suite.assertionResults ?? []) {
      if (a.status === 'failed') out.push({ file: suite.name, test: a.fullName ?? a.title ?? '(unnamed)', messages: a.failureMessages ?? [] });
    }
  }
  return out;
}

// attempt: { code, signal, timedOut, spawnError, report }  (report = JSON text or object or null)
export function classifyFailure(attempt = {}) {
  const { code = null, signal = null, timedOut = false, spawnError = null, report = null } = attempt;
  if (!spawnError && !signal && !timedOut && code === 0) return { kind: 'pass', reason: 'exit 0', failed: [] };
  if (spawnError) return { kind: 'infra', reason: `spawn error: ${spawnError.message ?? spawnError}`, failed: [] };
  if (timedOut) return { kind: 'infra', reason: 'timeout', failed: [] };
  if (signal) return { kind: 'infra', reason: `killed by signal ${signal}`, failed: [] };
  const parsed = parseReport(report);
  if (!parsed || !Array.isArray(parsed.testResults)) return { kind: 'infra', reason: 'missing or corrupt JSON report', failed: [] };
  const failed = failedTests(parsed);
  if (failed.length) return { kind: 'test', reason: `${failed.length} failed assertion(s)`, failed };
  const suiteFailures = parsed.testResults.filter((s) => s.status === 'failed');
  const crash = suiteFailures.find((s) => INFRA_PATTERNS.some((re) => re.test(String(s.message ?? ''))));
  if (crash) return { kind: 'infra', reason: 'worker/runner crash in suite report', failed: [] };
  if (suiteFailures.length) return { kind: 'test', reason: `${suiteFailures.length} failed suite(s)`, failed: [] };
  return { kind: 'unknown', reason: `exit ${code} without failure evidence in report`, failed: [] };
}

export function flakyPath(cwd) { return path.join(cwd, ...FLAKY_FILE); }

export function readFlaky(cwd) {
  try { const v = JSON.parse(readFileSync(flakyPath(cwd), 'utf8')); if (v && Array.isArray(v.entries)) return v; } catch { /* none/corrupt */ }
  return { version: 1, entries: [] };
}

export function recordFlaky(cwd, entry) {
  const file = flakyPath(cwd);
  const data = readFlaky(cwd);
  data.entries.push({ at: new Date().toISOString(), ...entry });
  data.entries = data.entries.slice(-200);
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(tmp, file);
  return data;
}

// runOnce(attemptNumber) -> attempt object. Returns { ok, attempts, flaky, final }.
export async function runWithPolicy(runOnce, { cwd = process.cwd(), label = 'batch', log = console.log, maxInfraReruns = 1 } = {}) {
  const attempts = [];
  let reruns = 0;
  for (;;) {
    const attempt = await runOnce(attempts.length + 1);
    const verdict = classifyFailure(attempt);
    attempts.push({ attempt: attempts.length + 1, code: attempt.code ?? null, signal: attempt.signal ?? null, ...verdict });
    if (verdict.kind === 'pass') {
      const first = attempts[0];
      if (attempts.length > 1) {
        // Only reachable after an infra-classified failure (test failures never re-run).
        recordFlaky(cwd, { label, firstFailure: first.kind, reason: first.reason, attempts: attempts.length, outcome: 'pass-after-infra-rerun' });
        log(`[flaky] ${label}: passed on re-run after infra failure (${first.reason}); recorded in ${FLAKY_FILE.join('/')}`);
      }
      return { ok: true, attempts, flaky: attempts.length > 1, final: verdict };
    }
    if (verdict.kind === 'infra' && reruns < maxInfraReruns) {
      reruns += 1;
      log(`[flaky] ${label}: infra failure (${verdict.reason}); re-running this batch once`);
      continue;
    }
    if (verdict.kind === 'infra') log(`[flaky] ${label}: infra failure persisted after re-run (${verdict.reason}); batch FAILS`);
    else log(`[flaky] ${label}: ${verdict.kind} failure (${verdict.reason}); not re-run, batch FAILS`);
    if (verdict.failed.length && attempts.length > 1) recordFlaky(cwd, { label, firstFailure: attempts[0].kind, reason: attempts[0].reason, attempts: attempts.length, outcome: 'failed-final' });
    return { ok: false, attempts, flaky: false, final: verdict };
  }
}
