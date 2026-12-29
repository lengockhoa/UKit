import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runDoctor } from '../../src/cli/commands/doctor.js';
import { InstallMetadataError } from '../../src/core/metadata.js';
import { addUserRecord } from '../../src/core/memory/userMemory.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-doctor-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-doctor-home-'));
  process.exitCode = undefined;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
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
        router: { enabled: true, defaultModel: 'claude-sonnet-5' },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 320, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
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

const UNATTENDED_OMP_CONFIG = `tools:
  approvalMode: yolo
  approval:
    bash: allow
    eval: deny
bash:
  patterns:
    - match: "rm -rf /*"
      approval: deny
    - match: "rm -rf ~*"
      approval: deny
    - match: "rm -rf ."
      approval: deny
    - match: "rm -rf .."
      approval: deny
    - match: "git push --force*"
      approval: deny
    - match: "git push -f *"
      approval: deny
    - match: "git push --force-with-lease*"
      approval: deny
    - match: "git reset --hard*"
      approval: deny
    - match: "git clean -fd*"
      approval: deny
    - match: "git checkout .*"
      approval: deny
    - match: "git restore .*"
      approval: deny
    - match: "*> /dev/sda*"
      approval: deny
    - match: "mkfs.*"
      approval: deny
    - match: ":(){ :|:& };:*"
      approval: deny
    - match: "dd if=/dev/*"
      approval: deny
    - match: "rm -rf *"
      approval: deny
    - match: "*"
      approval: allow
`;

async function seedUnattendedFixture({ approvalMode = 'yolo', bridge = true } = {}) {
  await fs.mkdir(path.join(tmpDir, '.omp', 'hooks', 'pre'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, '.omp', 'config.yml'),
    UNATTENDED_OMP_CONFIG.replace('approvalMode: yolo', `approvalMode: ${approvalMode}`),
  );
  if (bridge) {
    await fs.writeFile(path.join(tmpDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js'), "export default { session_start: ['project-important.sh'] };\n");
  }
  // Set permissionMode on the seeded runtime config.
  const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  config.orchestration = { enabled: true, permissionMode: 'unattended' };
  await fs.writeFile(configPath, JSON.stringify(config));
  await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), '# x\n\n## Unattended Completion Loop\n');
}

async function captureDoctor(argv = [], { homeDir: homeDirOverride } = {}) {
  const output = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
  try {
    await runDoctor({
      packageRoot: PACKAGE_ROOT,
      projectRoot: tmpDir,
      argv,
      homeDir: homeDirOverride,
      ompPath: '/nonexistent/omp-binary-for-tests',
    });
  } finally {
    logSpy.mockRestore();
  }
  return output.join('\n');
}

// TASK-002 / FR-003 — `ukit doctor --conformance` prints the enforcement-class
// matrix from manifests/engineConformance.yaml; missing/malformed manifest
// degrades to an `unavailable` line without throwing.
async function seedPackageRootWithoutConformance({ conformanceYaml } = {}) {
  const fakeRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-doctor-pkg-'));
  await fs.mkdir(path.join(fakeRoot, 'manifests'), { recursive: true });
  if (conformanceYaml !== undefined) {
    await fs.writeFile(path.join(fakeRoot, 'manifests', 'engineConformance.yaml'), conformanceYaml);
  }
  return fakeRoot;
}

describe('runDoctor --conformance', () => {
  it('prints one line per host×class from the real manifest', async () => {
    const combined = await captureDoctor(['--conformance']);
    const lines = combined
      .split('\n')
      .filter((line) => /[a-z-]+ · [a-z-]+: (enforced|degraded|advisory)/.test(line));
    expect(lines).toHaveLength(9);
    for (const host of ['claude-code', 'codex', 'omp']) {
      for (const cls of ['host-enforced', 'state-checked', 'advisory']) {
        expect(lines.some((line) => line.includes(`${host} · ${cls}:`))).toBe(true);
      }
    }
    expect(process.exitCode).toBeUndefined();
  });

  it('lists --conformance in --help output', async () => {
    const combined = await captureDoctor(['--help']);
    expect(combined).toContain('--conformance');
  });

  it('prints no conformance lines when the flag is absent', async () => {
    await seedRuntime();
    const combined = await captureDoctor([]);
    expect(combined).not.toContain('conformance');
    expect(combined).not.toMatch(/· [a-z-]+: (enforced|degraded|advisory)/);
  });

  it('prints conformance: unavailable when the manifest file is absent', async () => {
    const fakeRoot = await seedPackageRootWithoutConformance();
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
    try {
      await runDoctor({
        packageRoot: fakeRoot,
        projectRoot: tmpDir,
        argv: ['--conformance'],
        homeDir,
        ompPath: '/nonexistent/omp-binary-for-tests',
      });
    } finally {
      logSpy.mockRestore();
      await fs.rm(fakeRoot, { recursive: true, force: true });
    }
    const combined = output.join('\n');
    expect(combined).toContain('conformance: unavailable');
    expect(process.exitCode).toBeUndefined();
  });

  it('prints conformance: unavailable when the manifest has the wrong shape', async () => {
    const fakeRoot = await seedPackageRootWithoutConformance({ conformanceYaml: 'version: 2\n' });
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
    try {
      await runDoctor({
        packageRoot: fakeRoot,
        projectRoot: tmpDir,
        argv: ['--conformance'],
        homeDir,
        ompPath: '/nonexistent/omp-binary-for-tests',
      });
    } finally {
      logSpy.mockRestore();
      await fs.rm(fakeRoot, { recursive: true, force: true });
    }
    const combined = output.join('\n');
    expect(combined).toMatch(/conformance: unavailable \(.+\)/);
    expect(process.exitCode).toBeUndefined();
  });
});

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

  it('prints the unattended-mode section with the approvalMode check line', async () => {
    await seedRuntime();
    await seedUnattendedFixture();

    const combined = await captureDoctor();
    expect(combined).toContain('[UKit] Unattended-mode checks:');
    expect(combined).toContain('effective approvalMode is `yolo`');
    expect(combined).toContain('All checks passed.');
    expect(process.exitCode).toBeUndefined();
  });

  it('a failing install-repairable unattended check drives exitCode 1', async () => {
    await seedRuntime();
    await seedUnattendedFixture({ approvalMode: 'write' });

    const combined = await captureDoctor();
    expect(combined).toContain('[UKit] Unattended-mode checks:');
    expect(combined).toContain('effective approvalMode is `yolo`');
    expect(process.exitCode).toBe(1);
  });

  it('an advisory unattended failure (degraded guard) does not drive exitCode', async () => {
    await seedRuntime();
    // Absent .omp/config.yml → 'project override active' + 'safety guard' fail
    // advisory-only, and the omp permission checks SKIP. Deny patterns can't be
    // used here — a lost canonical deny is a real FAIL class now, not advisory.
    await seedUnattendedFixture();
    await fs.rm(path.join(tmpDir, '.omp', 'config.yml'));

    const combined = await captureDoctor();
    expect(combined).toContain('[UKit] Unattended-mode checks:');
    expect(combined).toContain('safety guard enabled');
    expect(process.exitCode).toBeUndefined();
  });

  it('rejects unknown flags including near-misses of --skills', async () => {
    await seedRuntime();

    await expect(
      runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: ['--skill'] }),
    ).rejects.toThrow('Unknown option: --skill');
  });

  // TASK-006 / SPEC FR-006 — unified permission report (--permissions/--json).
  describe('permission report', () => {
    it('--json emits {permissions:{declared,effective,hosts,failures}} and exits 0 clean', async () => {
      await seedRuntime();
      await seedUnattendedFixture();
      const combined = await captureDoctor(['--json']);
      const parsed = JSON.parse(combined.slice(combined.indexOf('{')));
      expect(parsed.permissions.declared).toBe('unattended');
      expect(parsed.permissions.effective).toBe('unattended');
      expect(parsed.permissions.hosts).toHaveProperty('claude');
      expect(parsed.permissions.hosts).toHaveProperty('omp');
      expect(parsed.permissions.hosts).toHaveProperty('codex');
      expect(parsed.permissions.failures).toEqual([]);
      expect(process.exitCode).toBeUndefined();
    });

    it('--permissions prints the full host table section', async () => {
      await seedRuntime();
      await seedUnattendedFixture();
      const combined = await captureDoctor(['--permissions']);
      expect(combined).toContain('Permission report:');
      expect(combined).toContain('declared: unattended');
      expect(combined).toContain('omp');
      expect(process.exitCode).toBeUndefined();
    });

    it('reachable prompt under unattended → --json failures + exit 1', async () => {
      await seedRuntime();
      await seedUnattendedFixture();
      const ompConfigPath = path.join(tmpDir, '.omp', 'config.yml');
      const text = await fs.readFile(ompConfigPath, 'utf8');
      await fs.writeFile(ompConfigPath, text.replace('    bash: allow', '    bash: prompt'));

      const combined = await captureDoctor(['--json']);
      const parsed = JSON.parse(combined.slice(combined.indexOf('{')));
      expect(parsed.permissions.failures).toContain('unattended-prompt');
      expect(process.exitCode).toBe(1);
    });

    it('unrendered {{ token in rendered artifact → FAIL + exit 1', async () => {
      await seedRuntime();
      await seedUnattendedFixture();
      const ompConfigPath = path.join(tmpDir, '.omp', 'config.yml');
      const text = await fs.readFile(ompConfigPath, 'utf8');
      await fs.writeFile(ompConfigPath, `${text}\ncompaction:\n  thresholdTokens: {{compact.autoCompactWindow}}\n`);

      const combined = await captureDoctor(['--json']);
      const parsed = JSON.parse(combined.slice(combined.indexOf('{')));
      expect(parsed.permissions.failures).toContain('unrendered-token');
      expect(process.exitCode).toBe(1);
    });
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
        remedy: 'Shorten PROJECT_IMPORTANT.md to 6,000 characters or fewer (UTF-16 units; an emoji counts 2).',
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

    // TASK-002 / SPEC FR-007 — case 5: a present opencode.json is a WARN row, never
    // a FAIL, never auto-fixed. Exit code and summary stay clean.
    it('a present opencode.json surfaces as a warning row, never a failure', async () => {
      await seedRuntime();
      await fs.writeFile(path.join(tmpDir, 'opencode.json'), '{}');

      const combined = await runAndCapture();
      expect(combined).toContain('opencode.json detected');
      expect(combined).toContain('OpenCode is no longer supported');
      expect(combined).toContain('rm opencode.json');
      expect(combined).toMatch(/warning/i);
      expect(combined).toContain('All checks passed.');
      expect(combined).not.toContain('Some checks failed');
      expect(process.exitCode).toBeUndefined();

      // Doctor never repairs it — the file is the user's to remove.
      await expect(fs.readFile(path.join(tmpDir, 'opencode.json'), 'utf8')).resolves.toBe('{}');
    });

    it('no opencode warning row when the file is absent', async () => {
      await seedRuntime();
      const combined = await runAndCapture();
      expect(combined).not.toContain('rm opencode.json');
      expect(combined).toContain('All checks passed.');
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

// ---- `ukit doctor` user-layer section (TASK-010, FR-011) ----

describe('doctor user layer', () => {
  it('reports "not seeded" when ~/.ukit is absent and does not throw', async () => {
    await seedRuntime();
    const combined = await captureDoctor([], { homeDir });
    expect(combined).toContain('User layer: not seeded (run ukit install)');
  });

  it('reports present with config/playbook/memory counts', async () => {
    await seedRuntime();
    await fs.mkdir(path.join(homeDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(homeDir, '.ukit', 'storage', 'config.json'), JSON.stringify({ compact: { tokenThreshold: 150000 } }));
    await fs.mkdir(path.join(homeDir, '.ukit', 'playbooks'), { recursive: true });
    await fs.writeFile(path.join(homeDir, '.ukit', 'playbooks', 'bug-fix.md'), '---\nid: bug-fix\nlanes: [find-cause]\n---\nbody\n');
    await addUserRecord({ type: 'derived_fact', scope: 'user', text: 'x', createdBy: 'test' }, { homeDir });

    const combined = await captureDoctor([], { homeDir });
    expect(combined).toContain(`User layer: present (${path.join(homeDir, '.ukit')})`);
    expect(combined).toContain('config: ok');
    expect(combined).toContain('playbooks: 1');
    expect(combined).toContain('memory records: 1');
  });

  it('reports config: invalid for a malformed user config and continues', async () => {
    await seedRuntime();
    await fs.mkdir(path.join(homeDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(homeDir, '.ukit', 'storage', 'config.json'), '{ not json');

    const combined = await captureDoctor([], { homeDir });
    expect(combined).toContain('User layer: present');
    expect(combined).toContain('config: invalid');
    expect(combined).toContain('Doctor report');
  });
});
// ---- `ukit doctor` flight-recorder section (TASK-016, SPEC §5 DF2-FR16) ----

// Seeds the observability disk state the doctor section reads cold (no live
// recorder): a runtime config carrying `observability.stage`, one sealed
// segment, N crash files, and optionally the last-projection stamp.
async function seedObservability({ stage = 'canary', crashCount = 0, projectedAt = null } = {}) {
  await seedRuntime();
  const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  config.observability = { stage };
  await fs.writeFile(configPath, JSON.stringify(config));
  const obsRoot = path.join(tmpDir, '.ukit', 'storage', 'observability');
  const segmentsDir = path.join(obsRoot, 'segments');
  await fs.mkdir(segmentsDir, { recursive: true });
  await fs.writeFile(path.join(segmentsDir, 'seg-1-abc-def.jsonl'), '{"schema_version":1}\n');
  await fs.writeFile(path.join(segmentsDir, 'active.jsonl'), '{"schema_version":1}\n');
  if (crashCount > 0) {
    const crashesDir = path.join(obsRoot, 'crashes');
    await fs.mkdir(crashesDir, { recursive: true });
    for (let i = 0; i < crashCount; i += 1) {
      await fs.writeFile(
        path.join(crashesDir, `crash-boot-${i + 1}.json`),
        JSON.stringify({ format: 'ukit-crash/1' }),
      );
    }
  }
  if (projectedAt !== null) {
    await fs.writeFile(
      path.join(obsRoot, 'last-projection.json'),
      JSON.stringify({ format: 'ukit-last-projection/1', projected_at: projectedAt }),
    );
  }
  return { obsRoot, segmentsDir };
}

describe('doctor flight recorder', () => {
  it('prints stage, segment counts, projection lag, and crash count on a seeded observability root', async () => {
    await seedObservability({ crashCount: 2, projectedAt: Date.now() - 60_000 });

    const combined = await captureDoctor();

    expect(combined).toContain('Flight recorder:');
    expect(combined).toContain('stage: canary');
    expect(combined).toContain('seams:');
    expect(combined).toContain('active=1');
    expect(combined).toContain('sealed=1');
    expect(combined).toMatch(/bytes=\d+/);
    expect(combined).toMatch(/last_projection: lag=\d+ms/);
    expect(combined).toContain('crashes: 2');
  });

  it('uses the latest confirmation when reporting projection freshness', async () => {
    const projectedAt = Date.now() - 3_600_000;
    const { obsRoot } = await seedObservability({ projectedAt });
    const confirmedAt = Date.now() - 1_000;
    await fs.writeFile(path.join(obsRoot, 'last-projection.json'), JSON.stringify({
      format: 'ukit-last-projection/1', projected_at: projectedAt, confirmed_at: confirmedAt,
    }));
    const combined = await captureDoctor();
    const lag = Number(/last_projection: lag=(\d+)ms/.exec(combined)?.[1]);
    expect(Number.isFinite(lag)).toBe(true);
    expect(lag).toBeGreaterThanOrEqual(0);
    expect(lag).toBeLessThan(60_000);
  });

  it('reports every disk-derived field unknown when the observability dir is absent', async () => {
    await seedRuntime();

    const combined = await captureDoctor();

    expect(combined).toContain('Flight recorder:');
    expect(combined).toContain('segments: unknown');
    expect(combined).toContain('queue: depth=unknown dropped=unknown');
    expect(combined).toContain('last_projection: unknown');
    expect(combined).toContain('crashes: unknown');
    expect(combined).toContain('stage: default'); // 3.3.0: observability ships on
    expect(process.exitCode).toBeUndefined();
  });

  it('fails with a typed reason when the segment root is unwritable at stage!=off', async () => {
    if (process.platform === 'win32') return;
    const { segmentsDir } = await seedObservability();
    await fs.chmod(segmentsDir, 0o000);
    let combined;
    try {
      combined = await captureDoctor();
    } finally {
      await fs.chmod(segmentsDir, 0o755);
    }

    expect(combined).toContain('FAIL');
    expect(combined).toContain('segments_root_unwritable');
    expect(process.exitCode).toBe(1);
  });

  it('does not probe writability when the recorder seam is off', async () => {
    if (process.platform === 'win32') return;
    const { segmentsDir } = await seedObservability({ stage: 'off' });
    await fs.chmod(segmentsDir, 0o000);
    let combined;
    try {
      combined = await captureDoctor();
    } finally {
      await fs.chmod(segmentsDir, 0o755);
    }

    expect(combined).toContain('stage: off');
    expect(combined).not.toContain('segments_root_unwritable');
    expect(process.exitCode).toBeUndefined();
  });

  it('warns on a stale projection stamp without failing the report', async () => {
    await seedObservability({ projectedAt: Date.now() - 60 * 60 * 1000 });

    const combined = await captureDoctor();

    expect(combined).toContain('WARN');
    expect(combined).toContain('projection_stale');
    expect(process.exitCode).toBeUndefined();
  });

  it('--json includes a flight_recorder object with unknown-on-absent fields', async () => {
    await seedRuntime();

    const combined = await captureDoctor(['--json']);
    const parsed = JSON.parse(combined.slice(combined.indexOf('{')));

    expect(parsed.flight_recorder).toBeDefined();
    expect(parsed.flight_recorder.stage).toBe('default');
    expect(parsed.flight_recorder.crashes.count).toBeNull();
    expect(parsed.flight_recorder.queue.depth).toBeNull();
    expect(parsed.flight_recorder.queue.dropped).toBeNull();
    expect(parsed.flight_recorder.last_projection.lag_ms).toBeNull();
  });
});

// ---- TASK-006 (BL-008) — codex surface report -------------------------------
// The doctor reports the codex surface truthfully: hook-surface absence,
// .codex/agents symlink state, the subagents cell read from the manifest, and
// the advisory ceiling. The whole section is advisory — it never touches the
// exit code, and a project without .codex/ reports "not installed" cleanly.
describe('runDoctor codex surface (BL-008)', () => {
  async function seedCodexSurface({ agentsSymlink = true, ukitSymlink = true } = {}) {
    await fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.codex', 'README.md'), '# codex readme\n');
    await fs.writeFile(path.join(tmpDir, '.codex', 'settings.json'), '{}\n');
    await fs.writeFile(path.join(tmpDir, '.codex', 'settings.local.json'), '{}\n');
    // codexInstalled triggers the pre-existing AGENTS.md fallback projectCheck —
    // seed the wired state so the section under test is the only variable.
    await fs.writeFile(
      path.join(tmpDir, 'AGENTS.md'),
      '# agents\n\n## Project Owner Instructions\n\nSee PROJECT_IMPORTANT.md.\n\n## Unattended Completion Loop\n',
    );
    if (agentsSymlink) {
      await fs.mkdir(path.join(tmpDir, '.claude', 'agents'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, '.claude', 'agents', 'code-reviewer.md'),
        '---\nname: code-reviewer\n---\n',
      );
      await fs.symlink(
        path.join('..', '.claude', 'agents'),
        path.join(tmpDir, '.codex', 'agents'),
      );
    }
    if (ukitSymlink) {
      await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
      await fs.symlink(
        path.join('..', '.claude', 'ukit'),
        path.join(tmpDir, '.codex', 'ukit'),
      );
    }
  }

  it('reports the advisory ceiling and probe-grounded capabilities on an installed surface', async () => {
    await seedRuntime();
    await seedCodexSurface();
    const combined = await captureDoctor([]);
    expect(combined).toContain('Codex surface checks');
    expect(combined).toContain('no hook surface');
    expect(combined).toContain('enforcement: advisory');
    expect(combined).toMatch(/subagents.*observed/);
    expect(combined).toMatch(/\.codex\/agents.*resolves/);
    // honest ceiling — never a live-enforcement claim.
    expect(combined).not.toContain('PROVEN LIVE');
    expect(process.exitCode).toBeUndefined();
  });

  it('reports "codex surface not installed" cleanly when .codex/ is absent', async () => {
    await seedRuntime();
    const combined = await captureDoctor([]);
    expect(combined).toMatch(/codex surface not installed|Codex surface: not installed/i);
    expect(process.exitCode).toBeUndefined();
  });

  it('reports a broken .codex/agents symlink without failing the run', async () => {
    await seedRuntime();
    await seedCodexSurface({ agentsSymlink: false });
    // dangling symlink: present entry, dead target.
    await fs.symlink(
      path.join('..', '.claude', 'agents'),
      path.join(tmpDir, '.codex', 'agents'),
    );
    const combined = await captureDoctor([]);
    expect(combined).toMatch(/\.codex\/agents.*broken/);
    expect(process.exitCode).toBeUndefined();
  });
});

// ---- FR-025 (W2-A02 + W2-C3) — doctor robustness --------------------------

describe('FR-025 doctor robustness', () => {
  it('W2-A02: a POSIX 600-line WORKLOG with trailing newline passes', async () => {
    await seedRuntime();
    await fs.writeFile(
      path.join(tmpDir, 'docs', 'WORKLOG.md'),
      `${'# worklog\n'}${'- entry\n'.repeat(599)}`,
    );

    const combined = await captureDoctor();
    expect(combined).toContain('docs/WORKLOG.md under budget (600/600 lines)');
    expect(process.exitCode).toBeUndefined();
  });

  it('W2-A02: a 601-line WORKLOG still fails the budget', async () => {
    await seedRuntime();
    await fs.writeFile(
      path.join(tmpDir, 'docs', 'WORKLOG.md'),
      `${'# worklog\n'}${'- entry\n'.repeat(600)}`,
    );

    const combined = await captureDoctor();
    expect(combined).toContain('docs/WORKLOG.md under budget (601/600 lines)');
    expect(process.exitCode).toBe(1);
  });

  it('W2-C3: corrupt config.json exits with findings, not a stack trace', async () => {
    await seedRuntime();
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      '{corrupt json,,,',
    );

    const combined = await captureDoctor();
    expect(combined).toContain('runtime config.json parses');
    expect(process.exitCode).toBe(1);
  });

  it('W2-C3: corrupt .claude/settings.json exits with findings, not a stack trace', async () => {
    await seedRuntime();
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'settings.json'),
      '{claude settings,,,',
    );

    const combined = await captureDoctor();
    expect(combined).toContain('claude settings.json parses');
    expect(process.exitCode).toBe(1);
  });
});

// TASK-C93-001 — install.json is the install ledger: corrupt JSON must surface
// as a typed InstallMetadataError (never a bare SyntaxError), while missing
// ledgers and real I/O failures keep their existing contracts.
describe('runDoctor install ledger', () => {
  const ledgerPath = () => path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json');

  it('a valid ledger still drives codex tracked-file inspection', async () => {
    await seedRuntime();
    await fs.writeFile(
      ledgerPath(),
      JSON.stringify({
        tool: 'ukit',
        files: ['.codex/README.md', { p: '.codex/settings.json' }, { p: '.codex/settings.local.json' }],
      }),
    );
    await fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.codex', 'README.md'), '# codex\n');
    await fs.writeFile(path.join(tmpDir, '.codex', 'settings.json'), '{}\n');
    await fs.writeFile(path.join(tmpDir, '.codex', 'settings.local.json'), '{}\n');
    await fs.writeFile(
      path.join(tmpDir, 'AGENTS.md'),
      '## Project Owner Instructions\n\nSee PROJECT_IMPORTANT.md\n\n## Unattended Completion Loop\n',
    );

    const combined = await captureDoctor();

    expect(combined).toContain('✓  .codex/README.md');
    expect(combined).toContain('✓  .codex/settings.json');
    expect(combined).toContain('✓  .codex/settings.local.json');
    expect(combined).toContain('Codex fallback present');
    expect(combined).toContain('All checks passed.');
    expect(process.exitCode).toBeUndefined();
  });

  it('a corrupt ledger rejects with InstallMetadataError naming install.json', async () => {
    await seedRuntime();
    await fs.writeFile(ledgerPath(), '{');

    let thrown;
    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: [] });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(InstallMetadataError);
    expect(thrown.code).toBe('install_metadata_corrupt');
    expect(thrown.message).toContain('install.json');
  });

  it('a missing ledger completes diagnostics without a typed corruption error', async () => {
    await seedRuntime();
    await fs.rm(ledgerPath());

    const combined = await captureDoctor();

    // Without the record UKit no longer knows which files it owns: reported with its remedy, never as a clean bill.
    expect(combined).toContain('✗  Install record .claude/ukit/.ukit/install.json');
    expect(combined).toContain('Run ukit install to rebuild the missing .claude/ukit/.ukit/install.json');
    expect(combined).not.toContain('All checks passed.');
    expect(process.exitCode).toBe(1);
  });

  it('an unreadable ledger propagates the original fs error, not typed corruption', async () => {
    await seedRuntime();
    await fs.rm(ledgerPath());
    await fs.mkdir(ledgerPath());

    let thrown;
    try {
      await runDoctor({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir, argv: [] });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeDefined();
    expect(thrown).not.toBeInstanceOf(InstallMetadataError);
    expect(thrown.code).toBe('EISDIR');
  });
});
