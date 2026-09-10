import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runMemory } from '../../src/cli/commands/memory.js';
import { proposePatternCandidate } from '../../src/core/memory/store.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memory-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'demo-project',
    packageManager: 'npm@10.0.0',
  }, null, 2));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0',
    agent: 'claude-code',
    compact: { enabled: true, tokenThreshold: 100000, contextRotDetection: true, askBeforeDrop: true },
    tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
    router: { enabled: true, defaultModel: 'claude-sonnet-5', advisorModel: 'claude-opus-5', advisorEnabled: true, maxAdvisorCalls: 3 },
    memory: { enabled: true, autoCapture: true, progressiveRetrieval: true, maxInjectionTokens: 120, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
    validation: { enabled: true, autoRetry: true, maxRetries: 1, confidenceThreshold: 50 },
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'user.json'), JSON.stringify({
    preferences: { response_style: 'concise' },
    rules: ['quality > token'],
    updatedAt: 1713650000000,
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), JSON.stringify({
    id: 'demo-project',
    name: 'demo-project',
    decisions: [{ id: 'd1', what: 'Use PostgreSQL', why: 'ACID', when: 1713650000000 }],
    conventions: ['small diffs'],
    architecture: 'Installer + adapters',
    techStack: ['node'],
    activeRules: ['quality first'],
    sessions: [],
    updatedAt: 1713650000000,
  }, null, 2));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'), JSON.stringify({
    id: 's1',
    projectId: 'demo-project',
    startedAt: 1713650000000,
    endedAt: 1713653600000,
    taskDescription: 'Implement status command',
    outcome: 'done',
    keyActions: ['added status'],
    decisionsMade: [],
    filesChanged: ['src/cli/commands/status.js'],
    nextSteps: ['build memory cli'],
    tokenCount: 1234,
  }, null, 2));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('runMemory', () => {
  it('lists shared memory items', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['list'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('user:user');
    expect(combined).toContain('project:demo-project');
    expect(combined).toContain('session:s1');
  });

  it('skips corrupt memory files and warns with their paths', async () => {
    const corruptPaths = [
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'user.json'),
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'broken-project.json'),
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 'broken-session.json'),
    ];
    await fs.writeFile(corruptPaths[0], '{ invalid json');
    await fs.writeFile(corruptPaths[1], '{ invalid json');
    await fs.writeFile(corruptPaths[2], '{ invalid json');

    const output = [];
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await expect(runMemory({ projectRoot: tmpDir, argv: ['list'] })).resolves.toBeUndefined();
      expect(output.join('\n')).toContain('user:user');
      expect(output.join('\n')).not.toContain('broken-project');
      expect(output.join('\n')).not.toContain('broken-session');
      for (const filePath of corruptPaths) {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(filePath));
      }
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('searches memory by content', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['search', 'postgresql'] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('project:demo-project');
  });

  it('forgets a session memory item by id', async () => {
    await runMemory({ projectRoot: tmpDir, argv: ['forget', 'session:s1'] });

    await expect(fs.access(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'))).rejects.toThrow();
  });

  it('exports full memory as JSON', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['export'] });
    } finally {
      logSpy.mockRestore();
    }

    const exported = JSON.parse(output.join('\n'));
    expect(exported.user.preferences.response_style).toBe('concise');
    expect(exported.projects).toHaveLength(1);
    expect(exported.sessions).toHaveLength(1);
  });

  it('recalls a compact previous-context block for a task', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['recall', 'postgresql status flow'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('## Previous Context');
    expect(combined).toContain('Use PostgreSQL');
    expect(combined).toContain('Implement status command');
  });

  it('compacts long memory recall snippets while preserving anchor decisions and actions', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), JSON.stringify({
      id: 'demo-project',
      name: 'demo-project',
      decisions: [
        { id: 'd1', what: 'Use PostgreSQL', why: 'ACID', when: 1713650000000 },
        { id: 'd2', what: 'Use Prisma', why: 'schema sync', when: 1713651000000 },
        { id: 'd3', what: 'Partition auth tables', why: 'growth', when: 1713652000000 },
      ],
      conventions: ['small diffs'],
      architecture: 'Installer + adapters',
      techStack: ['node'],
      activeRules: ['quality first', 'avoid token waste', 'keep diffs small'],
      sessions: [],
      updatedAt: 1713652000000,
    }, null, 2));
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'), JSON.stringify({
      id: 's1',
      projectId: 'demo-project',
      startedAt: 1713650000000,
      endedAt: 1713653600000,
      taskDescription: 'Implement status command',
      outcome: 'done',
      keyActions: ['added status', 'added prompt cache stats', 'added output compression stats'],
      decisionsMade: [],
      filesChanged: ['src/cli/commands/status.js'],
      nextSteps: ['build memory cli', 'add route-state metrics'],
      tokenCount: 1234,
    }, null, 2));

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['recall', 'postgresql status flow'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('project=demo-project: decisions=Use PostgreSQL (+2 more): rules=quality first (+2 more)');
    expect(combined).toContain('session=Implement status command: outcome=done: actions=added status (+2 more): next=build memory cli (+1 more)');
    expect(combined).toContain('Use PostgreSQL');
    expect(combined).toContain('+2 more');
    expect(combined).toContain('quality first');
    expect(combined).toContain('added status');
    expect(combined).toContain('build memory cli');
    expect(combined).not.toContain('demo-project — decisions: Use PostgreSQL');
    expect(combined).not.toContain('Implement status command — outcome: done');
    expect(combined).not.toContain('Partition auth tables');
    expect(combined).not.toContain('added output compression stats');
  });

  it('fails recall when progressive retrieval is disabled in runtime config', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
      version: '1.4.0',
      agent: 'claude-code',
      compact: { enabled: true, tokenThreshold: 100000, contextRotDetection: true, askBeforeDrop: true },
      tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
      router: { enabled: true, defaultModel: 'claude-sonnet-5', advisorModel: 'claude-opus-5', advisorEnabled: true, maxAdvisorCalls: 3 },
      memory: { enabled: true, autoCapture: true, progressiveRetrieval: false, maxInjectionTokens: 120, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
      validation: { enabled: true, autoRetry: true, maxRetries: 1, confidenceThreshold: 50 },
    }, null, 2));

    await expect(
      runMemory({ projectRoot: tmpDir, argv: ['recall', 'postgresql status flow'] }),
    ).rejects.toThrow('Memory recall is disabled');
  });

  it('does not recall unrelated project memory into the current project', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), JSON.stringify({
      id: 'demo-project',
      name: 'demo-project',
      decisions: [{ id: 'd1', what: 'Use SQLite', why: 'local dev only', when: 1713650000000 }],
      conventions: ['small diffs'],
      architecture: 'Installer + adapters',
      techStack: ['node'],
      activeRules: ['quality first'],
      sessions: [],
      updatedAt: 1713650000000,
    }, null, 2));
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'other-project.json'), JSON.stringify({
      id: 'other-project',
      name: 'other-project',
      decisions: [{ id: 'd2', what: 'Use PostgreSQL', why: 'remote prod only', when: 1713655000000 }],
      conventions: ['large infra'],
      architecture: 'Different project',
      techStack: ['node'],
      activeRules: ['not for this repo'],
      sessions: [],
      updatedAt: 1713655000000,
    }, null, 2));

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['recall', 'postgresql infra task'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('No relevant memory context found');
    expect(combined).not.toContain('other-project');
    expect(combined).not.toContain('Use PostgreSQL');
  });

  it('fails recall when runtime config is corrupted', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), '{ bad json');

    await expect(
      runMemory({ projectRoot: tmpDir, argv: ['recall', 'postgresql status flow'] }),
    ).rejects.toThrow('Runtime config is invalid');
  });

  // Regression guard: v2.0.0 shipped `list --pending` / `approve` / `reject` with no way to
  // create a candidate. proposePatternCandidate() had zero production callers, and the
  // project-learning skill told the AI to import it from `src/core/memory/store.js` -- a path
  // that only exists inside the UKit repo, never in an installed project. The approval loop was
  // therefore unreachable for every real user. These tests drive the CLI only, so a fix that
  // works solely via a direct function import cannot make them pass.
  it('creates a pending candidate through the propose subcommand alone', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['propose', 'Use ControlInput instead of raw <input>'] });
      await runMemory({ projectRoot: tmpDir, argv: ['list', '--pending'] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('Use ControlInput instead of raw <input>');
  });

  it('records category and project on a proposed candidate', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await runMemory({
        projectRoot: tmpDir,
        argv: ['propose', 'Use snake_case for SQL columns', '--category', 'sql', '--project', 'other-project'],
      });
    } finally {
      logSpy.mockRestore();
    }

    const projectMemory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'other-project.json'), 'utf8'),
    );
    expect(projectMemory.patternCandidates).toHaveLength(1);
    expect(projectMemory.patternCandidates[0]).toMatchObject({
      text: 'Use snake_case for SQL columns',
      category: 'sql',
      status: 'pending',
    });
  });

  it('rejects a propose call with no pattern text', async () => {
    await expect(runMemory({ projectRoot: tmpDir, argv: ['propose'] })).rejects.toThrow('Missing pattern text');
    await expect(
      runMemory({ projectRoot: tmpDir, argv: ['propose', '--category', 'sql'] }),
    ).rejects.toThrow('Missing pattern text');
  });

  it('lists pending pattern candidates with --pending', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use ControlInput instead of raw <input>',
    });

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['list', '--pending'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain(candidate.id);
    expect(combined).toContain('Use ControlInput instead of raw <input>');
  });

  it('approves a pending pattern candidate into project conventions', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use ControlInput instead of raw <input>',
    });

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['approve', candidate.id] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('Approved');

    const projectMemory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), 'utf8'),
    );
    expect(projectMemory.conventions).toContain('Use ControlInput instead of raw <input>');
  });

  it('rejects a pending pattern candidate without touching conventions', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use snake_case for SQL columns',
    });

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['reject', candidate.id] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('Rejected');

    const projectMemory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), 'utf8'),
    );
    expect(projectMemory.conventions ?? []).not.toContain('Use snake_case for SQL columns');
  });

  it('approves a pending pattern candidate in a non-current project via --project', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'other-project.json'), JSON.stringify({
      id: 'other-project',
      name: 'other-project',
      decisions: [],
      conventions: [],
      techStack: [],
      activeRules: [],
      sessions: [],
      updatedAt: 1713650000000,
    }, null, 2));
    const candidate = await proposePatternCandidate(tmpDir, 'other-project', {
      text: 'Use snake_case for SQL columns',
    });

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['approve', candidate.id, '--project', 'other-project'] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('Approved');

    const projectMemory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'other-project.json'), 'utf8'),
    );
    expect(projectMemory.conventions).toContain('Use snake_case for SQL columns');
  });

  it('shows convention count in ukit memory list output', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, argv: ['list'] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('1 conventions');
  });

  it('runs a manual hygiene pass that supersedes conflicting decisions and archives sessions', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), JSON.stringify({
      id: 'demo-project',
      name: 'demo-project',
      decisions: [
        { id: 'db-old', what: 'Use PostgreSQL', why: 'ACID', when: 1 },
        { id: 'db-new', what: 'Use MySQL', why: 'managed service requirement', when: 2 },
      ],
      conventions: [],
      architecture: 'Installer + adapters',
      techStack: ['node'],
      activeRules: [],
      sessions: Array.from({ length: 25 }, (_, i) => ({
        id: `session-${i}`,
        taskDescription: `Task ${i}`,
        outcome: 'done',
        endedAt: 1713650000000 + i,
      })),
      patternCandidates: [],
      updatedAt: 1713650000000,
    }, null, 2));

    await runMemory({ projectRoot: tmpDir, argv: ['hygiene'] });

    const projectMemory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), 'utf8'),
    );
    expect(projectMemory.decisions.find((d) => d.id === 'db-old')?.supersededBy).toBe('db-new');
    expect(projectMemory.sessions.length).toBeLessThan(25);

    const archive = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.archive.json'), 'utf8'),
    );
    expect(archive.sessions.length).toBeGreaterThan(0);
  });
});
