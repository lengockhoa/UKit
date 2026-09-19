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

const PROJECT_IMPORTANT_SESSION_START = {
  hooks: [
    { type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/project-important.sh"' },
    { type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/auto-prune-bash.sh"' },
    { type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/reset-compact-pressure.sh"' },
    { type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/handoff-resume.sh"' },
  ],
};

async function writeClaudeSettings(extra = {}) {
  await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, '.claude', 'settings.json'),
    JSON.stringify({ hooks: { SessionStart: [PROJECT_IMPORTANT_SESSION_START] }, ...extra }),
  );
}

async function seedProjectImportantInstall() {
  await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'owner rules\n');
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'runtime'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.claude', 'ukit', 'runtime', 'project-important.mjs'), '// runtime mirror\n');
  await fs.mkdir(path.join(tmpDir, '.claude', 'hooks'), { recursive: true });
  const hookPath = path.join(tmpDir, '.claude', 'hooks', 'project-important.sh');
  await fs.writeFile(hookPath, '#!/bin/sh\nexit 0\n');
  await fs.chmod(hookPath, 0o755);
  await writeClaudeSettings();
}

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
  await seedProjectImportantInstall();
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
    // Hermetic: stub process env so resolution falls through to the seeded project
    // settings, not the live process gateway (Reviewer Round-1 important finding #2).
    vi.stubEnv('ANTHROPIC_BASE_URL', '');
    await seedRuntime();
    // Seed project .claude/settings.json with a known-unreachable URL.
    await writeClaudeSettings({ env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' } });

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--gateway'] });
    } finally {
      logSpy.mockRestore();
      vi.unstubAllEnvs();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Gateway probe');
    expect(combined).toMatch(/✗/);
    // Advisory: probe must NOT flip exitCode — `ukit doctor` stays hermetic-friendly.
    expect(process.exitCode).toBeUndefined();
  });

  // Regression pin for Reviewer Round-1 important finding #2: with env stubbed to a
  // different URL than project settings, the doctor MUST resolve env-first (correct
  // feature precedence) and MUST NOT escape to any other origin (real process gateway,
  // tmp dir, etc). Every probe call must land on a SEEDED origin — env URL or project URL.
  it('--gateway never escapes to a non-seeded origin (env-leak regression)', async () => {
    // Pre-set env to a DIFFERENT unreachable URL — captures env-wins precedence.
    const ENV_URL = 'http://127.0.0.1:8';
    const PROJECT_URL = 'http://127.0.0.1:9';
    vi.stubEnv('ANTHROPIC_BASE_URL', ENV_URL);
    await seedRuntime();
    await writeClaudeSettings({ env: { ANTHROPIC_BASE_URL: PROJECT_URL } });

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

    // Spy on global fetch — doctor uses globalThis.fetch by default.
    const fetchCalls = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
      const urlString = typeof url === 'string' ? url : url?.toString?.() ?? String(url);
      fetchCalls.push(urlString);
      // Return a valid Anthropic-Messages response so the probe runs to completion.
      const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
      const encoder = new TextEncoder();
      const chunks = isStream
        ? ['event: message_start\ndata: {"type":"message_start"}\n\n', 'event: message_stop\ndata: {"type":"message_stop"}\n\n']
        : [JSON.stringify({ type: 'message', id: 'msg_seed', content: [{ type: 'text', text: 'ok' }] })];
      const stream = new ReadableStream({
        start(controller) {
          for (const c of chunks) controller.enqueue(encoder.encode(c));
          controller.close();
        },
      });
      return {
        ok: true,
        status: 200,
        headers: new Headers({
          'content-type': isStream ? 'text/event-stream' : 'application/json',
          'request-id': 'req_hermetic_001',
        }),
        body: stream,
      };
    });

    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--gateway'] });
    } finally {
      fetchSpy.mockRestore();
      logSpy.mockRestore();
      vi.unstubAllEnvs();
    }

    // Every fetch URL must originate from one of the SEEDED URLs (env or project).
    // Critically: NO fetch may hit a non-seeded origin (the live process gateway,
    // a tmp dir, etc).
    expect(fetchCalls.length).toBeGreaterThan(0);
    const seededOrigins = new Set([ENV_URL, PROJECT_URL]);
    for (const call of fetchCalls) {
      const callOrigin = new URL(call).origin;
      expect(seededOrigins.has(callOrigin)).toBe(true);
    }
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

  // TASK-011 — advisory profile resilience-key scan. Sessions launched with
  // `--settings ~/.claude/profile/<name>.json` bypass ~/.claude/settings.json, so the
  // managed keys can be absent exactly where they matter. The scan is printed inside the
  // --gateway block, is advisory-only, and must never enter `checks` or the exit code.
  describe('--gateway profile resilience scan (advisory)', () => {
    const writeProfile = async (name, env) => {
      const profileDir = path.join(tmpDir, '.claude', 'profile');
      await fs.mkdir(profileDir, { recursive: true });
      const filePath = path.join(profileDir, name);
      await fs.writeFile(filePath, JSON.stringify({ env }, null, 2), 'utf8');
      return filePath;
    };

    // Hermetic: seed a known-unreachable project gateway URL so baseUrl resolution never
    // escapes to the real process gateway via ~/.claude/settings.json (same trick as the
    // existing --gateway tests above) and the probe fails fast instead of timing out.
    const seedUnreachableGateway = async () => {
      await writeClaudeSettings({ env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' } });
    };

    it('prints per-file scan lines for compliant profiles and leaves exit code untouched', async () => {
      vi.stubEnv('ANTHROPIC_BASE_URL', '');
      await seedRuntime();
      await seedUnreachableGateway();
      const baoPath = await writeProfile('bao.json', {
        CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '0',
        CLAUDE_STREAM_IDLE_TIMEOUT_MS: '120000',
      });

      const output = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

      try {
        await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--gateway'], homeDir: tmpDir });
      } finally {
        logSpy.mockRestore();
        vi.unstubAllEnvs();
      }

      const combined = output.join('\n');
      expect(combined).toContain(baoPath);
      expect(combined).toContain('✓');
      expect(combined).toContain('All checks passed.');
      expect(process.exitCode).toBeUndefined();
    });

    it('warns with path + missing key + docs pointer, still advisory (exit code untouched)', async () => {
      vi.stubEnv('ANTHROPIC_BASE_URL', '');
      await seedRuntime();
      await seedUnreachableGateway();
      const glmPath = await writeProfile('glm.json', {
        CLAUDE_STREAM_IDLE_TIMEOUT_MS: '120000',
      });

      const output = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

      try {
        await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--gateway'], homeDir: tmpDir });
      } finally {
        logSpy.mockRestore();
        vi.unstubAllEnvs();
      }

      const combined = output.join('\n');
      expect(combined).toContain(glmPath);
      expect(combined).toContain('CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK');
      expect(combined).toContain('docs/GATEWAY.md');
      expect(combined).toContain('All checks passed.');
      expect(process.exitCode).toBeUndefined();
    });

    it('prints a none-scanned advisory line when no profile dir exists, exit code untouched', async () => {
      vi.stubEnv('ANTHROPIC_BASE_URL', '');
      await seedRuntime();
      await seedUnreachableGateway();
      // Deliberately NO tmpDir/.claude/profile/.

      const output = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));

      try {
        await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--gateway'], homeDir: tmpDir });
      } finally {
        logSpy.mockRestore();
        vi.unstubAllEnvs();
      }

      const combined = output.join('\n');
      expect(combined).toMatch(/no profile files/i);
      expect(combined).toContain('All checks passed.');
      expect(process.exitCode).toBeUndefined();
    });
  });

  // TASK-044 — typed PROJECT_IMPORTANT.md checks + remediation (spec §14).
  describe('project-important typed checks', () => {
    async function runAndCapture() {
      const output = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
      try {
        await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: [] });
      } finally {
        logSpy.mockRestore();
      }
      return output.join('\n');
    }

    it('passes all §14 checks on a healthy install', async () => {
      await seedRuntime();
      const combined = await runAndCapture();
      expect(combined).toContain('PROJECT_IMPORTANT.md');
      expect(combined).toContain('project-important.mjs');
      expect(combined).toContain('project-important.sh');
      expect(combined).toContain('All checks passed.');
      expect(process.exitCode).toBeUndefined();
    });

    it('missing file → install-repairable, Run ukit install, exit 1', async () => {
      await seedRuntime();
      await fs.rm(path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
      const combined = await runAndCapture();
      expect(combined).toContain('Run ukit install');
      expect(combined).toContain('Some checks failed');
      expect(process.exitCode).toBe(1);
    });

    it('missing hook wrapper → install-repairable, exit 1', async () => {
      await seedRuntime();
      await fs.rm(path.join(tmpDir, '.claude', 'hooks', 'project-important.sh'));
      const combined = await runAndCapture();
      expect(combined).toContain('project-important.sh');
      expect(combined).toContain('Run ukit install');
      expect(process.exitCode).toBe(1);
    });

    it('unwired settings → install-repairable, exit 1', async () => {
      await seedRuntime();
      await fs.writeFile(
        path.join(tmpDir, '.claude', 'settings.json'),
        JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/auto-prune-bash.sh"' }] }] } }),
      );
      const combined = await runAndCapture();
      expect(combined).toContain('Run ukit install');
      expect(process.exitCode).toBe(1);
    });

    it('missing runtime module → install-repairable, exit 1', async () => {
      await seedRuntime();
      await fs.rm(path.join(tmpDir, '.claude', 'ukit', 'runtime', 'project-important.mjs'));
      const combined = await runAndCapture();
      expect(combined).toContain('Run ukit install');
      expect(process.exitCode).toBe(1);
    });

    const ownerActionCases = [
      {
        name: 'oversized',
        mutate: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'x'.repeat(6001)),
        remedy: 'Shorten PROJECT_IMPORTANT.md to 6,000 Unicode code points or fewer.',
      },
      {
        name: 'empty',
        mutate: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), ''),
        remedy: 'Add project-owner instructions to PROJECT_IMPORTANT.md.',
      },
      {
        name: 'invalid-utf8',
        mutate: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), Buffer.from([0xff, 0xfe])),
        remedy: 'Save PROJECT_IMPORTANT.md as valid UTF-8 without changing its intended content.',
      },
      {
        name: 'unsafe-type (symlink)',
        mutate: async () => {
          await fs.rm(path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
          await fs.writeFile(path.join(tmpDir, 'target.md'), 'x\n');
          await fs.symlink('target.md', path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
        },
        remedy: 'Replace PROJECT_IMPORTANT.md with a regular file at the project root.',
      },
      {
        name: 'secret-blocked',
        mutate: () => fs.writeFile(
          path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
          'key: sk-ant-ABCDEFGHIJKLMNOPQRSTUVWX\n',
        ),
        remedy: 'Redact the secret or explicitly allowlist it.',
      },
    ];

    for (const testCase of ownerActionCases) {
      it(`${testCase.name} → owner-action with exact spec remedy, exit 1`, async () => {
        await seedRuntime();
        await testCase.mutate();
        const combined = await runAndCapture();
        expect(combined).toContain(testCase.remedy);
        expect(combined).toContain('Some checks failed');
        expect(process.exitCode).toBe(1);
      });
    }

    it('owner-action failures do not print install advice as the remedy', async () => {
      await seedRuntime();
      await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), '');
      const combined = await runAndCapture();
      expect(combined).toContain('Add project-owner instructions to PROJECT_IMPORTANT.md.');
      // The generic tail must not claim ukit install fixes owner-action failures.
      expect(combined).not.toContain('Run `ukit install` to fix missing files.');
    });

    it('never leaks body, excerpt, or hash of file content — including secret-blocked', async () => {
      await seedRuntime();
      const secret = 'sk-ant-LEAKMARKER9999999999999999';
      await fs.writeFile(
        path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
        `top secret body ${secret} tail\n`,
      );
      const combined = await runAndCapture();
      expect(combined).not.toContain(secret);
      expect(combined).not.toContain('top secret body');
      expect(combined).toContain('Redact the secret or explicitly allowlist it.');
    });

    it('absent omp/Codex/OpenCode adapters produce no adapter failure lines', async () => {
      await seedRuntime();
      const combined = await runAndCapture();
      expect(combined).toContain('All checks passed.');
      expect(combined).not.toMatch(/omp.*✗/i);
      expect(combined).not.toMatch(/Codex fallback.*✗/);
      expect(combined).not.toMatch(/OpenCode fallback.*✗/);
    });
  });

  // TASK-210 — `ukit doctor --docs` wires runDocContractChecks (FR-007).
  describe('--docs doc-contract checks', () => {
    async function runAndCapture() {
      const output = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
      try {
        await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--docs'] });
      } finally {
        logSpy.mockRestore();
      }
      return output.join('\n');
    }

    async function seedDocManifest({ projectDoc = '# project\n' } = {}) {
      await fs.mkdir(path.join(tmpDir, 'manifests'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'manifests', 'documentation.yaml'),
        [
          'version: 1',
          'generated: false',
          'entries:',
          '  - id: docs-project',
          '    path: docs/PROJECT.md',
          '    class: canonical',
          '    audience: [agent]',
          '    owner: product',
          '    source_of_truth: docs/PROJECT.md',
          '    merge_strategy: none',
          '    load_policy: always',
          '    validation: [none]',
          '    archive_policy: never',
          '',
        ].join('\n'),
      );
      await fs.writeFile(path.join(tmpDir, 'docs', 'PROJECT.md'), projectDoc);
    }

    it('prints the doc-contract block and passes on a valid fixture', async () => {
      await seedRuntime();
      await seedDocManifest();
      const combined = await runAndCapture();
      expect(combined).toContain('Doc contract checks:');
      expect(combined).toContain('All checks passed.');
      expect(process.exitCode).toBeUndefined();
    });

    it('prints a skip advisory when no manifests/documentation.yaml exists', async () => {
      await seedRuntime();
      const combined = await runAndCapture();
      expect(combined).toContain('not a doc-governed project — skipped');
      expect(combined).not.toContain('Doc contract checks:');
      expect(combined).toContain('All checks passed.');
      expect(process.exitCode).toBeUndefined();
    });

    it('error-severity failure sets process.exitCode = 1 and prints a remedy', async () => {
      await seedRuntime();
      await seedDocManifest({ projectDoc: '# project\nsee [missing](docs/NOPE.md)\n' });
      const combined = await runAndCapture();
      expect(combined).toContain('Doc contract checks:');
      expect(combined).toContain('NOPE.md');
      expect(combined).toMatch(/remedy/i);
      expect(process.exitCode).toBe(1);
    });

    it('still rejects unknown flags alongside --docs', async () => {
      await seedRuntime();
      await expect(
        runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--docs', '--bogus'] }),
      ).rejects.toThrow('Unknown option: --bogus');
    });
  });
});
