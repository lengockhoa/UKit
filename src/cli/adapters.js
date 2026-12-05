export const OPTIONAL_ADAPTERS = [
  {
    key: 'codex',
    label: 'OpenAI Codex',
    itemIds: [
      'multi-codex-skills-link',
      'multi-codex-ukit-link',
      'multi-codex-readme',
      'multi-codex-settings-json',
      'multi-codex-settings-local',
      'multi-codex-agents-link',
    ],
    managedPaths: [
      '.codex/skills',
      '.codex/ukit',
      '.codex/README.md',
      '.codex/settings.json',
      '.codex/settings.local.json',
      '.codex/agents',
    ],
  },
  {
    key: 'omp',
    label: 'Oh My Pi (omp)',
    itemIds: [
      'multi-omp-agents-md',
      'multi-omp-rules',
      'multi-omp-config',
      'multi-omp-readme',
      'multi-omp-hook-bridge',
      'multi-omp-agent-bug-debugger',
      'multi-omp-agent-code-reviewer',
      'multi-omp-agent-feature-implementer',
      'multi-omp-agent-handoff-planner',
      'multi-omp-agent-ukit-small-task-maintainer',
      'multi-omp-agent-ukit-vision-analyst',
      'multi-omp-agent-ukit-deep-reasoner',
    ],
    managedPaths: [
      '.omp/AGENTS.md',
      '.omp/RULES.md',
      '.omp/config.yml',
      '.omp/README.md',
      '.omp/hooks/pre/ukit-bridge.js',
      // Listed file-by-file, unlike Codex's single '.codex/agents' entry. Codex's is a
      // symlink; omp's is a real directory of real files (manifest: omp skips .claude/agents,
      // so these must be real). Deselect calls removeFileOrLinkOnly, which refuses real
      // directories — a single '.omp/agents' entry would drop all seven from install.json
      // while leaving them on disk, orphaned and no longer tracked. Keep in sync with
      // buildFallbackPaths in src/core/uninstall.js.
      '.omp/agents/bug-debugger.md',
      '.omp/agents/code-reviewer.md',
      '.omp/agents/feature-implementer.md',
      '.omp/agents/handoff-planner.md',
      '.omp/agents/ukit-small-task-maintainer.md',
      '.omp/agents/ukit-vision-analyst.md',
      '.omp/agents/ukit-deep-reasoner.md',
    ],
  },
];

export const ADAPTER_BY_KEY = new Map(OPTIONAL_ADAPTERS.map((adapter) => [adapter.key, adapter]));
export const DEFAULT_OPTIONAL_TOOL_KEYS = OPTIONAL_ADAPTERS.map((adapter) => adapter.key);

export const TOOL_ALIASES = new Map([
  ['claude', 'claude'],
  ['claude-code', 'claude'],
  ['codex', 'codex'],
  ['openai-codex', 'codex'],
  ['omp', 'omp'],
  ['oh-my-pi', 'omp'],
]);

export const TOOLS_FLAG_HELP = 'all|none|claude,codex,omp';

export function parseToolsArg(argv = []) {
  let toolsArg = null;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--tools') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`Missing value for --tools. Use --tools=${TOOLS_FLAG_HELP}`);
      }
      toolsArg = value;
      index += 1;
      continue;
    }

    if (arg.startsWith('--tools=')) {
      toolsArg = arg.slice('--tools='.length);
      continue;
    }

    throw new Error(`Unknown option: ${arg}. Supported: --tools=${TOOLS_FLAG_HELP}`);
  }

  return toolsArg;
}

export function resolveOptionalToolKeys(toolsArg) {
  if (toolsArg === null) {
    return [...DEFAULT_OPTIONAL_TOOL_KEYS];
  }

  const normalized = toolsArg.trim().toLowerCase();

  if (!normalized) {
    // `--tools=` / `--tools ""` used to fall through to an empty selection —
    // silently deselecting every optional adapter. Treat it as a missing value.
    throw new Error(`Missing value for --tools. Use --tools=${TOOLS_FLAG_HELP}`);
  }

  if (normalized === 'all') {
    return [...DEFAULT_OPTIONAL_TOOL_KEYS];
  }

  if (normalized === 'none') {
    return [];
  }

  const selectedOptional = new Set();
  for (const rawToken of toolsArg.split(',')) {
    const token = rawToken.trim();
    if (!token) continue;

    const normalizedToken = token.toLowerCase();
    if (normalizedToken === 'antigravity' || normalizedToken === 'google-antigravity') {
      throw new Error(
        `Antigravity has been removed as a UKit adapter. Allowed: ${TOOLS_FLAG_HELP}`,
      );
    }

    // legacy: 'opencode'/'open-code' were adapters until the OpenCode lane was removed.
    // Warn + ignore so `--tools=opencode` still exits 0 instead of hard-failing.
    if (normalizedToken === 'opencode' || normalizedToken === 'open-code') {
      console.warn(
        `[UKit] '${token}' was removed as a UKit adapter — ignoring. Allowed: ${TOOLS_FLAG_HELP}`,
      );
      continue;
    }

    const normalizedTool = TOOL_ALIASES.get(normalizedToken) ?? null;
    if (!normalizedTool) {
      throw new Error(`Unknown tool '${token}'. Allowed: ${TOOLS_FLAG_HELP}`);
    }

    if (normalizedTool !== 'claude') {
      selectedOptional.add(normalizedTool);
    }
  }

  return OPTIONAL_ADAPTERS
    .map((adapter) => adapter.key)
    .filter((adapterKey) => selectedOptional.has(adapterKey));
}

export function toSelectedAdapterItemIds(optionalToolKeys) {
  const itemIds = [];

  for (const key of optionalToolKeys) {
    const adapter = ADAPTER_BY_KEY.get(key);
    if (!adapter) {
      throw new Error(`Unsupported adapter key: ${key}`);
    }
    itemIds.push(...adapter.itemIds);
  }

  return itemIds;
}

export function formatSelectedTools(optionalToolKeys) {
  const optionalLabels = optionalToolKeys
    .map((key) => ADAPTER_BY_KEY.get(key))
    .filter(Boolean)
    .map((adapter) => adapter.label);

  return optionalLabels.length > 0
    ? `Claude Code, ${optionalLabels.join(', ')}`
    : 'Claude Code';
}
