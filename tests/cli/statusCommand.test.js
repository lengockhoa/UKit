import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runStatus } from '../../src/cli/commands/status.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-status-'));
  await fs.mkdir(path.join(tmpDir, 'ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'ukit', 'storage', 'memory', 'sessions'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'demo-project' }));
  await fs.writeFile(path.join(tmpDir, '.codex', 'settings.json'), '{}');
  await fs.writeFile(path.join(tmpDir, 'opencode.json'), '{}');
  await fs.writeFile(path.join(tmpDir, 'ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.1.0',
    agent: 'claude-code',
    compact: { enabled: true, tokenThreshold: 100000, contextRotDetection: true, askBeforeDrop: true },
    tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
    router: { enabled: true, defaultModel: 'claude-sonnet-4-6', advisorModel: 'claude-opus-4-6', advisorEnabled: true, maxAdvisorCalls: 3 },
    memory: { enabled: true, autoCapture: true, progressiveRetrieval: true, maxInjectionTokens: 1000, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
    validation: { enabled: true, autoRetry: true, maxRetries: 1, confidenceThreshold: 50 },
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, 'ukit', 'storage', 'cache', 'compact-history.json'), JSON.stringify({
    entries: [{ timestamp: Date.UTC(2026, 3, 21, 2, 0, 0), tokensBefore: 120000, tokensAfter: 45000, savedTokens: 75000 }],
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, 'ukit', 'storage', 'memory', 'user.json'), JSON.stringify({
    preferences: { response_style: 'concise' },
    rules: ['quality > token'],
    updatedAt: 1713650000000,
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, 'ukit', 'storage', 'memory', 'projects', 'demo-project.json'), JSON.stringify({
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
  await fs.writeFile(path.join(tmpDir, 'ukit', 'storage', 'memory', 'sessions', 's1.json'), JSON.stringify({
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
    expect(combined).toContain('UKit v1.1.0 — Status');
    expect(combined).toContain('Project:        demo-project');
    expect(combined).toContain('Adapters:       Claude Code, OpenAI Codex, OpenCode');
    expect(combined).toContain('Memory items:   1 project / 1 session / 2 user');
    expect(combined).toContain('Last compact:   2026-04-21T02:00:00.000Z');
    expect(combined).toContain('Token savings:  62% avg');
    expect(combined).toContain('Model:          claude-sonnet-4-6 (advisor: on)');
  });
});
