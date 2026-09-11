import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runDoctor } from '../../src/cli/commands/doctor.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-doctor-'));
  process.exitCode = undefined;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  process.exitCode = undefined;
});

async function seedRuntime({ invalidConfig = false } = {}) {
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', '.ukit'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'), JSON.stringify({ tool: 'ukit', files: [] }));
  await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'docs', 'PROJECT.md'), '# project\n');
  await fs.writeFile(path.join(tmpDir, 'docs', 'MEMORY.md'), '# memory\n');
  await fs.mkdir(path.join(tmpDir, 'docs', 'AI_HANDOFF'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'docs', 'AI_HANDOFF', 'ACTIVE.md'), '# handoff\n');
  await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), '# worklog\n');
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.ukit', 'README.md'), '# runtime\n');
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), invalidConfig
    ? JSON.stringify({ version: '1.4.0', compact: { tokenThreshold: 'bad' } })
    : JSON.stringify({
        version: '1.4.0',
        agent: 'claude-code',
        compact: { enabled: true, tokenThreshold: 100000, contextRotDetection: true, askBeforeDrop: true, agentContext: { enabled: true, decisionAgent: 'ukit-small-task-maintainer', executionMode: 'sidecar-parallel', mustNotBlockMainTask: true, targets: { claude: {}, opencode: {}, codex: {} } }, codexContext: { enabled: true, autoCompact: true, budgetTokens: 100000, compactTarget: 150, compactTargetUnit: 'lines', compactTargetRecommendedRange: [120, 170], compactTargetMax: 170, decisionAgent: 'ukit-small-task-maintainer', mode: 'soft-handoff', preserve: ['current-goal'] } },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
        router: { enabled: true, defaultModel: 'claude-sonnet-5', advisorModel: 'claude-opus-5', advisorEnabled: true, maxAdvisorCalls: 3 },
        memory: { enabled: true, autoCapture: true, progressiveRetrieval: true, maxInjectionTokens: 1000, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
        validation: { enabled: true, autoRetry: true, maxRetries: 1, confidenceThreshold: 50 },
        subagents: {
          enabled: true,
          smallTaskModel: 'unic-lite',
          smallTaskAgent: 'ukit-small-task-maintainer',
          smallTaskUseCases: ['task-cleanup', 'compact-decision', 'doc-summarization', 'classification'],
          keepMainModelFor: ['security', 'release', 'deep-reasoning'],
          decisionPolicy: { nonBlocking: true, endUserInvisible: true, handBackOnRisk: true, executionMode: 'sidecar-parallel', mustNotBlockMainTask: true, maxSidecarWaitMs: 0 },
        },
      }));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'), JSON.stringify({ entries: [] }));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-history.json'), JSON.stringify({ entries: [] }));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'), JSON.stringify({
    updatedAt: 0,
    softThreshold: 100000,
    hardThreshold: 120000,
    estimatedTotalTokens: 0,
    phase: 'monitor',
    taskMode: 'chat',
    recentPrompts: [],
    recentOutputs: [],
    stats: { thresholdHits: 0, softHits: 0, hardHits: 0 },
  }));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), JSON.stringify({ entries: [] }));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'user.json'), JSON.stringify({ preferences: {}, rules: [], updatedAt: 0 }));
}

describe('runDoctor', () => {
  it('passes when the shared ukit runtime is healthy', async () => {
    await seedRuntime();
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: [] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('.ukit/README.md');
    expect(combined).toContain('.ukit/storage/config.json');
    expect(combined).toContain('.ukit/storage/cache/compact-pressure.json');
    expect(combined).toContain('.ukit/storage/cache/output-history.json');
    expect(combined).toContain('Runtime config valid');
    expect(combined).toContain('docs/AI_HANDOFF/');
    expect(combined).toContain('docs/WORKLOG.md under budget');
    expect(combined).toContain('Runtime config valid');
    expect(combined).toContain('All checks passed.');
    expect(process.exitCode).toBeUndefined();
  });

  it('fails when runtime config is invalid', async () => {
    await seedRuntime({ invalidConfig: true });
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: [] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Runtime config valid');
    expect(combined).toContain('Some checks failed');
    expect(process.exitCode).toBe(1);
  });

  it('prints a skill word-count report when --skills is passed', async () => {
    await seedRuntime();
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--skills'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Skill word-count report:');
    expect(combined).toContain('Skill | Words | Status');
    expect(combined).toContain('All checks passed.');
  });

  it('omits the skill word-count report when --skills is not passed', async () => {
    await seedRuntime();
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: [] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).not.toContain('Skill word-count report:');
  });

  it('rejects unknown flags including near-misses of --skills', async () => {
    await seedRuntime();

    await expect(
      runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--skill'] }),
    ).rejects.toThrow('Unknown option: --skill. Supported: --help, -h, --skills, --gateway');
  });

  it('rejects unknown flag --gatway (input validation, near-miss of --gateway)', async () => {
    await seedRuntime();

    await expect(
      runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--gatway'] }),
    ).rejects.toThrow('Unknown option: --gatway');
  });

  it('--gateway with unreachable localhost URL prints ✗ and leaves process.exitCode unchanged', async () => {
    await seedRuntime();
    // Seed project .claude/settings.json with a known-unreachable URL.
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'settings.json'),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' } }),
    );

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--gateway'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Gateway probe');
    expect(combined).toMatch(/✗/);
    // Advisory: probe must NOT flip exitCode — `ukit doctor` stays hermetic-friendly.
    expect(process.exitCode).toBeUndefined();
  });

  it('fails when WORKLOG exceeds line budget', async () => {
    await seedRuntime();
    const longContent = Array.from({ length: 650 }, (_, i) => `Line ${i}`).join('\n') + '\n';
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), longContent, 'utf8');

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: [] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('docs/WORKLOG.md under budget');
    expect(combined).toContain('/600 lines');
    expect(combined).toContain('Some checks failed');
    expect(process.exitCode).toBe(1);
  });
});
