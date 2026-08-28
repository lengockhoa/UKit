import { loadShippedCompactBudget } from '../core/compact/contextBudget.js';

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

export function buildTemplateVariables({ projectContext, stackContext, packageVersion, providerContext, withCodegraph = false }) {
  // Derived, never hand-written: .claude/settings.json is read by Claude Code itself and so
  // cannot consult .ukit/storage/config.json at runtime. Baking the window in here keeps
  // compact.hardCapTokens the single number that retunes both.
  const { autoCompactWindow } = loadShippedCompactBudget();

  return {
    compact: {
      autoCompactWindow: String(autoCompactWindow),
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
    codegraphSection: withCodegraph ? CODEGRAPH_SECTION : '',
  };
}
