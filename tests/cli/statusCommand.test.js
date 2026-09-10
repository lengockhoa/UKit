import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runStatus } from '../../src/cli/commands/status.js';

let tmpDir;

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
    router: { enabled: true, defaultModel: 'claude-sonnet-5', advisorModel: 'claude-opus-5', advisorEnabled: true, maxAdvisorCalls: 3 },
    memory: { enabled: true, autoCapture: true, progressiveRetrieval: true, maxInjectionTokens: 1000, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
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
    expect(combined).toContain('Adapters:       Claude Code, OpenAI Codex, OpenCode');
    expect(combined).toContain('Memory items:   1 project / 1 session / 2 user');
    expect(combined).toContain('Last compact:   2026-04-21T03:00:00.000Z');
    expect(combined).toContain('Token savings:  51% avg');
    expect(combined).toContain('Compact lanes:  memory-recall 1 / 55% avg; precompact-reinject 1 / 40% avg; tool-output 1 / 60% avg');
    expect(combined).toContain('Ctx pressure:   108400 est / soft 100000 / hard 160000 (soft)');
    expect(combined).toContain('Threshold cmp:  2 runs (soft 1 / hard 1)');
    expect(combined).toContain('Prompt cache:   3 entries / 9 hits');
    expect(combined).toContain('Cache lanes:    tool-output 5 hits; memory-recall 3 hits; precompact-reinject 1 hit');
    expect(combined).toContain('Output comp.:   3 entries / 47% avg / 1 recovery');
    expect(combined).toContain('Output lanes:   search 1 / 50% avg; paths 1 / 50% avg; git 1 / 40% avg');
    expect(combined).toContain('Model:          claude-sonnet-5 (advisor: on)');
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
    expect(combined).toContain('OpenCode');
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
    expect(withOmp).toContain('Adapters:       Claude Code, OpenAI Codex, OpenCode, Oh My Pi (omp)');
  });
});
