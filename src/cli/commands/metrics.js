// `ukit metrics` — telemetry roll-up (SPEC §6, SI-102).
// Route outcomes + failure patterns (lazy, degrade to n/a) + v2 memory count.
// Never exits non-zero on missing telemetry; unknown flag → exit 1.
// BL-019 (SPEC FR-001): the one deliberate write — the joined corpus derives
// tier-map.json, the cache artifact the router reads for measured tier picks.

import fs from 'node:fs/promises';
import path from 'node:path';
import { collectRouteOutcomes } from '../../diagnostics/routeOutcomes.js';
import { MODEL_TIER_BY_CONTRACT } from '../../core/executionContracts.js';
import {
  deriveTierStats,
  evaluateTierPromotion,
  buildTierMapArtifact,
  writeTierMap,
} from '../../index/tierSelection.js';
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

async function lazyCollect(modulePath, exportName, projectRoot) {
  try {
    const mod = await import(modulePath);
    if (typeof mod?.[exportName] !== 'function') return null;
    return await mod[exportName](projectRoot);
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

// BL-019 (SPEC FR-001 §7): derive the measured tier map from the joined
// corpus and persist the cache artifact the router reads. Returns the rollup
// the print/JSON surfaces consume; null when there is no joined data at all
// (no artifact written — an empty corpus must not clobber a live promote map).
async function deriveAndWriteTierMap(projectRoot, routeOutcomes) {
  try {
    const joinedRows = Array.isArray(routeOutcomes?.joinedRows) ? routeOutcomes.joinedRows : [];
    if (joinedRows.length === 0) return null;
    const stats = deriveTierStats(joinedRows);
    const evaluation = evaluateTierPromotion({ stats, staticMap: MODEL_TIER_BY_CONTRACT });
    const artifact = buildTierMapArtifact({ stats, staticMap: MODEL_TIER_BY_CONTRACT });
    await writeTierMap(projectRoot, artifact);
    return {
      joinedRoutes: stats.joinedRoutes,
      agreement: evaluation.agreement,
      cheaperShare: evaluation.cheaperShare,
      regressionFree: evaluation.regressionFree,
      decision: evaluation.decision,
      reasons: evaluation.reasons,
      byMode: evaluation.byMode,
    };
  } catch (error) {
    return { error: error?.message ?? String(error) };
  }
}

function printTierSelection(tierSelection) {
  console.log('tier-selection');
  if (!tierSelection) {
    console.log('  n/a (no joined route↔outcome data)');
    return;
  }
  if (tierSelection.error) {
    console.log(`  n/a (${tierSelection.error})`);
    return;
  }
  const reasons = Array.isArray(tierSelection.reasons) && tierSelection.reasons.length > 0
    ? `  reasons: ${tierSelection.reasons.join(', ')}`
    : '';
  console.log(
    `  joined: ${tierSelection.joinedRoutes}  agreement: ${(tierSelection.agreement * 100).toFixed(1)}%`
    + `  cheaper-share: ${(tierSelection.cheaperShare * 100).toFixed(1)}%`
    + `  regression-free: ${tierSelection.regressionFree}`
    + `  decision: ${tierSelection.decision}${reasons}`,
  );
  const picks = Object.entries(tierSelection.byMode ?? {});
  if (picks.length > 0) {
    console.log(`  measured: ${picks.map(([mode, tier]) => `${mode}→${tier}`).join('  ')}`);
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

function printFeedback(feedback) {
  console.log('feedback');
  if (!feedback) {
    console.log('  n/a');
    return;
  }
  const kinds = Object.entries(feedback.byKind ?? {})
    .map(([kind, count]) => `${kind}=${count}`).join('  ');
  console.log(`  ${kinds || '(none)'}`);
  const events = Array.isArray(feedback.events) ? feedback.events.slice(0, 5) : [];
  for (const event of events) {
    console.log(`  ${event.kind}: ${event.detail ?? ''}`);
  }
}

function printSkills(skillAccuracy) {
  console.log('skills');
  if (!skillAccuracy) {
    console.log('  n/a');
    return;
  }
  const skills = Object.entries(skillAccuracy.skills ?? {});
  if (skills.length === 0) {
    console.log('  (none)');
  } else {
    console.log('  skill\ttriggers\tjoined\taccuracy');
    for (const [id, bucket] of skills) {
      const accuracy = bucket.accuracy === null ? 'n/a' : bucket.accuracy.toFixed(2);
      console.log(`  ${id}\t${bucket.triggers}\t${bucket.joined}\t${accuracy}`);
    }
  }
  const low = Array.isArray(skillAccuracy.lowAccuracy) ? skillAccuracy.lowAccuracy : [];
  if (low.length > 0) {
    console.log(`  lowAccuracy: ${low.map((e) => `${e.id}=${e.accuracy.toFixed(2)}`).join('  ')}`);
  }
}

async function collectLearningSuggestions(projectRoot) {
  try {
    const raw = await fs.readFile(
      path.join(projectRoot, '.ukit', 'storage', 'learning', 'suggestions.json'), 'utf8');
    const doc = JSON.parse(raw);
    const suggestions = Array.isArray(doc?.suggestions) ? doc.suggestions : [];
    return {
      pending: suggestions.length,
      targets: suggestions.map((s) => s?.target).filter(Boolean),
      generatedAt: doc?.generatedAt ?? null,
    };
  } catch {
    return null;
  }
}

function printLearning(learning) {
  console.log('learning');
  if (!learning) {
    console.log('  n/a');
    return;
  }
  console.log(`  pending=${learning.pending}${learning.generatedAt ? `  generatedAt=${learning.generatedAt}` : ''}`);
  for (const target of learning.targets.slice(0, 10)) {
    console.log(`  - ${target}`);
  }
}

function printLaneStats(laneStats) {
  console.log('retriever-lanes');
  if (!laneStats) {
    console.log('  n/a');
    return;
  }
  if (laneStats.empty) {
    console.log('  (no retriever-lanes.jsonl data)');
    return;
  }
  const lanes = Object.entries(laneStats.lanes ?? {});
  if (lanes.length === 0) {
    console.log('  (none)');
    return;
  }
  console.log('  lane\tretrievals\ttotalHits\texclusive\tavgWeight\tcontribution');
  for (const [lane, bucket] of lanes) {
    console.log(`  ${lane}\t${bucket.retrievals}\t${bucket.totalHits}\t${bucket.exclusive}\t${bucket.avgWeight.toFixed(2)}\t${bucket.contribution.toFixed(2)}`);
  }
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
  const feedback = await lazyCollect('../../diagnostics/feedbackEvents.js', 'collectFeedbackEvents', projectRoot);
  const skillAccuracy = await lazyCollect('../../diagnostics/skillAccuracy.js', 'collectSkillAccuracy', projectRoot);
  const laneStats = await lazyCollect('../../diagnostics/laneStats.js', 'collectLaneStats', projectRoot);
  const learning = await collectLearningSuggestions(projectRoot);
  // BL-019: derive + persist the measured tier map from the joined corpus.
  const tierSelection = await deriveAndWriteTierMap(projectRoot, routeOutcomes);

  const rollup = { routeOutcomes, failurePatterns, memory, feedback, skillAccuracy, laneStats, learning, tierSelection };

  if (argv.includes('--json')) {
    console.log(JSON.stringify(rollup, null, 2));
    return;
  }

  printRouteOutcomes(routeOutcomes);
  console.log('');
  printFailurePatterns(failurePatterns);
  console.log('');
  printFeedback(feedback);
  console.log('');
  printSkills(skillAccuracy);
  console.log('');
  printLaneStats(laneStats);
  console.log('');
  printTierSelection(tierSelection);
  console.log('');
  printLearning(learning);
  console.log('');
  printMemory(memory);
}
