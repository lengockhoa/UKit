import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {
  buildDefaultRuntimeConfig,
  inspectRuntimeConfig,
  loadRuntimeConfig,
  readMergedRuntimeConfig,
  resolveConfigStage,
  resolveModelRoles,
  validateRuntimeConfig,
} from '../../src/core/runtimeConfig.js';
import { resolveRouteStage } from '../../src/index/taskRouting.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-runtime-config-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('runtime config', () => {
  it('includes the optional small-task subagent model defaults', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.subagents.enabled).toBe(true);
    expect(config.subagents.smallTaskModel).toBe('unic-lite');
    expect(config.subagents.smallTaskAgent).toBe('ukit-small-task-maintainer');
    expect(config.subagents.smallTaskUseCases).toContain('task-cleanup');
    expect(config.subagents.smallTaskUseCases).toContain('compact-decision');
    expect(config.subagents.smallTaskUseCases).toContain('codex-context-budget');
    expect(config.subagents.smallTaskUseCases).toContain('doc-summarization');
    expect(config.subagents.smallTaskUseCases).toContain('small-decision');
    expect(config.subagents.keepMainModelFor).toContain('security');
    expect(config.subagents.keepMainModelFor).toContain('release');
    expect(config.subagents.keepMainModelFor).toContain('deep-reasoning');
    expect(config.compact.agentContext.targets.claude.preserveExistingHooks).toBe(true);
    expect(config.compact.agentContext.targets.codex.compactTarget).toBe(150);
    expect(config.compact.agentContext.targets.omp).toEqual({
      autoCompact: true,
      mode: 'precompact-reinject',
      preserveExistingHooks: true,
    });
    expect(config.compact.codexContext.autoCompact).toBe(true);
    expect(config.compact.codexContext.budgetTokens).toBe(100000);
    expect(config.compact.codexContext.compactTarget).toBe(150);
    expect(config.compact.codexContext.compactTargetUnit).toBe('lines');
    expect(config.compact.codexContext.compactTargetRecommendedRange).toEqual([120, 170]);
    expect(config.compact.codexContext.compactTargetMax).toBe(170);
    expect(config.safePatch.enabled).toBe(true);
    expect(config.safePatch.strictSharedRisk).toBe(true);
    expect(config.safePatch.advisoryOnly).toBe(true);
    expect(config.safePatch.largeFileLineThreshold).toBe(800);
    expect(config.safePatch.largeFileByteThreshold).toBe(200000);
    expect(config.safePatch.backupEnabled).toBe(true);
    expect(config.safePatch.backupRetentionDays).toBe(30);
    expect(config.safePatch.deltaMaxChangedLines).toBe(120);
    expect(config.safePatch.deltaMaxHunks).toBe(3);
    expect(config.safePatch.deltaMaxDiffCells).toBe(2000000);
    expect(config.subagents.decisionPolicy.nonBlocking).toBe(true);
    expect(config.subagents.decisionPolicy.endUserInvisible).toBe(true);
    expect(config.subagents.decisionPolicy.executionMode).toBe('sidecar-parallel');
    expect(config.subagents.decisionPolicy.mustNotBlockMainTask).toBe(true);
    expect(config.subagents.decisionPolicy.maxSidecarWaitMs).toBe(0);
    expect(config.subagents.decisionPolicy.decisions).toContain('skill-routing-needed');
    expect(config.subagents.decisionPolicy.decisions).toContain('step-budget-enough');
    expect(config.subagents.decisionPolicy.stepBudgets.simple.maxSteps).toBe(2);
    expect(config.subagents.decisionPolicy.stepBudgets.trivial.label).toBe('LITE');
    expect(config.subagents.decisionPolicy.stepBudgets.simple.label).toBe('LITE');
    expect(config.subagents.decisionPolicy.stepBudgets.sharedSimple.label).toBe('FULL');
    expect(config.subagents.decisionPolicy.stepBudgets.sharedSimple.maxSteps).toBe(3);
    expect(config.subagents.decisionPolicy.stepBudgets.nonTrivial.label).toBe('FULL');
    expect(config.autonomy.level).toBe('balanced');
    expect(config.autonomy.affectVerification).toBe(true);
    expect(config.autonomy.affectDelegation).toBe(true);
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('includes orchestration ladder defaults', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.orchestration.enabled).toBe(true);
    expect(config.orchestration.orchestratorModel).toBe('claude-opus-5');
    expect(config.orchestration.contracts['tiny-fix'].maxReadPasses).toBe(0);
    expect(config.orchestration.contracts['local-fix'].maxReadPasses).toBe(1);
    expect(config.orchestration.contracts['local-build'].verificationPolicy).toBe('targeted-if-covered');
    expect(config.orchestration.contracts['local-build'].completionRule).toBe('require-write-and-verification');
    expect(config.orchestration.contracts['find-cause'].completionRule).toBe('never-claim-fixed-without-write-and-verification');
    expect(config.orchestration.contracts['shared-edit'].completionRule).toBe('require-write-and-verification');
    expect(config.orchestration.contracts['map-impact'].verificationPolicy).toBe('impact-first-then-targeted-then-widen-on-risk');
    expect(config.orchestration.contracts['review-release'].completionRule).toBe('report-findings-not-implementation');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('defaults orchestration.allowUnsafeEval to false (TASK-003 FR-003)', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.orchestration.allowUnsafeEval).toBe(false);
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('rejects a non-boolean orchestration.allowUnsafeEval', () => {
    const config = buildDefaultRuntimeConfig({
      orchestration: { allowUnsafeEval: 'yes' },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('orchestration.allowUnsafeEval must be boolean.');
  });

  it('never auto-enables allowUnsafeEval on merge/migration paths', async () => {
    // A pre-C38 config.json (key absent) must keep the knob false after the
    // default-merge path — migration never invents `true`.
    const merged = buildDefaultRuntimeConfig({
      orchestration: { enabled: true, permissionMode: 'unattended' },
    });
    expect(merged.orchestration.allowUnsafeEval).toBe(false);

    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ orchestration: { enabled: true, permissionMode: 'unattended' } }),
    );
    const loaded = await loadRuntimeConfig(tmpDir);
    expect(loaded.orchestration.allowUnsafeEval).toBe(false);

    // Explicit user opt-in is the ONLY way it becomes true — and it survives.
    const optedIn = buildDefaultRuntimeConfig({
      orchestration: { allowUnsafeEval: true },
    });
    expect(optedIn.orchestration.allowUnsafeEval).toBe(true);
  });

  it('rejects malformed safe patch runtime config', () => {
    const config = buildDefaultRuntimeConfig({
      safePatch: {
        enabled: 'yes',
        strictSharedRisk: 'yes',
        advisoryOnly: 'yes',
        largeFileLineThreshold: 0,
        largeFileByteThreshold: -1,
        backupEnabled: 'yes',
        backupRetentionDays: 0,
        deltaMaxChangedLines: 0,
        deltaMaxHunks: 0,
        deltaMaxDiffCells: 0,
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('safePatch.enabled must be boolean.');
    expect(validation.errors).toContain('safePatch.strictSharedRisk must be boolean.');
    expect(validation.errors).toContain('safePatch.advisoryOnly must be boolean.');
    expect(validation.errors).toContain('safePatch.largeFileLineThreshold must be a positive number.');
    expect(validation.errors).toContain('safePatch.largeFileByteThreshold must be a positive number.');
    expect(validation.errors).toContain('safePatch.backupEnabled must be boolean.');
    expect(validation.errors).toContain('safePatch.backupRetentionDays must be a positive number.');
    expect(validation.errors).toContain('safePatch.deltaMaxChangedLines must be a positive number.');
    expect(validation.errors).toContain('safePatch.deltaMaxHunks must be a positive number.');
    expect(validation.errors).toContain('safePatch.deltaMaxDiffCells must be a positive number.');
  });

  it('rejects malformed subagent runtime config', () => {
    const config = buildDefaultRuntimeConfig({
      subagents: {
        enabled: true,
        smallTaskModel: '',
        smallTaskAgent: '',
        smallTaskUseCases: 'cleanup',
        keepMainModelFor: ['security'],
        decisionPolicy: null,
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('subagents.smallTaskModel must be a non-empty string.');
    expect(validation.errors).toContain('subagents.smallTaskAgent must be a non-empty string.');
    expect(validation.errors).toContain('subagents.smallTaskUseCases must be an array.');
    expect(validation.errors).toContain('subagents.decisionPolicy must be an object.');
  });

  it('rejects malformed orchestration ladder config', () => {
    const config = buildDefaultRuntimeConfig({
      orchestration: {
        enabled: 'yes',
        orchestratorModel: '',
        contracts: null,
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('orchestration.enabled must be boolean.');
    expect(validation.errors).toContain('orchestration.orchestratorModel must be a non-empty string.');
    expect(validation.errors).toContain('orchestration.contracts must be an object.');
  });

  it('rejects invalid autonomy config', () => {
    const config = buildDefaultRuntimeConfig({
      autonomy: {
        level: 'aggressive',
        affectVerification: 'yes',
        affectDelegation: 'no',
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('autonomy.level must be one of: conservative, balanced, free-run, vibecode.');
    expect(validation.errors).toContain('autonomy.affectVerification must be boolean.');
    expect(validation.errors).toContain('autonomy.affectDelegation must be boolean.');
  });

  it('accepts all valid autonomy levels', () => {
    for (const level of ['conservative', 'balanced', 'free-run', 'vibecode']) {
      const config = buildDefaultRuntimeConfig({ autonomy: { level } });
      expect(validateRuntimeConfig(config).valid).toBe(true);
      expect(config.autonomy.level).toBe(level);
    }
  });

  it('rejects autonomy when it is not an object', () => {
    const config = buildDefaultRuntimeConfig({ autonomy: 'balanced' });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('autonomy must be an object.');
  });
});

describe('tokenPipeline output budget (TASK-001)', () => {
  it('ships outputMaxTokens 600 and outputMaxLines 40 defaults', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.tokenPipeline.outputMaxTokens).toBe(600);
    expect(config.tokenPipeline.outputMaxLines).toBe(40);
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('rejects non-positive/non-number outputMaxTokens and outputMaxLines', () => {
    for (const bad of ['abc', -5, 0, NaN]) {
      const config = buildDefaultRuntimeConfig({
        tokenPipeline: { outputMaxTokens: bad, outputMaxLines: bad },
      });
      const validation = validateRuntimeConfig(config);
      expect(validation.valid).toBe(false);
      expect(validation.errors).toContain('tokenPipeline.outputMaxTokens must be a positive number.');
      expect(validation.errors).toContain('tokenPipeline.outputMaxLines must be a positive number.');
    }
  });

  it('ships the limit for one Bash result; 0 turns it off, a negative or text value is refused', () => {
    expect(buildDefaultRuntimeConfig().tokenPipeline.maxResultCharacters).toBe(8000);
    const check = (maxResultCharacters) => validateRuntimeConfig(buildDefaultRuntimeConfig({ tokenPipeline: { maxResultCharacters } }));
    expect(check(0).valid).toBe(true);
    for (const bad of [-1, '8000', NaN]) {
      expect(check(bad).errors).toContain('tokenPipeline.maxResultCharacters must be 0 (off) or a positive number.');
    }
  });

  it('accepts custom positive budgets', () => {
    const config = buildDefaultRuntimeConfig({
      tokenPipeline: { outputMaxTokens: 50, outputMaxLines: 8 },
    });
    expect(validateRuntimeConfig(config).valid).toBe(true);
    expect(config.tokenPipeline.outputMaxTokens).toBe(50);
    expect(config.tokenPipeline.outputMaxLines).toBe(8);
  });
});


describe('learning.* namespace (TASK-232)', () => {
  // case 1
  it('merges full learning defaults when config omits the section', () => {
    const config = buildDefaultRuntimeConfig({});

    expect(config.learning).toEqual({
      feedback: { enabled: true, maxEvents: 200 },
      proposals: { minCount: 3, minSessions: 2 },
      episodes: { autoWrite: true },
      tuning: { enabled: true, applyMode: 'auto' },
      selfImprove: { enabled: true, codeProposals: true, codeProposalsCommit: false },
    });
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  // case 2
  it('treats an absent learning section as valid (old configs)', () => {
    const config = buildDefaultRuntimeConfig();
    delete config.learning;

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(true);
    expect(validation.errors.filter((e) => e.startsWith('learning'))).toEqual([]);
  });

  // case 3
  it('rejects non-object learning and malformed nested keys', () => {
    const scalar = buildDefaultRuntimeConfig({ learning: 'x' });
    const scalarValidation = validateRuntimeConfig(scalar);
    expect(scalarValidation.valid).toBe(false);
    expect(scalarValidation.errors).toContain('learning must be an object.');

    const config = buildDefaultRuntimeConfig({
      learning: {
        feedback: { enabled: 'yes', maxEvents: 0 },
        proposals: { minCount: 0, minSessions: -1 },
        episodes: { autoWrite: 'yes' },
        tuning: { enabled: 'yes', applyMode: 'bogus' },
      },
    });
    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('learning.feedback.enabled must be boolean.');
    expect(validation.errors).toContain('learning.feedback.maxEvents must be a positive number.');
    expect(validation.errors).toContain('learning.proposals.minCount must be a positive number.');
    expect(validation.errors).toContain('learning.proposals.minSessions must be a positive number.');
    expect(validation.errors).toContain('learning.episodes.autoWrite must be boolean.');
    expect(validation.errors).toContain('learning.tuning.enabled must be boolean.');
    expect(
      validation.errors.some((e) => e.startsWith('learning.tuning.applyMode must be one of')),
    ).toBe(true);
  });

  it('accepts applyMode auto, manual and off', () => {
    for (const applyMode of ['auto', 'manual', 'off']) {
      const config = buildDefaultRuntimeConfig({ learning: { tuning: { applyMode } } });
      expect(validateRuntimeConfig(config).valid).toBe(true);
    }
  });

});

describe('loadRuntimeConfig diagnostics', () => {
  it('warns and falls back to defaults for corrupt config JSON', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), '{ invalid json');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const config = await loadRuntimeConfig(tmpDir);

    expect(config.version).toBe(buildDefaultRuntimeConfig().version);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid UKit runtime config'));
  });

  it('prints the invalid-config warning once per project in one process', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), '{ invalid json again');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await loadRuntimeConfig(tmpDir);
    await loadRuntimeConfig(tmpDir);
    await loadRuntimeConfig(tmpDir);

    expect(warnSpy.mock.calls.filter(([m]) => String(m).includes('Invalid UKit runtime config'))).toHaveLength(1);
  });

  it('warns and falls back to defaults for schema-invalid config JSON', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({ tokenPipeline: { inputCompression: 'yes' } }));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const config = await loadRuntimeConfig(tmpDir);

    expect(config.tokenPipeline.inputCompression).toBe(buildDefaultRuntimeConfig().tokenPipeline.inputCompression);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid UKit runtime config'));
  });
});

describe('omp adapter — runtime config (TASK-007)', () => {
  // case 7
  it('accepts agent "omp", still accepts the legacy "antigravity", rejects an unknown agent', () => {
    const agentErrors = (agent) =>
      validateRuntimeConfig(buildDefaultRuntimeConfig({ agent })).errors.filter((error) =>
        error.startsWith('agent must be one of'),
      );

    expect(agentErrors('omp')).toEqual([]);
    expect(agentErrors('antigravity')).toEqual([]);
    expect(agentErrors('claude-code')).toEqual([]);
    expect(agentErrors('nonesuch')).toHaveLength(1);
  });

  // case 9
  it('registers omp alongside claude/codex compact.agentContext targets; opencode is gone', () => {
    const { targets } = buildDefaultRuntimeConfig().compact.agentContext;

    expect(Object.keys(targets).sort()).toEqual(['claude', 'codex', 'omp']);
    expect(targets.omp).toEqual({
      autoCompact: true,
      mode: 'precompact-reinject',
      preserveExistingHooks: true,
    });
    expect(targets.claude.preserveExistingHooks).toBe(true);
    expect(targets.codex.compactTarget).toBe(150);
  });

  it('strips legacy opencode entries from validated agent lists with a warning', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        agents: ['claude', 'opencode'],
        compact: { agentContext: { targets: { opencode: { autoCompact: true } } } },
      }),
    );

    const inspection = await inspectRuntimeConfig(tmpDir);
    expect(inspection.valid).toBe(true);
    expect(inspection.errors).toEqual([]);
    expect(inspection.config.agents).toEqual(['claude']);
    expect(inspection.config.compact.agentContext.targets.opencode).toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls.flat().join(' ')).toMatch(/opencode/i);
  });

  it('legacy scalar agent opencode warns and falls back instead of hard-failing', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ agent: 'opencode' }),
    );

    const config = await loadRuntimeConfig(tmpDir);
    expect(config.agent).not.toBe('opencode');
    expect(warnSpy).toHaveBeenCalled();
  });

  // case 10: omp exposes real pre-compaction hook events, so it must NOT be modelled as
  // codex's soft-handoff workaround -- and must not inherit codex's line-denominated keys.
  it('does not model omp as a soft handoff and carries no compactTarget* key', () => {
    const { targets } = buildDefaultRuntimeConfig().compact.agentContext;

    expect(targets.omp.mode).toBe('precompact-reinject');
    expect(targets.omp.mode).not.toBe('soft-handoff');
    for (const key of [
      'compactTarget',
      'compactTargetUnit',
      'compactTargetRecommendedRange',
      'compactTargetMax',
    ]) {
      expect(targets.omp).not.toHaveProperty(key);
    }
  });
});

describe('orchestration.permissionMode (TASK-008)', () => {
  // case 1
  it('ships orchestration.permissionMode "unattended" in template and repo-local config.json', async () => {
    const { fileURLToPath } = await import('node:url');
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const paths = [
      path.join(repoRoot, 'template_project', 'ukit', 'storage', 'config.json'),
      path.join(repoRoot, '.ukit', 'storage', 'config.json'),
    ];

    for (const filePath of paths) {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      expect(parsed.orchestration?.permissionMode).toBe('unattended');
    }
  });

  // case 2
  it('rejects a non-reserved permissionMode when the key is present', () => {
    const config = buildDefaultRuntimeConfig({
      orchestration: { permissionMode: 'yolo' },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(
      validation.errors.some((e) => e.startsWith('orchestration.permissionMode must be one of')),
    ).toBe(true);
  });

  // case 3
  it('tolerates an absent permissionMode (pre-C35 configs stay valid)', () => {
    const config = buildDefaultRuntimeConfig();
    delete config.orchestration.permissionMode;

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(true);
    expect(validation.errors.filter((e) => e.includes('permissionMode'))).toEqual([]);
  });

  // case 4
  it('buildDefaultRuntimeConfig ships orchestration.permissionMode "unattended"', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.orchestration.permissionMode).toBe('unattended');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('accepts every reserved permissionMode value', () => {
    for (const permissionMode of ['interactive', 'safe-auto', 'unattended']) {
      const config = buildDefaultRuntimeConfig({ orchestration: { permissionMode } });
      expect(validateRuntimeConfig(config).valid).toBe(true);
      expect(config.orchestration.permissionMode).toBe(permissionMode);
    }
  });
});

describe('codeIntel / memoryV2 defaults (SPEC §9)', () => {
  it('ships SPEC §9 default blocks and validates clean', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.codeIntel.enabled).toBe(true);
    expect(config.codeIntel.router).toEqual({ enabled: true, defaultMode: 'auto' });
    expect(config.codeIntel.budgets).toEqual({
      peek: 500,
      targeted: 2000,
      impact: 3000,
      explore: 4000,
      deep_flow: 6000,
      analogy: 4000,
    });
    expect(config.codeIntel.freshness).toEqual({ guardLevel: 'L0', autoRefresh: false, incremental: true });
    expect(config.codeIntel.retriever.limit).toBe(20);
    expect(config.codeIntel.retriever.bm25).toEqual({ k1: 1.2, b: 0.75 });
    expect(config.codeIntel.providers).toEqual({ semantic: 'null' });

    expect(config.memoryV2.enabled).toBe(true);
    expect(config.memoryV2.autoMigrate).toBe(true);
    expect(config.memoryV2.episodeTtlDays).toBe(90);
    expect(config.memoryV2.promotion).toEqual({ episodeToRuleRequiresApproval: true });
    expect(config.memoryV2.recall).toEqual({ maxRecords: 8 });

    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('produces error lines for invalid guardLevel and non-boolean enabled via inspectRuntimeConfig', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        codeIntel: {
          enabled: 'yes',
          freshness: { guardLevel: 'L9' },
        },
      }),
    );

    const inspection = await inspectRuntimeConfig(tmpDir);

    expect(inspection.valid).toBe(false);
    expect(inspection.errors).toContain('codeIntel.enabled must be boolean.');
    expect(
      inspection.errors.some((e) => e.startsWith('codeIntel.freshness.guardLevel must be one of')),
    ).toBe(true);
  });

  it('rejects non-positive codeIntel budgets and invalid router.defaultMode', () => {
    const config = buildDefaultRuntimeConfig({
      codeIntel: {
        router: { defaultMode: 'bogus' },
        budgets: { targeted: -5 },
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('codeIntel.budgets.targeted must be a positive number.');
    expect(
      validation.errors.some((e) => e.startsWith('codeIntel.router.defaultMode must be one of')),
    ).toBe(true);
  });

  it('rejects malformed memoryV2 fields', () => {
    const config = buildDefaultRuntimeConfig({
      memoryV2: {
        enabled: 'yes',
        autoMigrate: 'no',
        episodeTtlDays: 0,
        promotion: { episodeToRuleRequiresApproval: 'maybe' },
        recall: { maxRecords: -1 },
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('memoryV2.enabled must be boolean.');
    expect(validation.errors).toContain('memoryV2.autoMigrate must be boolean.');
    expect(validation.errors).toContain('memoryV2.episodeTtlDays must be a positive number.');
    expect(validation.errors).toContain('memoryV2.promotion.episodeToRuleRequiresApproval must be boolean.');
    expect(validation.errors).toContain('memoryV2.recall.maxRecords must be a positive number.');
  });
});

describe('memory defaults (TASK-004)', () => {
  it('drops the dead autoCapture flag and defaults maxInjectionTokens to 320', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.memory).not.toHaveProperty('autoCapture');
    expect(config.memory.maxInjectionTokens).toBe(320);
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('tolerates a legacy config still carrying memory.autoCapture', () => {
    const config = buildDefaultRuntimeConfig();
    config.memory.autoCapture = true;

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(true);
    expect(validation.errors.some((error) => error.includes('autoCapture'))).toBe(false);
  });

  it('rejects a non-boolean memory.redactSecrets (regression: check dropped by C91-008)', () => {
    const config = buildDefaultRuntimeConfig({ memory: { redactSecrets: 'yes' } });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('memory.redactSecrets must be boolean.');
  });

  it('still accepts boolean memory.redactSecrets alongside maxPatternCandidates', () => {
    for (const redactSecrets of [true, false]) {
      const config = buildDefaultRuntimeConfig({
        memory: { redactSecrets, maxPatternCandidates: 25 },
      });

      const validation = validateRuntimeConfig(config);

      expect(validation.valid).toBe(true);
      expect(validation.errors.filter((error) => error.startsWith('memory.'))).toEqual([]);
    }
  });
});

describe('codeIntel SPEC §10 config blocks (TASK-206)', () => {
  it('ships retriever merge/rrfK/weights + impact + diagnostics defaults', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.codeIntel.retriever.merge).toBe('rrf');
    expect(config.codeIntel.retriever.rrfK).toBe(60);
    expect(config.codeIntel.retriever.weights).toEqual({ exact: 1.0, symbol: 1.2, bm25: 0.8, semantic: 1.0, vector: 0.6 });
    expect(config.codeIntel.impact).toEqual({ defaultDepth: 2, maxDepth: 4, maxNodes: 200 });
    expect(config.codeIntel.diagnostics).toEqual({ enabled: true, timeoutMs: 8000 });
    expect(config.codeIntel.freshness.incremental).toBe(true);
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('rejects codeIntel.retriever.merge bogus via inspectRuntimeConfig', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ codeIntel: { retriever: { merge: 'bogus' } } }),
    );

    const inspection = await inspectRuntimeConfig(tmpDir);

    expect(inspection.valid).toBe(false);
    expect(inspection.errors.some((e) => e.startsWith('codeIntel.retriever.merge must be one of'))).toBe(true);
  });

  it('rejects codeIntel.retriever.weights missing vector lane', () => {
    const config = buildDefaultRuntimeConfig({
      codeIntel: { retriever: { weights: { vector: 'fast' } } },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('codeIntel.retriever.weights.vector must be a number.');
  });

  it('rejects non-positive impact depth and diagnostics timeoutMs', () => {
    const config = buildDefaultRuntimeConfig({
      codeIntel: {
        impact: { defaultDepth: 0 },
        diagnostics: { timeoutMs: -1 },
        freshness: { incremental: 'yes' },
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('codeIntel.impact.defaultDepth must be a positive number.');
    expect(validation.errors).toContain('codeIntel.diagnostics.timeoutMs must be a positive number.');
    expect(validation.errors).toContain('codeIntel.freshness.incremental must be boolean.');
  });
});

describe('codeIntel C30 config batch (SPEC §10 — TASK-222)', () => {
  it('ships embedding/analogy/cochange/summaries/graph defaults + weights.vector', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.codeIntel.embedding).toEqual({ provider: 'hashed', dimensions: 256 });
    expect(config.codeIntel.retriever.weights.vector).toBe(0.6);
    expect(config.codeIntel.analogy).toEqual({ enabled: true, limit: 5 });
    expect(config.codeIntel.cochange).toEqual({
      enabled: true, maxCommits: 500, minCount: 2, timeoutMs: 5000,
    });
    expect(config.codeIntel.summaries).toEqual({ enabled: true, maxItems: 5 });
    expect(config.codeIntel.graph).toEqual({ enabled: true, store: 'json' });

    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('rejects bogus graph.store and embedding.provider', () => {
    const config = buildDefaultRuntimeConfig({
      codeIntel: {
        graph: { store: 'bogus' },
        embedding: { provider: 'bogus' },
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(
      validation.errors.some((e) => e.startsWith('codeIntel.graph.store must be one of')),
    ).toBe(true);
    expect(
      validation.errors.some((e) => e.startsWith('codeIntel.embedding.provider must be one of')),
    ).toBe(true);
  });

  it('accepts all valid embedding providers and graph stores', () => {
    for (const provider of ['hashed', 'auto', 'null']) {
      const config = buildDefaultRuntimeConfig({ codeIntel: { embedding: { provider } } });
      expect(validateRuntimeConfig(config).valid).toBe(true);
    }
    for (const store of ['json', 'scip', 'pdg', 'lsp', 'null']) {
      const config = buildDefaultRuntimeConfig({ codeIntel: { graph: { store } } });
      expect(validateRuntimeConfig(config).valid).toBe(true);
    }
  });

  it('rejects non-positive/non-integer embedding.dimensions and >4096', () => {
    for (const dimensions of [0, -1, 1.5, 4097, 'big']) {
      const config = buildDefaultRuntimeConfig({ codeIntel: { embedding: { dimensions } } });
      const validation = validateRuntimeConfig(config);
      expect(validation.valid).toBe(false);
      expect(validation.errors).toContain(
        'codeIntel.embedding.dimensions must be a positive integer <= 4096.',
      );
    }
  });

  it('rejects malformed analogy/cochange/summaries fields', () => {
    const config = buildDefaultRuntimeConfig({
      codeIntel: {
        analogy: { enabled: 'yes', limit: 0 },
        cochange: { enabled: 'yes', maxCommits: -1, minCount: 0, timeoutMs: 0 },
        summaries: { enabled: 'yes', maxItems: -2 },
      },
    });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('codeIntel.analogy.enabled must be boolean.');
    expect(validation.errors).toContain('codeIntel.analogy.limit must be a positive number.');
    expect(validation.errors).toContain('codeIntel.cochange.enabled must be boolean.');
    expect(validation.errors).toContain('codeIntel.cochange.maxCommits must be a positive number.');
    expect(validation.errors).toContain('codeIntel.cochange.minCount must be a positive number.');
    expect(validation.errors).toContain('codeIntel.cochange.timeoutMs must be a positive number.');
    expect(validation.errors).toContain('codeIntel.summaries.enabled must be boolean.');
    expect(validation.errors).toContain('codeIntel.summaries.maxItems must be a positive number.');
  });

  it('surfaces C30 errors via inspectRuntimeConfig', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ codeIntel: { graph: { store: 'bogus' }, embedding: { provider: 'bogus' } } }),
    );

    const inspection = await inspectRuntimeConfig(tmpDir);

    expect(inspection.valid).toBe(false);
    expect(inspection.errors.some((e) => e.startsWith('codeIntel.graph.store must be one of'))).toBe(true);
    expect(inspection.errors.some((e) => e.startsWith('codeIntel.embedding.provider must be one of'))).toBe(true);
  });
});

// SPEC-model-roles: role→tier map — defaults, warn+fallback on invalid entries
// (never block), panel arrays.
describe('modelRoles (SPEC-model-roles)', () => {
  it('ships the canonical role defaults', () => {
    const config = buildDefaultRuntimeConfig();
    expect(config.modelRoles).toEqual({
      code: 'code',
      judgment: 'smart',
      'review-panel': ['smart', 'code', 'lite'],
      'fast-worker': 'lite',
      vision: 'vision',
    });
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('accepts tier names, inherit-parent, and panel arrays', () => {
    const config = buildDefaultRuntimeConfig({
      modelRoles: {
        code: 'smart',
        judgment: 'inherit-parent',
        'review-panel': ['lite'],
      },
    });
    expect(validateRuntimeConfig(config).valid).toBe(true);
    const { roles, warnings } = resolveModelRoles(config);
    expect(warnings).toEqual([]);
    expect(roles.code).toBe('smart');
    expect(roles.judgment).toBe('inherit-parent');
    expect(roles['review-panel']).toEqual(['lite']);
  });

  it('invalid entries are rejected by validation; the resolver still falls back to defaults', () => {
    const config = buildDefaultRuntimeConfig({
      modelRoles: {
        code: 'grok-4.7-xhigh-fast',
        'review-panel': [],
        'not-a-role': 'smart',
      },
    });
    // V5-05: invalid known-role values are validation errors (unknown role names stay tolerated).
    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors.filter((e) => e.startsWith('modelRoles.')).length).toBe(2);
    const { roles, warnings } = resolveModelRoles(config);
    expect(roles.code).toBe('code');
    expect(roles['review-panel']).toEqual(['smart', 'code', 'lite']);
    expect(roles['not-a-role']).toBeUndefined();
    expect(warnings.length).toBe(3);
  });

  it('a non-object modelRoles is a validation error but resolve still falls back', () => {
    const config = buildDefaultRuntimeConfig({ modelRoles: 'bogus' });
    expect(validateRuntimeConfig(config).valid).toBe(false);
    const { roles, warnings } = resolveModelRoles({ modelRoles: 'bogus' });
    expect(roles).toEqual(resolveModelRoles(null).roles);
    expect(warnings.length).toBe(1);
  });

  it('absent modelRoles resolves to defaults with no warnings', () => {
    const { roles, warnings } = resolveModelRoles({});
    expect(warnings).toEqual([]);
    expect(roles['fast-worker']).toBe('lite');
  });
});

// TASK-004 (C46 user-level .ukit): ~/.ukit/storage/config.json merges between the
// built-in defaults and the project config — project wins every key, user supplies
// personal defaults. `version`/`agent` are project-managed and stripped from the
// user layer (warn once per process per key).
describe('user-level config merge (TASK-004)', () => {
  let homeDir;
  const userConfigPath = () => path.join(homeDir, '.ukit', 'storage', 'config.json');
  const writeUserConfig = async (content) => {
    await fs.mkdir(path.dirname(userConfigPath()), { recursive: true });
    await fs.writeFile(userConfigPath(), content);
  };

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-user-home-'));
  });

  afterEach(async () => {
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  it('applies a user-level default when the project config lacks the key', async () => {
    await writeUserConfig(JSON.stringify({ modelRoles: { judgment: 'code' } }));

    const inspection = await inspectRuntimeConfig(tmpDir, { homeDir });

    expect(inspection.user).toEqual({ exists: true, parseError: null });
    expect(inspection.config.modelRoles.judgment).toBe('code');
  });

  it('lets the project config win per key while user-only sibling keys survive', async () => {
    await writeUserConfig(JSON.stringify({ modelRoles: { judgment: 'code', code: 'lite' } }));
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ modelRoles: { judgment: 'smart' } }),
    );

    const inspection = await inspectRuntimeConfig(tmpDir, { homeDir });

    expect(inspection.config.modelRoles.judgment).toBe('smart');
    expect(inspection.config.modelRoles.code).toBe('lite');
  });

  it('ignores a malformed user config but still applies the project config', async () => {
    await writeUserConfig('{bad json');
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ modelRoles: { judgment: 'code' } }),
    );

    const inspection = await inspectRuntimeConfig(tmpDir, { homeDir });

    expect(inspection.user.exists).toBe(true);
    expect(inspection.user.parseError).toBeTruthy();
    expect(inspection.config.modelRoles.judgment).toBe('code');
    expect(inspection.valid).toBe(true);
  });

  it('strips project-managed version/agent keys from the user layer and warns once', async () => {
    await writeUserConfig(JSON.stringify({ version: '0.0.0', agent: 'codex' }));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const inspection = await inspectRuntimeConfig(tmpDir, { homeDir });

    expect(inspection.config.version).toBe(buildDefaultRuntimeConfig().version);
    expect(inspection.config.agent).toBe(buildDefaultRuntimeConfig().agent);
    const strippedWarnings = warnSpy.mock.calls.filter(([message]) =>
      String(message).includes('project-managed'));
    expect(strippedWarnings).toHaveLength(2);

    warnSpy.mockClear();
    await inspectRuntimeConfig(tmpDir, { homeDir });
    const repeatWarnings = warnSpy.mock.calls.filter(([message]) =>
      String(message).includes('project-managed'));
    expect(repeatWarnings).toHaveLength(0);
  });

  it('reports user.exists=false and keeps project-only behavior when ~/.ukit is absent', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ modelRoles: { judgment: 'code' } }),
    );

    const inspection = await inspectRuntimeConfig(tmpDir, { homeDir });

    expect(inspection.user).toEqual({ exists: false, parseError: null });
    expect(inspection.config).toEqual(
      buildDefaultRuntimeConfig({ modelRoles: { judgment: 'code' } }),
    );
  });

  it('warns and falls back to defaults when only the user layer exists and is invalid', async () => {
    await writeUserConfig(
      JSON.stringify({ autonomy: { level: 'bogus' }, compact: { tokenThreshold: -5 } }),
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const config = await loadRuntimeConfig(tmpDir, { homeDir });

    const defaults = buildDefaultRuntimeConfig();
    expect(config.autonomy.level).toBe(defaults.autonomy.level);
    expect(config.compact.tokenThreshold).toBe(defaults.compact.tokenThreshold);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid UKit runtime config'));
  });

  it('readMergedRuntimeConfig returns the raw merged object for router consumers', async () => {
    await writeUserConfig(JSON.stringify({ routing: { routeSchema: { stage: 'shadow' } } }));

    const merged = await readMergedRuntimeConfig(tmpDir, { homeDir });

    expect(merged.routing.routeSchema.stage).toBe('shadow');
    expect(merged.version).toBeUndefined();
  });
});

// C47 TASK-001: v3 stage keys routing.rigor / routing.fastPath / routing.escalation.
// Same contract as routing.routeSchema — optional-present, additive-namespaced,
// stage ∈ off|shadow|canary|default.
describe('routing.* stage keys (TASK-001 C47)', () => {
  const STAGE_KEYS = ['rigor', 'fastPath', 'escalation'];

  // case 1
  it('ships all three stage keys at "default" in the defaults (3.3.0 zero-config)', () => {
    const config = buildDefaultRuntimeConfig();

    for (const key of STAGE_KEYS) {
      expect(config.routing[key].stage).toBe('default');
    }
    expect(config.routing.routeSchema.stage).toBe('default');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  // case 2
  it('accepts every reserved stage value on each key', () => {
    for (const key of STAGE_KEYS) {
      for (const stage of ['off', 'shadow', 'canary', 'default']) {
        const config = buildDefaultRuntimeConfig({ routing: { [key]: { stage } } });
        const validation = validateRuntimeConfig(config);
        expect(validation.errors.filter((e) => e.startsWith(`routing.${key}`))).toEqual([]);
        expect(validation.valid).toBe(true);
      }
    }
  });

  // case 3
  it('rejects an invalid stage value naming the offending key', () => {
    const config = buildDefaultRuntimeConfig({ routing: { fastPath: { stage: 'loud' } } });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain(
      'routing.fastPath.stage must be one of: off, shadow, canary, default.',
    );
  });

  // case 4
  it('stays valid for a pre-C47 config carrying only routing.routeSchema', () => {
    const config = buildDefaultRuntimeConfig();
    config.routing = { routeSchema: { stage: 'off' } };

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(true);
    expect(validation.errors.filter((e) => e.startsWith('routing'))).toEqual([]);
  });

  // case 5
  it('rejects a non-object stage key naming the key itself', () => {
    const config = buildDefaultRuntimeConfig({ routing: { rigor: 'off' } });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('routing.rigor must be an object.');
  });
});

// C48 TASK-004 pins updated for 3.3.0 zero-config: the code floor for every
// routing stage is now 'default' (test at line ~939). Rollback is stage:"off"
// or key removal in the project config — resolveRouteStage still treats
// absent/malformed stages as 'off'.
describe('routing.* rollout floor (C48 TASK-004)', () => {
  const ALL_STAGE_KEYS = ['routeSchema', 'rigor', 'fastPath', 'escalation'];

  // case 3
  it('keeps every routing stage at "default" in the code defaults', () => {
    const config = buildDefaultRuntimeConfig();

    for (const key of ALL_STAGE_KEYS) {
      expect(config.routing[key].stage).toBe('default');
    }
  });

  // case 5
  it('reverts every stage to "off" when the routing block is absent (rollback)', () => {
    const merged = buildDefaultRuntimeConfig({});
    delete merged.routing;

    for (const key of ALL_STAGE_KEYS) {
      expect(resolveRouteStage(merged, key)).toBe('off');
    }
    expect(resolveRouteStage(null, 'rigor')).toBe('off');
  });

  // case 6
  it('resolves a malformed stage to "off" while the validator reports it', () => {
    const config = buildDefaultRuntimeConfig({ routing: { escalation: { stage: 'loud' } } });

    expect(resolveRouteStage(config, 'escalation')).toBe('off');
    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain(
      'routing.escalation.stage must be one of: off, shadow, canary, default.',
    );
  });
});

// C52 TASK-001: additive config blocks for the UNIC decision plane (M07),
// compact resumable state (M04.1), candidate learning/delta overlays (M04.2),
// and disabled-by-default experiments (M06). Same stage-key contract as
// routing.* — optional-present, absent → 'off', stage ∈ off|shadow|canary|default.
describe('C52 config blocks (TASK-001)', () => {
  // case 1 (happy): all four blocks ship with spec defaults.
  it('exposes all four blocks with spec defaults', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.decisionPlane.enabled).toBe(true);
  expect(config.decisionPlane.stage).toBe('default');
  expect(config.decisionPlane.checkpoints.default).toBe('unic-decision');
    expect(config.continuity.resumableRun.stage).toBe('default');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  // case 3 (boundary): exact spec values, not approximations.
  it('carries the spec boundary values verbatim', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.decisionPlane.maxStateTokens).toEqual({ multilingual: 1024, english: 512 });
    expect(config.decisionPlane.leaseChoices).toEqual([1, 2, 5, 10]);
    expect(config.decisionPlane.maxEnumLabels).toBe(11);
  });

  // case 2a (absent): absent blocks/stage keys resolve to 'off' and stay valid —
  // pre-C52 configs must keep loading.
  it('resolves absent stage keys to "off" and stays valid on absent blocks', () => {
    const config = buildDefaultRuntimeConfig();
    delete config.decisionPlane;
    delete config.continuity;

    expect(resolveConfigStage(config, 'decisionPlane.stage')).toBe('off');
    expect(resolveConfigStage(config, 'decisionPlane.families.preflight.stage')).toBe('off');
    expect(resolveConfigStage(config, 'continuity.resumableRun.stage')).toBe('off');
    expect(resolveConfigStage(null, 'decisionPlane.stage')).toBe('off');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  // case 2b (malformed): non-enum stage → validation error naming the key;
  // the resolver still falls back to 'off' so a bad config never promotes.
  it('rejects a non-enum stage on every new stage key', () => {
    const cases = [
      [{ decisionPlane: { stage: 'bogus' } }, 'decisionPlane.stage'],
      [{ decisionPlane: { families: { preflight: { stage: 'bogus' } } } }, 'decisionPlane.families.preflight.stage'],
      [{ continuity: { resumableRun: { stage: 'bogus' } } }, 'continuity.resumableRun.stage'],
    ];

    for (const [overrides, path] of cases) {
      const config = buildDefaultRuntimeConfig(overrides);
      const validation = validateRuntimeConfig(config);

      expect(validation.valid, path).toBe(false);
      expect(validation.errors).toContain(
        `${path} must be one of: off, shadow, canary, default.`,
      );
      expect(resolveConfigStage(config, path)).toBe('off');
    }
  });

  it('rejects a non-object stage key naming the key itself', () => {
    const config = buildDefaultRuntimeConfig({ continuity: { resumableRun: 'off' } });

    const validation = validateRuntimeConfig(config);

    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('continuity.resumableRun must be an object.');
  });

  it('accepts arbitrary family names with reserved stages', () => {
    const config = buildDefaultRuntimeConfig({
      decisionPlane: {
        families: {
          preflight: { stage: 'shadow' },
          route: { stage: 'canary' },
        },
      },
    });

    expect(validateRuntimeConfig(config).valid).toBe(true);
    expect(resolveConfigStage(config, 'decisionPlane.families.preflight.stage')).toBe('shadow');
    expect(resolveConfigStage(config, 'decisionPlane.families.route.stage')).toBe('canary');
  });
});

// TASK-C85-016 (BL-016), case 5: the `crossCheck` section ships ON with bounded
// {role|model}×{project} overrides. Depth values are enum-only — a malformed
// override is rejected at config parse (validation error naming the key) and
// loadRuntimeConfig falls back to defaults with a warning. Unknown keys in the
// section or a bound are rejected so later milestones cannot smuggle unbounded
// knobs through the maintainer config.
describe('crossCheck section (BL-016)', () => {
  it('ships ON with empty bounded-override maps', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.crossCheck.enabled).toBe(true);
    expect(config.crossCheck.byRole).toEqual({});
    expect(config.crossCheck.byModel).toEqual({});
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('accepts enum-bounded role × project overrides', () => {
    const config = buildDefaultRuntimeConfig({
      crossCheck: {
        byRole: { executor: { '*': { maxDepth: 'runnable' }, ukit: { minDepth: 'review-round' } } },
        byModel: { 'unic-lite': { '*': { depth: 'review-round' } } },
      },
    });

    expect(validateRuntimeConfig(config).valid).toBe(true);
    expect(config.crossCheck.byRole.executor.ukit.minDepth).toBe('review-round');
  });

  it('rejects an out-of-enum depth naming the key', () => {
    const cases = [
      [{ crossCheck: { byRole: { executor: { '*': { depth: 'paranoid' } } } } }, 'crossCheck.byRole.executor.*.depth'],
      [{ crossCheck: { byModel: { 'unic-lite': { maxDepth: 'everything' } } } }, 'crossCheck.byModel.unic-lite.maxDepth'],
      [{ crossCheck: { byRole: { executor: { '*': { minDepth: 'escalate-forever' } } } } }, 'crossCheck.byRole.executor.*.minDepth'],
    ];

    for (const [overrides, prefix] of cases) {
      const config = buildDefaultRuntimeConfig(overrides);
      const validation = validateRuntimeConfig(config);

      expect(validation.valid, prefix).toBe(false);
      expect(
        validation.errors.some((error) => error.startsWith(`${prefix} must be one of: none, runnable, review-round, escalate.`)),
        `errors must name ${prefix}: ${validation.errors.join(' | ')}`,
      ).toBe(true);
    }
  });

  it('rejects unknown keys inside the section and inside a bound', () => {
    const sectionConfig = buildDefaultRuntimeConfig({
      crossCheck: { enabled: true, freeformKnob: { depth: 'none' } },
    });
    const sectionValidation = validateRuntimeConfig(sectionConfig);
    expect(sectionValidation.valid).toBe(false);
    expect(
      sectionValidation.errors.some((error) => error.includes('crossCheck.freeformKnob')),
      `errors: ${sectionValidation.errors.join(' | ')}`,
    ).toBe(true);

    const boundConfig = buildDefaultRuntimeConfig({
      crossCheck: { byRole: { executor: { depth: 'none', retries: 9 } } },
    });
    const boundValidation = validateRuntimeConfig(boundConfig);
    expect(boundValidation.valid).toBe(false);
    expect(
      boundValidation.errors.some((error) => error.includes('crossCheck.byRole.executor.retries')),
      `errors: ${boundValidation.errors.join(' | ')}`,
    ).toBe(true);
  });

  it('a malformed crossCheck section makes loadRuntimeConfig warn + fall back to defaults', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        agent: 'claude-code',
        crossCheck: { byRole: { executor: { '*': { depth: 'paranoid' } } } },
      }),
      'utf8',
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const config = await loadRuntimeConfig(tmpDir);

    expect(config.crossCheck.byRole).toEqual({});
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('crossCheck'));
  });

  it('absent crossCheck section stays valid (pre-C85 configs keep loading)', () => {
    const config = buildDefaultRuntimeConfig();
    delete config.crossCheck;

    expect(validateRuntimeConfig(config).valid).toBe(true);
  });
});

describe('C85 BL-018 — fix-loop escalation threshold semantics (case 5)', () => {
  it('ships debugLoopThreshold 2 + laneDeepening on, fingerprint-joined', async () => {
    const { resolveFixLoopEscalationConfig, isFixLoopEscalationDue } = await import(
      '../../src/index/fixLoopEscalation.js'
    );
    const defaults = buildDefaultRuntimeConfig();

    expect(defaults.orchestration.escalation.debugLoopThreshold).toBe(2);
    expect(defaults.orchestration.escalation.laneDeepening).toBe(true);

    const settings = resolveFixLoopEscalationConfig(defaults);
    expect(settings).toEqual({ enabled: true, debugLoopThreshold: 2, laneDeepening: true });
  });

  it('threshold-1 vs threshold vs threshold+1 — only ≥ threshold trips', async () => {
    const { isFixLoopEscalationDue } = await import('../../src/index/fixLoopEscalation.js');
    const config = buildDefaultRuntimeConfig();
    for (const [count, due] of [[0, false], [1, false], [2, true], [5, true]]) {
      expect(
        isFixLoopEscalationDue({
          historySignals: { fixLoopCount: count, degraded: false },
          config,
        }),
        `fixLoopCount=${count}`,
      ).toBe(due);
    }
  });

  it('a custom debugLoopThreshold rescales the trip point; laneDeepening:false disables only the lane path', async () => {
    const { resolveFixLoopEscalationConfig, isFixLoopEscalationDue } = await import(
      '../../src/index/fixLoopEscalation.js'
    );
    const custom = {
      orchestration: { escalation: { debugLoopThreshold: 4 } },
    };
    expect(resolveFixLoopEscalationConfig(custom).debugLoopThreshold).toBe(4);
    expect(isFixLoopEscalationDue({
      historySignals: { fixLoopCount: 3 },
      config: custom,
    })).toBe(false);
    expect(isFixLoopEscalationDue({
      historySignals: { fixLoopCount: 4 },
      config: custom,
    })).toBe(true);

    const noLane = { orchestration: { escalation: { debugLoopThreshold: 2, laneDeepening: false } } };
    expect(isFixLoopEscalationDue({
      historySignals: { fixLoopCount: 9 },
      config: noLane,
    })).toBe(false);
  });

  it('malformed/zero/negative threshold values fall back to the default 2', async () => {
    const { resolveFixLoopEscalationConfig } = await import('../../src/index/fixLoopEscalation.js');
    for (const bad of [0, -3, 'two', NaN, null]) {
      expect(
        resolveFixLoopEscalationConfig({
          orchestration: { escalation: { debugLoopThreshold: bad } },
        }).debugLoopThreshold,
        `bad=${String(bad)}`,
      ).toBe(2);
    }
  });
});

// 3.5.6: scheduler/context/completion/quality were removed from decisionRuntime
// (no reader). Old configs still carry them and must keep loading cleanly.
describe('retired config keys (3.5.6)', () => {
  const RETIRED = {
    decisionRuntime: {
      scheduler: { stage: 'shadow' },
      context: { stage: 'shadow' },
      completion: { stage: 'shadow' },
      quality: { stage: 'shadow' },
      resourcePolicy: { stage: 'shadow' },
    },
    experiments: {
      deliberation: { enabled: true },
      dynamicWorkflow: { enabled: true },
    },
    learning: {
      overlays: { stage: 'default' },
      candidates: { stage: 'default', minOccurrences: 3 },
    },
  };

  it('a config carrying all nine removed keys validates with no error', () => {
    const config = buildDefaultRuntimeConfig(RETIRED);

    const validation = validateRuntimeConfig(config);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('even a malformed value under a retired key is ignored, not an error', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { resourcePolicy: { stage: 'bogus' }, scheduler: 'x' },
      experiments: 'nope',
      learning: { candidates: { stage: 'bogus' }, overlays: { stage: 'bogus' } },
    });
    expect(validateRuntimeConfig(config).errors).toEqual([]);
  });

  it('loadRuntimeConfig on a stored old config loads with no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await fs.writeFile(
        path.join(tmpDir, '.ukit', 'storage', 'config.json'),
        JSON.stringify(RETIRED),
      );
      const loaded = await loadRuntimeConfig(tmpDir);
      expect(warn).not.toHaveBeenCalled();
      expect(loaded.decisionRuntime.adapters).toBeDefined();
    } finally {
      warn.mockRestore();
    }
  });

  it('defaults no longer carry any of the nine keys', () => {
    const config = buildDefaultRuntimeConfig();
    for (const key of ['scheduler', 'context', 'completion', 'quality', 'resourcePolicy']) {
      expect(config.decisionRuntime).not.toHaveProperty(key);
    }
    expect(config).not.toHaveProperty('experiments');
    expect(config.learning).not.toHaveProperty('candidates');
    expect(config.learning).not.toHaveProperty('overlays');
  });
});
