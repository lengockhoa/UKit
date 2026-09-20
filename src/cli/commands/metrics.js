// `ukit metrics` — read-only telemetry roll-up (SPEC §6, SI-102).
// Route outcomes + failure patterns (lazy, degrade to n/a) + v2 memory count.
// Never exits non-zero on missing telemetry; unknown flag → exit 1.

import fs from 'node:fs/promises';
import path from 'node:path';
import { collectRouteOutcomes } from '../../diagnostics/routeOutcomes.js';
import { buildRuntimePaths } from '../../core/runtimePaths.js';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);
const KNOWN_FLAGS = new Set(['--json']);

const MODE_FIELDS = ['routes', 'joined', 'writeOk', 'writeFail', 'verifyAttempted', 'verifyOk', 'verifyFail', 'rescue', 'stalled'];

function printUsage() {
  console.log('Usage: ukit metrics [--json]');
  console.log('');
  console.log('Print a read-only roll-up of UKit telemetry:');
  console.log('  route-outcomes    route-audit ↔ exec-ledger join stats per mode/taskType');
  console.log('  failure-patterns  mined failure signatures (n/a when unavailable)');
  console.log('  memory            v2 record count by status');
  console.log('');
  console.log('Options:');
  console.log('  --json   Print the full roll-up object as JSON');
}

async function collectMemorySummary(projectRoot) {
  try {
    const { memoryV2RecordsPath } = buildRuntimePaths(projectRoot);
    const raw = await fs.readFile(memoryV2RecordsPath, 'utf8');
    const doc = JSON.parse(raw);
    const records = Array.isArray(doc) ? doc : (Array.isArray(doc?.records) ? doc.records : []);
    const byStatus = {};
    for (const record of records) {
      const status = record?.status ?? 'unknown';
      byStatus[status] = (byStatus[status] ?? 0) + 1;
    }
    return { total: records.length, byStatus };
  } catch {
    return { total: 0, byStatus: {} };
  }
}

async function collectFailurePatterns(projectRoot) {
  try {
    const mod = await import('../../diagnostics/failurePatterns.js');
    if (typeof mod?.mineFailurePatterns !== 'function') return null;
    return await mod.mineFailurePatterns(projectRoot);
  } catch {
    return null;
  }
}

function printRouteOutcomes(routeOutcomes) {
  console.log('route-outcomes');
  console.log(`  ledgers: ${routeOutcomes.ledgersScanned}  audit rows: ${routeOutcomes.auditRowsScanned}  joined: ${routeOutcomes.joined}  coverage: ${(routeOutcomes.joinCoverage * 100).toFixed(1)}%  unmatched audit: ${routeOutcomes.unmatchedAudit}  unmatched ledger: ${routeOutcomes.unmatchedLedger}`);
  const header = ['mode', ...MODE_FIELDS];
  console.log(`  ${header.join('\t')}`);
  for (const [mode, bucket] of Object.entries(routeOutcomes.byMode)) {
    console.log(`  ${[mode, ...MODE_FIELDS.map((field) => bucket[field] ?? 0)].join('\t')}`);
  }
  if (Object.keys(routeOutcomes.byMode).length === 0) {
    console.log('  (no route-audit data)');
  }
}

function printFailurePatterns(failurePatterns) {
  console.log('failure-patterns');
  if (!failurePatterns) {
    console.log('  n/a');
    return;
  }
  const patterns = Array.isArray(failurePatterns.patterns) ? failurePatterns.patterns : [];
  if (patterns.length === 0) {
    console.log('  (none)');
    return;
  }
  for (const pattern of patterns) {
    console.log(`  ${pattern.count}× ${pattern.signature}  sessions=${pattern.sessions}`);
  }
}

function printMemory(memory) {
  const statusPairs = Object.entries(memory.byStatus).map(([status, count]) => `${status}=${count}`).join(' ');
  console.log(`memory: v2 records=${memory.total}${statusPairs ? `  (${statusPairs})` : ''}`);
}

export async function runMetrics({ projectRoot, argv = [] }) {
  if (argv.some((flag) => HELP_FLAGS.has(flag))) {
    printUsage();
    return;
  }
  const unknown = argv.filter((flag) => !KNOWN_FLAGS.has(flag));
  if (unknown.length > 0) {
    console.error(`[UKit] Unknown metrics flag(s): ${unknown.join(', ')}`);
    printUsage();
    process.exitCode = 1;
    return;
  }

  const routeOutcomes = await collectRouteOutcomes(projectRoot).catch((error) => ({
    ledgersScanned: 0,
    auditRowsScanned: 0,
    joined: 0,
    unmatchedAudit: 0,
    unmatchedLedger: 0,
    byMode: {},
    byTaskType: {},
    joinCoverage: 0,
    error: error?.message ?? String(error),
  }));
  const failurePatterns = await collectFailurePatterns(projectRoot);
  const memory = await collectMemorySummary(projectRoot);

  const rollup = { routeOutcomes, failurePatterns, memory };

  if (argv.includes('--json')) {
    console.log(JSON.stringify(rollup, null, 2));
    return;
  }

  printRouteOutcomes(routeOutcomes);
  console.log('');
  printFailurePatterns(failurePatterns);
  console.log('');
  printMemory(memory);
}
