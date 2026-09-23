const SHARED_IMPACT_PATTERNS = [
  {
    regex: /^\.claude\/hooks\//,
    label: 'installed-hook-runtime',
  },
  {
    regex: /^\.claude\/ukit\//,
    label: 'installed-helper-runtime',
  },
  {
    regex: /^\.codex\//,
    label: 'installed-codex-runtime',
  },
  {
    regex: /^src\/index\//,
    label: 'shared-index-runtime',
  },
  {
    regex: /^src\/core\/(runInstallPipeline|applyPlan|buildPlan|diffPlan|metadata|migrateLegacy|uninstall|runtimeConfig|runtimePaths)\.js$/,
    label: 'shared-install-runtime',
  },
  {
    regex: /^src\/core\/(output|token|compact)\//,
    label: 'shared-token-runtime',
  },
  {
    regex: /^template_project\/\.claude\/hooks\//,
    label: 'installed-hook-runtime',
  },
  {
    regex: /^template_project\/\.claude\/ukit\//,
    label: 'installed-helper-runtime',
  },
  {
    regex: /^manifests\/platform\.full\.yaml$/,
    label: 'install-manifest',
  },
  {
    regex: /^template_project\//,
    label: 'published-template-surface',
  },
];

const MIRROR_PAIRS = [
  {
    source: 'src/index/buildIndex.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds source index behavior',
  },
  {
    source: 'src/index/queryIndex.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds source query behavior',
  },
  {
    source: 'src/index/resolveContext.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds context resolution behavior',
  },
  {
    source: 'src/index/verificationPlan.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds verification planning behavior',
  },
  {
    source: 'src/index/taskRouting.js',
    mirror: 'template_project/.claude/ukit/index/route-task.mjs',
    reason: 'installed route-task helper mirrors source task routing behavior',
  },
  {
    source: 'src/index/routeCatalog.js',
    mirror: 'template_project/.claude/ukit/index/route-catalog.mjs',
    reason: 'installed route catalog must match source route catalog',
  },
  {
    source: 'src/core/output/index.js',
    mirror: 'template_project/.claude/ukit/runtime/output-compression.mjs',
    reason: 'source output compression runtime should stay aligned with installed hook runtime',
  },
  {
    source: 'src/core/token/index.js',
    mirror: 'template_project/.claude/ukit/runtime/token-utils.mjs',
    reason: 'source token runtime should stay aligned with installed token utilities',
  },
  {
    source: 'src/core/compact/threshold.js',
    mirror: 'template_project/.claude/ukit/runtime/compact-threshold.mjs',
    reason: 'source compact threshold runtime should stay aligned with installed compact threshold hook',
  },
];

function normalizePath(filePath) {
  return String(filePath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function isSharedImpactFile(filePath) {
  const normalized = normalizePath(filePath);
  return SHARED_IMPACT_PATTERNS.some((entry) => entry.regex.test(normalized));
}

export function classifyImpactRisk(filePaths = []) {
  const normalizedPaths = [...new Set(filePaths.map(normalizePath).filter(Boolean))];
  const riskLabels = [];

  for (const filePath of normalizedPaths) {
    for (const entry of SHARED_IMPACT_PATTERNS) {
      if (entry.regex.test(filePath) && !riskLabels.includes(entry.label)) {
        riskLabels.push(entry.label);
      }
    }
  }

  return {
    changedFiles: normalizedPaths,
    riskLabels,
    requiresImpactCheck: riskLabels.length > 0,
  };
}

export function findMirrorCounterparts(filePaths = []) {
  const normalizedSet = new Set(filePaths.map(normalizePath).filter(Boolean));
  const counterparts = [];

  for (const pair of MIRROR_PAIRS) {
    if (normalizedSet.has(pair.source)) {
      counterparts.push({ filePath: pair.mirror, reason: pair.reason, source: pair.source });
    }
    if (normalizedSet.has(pair.mirror)) {
      counterparts.push({ filePath: pair.source, reason: pair.reason, source: pair.mirror });
    }
  }

  return counterparts.filter((entry, index, list) => (
    list.findIndex((candidate) => candidate.filePath === entry.filePath && candidate.source === entry.source) === index
  ));
}

export { MIRROR_PAIRS, SHARED_IMPACT_PATTERNS };
