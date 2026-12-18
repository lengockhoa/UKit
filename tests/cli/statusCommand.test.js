import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runStatus } from '../../src/cli/commands/status.js';

let tmpDir;

async function seedProjectImportantWiring() {
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'runtime'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.claude', 'ukit', 'runtime', 'project-important.mjs'), '// runtime mirror\n');
  await fs.mkdir(path.join(tmpDir, '.claude', 'hooks'), { recursive: true });
  const hookPath = path.join(tmpDir, '.claude', 'hooks', 'project-important.sh');
  await fs.writeFile(hookPath, '#!/bin/sh\nexit 0\n');
  await fs.chmod(hookPath, 0o755);
  await fs.writeFile(path.join(tmpDir, '.claude', 'settings.json'), JSON.stringify({
    hooks: {
      SessionStart: [
        { hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/project-important.sh"' }] },
      ],
    },
  }));
  await fs.writeFile(path.join(tmpDir, 'AGENTS.md'), '# agents\n\n## Project Owner Instructions — Codex and OpenCode\n\nRead PROJECT_IMPORTANT.md.\n');
}

async function captureStatus() {
  const output = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
    output.push(args.join(' '));
  });
  try {
    await runStatus({ projectRoot: tmpDir });
  } finally {
    logSpy.mockRestore();
  }
  return output.join('\n');
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-status-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'demo-project' }));
  await fs.writeFile(path.join(tmpDir, '.codex', 'settings.json'), '{}');
  await fs.writeFile(path.join(tmpDir, 'opencode.json'), '{}');
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0',
    agent: 'claude-code',
    compact: { enabled: true, tokenThreshold: 100000, contextRotDetection: true, askBeforeDrop: true },
    tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
    router: { enabled: true, defaultModel: 'claude-sonnet-5' },
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 320, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
    validation: { enabled: true, autoRetry: true, maxRetries: 1, confidenceThreshold: 50 },
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-history.json'), JSON.stringify({
    entries: [
      { timestamp: Date.UTC(2026, 3, 21, 2, 0, 0), source: 'memory-recall', tokensBefore: 2000, tokensAfter: 900, savedTokens: 1100 },
      { timestamp: Date.UTC(2026, 3, 21, 2, 30, 0), source: 'precompact-reinject', tokensBefore: 1000, tokensAfter: 600, savedTokens: 400 },
      { timestamp: Date.UTC(2026, 3, 21, 3, 0, 0), source: 'tool-output', tokensBefore: 500, tokensAfter: 200, savedTokens: 300 },
    ],
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'), JSON.stringify({
    entries: [
      { requestKey: 'tool-output:test', kind: 'tool-output', updatedAt: Date.UTC(2026, 3, 21, 3, 0, 0), hitCount: 5, tokensBefore: 500, tokensAfter: 200, savedTokens: 300, content: 'cached' },
      { requestKey: 'memory-recall:test', kind: 'memory-recall', updatedAt: Date.UTC(2026, 3, 21, 2, 30, 0), hitCount: 3, tokensBefore: 2000, tokensAfter: 900, savedTokens: 1100, content: 'cached' },
      { requestKey: 'precompact:test', kind: 'precompact-reinject', updatedAt: Date.UTC(2026, 3, 21, 2, 45, 0), hitCount: 1, tokensBefore: 1000, tokensAfter: 600, savedTokens: 400, content: 'cached' },
    ],
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), JSON.stringify({
    entries: [
      { command: 'rg "invalid token" src tests', profile: 'search', summary: '- Recent command: rg "invalid token" src tests (exit 0)', timestamp: Date.UTC(2026, 3, 21, 3, 0, 0), tokensBefore: 200, tokensAfter: 100, savedTokens: 100 },
      { command: 'find src tests docs -type f', profile: 'paths', summary: '- Recent command: find src tests docs -type f (exit 0)', timestamp: Date.UTC(2026, 3, 21, 3, 5, 0), tokensBefore: 160, tokensAfter: 80, savedTokens: 80 },
      { command: 'git diff --stat', profile: 'git', summary: '- Recent command: git diff --stat (exit 1)\n- Full output: .ukit/storage/cache/tee/git-diff.log', timestamp: Date.UTC(2026, 3, 21, 3, 10, 0), tokensBefore: 150, tokensAfter: 90, savedTokens: 60, rawSaved: true, rawPath: '.ukit/storage/cache/tee/git-diff.log', recoveryReason: 'failure', rawBytes: 512 },
    ],
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'), JSON.stringify({
    updatedAt: Date.UTC(2026, 3, 21, 3, 10, 0),
    softThreshold: 100000,
    hardThreshold: 160000,
    estimatedTotalTokens: 108400,
    phase: 'soft',
    taskMode: 'coding',
    stats: {
      thresholdHits: 2,
      softHits: 1,
      hardHits: 1,
    },
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'user.json'), JSON.stringify({
    preferences: { response_style: 'concise' },
    rules: ['quality > token'],
    updatedAt: 1713650000000,
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), JSON.stringify({
    id: 'demo-project',
    name: 'demo-project',
    decisions: [{ id: 'd1', what: 'Use REST', why: 'Consistency', when: 1713650000000 }],
    conventions: [],
    architecture: 'CLI installer',
    techStack: ['node'],
    activeRules: ['small changes'],
    sessions: [],
    updatedAt: 1713650000000,
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'), JSON.stringify({
    id: 's1',
    projectId: 'demo-project',
    startedAt: 1713650000000,
    endedAt: 1713653600000,
    taskDescription: 'Add runtime status',
    outcome: 'done',
    keyActions: ['added status'],
    decisionsMade: [],
    filesChanged: ['src/cli/commands/status.js'],
    nextSteps: ['memory cli'],
    tokenCount: 1234,
  }, null, 2));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const REGISTRY_REL = path.join('.ukit', 'storage', 'projects', 'registry.json');

// C92-C-03 — `ukit status` is documented read-only but used to mint a project
// identity into the global registry (and bind the project's basename as an
// alias). buildStatusReport reads os.homedir(), so HOME is stubbed.
describe('runStatus — read-only registry contract', () => {
  it('does not create or modify the project registry', async () => {
    const homeDir = path.join(tmpDir, 'home');
    await fs.mkdir(homeDir, { recursive: true });
    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(homeDir);
    try {
      await captureStatus();
    } finally {
      homedirSpy.mockRestore();
    }
    await expect(fs.stat(path.join(homeDir, REGISTRY_REL))).rejects.toThrow();
    await expect(fs.stat(path.join(homeDir, '.ukit'))).rejects.toThrow();
  });

  it('still reports the project name when an identity already exists', async () => {
    const homeDir = path.join(tmpDir, 'home');
    const realRoot = await fs.realpath(tmpDir);
    await fs.mkdir(path.join(homeDir, '.ukit', 'storage', 'projects'), { recursive: true });
    const registry = {
      schemaVersion: 1,
      projects: {
        prj_aaaaaaaaaaaaaaaa: {
          roots: [realRoot],
          gitCommonDirs: [],
          aliases: ['demo-project'],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
      aliasIndex: { 'demo-project': ['prj_aaaaaaaaaaaaaaaa'] },
    };
    const regPath = path.join(homeDir, REGISTRY_REL);
    await fs.writeFile(regPath, JSON.stringify(registry, null, 2));
    const before = await fs.readFile(regPath, 'utf8');

    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(homeDir);
    let output;
    try {
      output = await captureStatus();
    } finally {
      homedirSpy.mockRestore();
    }
    expect(output).toContain('Project:        demo-project');
    expect(await fs.readFile(regPath, 'utf8')).toBe(before);
  });
});

describe('runStatus', () => {
  it('prints a runtime summary from shared ukit storage', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runStatus({ projectRoot: tmpDir });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('UKit v1.4.0 — Status');
    expect(combined).toContain('Project:        demo-project');
    expect(combined).toContain('Adapters:       Claude Code, OpenAI Codex');
    expect(combined).toContain('Memory items:   1 project / 1 session / 2 user');
    expect(combined).toContain('Last compact:   2026-04-21T03:00:00.000Z');
    expect(combined).toContain('Token savings:  51% avg');
    expect(combined).toContain('Compact lanes:  memory-recall 1 / 55% avg; precompact-reinject 1 / 40% avg; tool-output 1 / 60% avg');
    expect(combined).toContain('Ctx pressure:   108400 est / soft 100000 / hard 160000 (soft)');
    expect(combined).toContain('Threshold cmp:  2 runs (soft 1 / hard 1)');
    expect(combined).toContain('Local p-cache:  3 entries / 9 hits');
    expect(combined).toContain('Provider cache: unknown (host telemetry unavailable)');
    expect(combined).toContain('Cache lanes:    tool-output 5 hits; memory-recall 3 hits; precompact-reinject 1 hit');
    expect(combined).toContain('Output comp.:   3 entries / 47% avg / 1 recovery');
    expect(combined).toContain('Output lanes:   search 1 / 50% avg; paths 1 / 50% avg; git 1 / 40% avg');
    expect(combined).toContain('Router model:   claude-sonnet-5 (router setting; not the Director model)');
    expect(combined).toContain('Director:       claude-code / model host default');
  });

  it('ignores corrupt cache JSON and names each corrupt file in a warning', async () => {
    const corruptPaths = [
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-history.json'),
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'),
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'),
    ];
    for (const filePath of corruptPaths) {
      await fs.writeFile(filePath, '{ invalid json');
    }

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await expect(runStatus({ projectRoot: tmpDir })).resolves.toBeUndefined();
      expect(output.join('\n')).toContain('UKit v1.4.0 — Status');
      for (const filePath of corruptPaths) {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(filePath));
      }
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('status no longer lists Antigravity as an adapter, even with a leftover .antigravity/README.md', async () => {
    await fs.mkdir(path.join(tmpDir, '.antigravity'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.antigravity', 'README.md'), '# legacy');

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runStatus({ projectRoot: tmpDir });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('OpenAI Codex');
    // OpenCode is no longer an adapter — its leftover file only earns a steer warning.
    expect(combined).not.toContain('OpenCode,');
    expect(combined).not.toContain('Antigravity');
  });

  // case 2 (TASK-007): an installed .omp/ workspace must be reported, and an absent one
  // must simply not be listed rather than throwing.
  it('lists Oh My Pi (omp) only when .omp/config.yml is present', async () => {
    const runAndCapture = async () => {
      const output = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
        output.push(args.join(' '));
      });
      try {
        await runStatus({ projectRoot: tmpDir });
      } finally {
        logSpy.mockRestore();
      }
      return output.join('\n');
    };

    // Absent: no throw, no omp row.
    expect(await runAndCapture()).not.toContain('Oh My Pi (omp)');

    await fs.mkdir(path.join(tmpDir, '.omp'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.omp', 'config.yml'), 'modelRoles:\n  code: unic-code\n');

    const withOmp = await runAndCapture();
    expect(withOmp).toContain('Oh My Pi (omp)');
    expect(withOmp).toContain('Adapters:       Claude Code, OpenAI Codex, Oh My Pi (omp)');
  });

  // TASK-044 — projectImportant status block (spec §13).
  describe('projectImportant block', () => {
    it('reports ready state and Claude wiring when install is healthy', async () => {
      await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'owner rules\n');
      await seedProjectImportantWiring();

      const combined = await captureStatus();
      expect(combined).toMatch(/Project rules:\s+ready \/ \d+ of 6,000 code points/);
      expect(combined).toMatch(/Rule wiring:.*Claude runtime ✓/);
      // .codex/ is seeded by the fixture → its fallback is checked.
      expect(combined).toMatch(/Rule wiring:.*Codex fallback ✓/);
      // opencode.json is seeded too, but OpenCode is unsupported → steer warning,
      // never a wiring row.
      expect(combined).not.toContain('OpenCode fallback');
      // omp is not installed → not reported, not a failure.
      expect(combined).not.toContain('omp runtime');
    });

    it('reports each of the nine typed states with its spec §13 label', async () => {
      const cases = [
        {
          name: 'ready',
          setup: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'owner rules\n'),
          expect: /Project rules:\s+ready \/ \d+ of 6,000 code points/,
        },
        {
          name: 'oversized',
          setup: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'x'.repeat(6001)),
          expect: /Project rules:\s+oversized \/ >6,000 code points \/ injects first 6,000/,
        },
        {
          name: 'empty',
          setup: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), ''),
          expect: /Project rules:\s+empty \/ not injected/,
        },
        {
          name: 'missing',
          setup: async () => {},
          expect: /Project rules:\s+missing \/ not injected/,
        },
        {
          name: 'invalid-utf8',
          setup: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), Buffer.from([0xff, 0xfe, 0x61])),
          expect: /Project rules:\s+invalid UTF-8 \/ not injected/,
        },
        {
          name: 'unsafe-control',
          setup: () => fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'okbad'),
          expect: /Project rules:\s+unsupported control characters \/ not injected/,
        },
        {
          name: 'secret-blocked',
          setup: () => fs.writeFile(
            path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
            'key: sk-ant-ABCDEFGHIJKLMNOPQRSTUVWX\n',
          ),
          expect: /Project rules:\s+secret-blocked \/ not injected/,
        },
        {
          name: 'unsafe-type',
          setup: async () => {
            await fs.writeFile(path.join(tmpDir, 'real-target.md'), 'x\n');
            await fs.symlink('real-target.md', path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
          },
          expect: /Project rules:\s+unsafe symlink \/ not injected/,
        },
        {
          name: 'unreadable',
          setup: async () => {
            const target = path.join(tmpDir, 'PROJECT_IMPORTANT.md');
            await fs.writeFile(target, 'owner rules\n');
            await fs.chmod(target, 0o000);
          },
          expect: /Project rules:\s+unreadable \/ not injected/,
        },
      ];

      for (const testCase of cases) {
        await fs.rm(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), { force: true });
        await fs.rm(path.join(tmpDir, 'real-target.md'), { force: true });
        await testCase.setup();
        const combined = await captureStatus();
        expect(combined, `state=${testCase.name}`).toMatch(testCase.expect);
        await fs.chmod(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 0o644).catch(() => {});
      }
    });

    it('marks unwired installed adapters with ✗ and omits absent adapters', async () => {
      await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'owner rules\n');
      // No wiring at all: no hook, no settings, no AGENTS.md. .codex/ + opencode.json exist.
      const combined = await captureStatus();
      expect(combined).toMatch(/Rule wiring:.*Claude runtime ✗/);
      expect(combined).toMatch(/Rule wiring:.*Codex fallback ✗/);
      expect(combined).not.toContain('OpenCode fallback');
      expect(combined).not.toContain('omp runtime');
    });

    // TASK-002 / SPEC FR-006 — case 4: a detected opencode.json earns the canonical
    // steer line (single source: src/core/opencodeSteer.js); absent file stays silent.
    it('prints the opencode steer warning only when opencode.json is present', async () => {
      const withArtifact = await captureStatus();
      expect(withArtifact).toContain('opencode.json detected');
      expect(withArtifact).toContain('OpenCode is no longer supported');
      expect(withArtifact).toContain('rm opencode.json');

      await fs.rm(path.join(tmpDir, 'opencode.json'), { force: true });
      const withoutArtifact = await captureStatus();
      expect(withoutArtifact).not.toContain('rm opencode.json');
      expect(withoutArtifact).not.toContain('no longer supported');
    });

    it('never prints body, excerpt, or secret content in status output', async () => {
      const secret = 'sk-ant-LEAKMARKER0000000000000000';
      await fs.writeFile(
        path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
        `confidential body ${secret}\n`,
      );
      const combined = await captureStatus();
      expect(combined).toContain('secret-blocked');
      expect(combined).not.toContain(secret);
      expect(combined).not.toContain('confidential body');
    });

    it('labels local prompt cache honestly and reports provider cache as unknown', async () => {
      const combined = await captureStatus();
      expect(combined).toContain('Local p-cache:  3 entries / 9 hits');
      expect(combined).toContain('Provider cache: unknown (host telemetry unavailable)');
      expect(combined).not.toMatch(/Provider cache:\s+\d/);
    });
  });
});
