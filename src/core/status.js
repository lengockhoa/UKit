import path from 'node:path';
import { pathExists, readJsonIfExists } from './fileOps.js';
import { buildRuntimePaths } from './runtimePaths.js';
import { loadRuntimeConfig, inspectRuntimeConfig, resolveDirector } from './runtimeConfig.js';
import { summarizeOutputHistory } from './output/index.js';
import { buildPromptCacheStats } from './token/index.js';
import { countMemoryItems } from './memory/store.js';
import { buildCompactPressureState } from './compact/threshold.js';
import { detectProjectContext } from '../context/detectProjectContext.js';
import { inspectProjectImportant, inspectProjectImportantWiring } from './projectImportant.js';
import { opencodeSteerMessage } from './opencodeSteer.js';

// V5-05 #21: the Director as persisted (raw engine + raw model field, exactly as saved in config.json), the binding the
// resolver actually uses, and the effective worker lane models — three separate observations, so a saved value the
// resolver drops (unsupported engine, empty model) is visible instead of silently looking like the default.
export function buildDirectorTrace(rawConfig, config) {
  const raw = rawConfig?.orchestration && Object.hasOwn(rawConfig.orchestration, 'director') ? rawConfig.orchestration.director : undefined;
  const persisted = raw === undefined ? null : {
    engine: raw && typeof raw === 'object' && !Array.isArray(raw) && Object.hasOwn(raw, 'engine') ? raw.engine : undefined,
    model: raw && typeof raw === 'object' && !Array.isArray(raw) && Object.hasOwn(raw, 'model') ? raw.model : undefined,
  };
  const resolved = resolveDirector(config);
  const tiers = config?.orchestration?.modelTiers || {};
  const workers = {};
  for (const t of ['lite', 'code', 'smart']) {
    const m = tiers[t] || {};
    workers[t] = { claudeModel: m.claudeModel ?? null, genericModel: m.genericModel ?? null, ompRole: m.ompRole ?? null };
  }
  const dropped = persisted !== null && (persisted.engine !== resolved.engine || (persisted.model ?? null) !== resolved.model);
  return { persisted, resolved, dropped, workers };
}

function formatPrimaryAgent(agentKey) {
  if (agentKey === 'claude-code') return 'Claude Code';
  if (agentKey === 'codex') return 'OpenAI Codex';
  // legacy: Antigravity adapter removed in this release; existing config.json may still name it
  if (agentKey === 'antigravity') return 'Antigravity';
  if (agentKey === 'omp') return 'Oh My Pi (omp)';
  return agentKey || 'Unknown';
}

async function detectAdapterLabels(projectRoot, primaryAgent) {
  const labels = [formatPrimaryAgent(primaryAgent)];

  const checks = [
    { label: 'OpenAI Codex', path: '.codex/settings.json' },
    { label: 'Oh My Pi (omp)', path: '.omp/config.yml' },
  ];

  for (const check of checks) {
    if (await pathExists(path.join(projectRoot, check.path))) {
      labels.push(check.label);
    }
  }

  return [...new Set(labels)];
}

function normalizeCompactEntries(rawHistory) {
  const list = Array.isArray(rawHistory)
    ? rawHistory
    : (Array.isArray(rawHistory?.entries) ? rawHistory.entries : []);
  // Hand-edited/corrupt history may hold null or scalar rows; they must not crash `ukit status`.
  return list.filter((entry) => entry && typeof entry === 'object');
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function buildCompactSummary(entries) {
  if (entries.length === 0) {
    return {
      lastCompact: 'never',
      savingsLabel: 'n/a',
      bySource: [],
    };
  }

  const sorted = [...entries].sort((left, right) => finiteNumber(left.timestamp) - finiteNumber(right.timestamp));
  const latest = sorted[sorted.length - 1];
  const totalBefore = sorted.reduce((sum, item) => sum + finiteNumber(item.tokensBefore), 0);
  const totalSaved = sorted.reduce((sum, item) => sum + finiteNumber(item.savedTokens), 0);
  const percentage = totalBefore > 0 ? Math.trunc((totalSaved / totalBefore) * 100) : 0;
  const bySourceMap = new Map();

  for (const entry of sorted) {
    const source = typeof entry.source === 'string' && entry.source.trim()
      ? entry.source.trim()
      : 'unknown';
    const bucket = bySourceMap.get(source) ?? {
      source,
      entryCount: 0,
      totalBefore: 0,
      totalSaved: 0,
    };
    bucket.entryCount += 1;
    bucket.totalBefore += finiteNumber(entry.tokensBefore);
    bucket.totalSaved += finiteNumber(entry.savedTokens);
    bySourceMap.set(source, bucket);
  }

  const bySource = [...bySourceMap.values()]
    .map((bucket) => ({
      ...bucket,
      savingsLabel: bucket.entryCount > 0 && bucket.totalBefore > 0
        ? `${Math.trunc((bucket.totalSaved / bucket.totalBefore) * 100)}% avg`
        : 'n/a',
    }))
    .sort((left, right) => (
      right.totalSaved - left.totalSaved
      || right.entryCount - left.entryCount
      || left.source.localeCompare(right.source)
    ));

  return {
    lastCompact: Number.isFinite(new Date(latest.timestamp).getTime()) && latest.timestamp
      ? new Date(latest.timestamp).toISOString()
      : 'unknown',
    savingsLabel: `${percentage}% avg`,
    bySource,
  };
}

function padLabel(label) {
  return `${label}:`.padEnd(15, ' ');
}

function formatBreakdown(entries, formatter, { fallback = 'n/a', maxItems = 3 } = {}) {
  const normalized = Array.isArray(entries) ? entries : [];
  if (normalized.length === 0) {
    return fallback;
  }

  return normalized
    .slice(0, maxItems)
    .map((entry) => formatter(entry))
    .filter(Boolean)
    .join('; ') || fallback;
}

function formatRecoveryLabel(count) {
  if (!count) return '';
  return ` / ${count} recover${count === 1 ? 'y' : 'ies'}`;
}

async function readStatusJson(filePath) {
  try {
    return await readJsonIfExists(filePath);
  } catch (error) {
    console.warn(`[UKit] Ignoring corrupt status JSON file ${filePath}: ${error?.message ?? String(error)}`);
    return null;
  }
}

export async function buildStatusReport(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const runtimeExists = await pathExists(runtimePaths.runtimeRoot);
  if (!runtimeExists) {
    throw new Error('Shared UKit runtime not found. Run `ukit install` first.');
  }

  // C92-C-03: read-only — detectProjectContext defaults to mint:false, so this
  // reports an existing identity but never creates/modifies the registry.
  const projectContext = await detectProjectContext(projectRoot);
  const config = await loadRuntimeConfig(projectRoot);
  const rawConfigForTrace = (await inspectRuntimeConfig(projectRoot).catch(() => null))?.rawConfig ?? null;
  const compactHistory = normalizeCompactEntries(await readStatusJson(runtimePaths.compactHistoryPath));
  const compactSummary = buildCompactSummary(compactHistory);
  const compactPressure = await buildCompactPressureState(
    await readStatusJson(runtimePaths.compactPressurePath),
    // Scope the negotiated-capacity record to the reported project; without projectRoot the
    // reader falls back to CLAUDE_PROJECT_DIR/cwd and leaks another project's runtime cache.
    { ...config, projectRoot },
  );
  const promptCacheStats = buildPromptCacheStats(await readStatusJson(runtimePaths.promptCachePath));
  const outputCompressionStats = summarizeOutputHistory(await readStatusJson(runtimePaths.outputHistoryPath));
  const memoryCounts = await countMemoryItems(projectRoot);
  const adapters = await detectAdapterLabels(projectRoot, config.agent);

  // TASK-044 — typed projectImportant state + conditional adapter wiring (spec §13).
  const installMeta = await readStatusJson(
    path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
  );
  const trackedPaths = Array.isArray(installMeta?.files)
    ? installMeta.files
      .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
      .filter((entry) => typeof entry === 'string')
    : [];
  const piInspection = await inspectProjectImportant({ projectRoot, config });
  const piWiring = await inspectProjectImportantWiring(projectRoot, { trackedPaths });
  const projectImportant = {
    state: piInspection.state,
    codePointCount: piInspection.codePointCount,
    oversized: piInspection.oversized,
    wiring: {
      claude: piWiring.claude.wired,
      omp: piWiring.omp.installed ? piWiring.omp.wired : undefined,
      codex: piWiring.codex.installed ? piWiring.codex.wired : undefined,
    },
    // SPEC FR-006 — leftover opencode.json is a user file: steer, never wire.
    opencodeSteer: piWiring.opencodeArtifacts.length > 0
      ? opencodeSteerMessage(piWiring.opencodeArtifacts)
      : null,
  };

  return {
    version: config.version,
    projectName: projectContext.project.name,
    adapters,
    memoryCounts,
    lastCompact: compactSummary.lastCompact,
    tokenSavings: compactSummary.savingsLabel,
    compactLanes: formatBreakdown(
      compactSummary.bySource,
      (entry) => `${entry.source} ${entry.entryCount} / ${entry.savingsLabel}`,
    ),
    contextPressure: `${compactPressure.estimatedTotalTokens} est / soft ${compactPressure.softThreshold} / hard ${compactPressure.hardThreshold} (${compactPressure.phase})`,
    thresholdCompact: `${compactPressure.stats.thresholdHits} runs (soft ${compactPressure.stats.softHits} / hard ${compactPressure.stats.hardHits})`,
    promptCache: `${promptCacheStats.entryCount} entries / ${promptCacheStats.totalHits} hits`,
    cacheLanes: formatBreakdown(
      promptCacheStats.byKind,
      (entry) => `${entry.kind} ${entry.totalHits} hit${entry.totalHits === 1 ? '' : 's'}`,
    ),
    outputCompression: `${outputCompressionStats.entryCount} entries / ${outputCompressionStats.savingsLabel}${formatRecoveryLabel(outputCompressionStats.recoveryCount)}`,
    outputLanes: formatBreakdown(
      outputCompressionStats.byProfile,
      (entry) => `${entry.profile} ${entry.entryCount} / ${entry.savingsLabel}`,
    ),
    defaultModel: config.router.defaultModel,
    director: resolveDirector(config),
    directorTrace: buildDirectorTrace(rawConfigForTrace, config),
    projectImportant,
  };
}

const PROJECT_IMPORTANT_STATE_LABELS = {
  ready: (pi) => `ready / ${pi.codePointCount.toLocaleString('en-US')} of 6,000 code points`,
  oversized: () => 'oversized / >6,000 code points / injects first 6,000',
  empty: () => 'empty / not injected',
  missing: () => 'missing / not injected',
  'invalid-utf8': () => 'invalid UTF-8 / not injected',
  'unsafe-control': () => 'unsupported control characters / not injected',
  'secret-blocked': () => 'secret-blocked / not injected',
  'unsafe-type': () => 'unsafe symlink / not injected',
  unreadable: () => 'unreadable / not injected',
};

function formatProjectImportantRules(pi) {
  const formatter = PROJECT_IMPORTANT_STATE_LABELS[pi?.state] ?? (() => 'unreadable / not injected');
  return formatter(pi);
}

function formatProjectImportantWiring(pi) {
  const mark = (wired) => (wired ? '✓' : '✗');
  const parts = [`Claude runtime ${mark(pi.wiring.claude)}`];
  if (pi.wiring.omp !== undefined) parts.push(`omp runtime ${mark(pi.wiring.omp)}`);
  if (pi.wiring.codex !== undefined) parts.push(`Codex fallback ${mark(pi.wiring.codex)}`);
  return parts.join(' / ');
}

export function formatStatusReport(report) {
  return [
    `UKit v${report.version} — Status`,
    '─────────────────────',
    `${padLabel('Project')} ${report.projectName}`,
    `${padLabel('Project rules')} ${formatProjectImportantRules(report.projectImportant)}`,
    `${padLabel('Rule wiring')} ${formatProjectImportantWiring(report.projectImportant)}`,
    ...(report.projectImportant.opencodeSteer ? [report.projectImportant.opencodeSteer] : []),
    `${padLabel('Adapters')} ${report.adapters.join(', ')}`,
    `${padLabel('Memory items')} ${report.memoryCounts.projectCount} project / ${report.memoryCounts.sessionCount} session / ${report.memoryCounts.userCount} user`,
    `${padLabel('Last compact')} ${report.lastCompact}`,
    `${padLabel('Token savings')} ${report.tokenSavings}`,
    `${padLabel('Compact lanes')} ${report.compactLanes}`,
    `${padLabel('Ctx pressure')} ${report.contextPressure}`,
    `${padLabel('Threshold cmp')} ${report.thresholdCompact}`,
    `${padLabel('Local p-cache')} ${report.promptCache}`,
    `${padLabel('Provider cache')} unknown (host telemetry unavailable)`,
    `${padLabel('Cache lanes')} ${report.cacheLanes}`,
    `${padLabel('Output comp.')} ${report.outputCompression}`,
    `${padLabel('Output lanes')} ${report.outputLanes}`,
    `${padLabel('Model')} ${report.defaultModel}`,
    ...(report.director ? [`${padLabel('Director')} ${report.director.engine} / model ${report.director.model ?? 'host default'}`] : []),
    ...(report.directorTrace?.dropped ? [`${padLabel('Dir. saved')} engine ${JSON.stringify(report.directorTrace.persisted.engine ?? null)} / model ${JSON.stringify(report.directorTrace.persisted.model ?? null)} (not usable; resolved value above applies)`] : []),
    ...(report.directorTrace ? [`${padLabel('Worker lanes')} ${['lite', 'code', 'smart'].map((t) => `${t} ${report.directorTrace.workers[t].claudeModel ?? '?'}|${report.directorTrace.workers[t].genericModel ?? '?'}|${report.directorTrace.workers[t].ompRole ?? '?'}`).join(' / ')}`] : []),
  ];
}
