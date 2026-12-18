import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runMemory } from '../../src/cli/commands/memory.js';
import { listMemoryItems, proposePatternCandidate } from '../../src/core/memory/store.js';
import { getRecord, queryRecords } from '../../src/core/memory/storeV2.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

// Mints the registry entry `ukit install` creates (M01-05). Needed by tests
// asserting repo-bound memory reads: C92-C-03 made read commands mint
// implicitly — fixtures now opt in explicitly, matching a post-install project.
const mintIdentity = () => resolveProjectIdentity(tmpDir, { homeDir });

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memory-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-home-'));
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
    router: { enabled: true, defaultModel: 'claude-sonnet-5' },
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 120, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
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
  await fs.rm(homeDir, { recursive: true, force: true });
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
    await mintIdentity();
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, homeDir, argv: ['search', 'postgresql'] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('Use PostgreSQL');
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
    await mintIdentity();
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runMemory({ projectRoot: tmpDir, homeDir, argv: ['recall', 'postgresql status flow'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('## Previous Context');
    expect(combined).toContain('Use PostgreSQL');
    // Post-migration the legacy session becomes an expired episode (TTL from
    // legacy timestamps), so session text is not recalled.
  });

  it('compacts long memory recall snippets while preserving anchor decisions and actions', async () => {
    await mintIdentity();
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
      await runMemory({ projectRoot: tmpDir, homeDir, argv: ['recall', 'postgresql status flow'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    // Post-migration: recall emits v2 record snippets (`<type>=<text>` lines).
    expect(combined).toContain('## Previous Context');
    expect(combined).toContain('Use PostgreSQL');
    expect(combined).not.toContain('Partition auth tables');
  });

  it('fails recall when progressive retrieval is disabled in runtime config', async () => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
      version: '1.4.0',
      agent: 'claude-code',
      compact: { enabled: true, tokenThreshold: 100000, contextRotDetection: true, askBeforeDrop: true },
      tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
      router: { enabled: true, defaultModel: 'claude-sonnet-5' },
      memory: { enabled: true, progressiveRetrieval: false, maxInjectionTokens: 120, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
      validation: { enabled: true, autoRetry: true, maxRetries: 1, confidenceThreshold: 50 },
    }, null, 2));

    await expect(
      runMemory({ projectRoot: tmpDir, homeDir, argv: ['recall', 'postgresql status flow'] }),
    ).rejects.toThrow('Memory recall is disabled');
  });

  it('C92-C-03: recall is read-only — it must not create the project registry', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runMemory({ projectRoot: tmpDir, homeDir, argv: ['recall', 'postgresql status flow'] });
    } finally {
      logSpy.mockRestore();
    }
    // identity resolution runs under the sandboxed homeDir — a mint here would
    // create <home>/.ukit/storage/projects/registry.json (the auditor's repro).
    await expect(
      fs.stat(path.join(homeDir, '.ukit', 'storage', 'projects', 'registry.json')),
    ).rejects.toThrow();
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
      await runMemory({ projectRoot: tmpDir, homeDir, argv: ['recall', 'postgresql infra task'] });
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
      runMemory({ projectRoot: tmpDir, homeDir, argv: ['recall', 'postgresql status flow'] }),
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

  // ---- Memory v2 facade + `ukit memory v2` (TASK-009, SPEC §11) ----

  const recordsPath = () => path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json');

  async function captureOutput(fn) {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    try {
      await fn();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
    }
    return output.join('\n');
  }

  async function triggerMigration() {
    // First storeV2-backed read runs the lazy v1→v2 migration (SPEC §4).
    await runMemory({ projectRoot: tmpDir, argv: ['v2', 'list'] });
    await fs.access(recordsPath());
  }

  it('post-migration listMemoryItems keeps the {id,type,summary,searchableText,sourcePath,content} shape', async () => {
    await captureOutput(() => runMemory({ projectRoot: tmpDir, argv: ['list'] }));

    const items = await listMemoryItems(tmpDir);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item).toEqual(expect.objectContaining({
        id: expect.any(String),
        type: expect.any(String),
        summary: expect.any(String),
        searchableText: expect.any(String),
        sourcePath: expect.anything(),
        content: expect.anything(),
      }));
    }
    expect(items.map((item) => item.id)).toContain('user:user');
  });

  it('lists pending derived_facts via `memory list --pending` post-migration', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use ControlInput instead of raw <input>',
    });
    await triggerMigration();

    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['list', '--pending'] }),
    );
    expect(combined).toContain(candidate.id);
    expect(combined).toContain('Use ControlInput instead of raw <input>');
  });

  it('v2 list prints migrated records and supports --type filter', async () => {
    const combined = await captureOutput(async () => {
      await runMemory({ projectRoot: tmpDir, argv: ['v2', 'list'] });
      await runMemory({ projectRoot: tmpDir, argv: ['v2', 'list', '--type', 'project_rule'] });
    });

    expect(combined).toContain('project_rule');
    expect(combined).toContain('Use PostgreSQL');
    // Migrated records carry deterministic `v1-<sha1>` ids (SPEC §5 FR-001 —
    // stable across runs; mem_<random> is only for post-migration adds).
    expect(combined).toContain('v1-');
  });

  it('v2 show prints a record and errors on an unknown id', async () => {
    await triggerMigration();
    const records = await queryRecords(tmpDir, {});
    expect(records.length).toBeGreaterThan(0);

    const shown = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['v2', 'show', records[0].id] }),
    );
    expect(shown).toContain(records[0].id);
    expect(shown).toContain(records[0].text.slice(0, 40));

    await expect(
      runMemory({ projectRoot: tmpDir, argv: ['v2', 'show', 'mem_000000000000'] }),
    ).rejects.toThrow('not found');
  });

  it('v2 promote flips derived_fact → project_rule with promoted-from provenance, and is a no-op on rules', async () => {
    await triggerMigration();
    const facts = await queryRecords(tmpDir, { type: 'derived_fact', status: 'active' });
    expect(facts.length).toBeGreaterThan(0);
    const target = facts[0];

    const promoted = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['v2', 'promote', target.id] }),
    );
    expect(promoted).toContain(target.id);

    const after = await getRecord(tmpDir, target.id);
    expect(after.type).toBe('project_rule');
    expect(after.provenance).toContain(`promoted-from:${target.id}`);

    const noop = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['v2', 'promote', target.id] }),
    );
    expect(noop).toContain('already');
  });

  it('v2 stale marks a record stale', async () => {
    await triggerMigration();
    const [record] = await queryRecords(tmpDir, {});

    await runMemory({ projectRoot: tmpDir, argv: ['v2', 'stale', record.id] });

    expect((await getRecord(tmpDir, record.id)).status).toBe('stale');
  });
  it('v2 migrate reports corrupt legacy files and writes no marker (C90-02)', async () => {
    const corruptPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'broken.json');
    await fs.writeFile(corruptPath, '{ broken');

    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['v2', 'migrate'] }),
    );
    expect(combined).toMatch(/corrupt/i);
    expect(combined).toContain('broken.json');
    await expect(
      fs.access(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'migrated-from-v1.json')),
    ).rejects.toThrow();
  });

  it('promote aborts on non-ENOENT MEMORY.md read errors and leaves the file untouched (C90-11)', async () => {
    const memoryMdPath = path.join(tmpDir, 'docs', 'MEMORY.md');
    await fs.mkdir(path.dirname(memoryMdPath), { recursive: true });
    await fs.writeFile(memoryMdPath, '# Memory\n\nhand-written\n');
    await fs.chmod(memoryMdPath, 0o000);
    try {
      let readable = false;
      try {
        await fs.readFile(memoryMdPath, 'utf8');
        readable = true;
      } catch { /* expected EACCES */ }
      if (readable) return; // root / permissive ACLs make chmod-000 vacuous

      await expect(
        runMemory({ projectRoot: tmpDir, homeDir, argv: ['promote'] }),
      ).rejects.toThrow(/MEMORY\.md|EACCES/i);
    } finally {
      await fs.chmod(memoryMdPath, 0o644);
    }
    expect(await fs.readFile(memoryMdPath, 'utf8')).toBe('# Memory\n\nhand-written\n');
  });

  it('promote creates MEMORY.md when absent (ENOENT → empty base)', async () => {
    const memoryMdPath = path.join(tmpDir, 'docs', 'MEMORY.md');
    await expect(fs.access(memoryMdPath)).rejects.toThrow();

    await runMemory({ projectRoot: tmpDir, homeDir, argv: ['promote'] });

    const content = await fs.readFile(memoryMdPath, 'utf8');
    expect(content).toContain('ukit-learned:start');
    expect(content).toContain('ukit-learned:end');
  });

  // ---- `ukit memory learn` (TASK-230, SPEC §6 FR-204) ----


  const patternsArtifactPath = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'failure-patterns.json');

  async function writePatternsArtifact() {
    await fs.writeFile(patternsArtifactPath(), JSON.stringify({
      generatedAt: '2026-09-20T00:00:00.000Z',
      ledgersScanned: 5,
      ledgersWithFailures: 2,
      patterns: [
        { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'] },
        { signature: 'yarn lint', count: 2, sessions: 2, commands: ['yarn lint'], files: [] },
      ],
    }, null, 2));
  }

  it('memory learn dry-run prints a preview table and writes no candidate records', async () => {
    await writePatternsArtifact();

    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['learn'] }),
    );

    expect(combined).toContain('yarn test');
    expect(combined).toMatch(/dry-?run|preview|proposed/i);
    // Dry-run may lazily migrate v1→v2 on read, but must write NO pending
    // candidates for the learned signatures.
    const records = await queryRecords(tmpDir, {});
    expect(records.find((r) => r.meta?.signature === 'yarn test')).toBeUndefined();
    expect(records.find((r) => r.meta?.signature === 'yarn lint')).toBeUndefined();
    expect(records.find((r) => r.provenance === 'pattern-candidate')).toBeUndefined();
    expect(combined).toContain('yarn lint');
    expect(combined).toMatch(/skipped/i);
  });

  it('memory learn --dry-run is an accepted no-op alias of the default and writes nothing', async () => {
    await writePatternsArtifact();
    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['learn', '--dry-run'] }),
    );
    expect(combined).toContain('yarn test');
    const records = await queryRecords(tmpDir, {});
    expect(records.find((r) => r.provenance === 'pattern-candidate')).toBeUndefined();
  });

  it('memory learn rejects --dry-run together with --apply and writes nothing', async () => {
    await writePatternsArtifact();
    await expect(
      runMemory({ projectRoot: tmpDir, argv: ['learn', '--dry-run', '--apply'] }),
    ).rejects.toThrow(/mutually exclusive/);
    const records = await queryRecords(tmpDir, {});
    expect(records.find((r) => r.provenance === 'pattern-candidate')).toBeUndefined();
  });

  it('memory learn --apply writes pending derived_fact records with meta.legacyStatus pending + meta.signature', async () => {
    await writePatternsArtifact();

    await captureOutput(() => runMemory({ projectRoot: tmpDir, argv: ['learn', '--apply'] }));

    const records = await queryRecords(tmpDir, { type: 'derived_fact' });
    const candidate = records.find((r) => r.meta?.signature === 'yarn test');
    expect(candidate).toBeDefined();
    expect(candidate.meta.legacyStatus).toBe('pending');
    expect(candidate.text).toBe(
      'Command "yarn test" failed 4× across 3 sessions (exit unproven); seen on src/a.js.',
    );
    expect(candidate.trust_tier).toBe('candidate');
    // below-threshold pattern must not be written
    expect(records.find((r) => r.meta?.signature === 'yarn lint')).toBeUndefined();
  });

  it('memory learn --apply is idempotent — second run reports duplicates, records unchanged', async () => {
    await writePatternsArtifact();

    await captureOutput(() => runMemory({ projectRoot: tmpDir, argv: ['learn', '--apply'] }));
    const first = await fs.readFile(recordsPath(), 'utf8');

    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['learn', '--apply'] }),
    );
    const second = await fs.readFile(recordsPath(), 'utf8');

    expect(combined).toContain('duplicate');
    expect(second).toBe(first);
  });

  it('v2 migrate --dry-run reports counts without writing records, marker, or backup', async () => {
    // Disable lazy auto-migration so the dry-run is observable on legacy-only state.
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: true, autoMigrate: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, argv: ['v2', 'migrate', '--dry-run'] }),
    );
    expect(combined).toMatch(/dry-?run/i);
    expect(combined).toMatch(/\d+/);

    const memoryRoot = path.join(tmpDir, '.ukit', 'storage', 'memory');
    const entries = await fs.readdir(memoryRoot);
    expect(entries).not.toContain('v2');
    expect(entries.some((name) => name.startsWith('v1-backup-'))).toBe(false);
  });

  // ---- TASK-004 (M05-01, FR-007): MemoryHit provenance on CLI output ----

  it('search prints id — snippet [tag] (kind:locator) for evidenced v2 records', async () => {
    await mintIdentity();
    const { addRecord } = await import('../../src/core/memory/storeV2.js');
    const { fileFingerprint } = await import('../../src/core/memory/memoryFreshness.js');

    const evidenceAbs = path.join(tmpDir, 'src', 'keep.js');
    await fs.mkdir(path.dirname(evidenceAbs), { recursive: true });
    await fs.writeFile(evidenceAbs, 'stable');
    const fp = await fileFingerprint(evidenceAbs);

    await addRecord(tmpDir, {
      type: 'project_rule',
      scope: 'repo',
      text: 'idempotent checkout rule',
      createdBy: 'test',
      projectId: 'demo-project',
      evidence: [{ kind: 'file', locator: 'src/keep.js', observed_at: 1, fingerprint: fp, trust_tier: 'verified' }],
    });
    await addRecord(tmpDir, {
      type: 'project_rule',
      scope: 'repo',
      text: 'idempotent retry budget',
      createdBy: 'test',
      projectId: 'demo-project',
      evidence: [{ kind: 'file', locator: 'src/gone.js', observed_at: 1, fingerprint: 'fs:1:1', trust_tier: 'verified' }],
    });

    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['search', 'idempotent'] }),
    );

    // Fresh hit: no tag, citation present.
    expect(combined).toMatch(/mem_[0-9a-f]{12} — idempotent checkout rule \(file:src\/keep\.js\)/);
    // Stale hit: [stale] tag + citation.
    expect(combined).toMatch(/mem_[0-9a-f]{12} — idempotent retry budget \[stale\] \(file:src\/gone\.js\)/);
    // Labels only — never record meta/bodies beyond the snippet.
    expect(combined).not.toContain('"meta"');
    expect(combined).not.toContain('source_fingerprint');
  });

  it('expand prints the hit block with citation/freshness/reasons', async () => {
    const { addRecord } = await import('../../src/core/memory/storeV2.js');

    const record = await addRecord(tmpDir, {
      type: 'project_rule',
      scope: 'repo',
      text: 'idempotent checkout rule',
      createdBy: 'test',
      projectId: 'demo-project',
      evidence: [{ kind: 'file', locator: 'src/gone.js', observed_at: 1, fingerprint: 'fs:1:1', trust_tier: 'verified' }],
    });

    const combined = await captureOutput(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['expand', record.id] }),
    );

    expect(combined).toContain(record.id);
    expect(combined).toContain('"citation"');
    expect(combined).toContain('src/gone.js');
    expect(combined).toContain('"freshness"');
    expect(combined).toContain('stale');
    expect(combined).toContain('"reasons"');
    expect(combined).toContain('relatedItems');
  });
});

// ---- `ukit memory promote` + `ukit memory episode` (TASK-231, SPEC §7) ----

describe('memory promote', () => {
  const memoryMdPath = () => path.join(tmpDir, 'docs', 'MEMORY.md');

  async function capture(fn) {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    try {
      await fn();
    } finally {
      logSpy.mockRestore();
    }
    return output.join('\n');
  }

  function rawRecord(overrides = {}) {
    return {
      id: overrides.id ?? `mem_${Math.random().toString(16).slice(2, 14).padEnd(12, 'a')}`,
      type: 'project_rule',
      scope: 'repo',
      text: 'Use service layer for DB access',
      provenance: 'human-approval',
      source_fingerprint: null,
      confidence: 0.9,
      created_by: 'human-approval',
      created_at: 1713650000000,
      valid_until: null,
      status: 'active',
      project_id: 'demo-project',
      meta: {},
      ...overrides,
    };
  }

  async function seedV2(records) {
    const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(v2Dir, { recursive: true });
    await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({
      schemaVersion: 2,
      records,
    }, null, 2));
  }

  it('inserts a marker-bounded ukit-learned block at EOF when markers are absent', async () => {
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(memoryMdPath(), '# Project Memory\n\n## Protocol\n\n- durable only\n');
    const rule = rawRecord({ id: 'mem_aaaaaaaaaaaa', text: 'Rule A' });
    const proc = rawRecord({ id: 'mem_bbbbbbbbbbbb', type: 'procedure', text: 'Proc B' });
    await seedV2([rule, proc]);

    const combined = await capture(() => runMemory({ projectRoot: tmpDir, argv: ['promote'] }));
    expect(combined).toMatch(/promoted: 2 records/);

    const content = await fs.readFile(memoryMdPath(), 'utf8');
    expect(content).toContain('<!-- ukit-learned:start -->');
    expect(content).toContain('<!-- ukit-learned:end -->');
    expect(content).toContain('## ukit-learned');
    expect(content).toContain('- [project_rule] Rule A  <!-- mem:mem_aaaaaaaaaaaa -->');
    expect(content).toContain('- [procedure] Proc B  <!-- mem:mem_bbbbbbbbbbbb -->');
    expect(content).toContain('- durable only');
    // block appended at EOF
    expect(content.trimEnd().endsWith('<!-- ukit-learned:end -->')).toBe(true);
  });

  it('regenerates inside existing markers without touching outside prose', async () => {
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(memoryMdPath(), [
      '# Memory',
      '',
      '<!-- ukit-learned:start -->',
      '## ukit-learned',
      '- stale line that must be replaced',
      '<!-- ukit-learned:end -->',
      '',
      'Tail prose stays.',
      '',
    ].join('\n'));
    await seedV2([rawRecord({ id: 'mem_cccccccccccc', text: 'Fresh rule' })]);

    await capture(() => runMemory({ projectRoot: tmpDir, argv: ['promote'] }));

    const content = await fs.readFile(memoryMdPath(), 'utf8');
    expect(content).toContain('- [project_rule] Fresh rule  <!-- mem:mem_cccccccccccc -->');
    expect(content).not.toContain('stale line');
    expect(content.startsWith('# Memory')).toBe(true);
    expect(content).toContain('Tail prose stays.');
  });

  it('is idempotent — two runs produce identical file bytes', async () => {
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(memoryMdPath(), '# Memory\n');
    await seedV2([rawRecord({ id: 'mem_dddddddddddd', text: 'Stable rule' })]);

    await capture(() => runMemory({ projectRoot: tmpDir, argv: ['promote'] }));
    const first = await fs.readFile(memoryMdPath(), 'utf8');
    await capture(() => runMemory({ projectRoot: tmpDir, argv: ['promote'] }));
    const second = await fs.readFile(memoryMdPath(), 'utf8');
    expect(second).toBe(first);
  });

  it('creates docs/MEMORY.md containing only the block when missing', async () => {
    await seedV2([rawRecord({ id: 'mem_eeeeeeeeeeee', text: 'Lonely rule' })]);

    await capture(() => runMemory({ projectRoot: tmpDir, argv: ['promote'] }));

    const content = await fs.readFile(memoryMdPath(), 'utf8');
    expect(content).toContain('<!-- ukit-learned:start -->');
    expect(content).toContain('- [project_rule] Lonely rule  <!-- mem:mem_eeeeeeeeeeee -->');
    expect(content).toContain('<!-- ukit-learned:end -->');
  });

  it('skips records whose mem:<id> already appears outside the block, excludes migrated + pending', async () => {
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(memoryMdPath(), [
      '# Memory',
      '',
      '- manual bullet  <!-- mem:mem_ffffffffffff -->',
      '',
    ].join('\n'));
    await seedV2([
      rawRecord({ id: 'mem_ffffffffffff', text: 'Already promoted manually' }),
      rawRecord({ id: 'mem_111111111111', text: 'Migrated v1 rule', created_by: 'migration', meta: { legacyStatus: 'approved' } }),
      rawRecord({ id: 'mem_222222222222', type: 'derived_fact', text: 'Pending candidate', created_by: 'learn', meta: { legacyStatus: 'pending' } }),
      rawRecord({ id: 'mem_333333333333', text: 'Real approved rule', created_by: 'approval' }),
    ]);

    const combined = await capture(() => runMemory({ projectRoot: tmpDir, argv: ['promote'] }));
    expect(combined).toMatch(/promoted: 1 records/);

    const content = await fs.readFile(memoryMdPath(), 'utf8');
    expect(content).toContain('- manual bullet  <!-- mem:mem_ffffffffffff -->');
    expect(content).not.toContain('mem_111111111111');
    expect(content).not.toContain('mem_222222222222');
    expect(content).toContain('- [project_rule] Real approved rule  <!-- mem:mem_333333333333 -->');
  });

  it('--dry-run prints the rendered block without writing', async () => {
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(memoryMdPath(), '# Memory\n');
    await seedV2([rawRecord({ id: 'mem_444444444444', text: 'Dry rule' })]);

    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, argv: ['promote', '--dry-run'] }),
    );
    expect(combined).toMatch(/dry-?run/i);
    expect(combined).toContain('mem_444444444444');
    const content = await fs.readFile(memoryMdPath(), 'utf8');
    expect(content).not.toContain('ukit-learned');
  });
});

// ---- `ukit memory v2 promote <id>` (TASK-001, FR-018/C79-18) ----

describe('memory v2 promote', () => {
  async function capture(fn) {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    try {
      await fn();
    } finally {
      logSpy.mockRestore();
    }
    return output.join('\n');
  }

  async function seedV2(records) {
    const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(v2Dir, { recursive: true });
    await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({
      schemaVersion: 2,
      records,
    }, null, 2));
  }

  it('promoting an episode clears its valid_until — the rule must not silently expire', async () => {
    // Disable auto-migration so the seeded v2 store is the only input.
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: true, autoMigrate: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    const futureTtl = Date.now() + 90 * 24 * 60 * 60 * 1000;
    await seedV2([{
      id: 'mem_aabbccddee01',
      type: 'episode',
      scope: 'repo',
      text: 'Deploy via the release script',
      provenance: 'session-summary',
      source_fingerprint: 'ep-fp-1',
      confidence: 0.7,
      created_by: 'episode',
      created_at: Date.now(),
      valid_until: futureTtl,
      status: 'active',
      project_id: 'demo-project',
      meta: {},
    }]);

    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['v2', 'promote', 'mem_aabbccddee01'] }),
    );
    expect(combined).toContain('Promoted mem_aabbccddee01');

    const promoted = await getRecord(tmpDir, 'mem_aabbccddee01');
    expect(promoted.type).toBe('project_rule');
    // Episode TTL (~90d) must not follow the record into durable-rule land.
    expect(promoted.valid_until).toBeNull();
  });
});

describe('memory v2 promote of an unreviewed candidate', () => {
  it('upgrades trust so the promoted rule is not left unrecallable', async () => {
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: true, autoMigrate: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));
    const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(v2Dir, { recursive: true });
    await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({
      schemaVersion: 2,
      records: [{
        id: 'mem_aabbccddee02', type: 'derived_fact', scope: 'task',
        text: 'Re-read billing tests before editing', provenance: 'pattern-candidate',
        source_fingerprint: 'cand-fp-1', confidence: 0.4, created_by: 'propose',
        created_at: Date.now(), valid_until: Date.now() + 86400000, status: 'active',
        trust_tier: 'candidate', project_id: 'demo-project', meta: { legacyStatus: 'pending' },
      }],
    }, null, 2));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runMemory({ projectRoot: tmpDir, homeDir, argv: ['v2', 'promote', 'mem_aabbccddee02'] });
    } finally {
      logSpy.mockRestore();
    }
    const after = await getRecord(tmpDir, 'mem_aabbccddee02');
    expect(after.type).toBe('project_rule');
    expect(after.trust_tier).toBe('verified');
    expect(after.meta.legacyStatus).toBe('approved');
    expect(after.valid_until).toBeNull();
    expect(after.confidence).toBe(0.9);
  });

  it('refuses to promote an unreviewed tech-intel candidate into a verified rule', async () => {
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: true, autoMigrate: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));
    const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(v2Dir, { recursive: true });
    await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({
      schemaVersion: 2,
      records: [{
        id: 'mem_aabbccddee03', type: 'derived_fact', scope: 'task',
        text: 'Built bundle claims the API key is optional', provenance: 'tech-intel:ev-1',
        source_fingerprint: 'ti-fp-1', confidence: 0.4, created_by: 'tech-intel',
        created_at: Date.now(), valid_until: Date.now() + 86400000, status: 'active',
        trust_tier: 'candidate', project_id: 'demo-project', meta: {},
      }],
    }, null, 2));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await expect(runMemory({ projectRoot: tmpDir, homeDir, argv: ['v2', 'promote', 'mem_aabbccddee03'] })).rejects.toThrow(/only pattern or learning candidates/);
    } finally {
      logSpy.mockRestore();
    }
    const after = await getRecord(tmpDir, 'mem_aabbccddee03');
    expect(after.type).toBe('derived_fact');
    expect(after.trust_tier).toBe('candidate');
  });
});

describe('memory episode', () => {
  const ledgerDir = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'exec-ledger');

  async function capture(fn) {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    try {
      await fn();
    } finally {
      logSpy.mockRestore();
    }
    return output.join('\n');
  }

  async function seedEmptyV2() {
    const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(v2Dir, { recursive: true });
    await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({
      schemaVersion: 2,
      records: [],
    }, null, 2));
    // Marker present = migration already ran. Without it the store is
    // "migration pending" (records.json alone no longer gates migration —
    // TASK-006 D2) and the legacy corpus above would be migrated on write.
    await fs.writeFile(path.join(v2Dir, 'migrated-from-v1.json'), JSON.stringify({
      migratedAt: Date.now(),
      counts: { total: 0, skipped: 0, byType: {} },
      backupDir: null,
    }, null, 2));
  }

  async function writeLedger(name, ledger, mtime = null) {
    await fs.mkdir(ledgerDir(), { recursive: true });
    const filePath = path.join(ledgerDir(), `${name}.json`);
    await fs.writeFile(filePath, JSON.stringify(ledger, null, 2));
    if (mtime) await fs.utimes(filePath, mtime, mtime);
    return filePath;
  }

  function ledgerFixture(overrides = {}) {
    return {
      version: 1,
      sessionKey: 'sess-a',
      sessionId: 'sess-a',
      writeSucceeded: true,
      writeAttempted: true,
      verificationAttempted: true,
      verificationSucceeded: true,
      receipts: [{ ts: 1, kind: 'write', success: true, file: `src/${overrides.sessionId ?? 'a'}.js`, command: 'yarn test src/x.js' }],
      ...overrides,
    };
  }

  it('writes one session-scope episode record with meta.ledgerKey and valid_until', async () => {
    await seedEmptyV2();
    await writeLedger('sess-a', ledgerFixture());

    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, argv: ['episode'] }),
    );
    expect(combined).toMatch(/episode/i);

    const episodes = await queryRecords(tmpDir, { type: 'episode' });
    expect(episodes.length).toBe(1);
    const ep = episodes[0];
    expect(ep.scope).toBe('session');
    expect(ep.created_by).toBe('episode-hook');
    expect(ep.meta.ledgerKey).toBe('sess-a.json');
    expect(ep.meta.sessionId).toBe('sess-a');
    expect(typeof ep.valid_until).toBe('number');
    expect(ep.valid_until).toBeGreaterThan(Date.now());
    expect(ep.text).toContain('Wrote: src/a.js');
    expect(ep.text).toContain('Verify: ok');
  });

  it('dedupes on meta.ledgerKey — second run reports already recorded and writes nothing', async () => {
    await seedEmptyV2();
    await writeLedger('sess-a', ledgerFixture());
    await capture(() => runMemory({ projectRoot: tmpDir, argv: ['episode'] }));

    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, argv: ['episode'] }),
    );
    expect(combined).toMatch(/already recorded/i);

    const episodes = await queryRecords(tmpDir, { type: 'episode' });
    expect(episodes.length).toBe(1);
  });

  it('prints a skip message and exits cleanly when memoryV2 is disabled', async () => {
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: false, autoMigrate: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));
    await seedEmptyV2();
    await writeLedger('sess-a', ledgerFixture());

    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, argv: ['episode'] }),
    );
    expect(combined).toMatch(/skipped/i);
    const episodes = await queryRecords(tmpDir, { type: 'episode' });
    expect(episodes.length).toBe(0);
  });

  it('prints nothing-to-record when no ledger exists for the resolved session', async () => {
    await seedEmptyV2();
    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, argv: ['episode'] }),
    );
    expect(combined).toMatch(/nothing to record/i);
  });

  it('resolves session by --session flag, then UKIT_SESSION_ID, then most-recent ledger', async () => {
    await seedEmptyV2();
    const older = new Date('2026-09-19T00:00:00Z');
    const newer = new Date('2026-09-20T00:00:00Z');
    await writeLedger('sess-old', ledgerFixture({ sessionKey: 'sess-old', sessionId: 'sess-old' }), older);
    await writeLedger('sess-new', ledgerFixture({ sessionKey: 'sess-new', sessionId: 'sess-new' }), newer);

    // explicit flag wins over mtime order
    const byFlag = await capture(
      () => runMemory({ projectRoot: tmpDir, argv: ['episode', '--session', 'sess-old'] }),
    );
    let episodes = await queryRecords(tmpDir, { type: 'episode' });
    expect(episodes[0].meta.sessionId).toBe('sess-old');
    expect(byFlag).toContain('sess-old');

    // env var resolves next
    process.env.UKIT_SESSION_ID = 'sess-new';
    try {
      await capture(() => runMemory({ projectRoot: tmpDir, argv: ['episode'] }));
    } finally {
      delete process.env.UKIT_SESSION_ID;
    }
    episodes = await queryRecords(tmpDir, { type: 'episode' });
    expect(episodes.some((e) => e.meta.sessionId === 'sess-new')).toBe(true);

    // fallback picks most-recently-modified ledger
    const { readFileSync } = await import('node:fs');
    const doc = JSON.parse(readFileSync(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
    doc.records = doc.records.filter((r) => r.type !== 'episode');
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'), JSON.stringify(doc, null, 2));
    // TASK-007: episode writes are journaled by ledgerKey — reset the journal
    // too so the fixture's "fresh state" really is fresh.
    await fs.rm(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'mutation-journal.json'), { force: true });

    await capture(() => runMemory({ projectRoot: tmpDir, argv: ['episode'] }));
    episodes = await queryRecords(tmpDir, { type: 'episode' });
    expect(episodes.length).toBe(1);
    expect(episodes[0].meta.sessionId).toBe('sess-new');
  });
});

// ---- `ukit memory --user` — user-level store at ~/.ukit (TASK-010, FR-011) ----

describe('memory --user', () => {
  const userRecordsPath = () => path.join(homeDir, '.ukit', 'storage', 'memory', 'v2', 'records.json');

  async function capture(argv) {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
    try {
      await runMemory({ projectRoot: tmpDir, homeDir, argv });
    } finally {
      logSpy.mockRestore();
    }
    return output.join('\n');
  }

  it('adds and lists a user-scope record without touching the project store', async () => {
    const addOut = await capture(['--user', 'v2', 'add', '--type', 'project_rule', '--scope', 'user', 'Prefer pnpm over npm']);
    expect(addOut).toContain('mem_');

    const listOut = await capture(['--user', 'v2', 'list']);
    expect(listOut).toContain('Prefer pnpm over npm');

    const doc = JSON.parse(await fs.readFile(userRecordsPath(), 'utf8'));
    expect(doc.records).toHaveLength(1);
    expect(doc.records[0].text).toBe('Prefer pnpm over npm');

    // Project store untouched.
    const projectRecords = await queryRecords(tmpDir);
    expect(projectRecords.some((r) => r.text === 'Prefer pnpm over npm')).toBe(false);
  });

  it('accepts the bare `memory --user add` form (no v2 token)', async () => {
    await capture(['--user', 'add', 'user-level note']);
    const listOut = await capture(['--user', 'list']);
    expect(listOut).toContain('user-level note');
  });

  it('rejects --user on a non-v2 subcommand with a clear error and no write', async () => {
    await expect(runMemory({ projectRoot: tmpDir, homeDir, argv: ['--user', 'search', 'x'] }))
      .rejects.toThrow(/--user/);
    await expect(fs.access(userRecordsPath())).rejects.toThrow();
  });

  it('supports get/update/stats/forget round-trip on the user store', async () => {
    const addOut = await capture(['--user', 'v2', 'add', 'round-trip note']);
    const id = addOut.match(/mem_[0-9a-f]{12}/)[0];

    const getOut = await capture(['--user', 'v2', 'get', id]);
    expect(getOut).toContain('round-trip note');

    await capture(['--user', 'v2', 'update', id, '--status', 'stale']);
    const statsOut = await capture(['--user', 'v2', 'stats']);
    expect(statsOut).toContain('total=1');
    expect(statsOut).toContain('stale');

    await capture(['--user', 'v2', 'forget', id]);
    // forget = archive semantics (SPEC G5) — the record stays, status archived.
    const doc = JSON.parse(await fs.readFile(userRecordsPath(), 'utf8'));
    expect(doc.records).toHaveLength(1);
    expect(doc.records[0].status).toBe('archived');
  });
});

// ---- `ukit memory backup|restore|doctor` + `v2 migrate --dry-run` plan (TASK-006, SPEC §9 FR-011) ----

describe('memory backup/restore/doctor', () => {
  const v2Dir = () => path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
  const v2RecordsPath = () => path.join(v2Dir(), 'records.json');

  async function capture(fn) {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
    try {
      await fn();
    } finally {
      logSpy.mockRestore();
    }
    return output.join('\n');
  }

  async function seedStore(text = 'SECRET-BODY-TEXT') {
    await fs.mkdir(v2Dir(), { recursive: true });
    await fs.writeFile(v2RecordsPath(), JSON.stringify({
      schemaVersion: 2,
      records: [{
        id: 'mem_abcdef012345',
        type: 'project_rule',
        scope: 'repo',
        text,
        provenance: 'test',
        source_fingerprint: null,
        confidence: 0.9,
        created_by: 'test',
        created_at: 1713650000000,
        valid_until: null,
        status: 'active',
        project_id: 'demo-project',
        meta: {},
      }],
      tombstones: [],
    }, null, 2));
  }

  async function dirHash(dir) {
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256');
    async function walk(d) {
      let entries = [];
      try {
        entries = await fs.readdir(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.isFile()) hash.update(e.name).update(await fs.readFile(p));
      }
    }
    await walk(dir);
    return hash.digest('hex');
  }

  it('backup --out <dir> creates backup dir + manifest and prints dir + counts', async () => {
    await seedStore();
    const outDir = path.join(tmpDir, 'bk-out');
    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['backup', '--out', outDir] }),
    );
    expect(combined).toContain(outDir);
    expect(combined).toMatch(/records=1/);
    const manifest = JSON.parse(await fs.readFile(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.stores[0].kind).toBe('project');
    expect(manifest.stores[0].recordCount).toBe(1);
    await fs.access(path.join(outDir, 'project-records.json'));
  });

  it('doctor prints state=ok line + counts on a healthy store', async () => {
    await seedStore();
    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['doctor'] }),
    );
    expect(combined).toMatch(/project:.*state=ok/);
    expect(combined).toMatch(/records=1/);
    expect(combined).toMatch(/tombstones=0/);
  });

  it('doctor on corrupt records.json reports state=corrupt + quarantine path + hint, no mutation', async () => {
    await seedStore();
    const before = await fs.readFile(v2RecordsPath(), 'utf8');
    await fs.writeFile(v2RecordsPath(), '{ not json');
    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['doctor'] }),
    );
    expect(combined).toMatch(/state=corrupt/);
    expect(combined).toMatch(/quarantine/);
    expect(combined).toMatch(/hint:/);
    const after = await fs.readFile(v2RecordsPath(), 'utf8');
    expect(after).toBe('{ not json');
    expect(before).not.toBe(after);
  });

  it('restore --dry-run prints plan summary and writes nothing', async () => {
    await seedStore();
    const outDir = path.join(tmpDir, 'bk-dry');
    await capture(() => runMemory({ projectRoot: tmpDir, homeDir, argv: ['backup', '--out', outDir] }));

    const memoryRoot = path.join(tmpDir, '.ukit', 'storage', 'memory');
    const before = await dirHash(memoryRoot);
    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['restore', outDir, '--dry-run'] }),
    );
    expect(combined).toMatch(/dry-?run/i);
    expect(combined).toMatch(/project/);
    const after = await dirHash(memoryRoot);
    expect(after).toBe(before);
  });

  it('v2 migrate --dry-run prints per-action counts + ids and writes nothing', async () => {
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: true, autoMigrate: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    const memoryRoot = path.join(tmpDir, '.ukit', 'storage', 'memory');
    const before = await dirHash(memoryRoot);
    const combined = await capture(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['v2', 'migrate', '--dry-run'] }),
    );
    expect(combined).toMatch(/add=\d+/);
    expect(combined).toMatch(/v1-/);
    const after = await dirHash(memoryRoot);
    expect(after).toBe(before);
  });

  it('new subcommand outputs never contain record body text', async () => {
    await seedStore('SECRET-BODY-TEXT-XYZ');
    const outDir = path.join(tmpDir, 'bk-redact');
    for (const argv of [
      ['backup', '--out', outDir],
      ['doctor'],
      ['restore', outDir, '--dry-run'],
    ]) {
      const combined = await capture(() => runMemory({ projectRoot: tmpDir, homeDir, argv }));
      expect(combined).not.toContain('SECRET-BODY-TEXT-XYZ');
    }
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: true, autoMigrate: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));
    const mig = await capture(
      () => runMemory({ projectRoot: tmpDir, homeDir, argv: ['v2', 'migrate', '--dry-run'] }),
    );
    expect(mig).not.toContain('Use PostgreSQL');
    expect(mig).not.toContain('small diffs');
  });

  it('restore without dir and backup --out without value are usage errors with no writes', async () => {
    await seedStore();
    await expect(runMemory({ projectRoot: tmpDir, homeDir, argv: ['restore'] }))
      .rejects.toThrow(/usage/i);
    await expect(runMemory({ projectRoot: tmpDir, homeDir, argv: ['backup', '--out'] }))
      .rejects.toThrow(/missing value/i);
    const memoryRoot = path.join(tmpDir, '.ukit', 'storage', 'memory');
    const entries = await fs.readdir(memoryRoot);
    expect(entries.filter((n) => n.startsWith('backups'))).toHaveLength(0);
  });
});

describe('memory writer rollout stage (TASK-001)', () => {
  it('writer stage off prints a typed disabled message and mutates nothing', async () => {
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: true, writer: { stage: 'off' } };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    try {
      await runMemory({ projectRoot: tmpDir, homeDir, argv: ['purge', 'mem_000000000000'] });
    } finally {
      logSpy.mockRestore();
    }

    expect(output.join('\n')).toContain('memory writer disabled by rollout stage');
    // No store mutation: no v2 records doc may appear.
    await expect(
      fs.access(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json')),
    ).rejects.toThrow();
  });

  it('a refused purge (memoryV2 disabled) leaves the archived episode copy in place', async () => {
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.memoryV2 = { enabled: false };
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));
    const v2 = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(v2, { recursive: true });
    const archivePath = path.join(v2, 'episodes-archive.json');
    await fs.writeFile(archivePath, JSON.stringify({ version: 1, records: [{ id: 'mem_aaaaaaaaaaaa', type: 'episode', text: 'x' }] }));

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await expect(runMemory({ projectRoot: tmpDir, homeDir, argv: ['purge', 'mem_aaaaaaaaaaaa'] }))
        .rejects.toThrow(/disabled/);
    } finally {
      logSpy.mockRestore();
    }
    const archive = JSON.parse(await fs.readFile(archivePath, 'utf8'));
    expect(archive.records.map((r) => r.id)).toEqual(['mem_aaaaaaaaaaaa']);
  });
});
