import path from 'node:path';
import fs from 'node:fs/promises';
import { pathExists, readJsonIfExists } from './fileOps.js';
import { buildRuntimePaths } from './runtimePaths.js';
import { loadRuntimeConfig, inspectRuntimeConfig, resolveDirector } from './runtimeConfig.js';
import { summarizeOutputHistory } from './output/index.js';
import { buildPromptCacheStats } from './token/index.js';
import { countMemoryItems } from './memory/store.js';
import { readRecordStore } from './memory/recordStore.js';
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

// C2: effective host model behind a null director.model, read like Claude Code does for the project: settings.local.json over
// settings.json `model`. Returns {value, source} or null when neither file names one (the host's own default then applies).
export async function resolveHostModel(projectRoot) {
  for (const name of ['settings.local.json', 'settings.json']) {
    const j = await readJsonIfExists(path.join(projectRoot, '.claude', name)).catch(() => null);
    if (j && typeof j.model === 'string' && j.model.trim() !== '') return { value: j.model.trim(), source: name };
  }
  return null;
}

// V5-05 #489: the seven canonical presets (Claude Code agent files). Valid = present, frontmatter `name` equals the file
// stem and a model is declared; duplicate = the same frontmatter name declared by more than one file.
export const CANONICAL_PRESETS = Object.freeze(['bug-debugger', 'code-reviewer', 'feature-implementer', 'handoff-planner', 'ukit-deep-reasoner', 'ukit-small-task-maintainer', 'ukit-vision-analyst']);
export async function inspectPresets(projectRoot) { return (await scanPresets(projectRoot)).summary; }
const declaredName = (text) => /^name:\s*["']?([^\s"']+)["']?\s*$/m.exec(text.split('---')[1] ?? '')?.[1] ?? null;
async function scanPresets(projectRoot) {
  const dir = path.join(projectRoot, '.claude', 'agents');
  let all = [];
  try { all = (await fs.readdir(dir)).filter((f) => f.endsWith('.md')).sort(); } catch { /* no agents dir */ }
  const files = all.filter((f) => CANONICAL_PRESETS.includes(f.slice(0, -3)));
  const declared = new Map(); // declared preset name -> files that declare it
  const invalid = [];
  // Every agent file is scanned for its declared name, so a custom file that re-declares a canonical preset name is a
  // duplicate; only the canonical files count toward valid/invalid.
  for (const f of all) {
    const stem = f.slice(0, -3);
    const canonical = CANONICAL_PRESETS.includes(stem);
    const fm = (await fs.readFile(path.join(dir, f), 'utf8').catch(() => '')).split('---')[1] ?? '';
    const name = declaredName(`---${fm}`);
    const hasModel = /^model:\s*\S+/m.test(fm);
    if (canonical || CANONICAL_PRESETS.includes(name)) declared.set(name ?? `<${stem}>`, [...(declared.get(name ?? `<${stem}>`) ?? []), f]);
    if (canonical && (name !== stem || !hasModel)) invalid.push(stem);
  }
  // omp reads only .omp/agents, so a duplicate there is counted on its own.
  const ompDir = path.join(projectRoot, '.omp', 'agents');
  const ompFiles = await fs.readdir(ompDir).then((l) => l.filter((f) => f.endsWith('.md')).sort(), () => []);
  for (const f of ompFiles) {
    const name = declaredName(await fs.readFile(path.join(ompDir, f), 'utf8').catch(() => ''));
    if (CANONICAL_PRESETS.includes(name)) declared.set(`${name} on omp`, [...(declared.get(`${name} on omp`) ?? []), f]);
  }
  const duplicateFiles = Object.fromEntries([...declared].filter(([, names]) => names.length > 1));
  const duplicates = Object.keys(duplicateFiles);
  const present = CANONICAL_PRESETS.filter((p) => files.includes(`${p}.md`) && !invalid.includes(p));
  const summary = { expected: CANONICAL_PRESETS.length, valid: present.length, missing: CANONICAL_PRESETS.filter((p) => !files.includes(`${p}.md`)), invalid, duplicates };
  return { summary, duplicateFiles };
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
  const inspected = await inspectRuntimeConfig(projectRoot).catch(() => null);
  const rawConfigForTrace = inspected?.rawConfig ?? null;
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
  // A store that cannot be read counts as zero items: say so instead of showing an empty memory.
  const memoryState = (await readRecordStore(runtimePaths.memoryV2RecordsPath)).state;
  const memoryUnreadable = memoryState === 'corrupt' || memoryState === 'unsupported-schema'
    ? runtimePaths.memoryV2RecordsPath : null;
  const adapters = await detectAdapterLabels(projectRoot, config.agent);

  // TASK-044 — typed projectImportant state + conditional adapter wiring (spec §13).
  const installMetaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');
  const installMeta = await readStatusJson(installMetaPath);
  const recordOk = installMeta !== null && (installMeta.files == null || Array.isArray(installMeta.files));
  const installRecord = recordOk || !(await pathExists(path.join(projectRoot, '.claude', 'ukit')))
    ? null
    : (await pathExists(installMetaPath))
      ? 'unreadable - remove .claude/ukit/.ukit/install.json, then run `ukit install`'
      : 'missing - run `ukit install` to rebuild .claude/ukit/.ukit/install.json';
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
    characterCount: piInspection.characterCount ?? piInspection.codePointCount,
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

  const presetScan = await scanPresets(projectRoot);
  return {
    version: config.version,
    projectName: projectContext.project.name,
    installRecord,
    adapters,
    memoryCounts,
    memoryUnreadable,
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
    hostModel: await resolveHostModel(projectRoot),
    director: resolveDirector(config),
    directorTrace: buildDirectorTrace(rawConfigForTrace, config),
    presets: presetScan.summary,
    presetDuplicateFiles: presetScan.duplicateFiles,
    routeFallback: config?.orchestration?.routeFallback ?? null,
    configErrors: inspected?.errors ?? [],
    projectImportant,
  };
}

const PROJECT_IMPORTANT_STATE_LABELS = {
  ready: (pi) => `ready / ${(pi.characterCount ?? pi.codePointCount).toLocaleString('en-US')} of 6,000 characters`,
  oversized: () => 'oversized / >6,000 characters / injects first 6,000',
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

// One line in the ordinary report, only when a preset needs attention: a duplicate name leaves two files competing for
// one preset, so the files are named and the owner can choose which one stays.
function formatPresetProblems(pr, files = {}) {
  if (!pr || pr.missing.length === pr.expected) return []; // no preset files at all: an install without them, not a fault
  const bad = [...pr.missing.map((m) => `missing ${m}`), ...pr.invalid.map((m) => `invalid ${m}`), ...pr.duplicates.map((m) => `duplicate ${m}${files[m] ? ` (${files[m].join(', ')})` : ''}`)];
  return bad.length ? [`${padLabel('Presets')} ${pr.valid}/${pr.expected} valid; ${bad.join('; ')}`] : [];
}

export function formatStatusReport(report) {
  return [
    `UKit v${report.version} — Status`,
    '─────────────────────',
    `${padLabel('Project')} ${report.projectName}`,
    ...(report.installRecord ? [`${padLabel('Install record')} ${report.installRecord}`] : []),
    `${padLabel('Project rules')} ${formatProjectImportantRules(report.projectImportant)}`,
    `${padLabel('Rule wiring')} ${formatProjectImportantWiring(report.projectImportant)}`,
    ...(report.projectImportant.opencodeSteer ? [report.projectImportant.opencodeSteer] : []),
    `${padLabel('Adapters')} ${report.adapters.join(', ')}`,
    `${padLabel('Memory items')} ${report.memoryCounts.projectCount} project / ${report.memoryCounts.sessionCount} session / ${report.memoryCounts.userCount} user${report.memoryUnreadable ? ` (NOT counted: cannot read ${report.memoryUnreadable} - damaged or from a newer UKit)` : ''}`,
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
    `${padLabel('Router model')} ${report.defaultModel} (router setting; not the Director model)`,
    ...(report.director ? [`${padLabel('Director')} ${report.director.engine} / model ${report.director.model ?? `host default${report.hostModel ? ` (${report.hostModel.source}: ${report.hostModel.value})` : ''}`}`] : []),
    ...formatPresetProblems(report.presets, report.presetDuplicateFiles),
    ...(report.directorTrace?.dropped ? [`${padLabel('Dir. saved')} engine ${JSON.stringify(report.directorTrace.persisted.engine ?? null)} / model ${JSON.stringify(report.directorTrace.persisted.model ?? null)} (not usable; resolved value above applies)`] : []),
    ...(report.directorTrace ? [`${padLabel('Worker lanes')} ${['lite', 'code', 'smart'].map((t) => `${t} ${report.directorTrace.workers[t].claudeModel ?? '?'}|${report.directorTrace.workers[t].genericModel ?? '?'}|${report.directorTrace.workers[t].ompRole ?? '?'}`).join(' / ')}`] : []),
  ];
}

// V5-05 #227: Vietnamese report of the actual hosts, presets, active Director binding, fallback and safe diagnosis.
// Everything comes from the same report object `ukit status` builds (installed files + validated runtime config).
export function formatStatusReportVi(report) {
  const d = report.director;
  const pr = report.presets;
  const rf = report.routeFallback;
  const lines = [
    `UKit v${report.version} — Báo cáo định tuyến`,
    `Host đang dùng: ${report.adapters.join(', ')}`,
    `Director đang gắn: ${d.engine} / model ${d.model ?? `mặc định của host${report.hostModel ? ` (${report.hostModel.source}: ${report.hostModel.value})` : ''}`}`,
  ];
  if (report.directorTrace?.dropped) lines.push(`Chẩn đoán Director: giá trị đã lưu (engine ${JSON.stringify(report.directorTrace.persisted.engine ?? null)}) không dùng được; đang áp dụng giá trị mặc định ở trên, không khởi chạy với giá trị sai.`);
  if (pr) {
    const bad = [...pr.missing.map((m) => `thiếu ${m}`), ...pr.invalid.map((m) => `sai định dạng ${m}`), ...pr.duplicates.map((m) => `trùng ${m}`)];
    lines.push(`Preset: ${pr.valid}/${pr.expected} hợp lệ${bad.length ? `; ${bad.join(', ')}` : ', không trùng lặp'}`);
  }
  const unavailable = rf?.unavailable ? Object.entries(rf.unavailable).filter(([, v]) => v !== false).map(([t, v]) => `${t}=${v}`) : [];
  const prohibited = Array.isArray(rf?.prohibited) ? rf.prohibited : [];
  lines.push(`Dự phòng: ${unavailable.length || prohibited.length ? `${unavailable.length ? `không khả dụng ${unavailable.join(', ')}` : ''}${unavailable.length && prohibited.length ? '; ' : ''}${prohibited.length ? `cấm ${prohibited.join(', ')}` : ''}` : 'không cấu hình (dùng tuyến ưu tiên)'}`);
  if (report.configErrors?.length) lines.push(`Chẩn đoán cấu hình: ${report.configErrors.length} lỗi; ${report.configErrors[0]}`);
  return lines;
}
