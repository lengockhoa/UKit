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
    expect(config.compact.codexContext.compactTarget).toBe(150);
    expect(config.compact.codexContext.compactTargetUnit).toBe('lines');
    expect(config.compact.codexContext.compactTargetRecommendedRange).toEqual([120, 170]);
    expect(config.compact.codexContext.compactTargetMax).toBe(170);
    expect(config.compact.codexContext.decisionModelEnv).toBe('UKIT_SMALL_TASK_MODEL');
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

  it('allows .claude/ukit/.env to override the small-task model without changing end-user workflow', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify(buildDefaultRuntimeConfig({ subagents: { smallTaskModel: 'config-model' } }), null, 2),
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', '.env'),
      'UKIT_SMALL_TASK_MODEL=unic-lite\n',
    );

    const inspection = await inspectRuntimeConfig(tmpDir);

    expect(inspection.valid).toBe(true);
    expect(inspection.runtimeEnv.UKIT_SMALL_TASK_MODEL).toBe('unic-lite');
    expect(inspection.config.subagents.smallTaskModel).toBe('unic-lite');
  });

  it('allows .claude/ukit/.env to tune Codex soft compact target without affecting the main task model', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify(buildDefaultRuntimeConfig(), null, 2),
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', '.env'),
      'UKIT_SMALL_TASK_MODEL=unic-lite\nUKIT_CODEX_COMPACT_TARGET=120\nUKIT_CODEX_AUTO_COMPACT=true\n',
    );

    const inspection = await inspectRuntimeConfig(tmpDir);

    expect(inspection.valid).toBe(true);
    expect(inspection.config.subagents.smallTaskModel).toBe('unic-lite');
    expect(inspection.config.compact.codexContext.compactTarget).toBe(120);
    expect(inspection.config.compact.codexContext.compactTargetUnit).toBe('lines');
    expect(inspection.config.subagents.decisionPolicy.mustNotBlockMainTask).toBe(true);
  });

  it('caps Codex compact target overrides at 170 lines to avoid oversized handoffs', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify(buildDefaultRuntimeConfig(), null, 2),
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', '.env'),
      'UKIT_CODEX_COMPACT_TARGET=170000\n',
    );

    const inspection = await inspectRuntimeConfig(tmpDir);

    expect(inspection.valid).toBe(true);
    expect(inspection.config.compact.codexContext.compactTarget).toBe(170);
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
