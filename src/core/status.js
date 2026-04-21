import path from 'node:path';
import { pathExists, readJsonIfExists } from './fileOps.js';
import { buildRuntimePaths } from './runtimePaths.js';
import { loadRuntimeConfig } from './runtimeConfig.js';
import { countMemoryItems } from './memory/store.js';
import { detectProjectContext } from '../context/detectProjectContext.js';

function formatPrimaryAgent(agentKey) {
  if (agentKey === 'claude-code') return 'Claude Code';
  if (agentKey === 'codex') return 'OpenAI Codex';
  if (agentKey === 'antigravity') return 'Antigravity';
  if (agentKey === 'opencode') return 'OpenCode';
  return agentKey || 'Unknown';
}

async function detectAdapterLabels(projectRoot, primaryAgent) {
  const labels = [formatPrimaryAgent(primaryAgent)];

  const checks = [
    { label: 'Antigravity', path: '.antigravity/README.md' },
    { label: 'OpenAI Codex', path: '.codex/settings.json' },
    { label: 'OpenCode', path: 'opencode.json' },
  ];

  for (const check of checks) {
    if (await pathExists(path.join(projectRoot, check.path))) {
      labels.push(check.label);
    }
  }

  return [...new Set(labels)];
}

function normalizeCompactEntries(rawHistory) {
  if (Array.isArray(rawHistory)) {
    return rawHistory;
  }

  if (Array.isArray(rawHistory?.entries)) {
    return rawHistory.entries;
  }

  return [];
}

function buildCompactSummary(entries) {
  if (entries.length === 0) {
    return {
      lastCompact: 'never',
      savingsLabel: 'n/a',
    };
  }

  const sorted = [...entries].sort((left, right) => (left.timestamp ?? 0) - (right.timestamp ?? 0));
  const latest = sorted[sorted.length - 1];
  const totalBefore = sorted.reduce((sum, item) => sum + (item.tokensBefore ?? 0), 0);
  const totalSaved = sorted.reduce((sum, item) => sum + (item.savedTokens ?? 0), 0);
  const percentage = totalBefore > 0 ? Math.trunc((totalSaved / totalBefore) * 100) : 0;

  return {
    lastCompact: latest.timestamp ? new Date(latest.timestamp).toISOString() : 'unknown',
    savingsLabel: `${percentage}% avg`,
  };
}

function padLabel(label) {
  return `${label}:`.padEnd(15, ' ');
}

export async function buildStatusReport(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const runtimeExists = await pathExists(runtimePaths.runtimeRoot);
  if (!runtimeExists) {
    throw new Error('Shared UKit runtime not found. Run `ukit install` first.');
  }

  const projectContext = await detectProjectContext(projectRoot);
  const config = await loadRuntimeConfig(projectRoot);
  const compactHistory = normalizeCompactEntries(await readJsonIfExists(runtimePaths.compactHistoryPath));
  const compactSummary = buildCompactSummary(compactHistory);
  const memoryCounts = await countMemoryItems(projectRoot);
  const adapters = await detectAdapterLabels(projectRoot, config.agent);

  return {
    version: config.version,
    projectName: projectContext.project.name,
    adapters,
    memoryCounts,
    lastCompact: compactSummary.lastCompact,
    tokenSavings: compactSummary.savingsLabel,
    defaultModel: config.router.defaultModel,
    advisorEnabled: Boolean(config.router.advisorEnabled),
  };
}

export function formatStatusReport(report) {
  return [
    `UKit v${report.version} — Status`,
    '─────────────────────',
    `${padLabel('Project')} ${report.projectName}`,
    `${padLabel('Adapters')} ${report.adapters.join(', ')}`,
    `${padLabel('Memory items')} ${report.memoryCounts.projectCount} project / ${report.memoryCounts.sessionCount} session / ${report.memoryCounts.userCount} user`,
    `${padLabel('Last compact')} ${report.lastCompact}`,
    `${padLabel('Token savings')} ${report.tokenSavings}`,
    `${padLabel('Model')} ${report.defaultModel} (advisor: ${report.advisorEnabled ? 'on' : 'off'})`,
  ];
}
