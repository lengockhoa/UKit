export const OPTIONAL_ADAPTERS = [
  {
    key: 'antigravity',
    label: 'Antigravity',
    itemIds: [
      'multi-antigravity-skills-link',
      'multi-antigravity-ukit-link',
      'multi-antigravity-rules',
      'multi-antigravity-readme',
      'multi-antigravity-agents-link',
    ],
    managedPaths: [
      '.antigravity/skills',
      '.antigravity/ukit',
      '.antigravity/rules/rules.md',
      '.antigravity/README.md',
      '.antigravity/agents',
    ],
  },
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
    key: 'opencode',
    label: 'OpenCode',
    itemIds: [
      'multi-opencode-config',
    ],
    managedPaths: [
      'opencode.json',
    ],
  },
];

export const ADAPTER_BY_KEY = new Map(OPTIONAL_ADAPTERS.map((adapter) => [adapter.key, adapter]));
export const DEFAULT_OPTIONAL_TOOL_KEYS = OPTIONAL_ADAPTERS.map((adapter) => adapter.key);

export const TOOL_ALIASES = new Map([
  ['claude', 'claude'],
  ['claude-code', 'claude'],
  ['antigravity', 'antigravity'],
  ['codex', 'codex'],
  ['openai-codex', 'codex'],
  ['opencode', 'opencode'],
  ['open-code', 'opencode'],
]);

export const TOOLS_FLAG_HELP = 'all|none|claude,antigravity,codex,opencode';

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

    const normalizedTool = TOOL_ALIASES.get(token.toLowerCase()) ?? null;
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
