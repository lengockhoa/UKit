import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveContext } from '../../src/index/resolveContext.js';
import { deriveVerificationPlan } from '../../src/index/verificationPlan.js';
import { queryCodeIndex, getFileOutline } from '../../src/index/queryIndex.js';

vi.mock('../../src/index/buildIndex.js', () => ({
  buildCodeIndex: vi.fn().mockResolvedValue({
    fileCount: 3,
    symbolCount: 4,
    importCount: 2,
    testsMapCount: 1,
    hotspotCount: 1,
    parsedCodeFileCount: 1,
    reusedCodeFileCount: 2,
    indexDir: '/proj/.cache/index',
  }),
  isIndexStale: vi.fn().mockResolvedValue(false),
  DEFAULT_INDEX_CACHE_MAX_AGE_MS: 123,
  getIndexArtifactGeneratedAt: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../src/index/queryIndex.js', () => ({
  queryCodeIndex: vi.fn().mockResolvedValue([]),
  getFileOutline: vi.fn().mockResolvedValue([]),
  queryMatchedSymbolNames: vi.fn().mockReturnValue([]),
}));

vi.mock('../../src/bug/triageBug.js', () => ({
  triageBug: vi.fn().mockResolvedValue({
    lane: 'fast',
    confidence: 0.9,
    suspectFiles: ['src/pages/AdminHome.js'],
    recommendedTestCommand: 'npm test -- tests/pages/AdminHome.test.js',
  }),
}));

vi.mock('../../src/index/gitHooks.js', () => ({
  installIndexRefreshHooks: vi.fn().mockResolvedValue({ installed: 1, unchanged: 0 }),
  removeIndexRefreshHooks: vi.fn().mockResolvedValue({ removed: 1, unchanged: 0 }),
}));

vi.mock('../../src/index/resolveContext.js', () => ({
  resolveContext: vi.fn().mockResolvedValue({
    taskType: 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: 'simple' },
    primaryTargets: ['src/pages/AdminHome.js'],
    analogFiles: ['src/pages/AdminReports.js'],
    sharedAbstractions: ['src/composables/useAuth.js'],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: ['src/pages/AdminHome.css'],
    explanations: {
      primaryTargets: [{ filePath: 'src/pages/AdminHome.js', reason: 'query match: symbol_exact:AdminHome' }],
      analogFiles: [{ filePath: 'src/pages/AdminReports.js', reason: 'analog of src/pages/AdminHome.js; shared imports: src/composables/useAuth.js' }],
      sharedAbstractions: [{ filePath: 'src/composables/useAuth.js', reason: 'related composables used by src/pages/AdminHome.js' }],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked to src/pages/AdminHome.js' }],
      styleFiles: [{ filePath: 'src/pages/AdminHome.css', reason: 'style imported by src/pages/AdminHome.js' }],
    },
  }),
}));

vi.mock('../../src/index/verificationPlan.js', () => ({
  deriveVerificationPlan: vi.fn().mockResolvedValue({
    taskType: 'simple',
    packageManager: 'yarn',
    mode: 'targeted-tests-first',
    commands: ['yarn test tests/pages/AdminHome.test.js'],
    fallbackCommands: ['yarn lint', 'yarn typecheck'],
    reasons: ['relatedTests'],
    notes: [],
    executionPolicy: {
      policyMode: 'auto-run-targeted',
      shouldAutoRunPrimaryCommands: true,
      shouldAutoRunTargetedVerification: true,
      shouldEscalateToFallbacks: false,
      shouldAutoRunFallbacks: false,
      requiresHumanConfirmationForBroadOrRisky: false,
      preferredOrder: [
        'yarn test tests/pages/AdminHome.test.js',
        'yarn lint',
        'yarn typecheck',
      ],
      reasons: ['relatedTests'],
    },
    context: {
      primaryTargets: ['src/pages/AdminHome.js'],
      relatedTests: ['tests/pages/AdminHome.test.js'],
    },
  }),
}));

vi.mock('../../src/index/taskRouting.js', () => ({
  deriveTaskRoute: vi.fn().mockResolvedValue({
    activeSkills: [
      { id: 'debugging-toolkit', path: '.claude/skills/debugging-toolkit/SKILL.md', reasons: ['prompt'], score: 8 },
      { id: 'testing-quality', path: '.claude/skills/testing-quality/SKILL.md', reasons: ['prompt'], score: 4 },
    ],
    routingContext: {
      promptText: 'Fix failing AdminHome test and add coverage',
      lastExplicitUserPromptText: 'Fix failing AdminHome test and add coverage',
      commandText: '',
      targetFile: 'src/pages/AdminHome.js',
      contextIntent: 'Fix failing AdminHome test and add coverage',
      taskType: 'simple',
    },
    contextRecommendation: {
      command: 'node .claude/ukit/index/resolve-context.mjs "Fix failing AdminHome test and add coverage" --target "src/pages/AdminHome.js" --type simple',
      preview: {
        primaryTargets: ['src/pages/AdminHome.js'],
        relatedTests: ['tests/pages/AdminHome.test.js'],
      },
    },
    verificationRecommendation: {
      helperCommand: 'node .claude/ukit/index/verify-context.mjs "Fix failing AdminHome test and add coverage" --target "src/pages/AdminHome.js" --type simple',
      commands: ['yarn test tests/pages/AdminHome.test.js'],
      fallbackCommands: ['yarn lint', 'yarn typecheck'],
      executionPolicy: {
        policyMode: 'auto-run-targeted',
      },
    },
    nextAction: {
      type: 'run-primary-verification',
      command: 'yarn test tests/pages/AdminHome.test.js',
      reason: 'Targeted related test available from indexed context.',
      followUpCommands: ['yarn lint', 'yarn typecheck'],
    },
    routeSummary: {
      line: 'task=simple | targets=src/pages/AdminHome.js | tests=tests/pages/AdminHome.test.js | policy=auto-run-targeted | next=yarn test tests/pages/AdminHome.test.js',
      delegateHint: 'bug-debugger',
      nextActionCommand: 'yarn test tests/pages/AdminHome.test.js',
      helperHint: null,
    },
  }),
}));

import { runIndexTools, printIndexHelp } from '../../src/cli/commands/indexTools.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('runIndexTools query content-lane notice', () => {
  async function runQuery(results) {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(queryCodeIndex).mockResolvedValueOnce(results);
    try {
      await runIndexTools({ projectRoot: '/proj', argv: ['query', 'some literal error message here', '--no-outline'] });
      return logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
    } finally {
      logSpy.mockRestore();
    }
  }

  function withStatus(rows, truncated) {
    const out = [...rows];
    Object.defineProperty(out, 'contentLaneTruncated', { value: truncated, enumerable: false });
    return out;
  }

  it('prints a truncation line when the content lane was cut short', async () => {
    const output = await runQuery(withStatus([{ filePath: 'src/a.js', score: 13, tests: [], reasons: [] }], ['max-files']));
    expect(output).toContain('content-lane: truncated (max-files) — results may be incomplete');
  });

  it('prints it even with no matches, and stays silent when the lane was complete', async () => {
    expect(await runQuery(withStatus([], ['time-budget']))).toContain('content-lane: truncated (time-budget)');
    expect(await runQuery(withStatus([{ filePath: 'src/a.js', score: 13, tests: [], reasons: [] }], []))).not.toContain('content-lane');
  });
});

describe('runIndexTools query outline', () => {
  it('prints an outline: block by default for the top query results', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(queryCodeIndex).mockResolvedValueOnce([
      { filePath: 'src/index/resolveContext.js', score: 21, tests: [], reasons: ['symbol_exact:resolveContext'] },
    ]);
    vi.mocked(getFileOutline).mockResolvedValueOnce([
      { line: 42, name: 'resolveContext', type: 'function', signature: 'export function resolveContext(intent, options)' },
      { line: 118, name: 'scoreCandidate', type: 'function', signature: 'function scoreCandidate(entry, descriptor)' },
    ]);

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['query', 'resolveContext'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('outline:');
      expect(output).toContain('42: export function resolveContext(intent, options)');
      expect(output).toContain('118: function scoreCandidate(entry, descriptor)');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('omits the outline: block under --no-outline', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(queryCodeIndex).mockResolvedValueOnce([
      { filePath: 'src/index/resolveContext.js', score: 21, tests: [], reasons: ['symbol_exact:resolveContext'] },
    ]);
    // No getFileOutline once-value is queued on purpose: --no-outline must keep this call
    // from ever happening, and an unconsumed mockResolvedValueOnce leaks into whatever test
    // runs next (vi.clearAllMocks does not drain once-queues), poisoning its first call.
    // The not.toHaveBeenCalled() assertion below is the guard; it needs no queued value.

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['query', 'resolveContext', '--no-outline'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).not.toContain('outline:');
      expect(getFileOutline).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe('runIndexTools', () => {
  it('prints explainable context output for dev workflow', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['context', 'AdminHome', 'login', '--target', 'src/pages/AdminHome.js', '--type', 'simple'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('[UKit] Suggested context:');
      expect(output).toContain('taskType: simple');
      expect(output).toContain('primaryTargets:');
      expect(output).toContain('src/pages/AdminHome.js');
      expect(output).toContain('query match: symbol_exact:AdminHome');
      expect(output).toContain('analogFiles:');
      expect(output).toContain('analog of src/pages/AdminHome.js');
      expect(output).toContain('relatedTests:');
      expect(output).toContain('test linked to src/pages/AdminHome.js');
      expect(output).toContain('styleFiles:');
      expect(output).toContain('style imported by src/pages/AdminHome.js');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('compacts oversized context output without dropping anchor files or reasons', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(resolveContext).mockResolvedValueOnce({
      taskType: 'non-trivial',
      contextBudget: { minFiles: 4, maxFiles: 8, taskType: 'non-trivial' },
      primaryTargets: [
        'src/runtime/a.js',
        'src/runtime/b.js',
        'src/runtime/c.js',
        'src/runtime/d.js',
      ],
      analogFiles: [
        'src/analog/a.js',
        'src/analog/b.js',
        'src/analog/c.js',
      ],
      sharedAbstractions: ['src/shared/cache.js'],
      relatedTests: [
        'tests/runtime/a.test.js',
        'tests/runtime/b.test.js',
        'tests/runtime/c.test.js',
      ],
      styleFiles: [],
      explanations: {
        primaryTargets: [
          { filePath: 'src/runtime/a.js', reason: 'explicit target' },
          { filePath: 'src/runtime/b.js', reason: 'route sibling' },
          { filePath: 'src/runtime/c.js', reason: 'shared runtime dependency' },
          { filePath: 'src/runtime/d.js', reason: 'hot path dependency' },
        ],
        analogFiles: [
          { filePath: 'src/analog/a.js', reason: 'analog match A' },
          { filePath: 'src/analog/b.js', reason: 'analog match B' },
          { filePath: 'src/analog/c.js', reason: 'analog match C' },
        ],
        sharedAbstractions: [
          { filePath: 'src/shared/cache.js', reason: 'shared cache layer' },
        ],
        relatedTests: [
          { filePath: 'tests/runtime/a.test.js', reason: 'targeted regression A' },
          { filePath: 'tests/runtime/b.test.js', reason: 'targeted regression B' },
          { filePath: 'tests/runtime/c.test.js', reason: 'targeted regression C' },
        ],
        styleFiles: [],
      },
    });

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['context', 'tighten', 'runtime', '--target', 'src/runtime/a.js', '--type', 'non-trivial'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('primaryTargets: src/runtime/a.js, src/runtime/b.js, +2 more');
      expect(output).toContain('analogFiles: src/analog/a.js, src/analog/b.js, +1 more');
      expect(output).toContain('relatedTests: tests/runtime/a.test.js, tests/runtime/b.test.js, +1 more');
      expect(output).toContain('explicit target');
      expect(output).toContain('route sibling');
      expect(output).toContain('+2 more reasons');
      expect(output).not.toContain('src/runtime/c.js: shared runtime dependency');
      expect(output).not.toContain('tests/runtime/c.test.js: targeted regression C');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('help text lists the context subcommand', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      printIndexHelp();
      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('context "<intent>"');
      expect(output).toContain('verify "<intent>"');
      expect(output).toContain('route "<prompt>"');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('prints a verification plan derived from related context', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['verify', 'fix', 'AdminHome', '--target', 'src/pages/AdminHome.js', '--type', 'simple'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('[UKit] Suggested verification:');
      expect(output).toContain('mode: targeted-tests-first');
      expect(output).toContain('commands: yarn test tests/pages/AdminHome.test.js');
      expect(output).toContain('fallback: yarn lint, yarn typecheck');
      expect(output).toContain('reasons: relatedTests');
      expect(output).toContain('policy: auto-run-targeted');
      expect(output).toContain('autoRunPrimary: yes');
      expect(output).toContain('autoRunFallbacks: no');
      expect(output).toContain('confirmBroad: no');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('compacts oversized verification output without dropping the first actionable commands', async () => {
    vi.mocked(deriveVerificationPlan).mockResolvedValueOnce({
      taskType: 'non-trivial',
      packageManager: 'yarn',
      mode: 'targeted-tests-first',
      commands: [
        'yarn test tests/pages/AdminHome.test.js',
        'yarn test tests/pages/AdminHome.a11y.test.js',
        'yarn test tests/pages/AdminHome.visual.test.js',
      ],
      fallbackCommands: [
        'yarn test',
        'yarn lint',
        'yarn typecheck',
      ],
      reasons: ['relatedTests', 'riskySkillOrTask', 'sharedScope'],
      notes: [
        'Run related tests first: tests/pages/AdminHome.test.js, tests/pages/AdminHome.a11y.test.js, tests/pages/AdminHome.visual.test.js',
        'Docs-focused change: prefer docs syntax/format verification if available; broad test runs are not the default.',
      ],
      executionPolicy: {
        policyMode: 'auto-run-targeted-then-fallback',
        shouldAutoRunPrimaryCommands: true,
        shouldAutoRunTargetedVerification: true,
        shouldEscalateToFallbacks: true,
        shouldAutoRunFallbacks: true,
        requiresHumanConfirmationForBroadOrRisky: false,
        preferredOrder: [
          'yarn test tests/pages/AdminHome.test.js',
          'yarn test tests/pages/AdminHome.a11y.test.js',
          'yarn test tests/pages/AdminHome.visual.test.js',
          'yarn test',
          'yarn lint',
          'yarn typecheck',
        ],
        reasons: ['relatedTests', 'riskySkillOrTask', 'sharedScope'],
      },
      context: {
        primaryTargets: ['src/pages/AdminHome.js'],
        relatedTests: ['tests/pages/AdminHome.test.js'],
      },
    });

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['verify', 'fix', 'AdminHome', '--target', 'src/pages/AdminHome.js', '--type', 'non-trivial'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('commands: yarn test tests/pages/AdminHome.test.js | same-command: tests/pages/AdminHome.a11y.test.js, +1 more');
      expect(output).toContain('fallback: yarn test, yarn lint, +1 more');
      expect(output).toContain('reasons: relatedTests, riskySkillOrTask, +1 more');
      expect(output).toContain('notes: related-tests-first: tests/pages/AdminHome.test.js, tests/pages/AdminHome.a11y.test.js, tests/pages/AdminHome.visual.test.js | +1 more');
      expect(output).not.toContain('commands: yarn test tests/pages/AdminHome.test.js, yarn test tests/pages/AdminHome.a11y.test.js, +1 more');
      expect(output).not.toContain('yarn typecheck');
      expect(output).toContain('policy: auto-run-targeted-then-fallback');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('keeps npm targeted verification output compact without repeating the shared command prefix', async () => {
    vi.mocked(deriveVerificationPlan).mockResolvedValueOnce({
      taskType: 'simple',
      packageManager: 'npm',
      mode: 'targeted-tests-first',
      commands: [
        'npm test -- tests/pages/AdminHome.test.js',
        'npm test -- tests/pages/AdminHome.a11y.test.js',
        'npm test -- tests/pages/AdminHome.visual.test.js',
      ],
      fallbackCommands: [
        'npm run lint',
        'npm run typecheck',
      ],
      reasons: ['relatedTests'],
      notes: [],
      executionPolicy: {
        policyMode: 'auto-run-targeted',
        shouldAutoRunPrimaryCommands: true,
        shouldAutoRunTargetedVerification: true,
        shouldEscalateToFallbacks: false,
        shouldAutoRunFallbacks: false,
        requiresHumanConfirmationForBroadOrRisky: false,
        preferredOrder: [
          'npm test -- tests/pages/AdminHome.test.js',
          'npm test -- tests/pages/AdminHome.a11y.test.js',
          'npm test -- tests/pages/AdminHome.visual.test.js',
          'npm run lint',
          'npm run typecheck',
        ],
        reasons: ['relatedTests'],
      },
      context: {
        primaryTargets: ['src/pages/AdminHome.js'],
        relatedTests: ['tests/pages/AdminHome.test.js'],
      },
    });

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['verify', 'fix', 'AdminHome', '--target', 'src/pages/AdminHome.js', '--type', 'simple'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('commands: npm test -- tests/pages/AdminHome.test.js | same-command: tests/pages/AdminHome.a11y.test.js, +1 more');
      expect(output).not.toContain('commands: npm test -- tests/pages/AdminHome.test.js, npm test -- tests/pages/AdminHome.a11y.test.js');
      expect(output).toContain('fallback: npm run lint, npm run typecheck');
      expect(output).toContain('policy: auto-run-targeted');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('compacts docs-only verification notes into a shorter canonical display line', async () => {
    vi.mocked(deriveVerificationPlan).mockResolvedValueOnce({
      taskType: 'simple',
      packageManager: 'yarn',
      mode: 'docs-only',
      commands: [],
      fallbackCommands: ['yarn lint'],
      reasons: ['docsOnly'],
      notes: [
        'Docs-focused change: prefer docs syntax/format verification if available; broad test runs are not the default.',
      ],
      executionPolicy: {
        policyMode: 'docs-light',
        shouldAutoRunPrimaryCommands: false,
        shouldAutoRunTargetedVerification: false,
        shouldEscalateToFallbacks: false,
        shouldAutoRunFallbacks: false,
        requiresHumanConfirmationForBroadOrRisky: false,
        preferredOrder: ['yarn lint'],
        reasons: ['docsOnly'],
      },
      context: {
        primaryTargets: ['docs/PROJECT.md'],
        relatedTests: [],
      },
    });

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['verify', 'refresh', 'docs', '--target', 'docs/PROJECT.md', '--type', 'simple'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('mode: docs-only');
      expect(output).toContain('notes: docs-only: prefer docs syntax/format checks; broad tests not default');
      expect(output).not.toContain('Docs-focused change: prefer docs syntax/format verification if available; broad test runs are not the default.');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('prints a task route that Codex/maintainers can use to self-orchestrate skill + context + verification', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['route', 'Fix', 'failing', 'AdminHome', 'test', '--target', 'src/pages/AdminHome.js'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('[UKit] Suggested task route:');
      expect(output).toContain('skills: debugging-toolkit, testing-quality');
      expect(output).toContain('summary: task=simple | targets=src/pages/AdminHome.js | tests=tests/pages/AdminHome.test.js | policy=auto-run-targeted');
      expect(output).toContain('next: yarn test tests/pages/AdminHome.test.js');
      expect(output).toContain('delegate: bug-debugger');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('does not resurrect stale summary policy text when structured routeSummary.policyMode is explicitly cleared', async () => {
    const { deriveTaskRoute } = await import('../../src/index/taskRouting.js');
    vi.mocked(deriveTaskRoute).mockResolvedValueOnce({
      activeSkills: [
        { id: 'debugging-toolkit', path: '.claude/skills/debugging-toolkit/SKILL.md', reasons: ['prompt'], score: 8 },
      ],
      routingContext: {
        promptText: 'Fix failing AdminHome test',
        lastExplicitUserPromptText: 'Fix failing AdminHome test',
        commandText: '',
        targetFile: 'src/pages/AdminHome.js',
        contextIntent: 'Fix failing AdminHome test',
        taskType: 'simple',
      },
      contextRecommendation: null,
      verificationRecommendation: null,
      nextAction: {
        type: null,
        command: null,
      },
      routeSummary: {
        line: 'task=simple | targets=src/pages/AdminHome.js | policy=auto-run-targeted | next=yarn test tests/pages/AdminHome.test.js',
        policyMode: null,
        delegateHint: null,
        nextActionType: null,
        nextActionCommand: null,
        helperHint: null,
      },
    });

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['route', 'Fix', 'failing', 'AdminHome', 'test', '--target', 'src/pages/AdminHome.js'],
      });

      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('summary: task=simple | targets=src/pages/AdminHome.js');
      expect(output).not.toContain('policy=auto-run-targeted');
      expect(output).not.toContain('next: yarn test tests/pages/AdminHome.test.js');
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe('runIndexTools status / doctor', () => {
  let fsMod;
  let pathMod;
  let osMod;
  let tmpRoot;

  async function seedArtifact(name, payload) {
    const indexDir = pathMod.join(tmpRoot, '.cache', 'index');
    await fsMod.mkdir(indexDir, { recursive: true });
    await fsMod.writeFile(pathMod.join(indexDir, name), JSON.stringify(payload));
  }

  async function seedHealthyIndex() {
    const { INDEX_SCHEMA_VERSION } = await import('../../src/index/paths.js');
    await seedArtifact('meta.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [] });
    await seedArtifact('files.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [] });
    await seedArtifact('symbols.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [] });
    const { computeIdentity, writeSnapshot } = await import('../../src/core/codeintel/freshness.js');
    const identity = await computeIdentity(tmpRoot);
    await writeSnapshot(tmpRoot, { ...identity, capturedAt: 'test' });
  }

  beforeEach(async () => {
    fsMod = await import('node:fs/promises');
    pathMod = await import('node:path');
    osMod = await import('node:os');
    tmpRoot = await fsMod.mkdtemp(pathMod.join(osMod.tmpdir(), 'ukit-index-status-'));
    process.exitCode = undefined;
  });

  afterEach(async () => {
    await fsMod.rm(tmpRoot, { recursive: true, force: true });
    process.exitCode = undefined;
  });

  it('status prints identity/headSha/stale on an empty project', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runIndexTools({ projectRoot: tmpRoot, argv: ['status'] });
      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('identity:');
      expect(output).toContain('headSha: nogit');
      expect(output).toContain('snapshot: none');
      expect(output).toContain('stale: yes');
      expect(output).toContain('artifacts: none');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('status prints artifact ages and stale: no on a fresh index', async () => {
    await seedHealthyIndex();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runIndexTools({ projectRoot: tmpRoot, argv: ['status'] });
      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('stale: no');
      expect(output).toContain('meta.json');
      expect(output).toContain('files.json');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('doctor exits non-zero when no snapshot exists (L2 recommended)', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runIndexTools({ projectRoot: tmpRoot, argv: ['doctor'] });
      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('recommendedLevel: L2');
      expect(process.exitCode).toBe(1);
    } finally {
      logSpy.mockRestore();
    }
  });

  it('doctor exits 0 on a fresh, schema-clean index', async () => {
    await seedHealthyIndex();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runIndexTools({ projectRoot: tmpRoot, argv: ['doctor'] });
      const output = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
      expect(output).toContain('recommendedLevel: L0');
      expect(output).toContain('schema: ok');
      expect(output).toContain('Index healthy');
      expect(process.exitCode).toBeUndefined();
    } finally {
      logSpy.mockRestore();
    }
  });
});
