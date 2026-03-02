import { buildPathConfig } from '../../core/paths.js';
import { runInstallPipeline } from '../../core/runInstallPipeline.js';
import { pathExists, removeLinkOrDir } from '../../core/fileOps.js';
import { spawn } from 'node:child_process';
import { chmod } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import path from 'node:path';

const OPTIONAL_ADAPTERS = [
  {
    key: 'codex',
    label: 'Codex',
    itemIds: ['multi-codex-skills-link', 'multi-codex-commands-link', 'multi-codex-config', 'multi-codex-workflow'],
    managedPaths: ['.agents/skills', '.agents/commands', '.codex/config.toml', '.codex/WORKFLOW.md'],
  },
  {
    key: 'kilo',
    label: 'Kilo Code',
    itemIds: [
      'multi-kilo-skills-link',
      'multi-kilo-commands-link',
      'multi-kilo-rules-conventions',
      'multi-kilo-rules-safety',
      'multi-kilo-mcp',
    ],
    managedPaths: [
      '.kilocode/skills',
      '.kilocode/commands',
      '.kilocode/rules/coding-conventions.md',
      '.kilocode/rules/safety.md',
      '.kilocode/mcp.json',
    ],
  },
  {
    key: 'antigravity',
    label: 'Antigravity',
    itemIds: [
      'multi-antigravity-skills-link',
      'multi-antigravity-commands-link',
      'multi-antigravity-rules',
      'multi-antigravity-readme',
    ],
    managedPaths: [
      '.antigravity/skills',
      '.antigravity/commands',
      '.antigravity/rules/rules.md',
      '.antigravity/README.md',
    ],
  },
];

const ADAPTER_BY_KEY = new Map(OPTIONAL_ADAPTERS.map((adapter) => [adapter.key, adapter]));
const DEFAULT_OPTIONAL_TOOL_KEYS = OPTIONAL_ADAPTERS.map((adapter) => adapter.key);

const TOOL_ALIASES = new Map([
  ['claude', 'claude'],
  ['claude-code', 'claude'],
  ['codex', 'codex'],
  ['kilo', 'kilo'],
  ['kilo-code', 'kilo'],
  ['kilocode', 'kilo'],
  ['antigravity', 'antigravity'],
]);

const TOOLS_FLAG_HELP = 'all|none|claude,codex,kilo,antigravity';

function parseInstallArgs(argv = []) {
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

    throw new Error(`Unknown install option: ${arg}. Supported: --tools=${TOOLS_FLAG_HELP}`);
  }

  return { toolsArg };
}

function normalizeToolToken(rawToken) {
  const token = rawToken.trim().toLowerCase();
  return TOOL_ALIASES.get(token) ?? null;
}

function resolveOptionalToolsFromToolsArg(toolsArg) {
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
    if (!token) {
      continue;
    }

    const normalizedTool = normalizeToolToken(token);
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

function ensureInteractivePromptAvailable() {
  if (!input.isTTY || !output.isTTY) {
    throw new Error(
      `Interactive selection requires a TTY. Use --tools=${TOOLS_FLAG_HELP} in non-interactive environments.`,
    );
  }
}

function parsePromptSelection(answer) {
  const trimmed = answer.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') {
    return [...DEFAULT_OPTIONAL_TOOL_KEYS];
  }

  if (trimmed.toLowerCase() === 'none') {
    return [];
  }

  const selectedOptional = new Set();

  for (const rawToken of trimmed.split(',')) {
    const token = rawToken.trim();
    if (!token) {
      continue;
    }

    if (/^\d+$/.test(token)) {
      const numericIndex = Number.parseInt(token, 10);
      const adapter = OPTIONAL_ADAPTERS[numericIndex - 1];
      if (!adapter) {
        throw new Error(
          `Invalid selection '${token}'. Choose 1-${OPTIONAL_ADAPTERS.length}, all, or none.`,
        );
      }
      selectedOptional.add(adapter.key);
      continue;
    }

    const normalizedTool = normalizeToolToken(token);
    if (!normalizedTool) {
      throw new Error(`Unknown selection '${token}'. Use numbers, names, all, or none.`);
    }

    if (normalizedTool !== 'claude') {
      selectedOptional.add(normalizedTool);
    }
  }

  return OPTIONAL_ADAPTERS
    .map((adapter) => adapter.key)
    .filter((adapterKey) => selectedOptional.has(adapterKey));
}

async function promptOptionalTools() {
  ensureInteractivePromptAvailable();

  console.log('[UKit] Select tools to install:');
  console.log('[UKit]   [x] Claude Code (core, always installed)');

  OPTIONAL_ADAPTERS.forEach((adapter, index) => {
    console.log(`[UKit]   [ ] ${index + 1}. ${adapter.label}`);
  });

  console.log(
    `[UKit] Enter numbers (comma-separated), names, 'all', or 'none'. Press Enter for all optional adapters.`,
  );

  const line = readline.createInterface({ input, output });

  try {
    while (true) {
      const answer = await line.question('[UKit] Tool selection: ');
      try {
        return parsePromptSelection(answer);
      } catch (error) {
        console.log(`[UKit] ${error.message}`);
      }
    }
  } finally {
    line.close();
  }
}

function toSelectedAdapterItemIds(optionalToolKeys) {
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

function formatSelectedTools(optionalToolKeys) {
  const optionalLabels = optionalToolKeys
    .map((key) => ADAPTER_BY_KEY.get(key))
    .filter(Boolean)
    .map((adapter) => adapter.label);

  return optionalLabels.length > 0
    ? `Claude Code, ${optionalLabels.join(', ')}`
    : 'Claude Code';
}

function getDeselectedAdapterKeys(optionalToolKeys) {
  const selected = new Set(optionalToolKeys);
  return DEFAULT_OPTIONAL_TOOL_KEYS.filter((key) => !selected.has(key));
}

async function adapterHasManagedFiles(projectRoot, adapter) {
  for (const relativePath of adapter.managedPaths) {
    const absolutePath = path.join(projectRoot, relativePath);
    if (await pathExists(absolutePath)) {
      return true;
    }
  }

  return false;
}

async function promptYesNo(line, question) {
  while (true) {
    const answer = (await line.question(question)).trim().toLowerCase();

    if (answer === '') {
      return false;
    }

    if (answer === 'y' || answer === 'yes') {
      return true;
    }

    if (answer === 'n' || answer === 'no') {
      return false;
    }

    console.log('[UKit] Please answer y/yes or n/no.');
  }
}

async function pruneDeselectedAdapters({ projectRoot, optionalToolKeys }) {
  const deselectedKeys = getDeselectedAdapterKeys(optionalToolKeys);
  if (deselectedKeys.length === 0) {
    return;
  }

  const existingDeselectedAdapters = [];
  for (const key of deselectedKeys) {
    const adapter = ADAPTER_BY_KEY.get(key);
    if (!adapter) {
      continue;
    }

    if (await adapterHasManagedFiles(projectRoot, adapter)) {
      existingDeselectedAdapters.push(adapter);
    }
  }

  if (existingDeselectedAdapters.length === 0) {
    return;
  }

  if (!input.isTTY || !output.isTTY) {
    const adapterNames = existingDeselectedAdapters.map((adapter) => adapter.label).join(', ');
    console.log(
      `[UKit] Deselected adapters with existing files detected (${adapterNames}). Skipping removal in non-interactive mode.`,
    );
    return;
  }

  const line = readline.createInterface({ input, output });

  try {
    for (const adapter of existingDeselectedAdapters) {
      const shouldRemove = await promptYesNo(
        line,
        `[UKit] ${adapter.label} is deselected, but existing files were found. Remove now? (y/N): `,
      );

      if (!shouldRemove) {
        continue;
      }

      let removedCount = 0;
      for (const relativePath of adapter.managedPaths) {
        const absolutePath = path.join(projectRoot, relativePath);
        if (await removeLinkOrDir(absolutePath)) {
          removedCount += 1;
        }
      }

      console.log(`[UKit] Removed ${removedCount} ${adapter.label} path(s).`);
    }
  } finally {
    line.close();
  }
}

export async function runInstall({ packageRoot, projectRoot, packageVersion, argv = [] }) {
  const { toolsArg } = parseInstallArgs(argv);
  const selectedOptionalTools = toolsArg === null
    ? await promptOptionalTools()
    : resolveOptionalToolsFromToolsArg(toolsArg);

  await pruneDeselectedAdapters({
    projectRoot,
    optionalToolKeys: selectedOptionalTools,
  });

  const selectedAdapterItemIds = toSelectedAdapterItemIds(selectedOptionalTools);
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });

  const result = await runInstallPipeline({
    packageVersion,
    pathConfig,
    dryRun: false,
    selectedAdapterItemIds,
  });

  console.log('[UKit] Install completed.');
  console.log(`[UKit] Project: ${result.projectContext.project.name}`);
  console.log(`[UKit] Manifest: ${result.manifest.name} (v${result.manifest.version})`);
  console.log(`[UKit] Detected packs: ${result.stackContext.detectedPacks.join(', ')}`);
  console.log(`[UKit] Tools selected: ${formatSelectedTools(selectedOptionalTools)}`);
  console.log(
    `[UKit] Summary: create=${result.summary.create}, update=${result.summary.update}, unchanged=${result.summary.unchanged}, skip=${result.summary.skip}`,
  );
  const providerNames = Object.keys(result.providerContext.providers);
  const providerStatus = providerNames
    .map((name) => `${name}=${result.providerContext.providers[name].supported}`)
    .join(', ');
  console.log(
    `[UKit] Providers: ${providerStatus}, all=${result.providerContext.allSupported}`,
  );

  console.log('[UKit] Docs baseline required: docs/PROJECT.md, docs/MEMORY.md, docs/WORKLOG.md');

  if (result.backup.backupId) {
    console.log(`[UKit] Backup created: ${result.backup.backupId}`);
  } else {
    console.log('[UKit] Backup not needed (no updated files).');
  }

  // Run MCP setup script if it exists in the project
  const mcpSetupScript = path.join(projectRoot, 'ukit', 'scripts', 'setup-mcp.sh');
  if (existsSync(mcpSetupScript)) {
    await chmod(mcpSetupScript, 0o755);
    console.log('[UKit] Running MCP setup...');
    await runMcpSetup(mcpSetupScript, projectRoot);
  }
}

async function runMcpSetup(scriptPath, projectRoot) {
  return new Promise((resolve, reject) => {
    const proc = spawn('bash', [scriptPath], {
      cwd: projectRoot,
      stdio: 'inherit',
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`MCP setup failed with exit code ${code}`));
      }
    });

    proc.on('error', (error) => {
      reject(new Error(`MCP setup failed: ${error.message}`));
    });
  });
}
