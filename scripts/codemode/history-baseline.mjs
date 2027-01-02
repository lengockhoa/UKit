// Retry and tool-failure frequency from UKit's EXISTING history stores (requirements 032, 033). Read-only; never writes.
//   .ukit/storage/cache/exec-ledger/*.json       one ledger per session; `receipts[]` rows {toolName, success, exitCode, command?, ts}
//   .ukit/storage/cache/hook-latency/*.jsonl     one row per hook run; `outcome` is "ok" or a failure/timeout code
// Definitions (stated in the output): a tool failure is a receipt with success === false or a non-zero exitCode. A retry is a
// receipt that repeats an earlier FAILED receipt of the same session (same toolName and same command, or same toolName when
// the receipt names no command) with no success of that key in between. Frequency = count / receipts; it says how often
// tool work is repeated today, not why. Missing or unreadable stores give zeros with `sources.*.found: false`, never an error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HISTORY_LABEL = 'measured from existing local UKit history stores; absence of a store is reported, not estimated';
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 256;

const readJson = (f) => { try { if (fs.statSync(f).size > MAX_FILE_BYTES) return null; return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const listFiles = (dir, ext) => { try { return fs.readdirSync(dir).filter((n) => n.endsWith(ext)).sort().slice(0, MAX_FILES).map((n) => path.join(dir, n)); } catch { return []; } };
const failed = (r) => r?.success === false || (Number.isFinite(Number(r?.exitCode)) && r.exitCode !== null && Number(r.exitCode) !== 0);
const keyOf = (r) => `${r.toolName ?? '?'}\u0000${typeof r.command === 'string' ? r.command.trim() : ''}`;
const rate = (n, d) => (d > 0 ? Number((n / d).toFixed(4)) : 0);

/** Count failures and retries over receipts of one session, in time order. */
export function analyzeReceipts(receipts) {
  const rows = (Array.isArray(receipts) ? receipts : []).filter((r) => r && typeof r === 'object' && typeof r.toolName === 'string').sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
  const open = new Set(); const byTool = {};
  let fails = 0; let retries = 0;
  for (const r of rows) {
    const t = byTool[r.toolName] ??= { receipts: 0, failures: 0, retries: 0 };
    t.receipts += 1;
    const k = keyOf(r);
    if (open.has(k)) { retries += 1; t.retries += 1; }
    if (failed(r)) { fails += 1; t.failures += 1; open.add(k); } else open.delete(k);
  }
  return { receipts: rows.length, failures: fails, retries, byTool };
}

export function measureHistory(projectRoot) {
  const ledgerDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger');
  const hookDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-latency');
  const totals = { receipts: 0, failures: 0, retries: 0 }; const byTool = {};
  const ledgers = listFiles(ledgerDir, '.json'); let sessions = 0;
  for (const f of ledgers) {
    const doc = readJson(f); if (!doc || !Array.isArray(doc.receipts)) continue;
    sessions += 1;
    const a = analyzeReceipts(doc.receipts);
    for (const k of ['receipts', 'failures', 'retries']) totals[k] += a[k];
    for (const [tool, v] of Object.entries(a.byTool)) { const t = byTool[tool] ??= { receipts: 0, failures: 0, retries: 0 }; for (const k of Object.keys(v)) t[k] += v[k]; }
  }
  const hooks = { rows: 0, nonOk: 0, outcomes: {} };
  const hookFiles = listFiles(hookDir, '.jsonl');
  for (const f of hookFiles) {
    let text = ''; try { if (fs.statSync(f).size <= MAX_FILE_BYTES) text = fs.readFileSync(f, 'utf8'); } catch { /* unreadable: skipped */ }
    for (const line of text.split('\n')) {
      if (!line) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      if (!row || typeof row.outcome !== 'string') continue;
      hooks.rows += 1; hooks.outcomes[row.outcome] = (hooks.outcomes[row.outcome] ?? 0) + 1;
      if (!['ok', 'done'].includes(row.outcome)) hooks.nonOk += 1;
    }
  }
  return {
    label: HISTORY_LABEL,
    definitions: { toolFailure: 'receipt with success === false or a non-zero exitCode', retry: 'receipt repeating an earlier failed receipt of the same session (same toolName and command) with no success in between' },
    caveat: 'the ledger records receipts (verification, workspace and review calls), not every tool call: rates are over recorded receipts, so they overstate the failure rate of all tool use',
    sources: { execLedger: { dir: '.ukit/storage/cache/exec-ledger', found: ledgers.length > 0, sessions }, hookLatency: { dir: '.ukit/storage/cache/hook-latency', found: hookFiles.length > 0, rows: hooks.rows } },
    toolFailure: { ...totals, failureRate: rate(totals.failures, totals.receipts), retryRate: rate(totals.retries, totals.receipts), byTool },
    hookOutcomes: { rows: hooks.rows, nonOk: hooks.nonOk, nonOkRate: rate(hooks.nonOk, hooks.rows), outcomes: hooks.outcomes },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  console.log(JSON.stringify(measureHistory(root), null, 2));
}
