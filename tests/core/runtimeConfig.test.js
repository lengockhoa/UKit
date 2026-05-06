import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {
  buildDefaultRuntimeConfig,
  inspectRuntimeConfig,
  validateRuntimeConfig,
} from '../../src/core/runtimeConfig.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-runtime-config-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
});

afterEach(async () => {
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
    expect(config.compact.agentContext.targets.opencode.preserveExistingCompaction).toBe(true);
    expect(config.compact.agentContext.targets.codex.compactTarget).toBe(150);
    expect(config.compact.codexContext.autoCompact).toBe(true);
    expect(config.compact.codexContext.budgetTokens).toBe(100000);
    expect(config.compact.codexContext.compactTarget).toBe(150);
    expect(config.compact.codexContext.compactTargetUnit).toBe('lines');
    expect(config.compact.codexContext.compactTargetRecommendedRange).toEqual([120, 170]);
    expect(config.compact.codexContext.compactTargetMax).toBe(170);
    expect(config.safePatch.enabled).toBe(true);
    expect(config.safePatch.strictSharedRisk).toBe(true);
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
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('rejects malformed safe patch runtime config', () => {
    const config = buildDefaultRuntimeConfig({
      safePatch: {
        enabled: 'yes',
        strictSharedRisk: 'yes',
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
});
