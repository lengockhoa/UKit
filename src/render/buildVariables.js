import { deriveHostBudget } from '../core/compact/contextBudget.js';

const CODEGRAPH_SECTION = `
## CodeGraph Integration (active)

CodeGraph MCP is enabled for this project. When \`codegraph_*\` tools appear in your tool list:
- **Symbol search** → \`codegraph_search\` (replaces \`node .claude/ukit/index/query-index.mjs\`)
- **Context building** → \`codegraph_context\` (replaces \`resolve-context.mjs\`)
- **Impact analysis** → \`codegraph_impact\` (replaces \`impact-context.mjs\`)
- **Call graph** → \`codegraph_trace\`, \`codegraph_callers\`, \`codegraph_callees\` (new capability, no UKit equivalent)

UKit routing, memory, and skill activation remain primary. CodeGraph is the index query layer only.
To disable: rerun \`ukit install\` without \`--with-codegraph\`.
`;

// npm runs only `test` by bare name (`npm lint` is an unknown command); `bun test` is bun's own runner, not the script.
function scriptCommand(packageManager, name) {
  const bare = packageManager === 'npm' ? name === 'test' : packageManager !== 'bun';
  return `${packageManager} ${bare ? '' : 'run '}${name}`;
}

export function buildTemplateVariables({ projectContext, stackContext, packageVersion, providerContext, withCodegraph = false, runtimeConfig }) {
  // Derived, never hand-written: .claude/settings.json is read by Claude Code itself and so
  // cannot consult .ukit/storage/config.json at runtime. Baking the window in here makes
  // compact.contextWindowTokens in the project's config the single number that retunes all hosts.
  const { autoCompactWindow, contextWindowTokens, ompCompactionThresholdTokens } = deriveHostBudget(runtimeConfig?.compact);

  // FR-004 — fail closed: `allow` only on an explicit user opt-in
  // (`orchestration.allowUnsafeEval === true`). Missing, unreadable, or
  // non-boolean config all resolve `deny` — never `prompt`/`ask`, which would
  // dead-end under unattended (SPEC §14).
  const evalApproval = runtimeConfig?.orchestration?.allowUnsafeEval === true ? 'allow' : 'deny';

  return {
    compact: {
      autoCompactWindow: String(autoCompactWindow),
      maxContextTokens: String(contextWindowTokens),
    },
    project: {
      name: projectContext.project.name,
      root: projectContext.project.root,
      stack: stackContext.detectedPacks.join(','),
    },
    runtime: {
      packageManager: projectContext.runtime.packageManager,
      os: projectContext.runtime.os,
      nodeVersion: projectContext.runtime.nodeVersion,
    },
    verification: {
      // CX-10: render only commands whose scripts exist in the target
      // package.json — a hardcoded lint/typecheck list produced a permanently
      // failing verification contract on projects without those scripts.
      requiredBeforeCompletion: JSON.stringify(
        ['test', 'lint', 'typecheck']
          .filter((name) => projectContext?.scripts?.[name])
          .map((name) => scriptCommand(projectContext.runtime.packageManager, name)),
      ),
    },
    stack: {
      // original flags
      frontend: stackContext.flags.frontend,
      backendApi: stackContext.flags.backendApi,
      postgres: stackContext.flags.postgres,
      // new context flags
      typescript: stackContext.flags.typescript ?? false,
      testing: stackContext.flags.testing ?? false,
      nuxt: stackContext.flags.nuxt ?? false,
      next: stackContext.flags.next ?? false,
      flutter: stackContext.flags.flutter ?? false,
      reactNative: stackContext.flags.reactNative ?? false,
      docker: stackContext.flags.docker ?? false,
      monorepo: stackContext.flags.monorepo ?? false,
      git: stackContext.flags.git ?? false,
    },
    providers: {
      unic: providerContext.providers?.unic?.supported ?? false,
    },
    ukit: {
      version: packageVersion,
    },
    user: {
      profile: 'default',
    },
    omp: {
      evalApproval,
      compactionThresholdTokens: String(ompCompactionThresholdTokens),
    },
    codegraphSection: withCodegraph ? CODEGRAPH_SECTION : '',
  };
}
