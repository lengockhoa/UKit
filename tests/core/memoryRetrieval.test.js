import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { search, expand, getContextInjection } from '../../src/core/memory/retrieval.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { detectConflict, runHygiene } from '../../src/core/memory/hygiene.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memory-retrieval-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });

  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'user.json'), JSON.stringify({
    preferences: { response_style: 'concise' },
    rules: ['quality first'],
    updatedAt: 1713650000000,
  }, null, 2));

  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), JSON.stringify({
    id: 'demo-project',
    name: 'Demo Project',
    decisions: [
      { id: 'db-1', what: 'Use PostgreSQL', why: 'Need ACID guarantees', when: 1713650000000 },
      { id: 'api-1', what: 'Use REST API', why: 'Simple adapter integration', when: 1713651000000 },
    ],
    conventions: ['small diffs'],
    architecture: 'Node CLI installer with shared runtime memory.',
    techStack: ['node', 'vitest'],
    activeRules: ['quality first'],
    sessions: [],
    updatedAt: 1713651000000,
  }, null, 2));

  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'), JSON.stringify({
    id: 's1',
    projectId: 'demo-project',
    startedAt: 1713650000000,
    endedAt: 1713653600000,
    taskDescription: 'Implement authentication flow',
    outcome: 'done',
    keyActions: ['added register endpoint', 'added login endpoint'],
    decisionsMade: [{ id: 'auth-1', what: 'Use JWT', why: 'Stateless auth', when: 1713651800000 }],
    filesChanged: ['src/auth/register.js', 'src/auth/login.js'],
    nextSteps: ['add refresh token flow'],
    tokenCount: 1234,
  }, null, 2));

  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's2.json'), JSON.stringify({
    id: 's2',
    projectId: 'demo-project',
    startedAt: 1713736400000,
    endedAt: 1713740000000,
    taskDescription: 'Fix router retry bug',
    outcome: 'partial',
    keyActions: ['reproduced retry issue'],
    decisionsMade: [],
    filesChanged: ['src/core/router/router.js'],
    nextSteps: ['add regression test'],
    tokenCount: 456,
  }, null, 2));
});

afterEach(async () => {
  vi.useRealTimers();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('memory retrieval', () => {
  it('ranks relevant results across project and session memories', async () => {
    const results = await search('postgresql auth', 'all', 5, { projectRoot: tmpDir });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.id).toBe('project:demo-project');
    expect(results.map((item) => item.id)).toContain('session:s1');
  });

  it('expands one item and returns related memory ids', async () => {
    const expanded = await expand('session:s1', { projectRoot: tmpDir });

    expect(expanded.fullContent).toContain('Implement authentication flow');
    expect(expanded.relatedItems).toContain('project:demo-project');
  });

  it('builds a compact context injection block for the current task', async () => {
    const injection = await getContextInjection('Implement PostgreSQL auth storage', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 120,
      limit: 3,
    });

    expect(injection).toContain('## Previous Context');
    expect(injection).toContain('- project=Demo Project: decisions=Use PostgreSQL');
    expect(injection).toContain('- session=Implement authentication flow: outcome=done');
    expect(injection).not.toContain('- [project] Demo Project');
    expect(injection).not.toContain('Demo Project — decisions: Use PostgreSQL');
  });

  it('uses prompt cache and records compaction history for recall blocks', async () => {
    const first = await getContextInjection('Implement PostgreSQL auth storage', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 80,
      limit: 3,
      promptCache: true,
      inputCompression: true,
    });

    const second = await getContextInjection('Implement PostgreSQL auth storage', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 80,
      limit: 3,
      promptCache: true,
      inputCompression: true,
    });

    expect(second).toBe(first);

    const promptCache = JSON.parse(await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'), 'utf8'));
    expect(promptCache.entries.length).toBe(1);
    expect(promptCache.entries[0]?.kind).toBe('memory-recall');
    expect(promptCache.entries[0]?.hitCount).toBe(1);

    const compactHistory = JSON.parse(await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-history.json'), 'utf8'));
    expect(compactHistory.entries.length).toBe(1);
    expect(compactHistory.entries[0]?.source).toBe('memory-recall');
    expect(compactHistory.entries[0]?.savedTokens).toBeGreaterThan(0);
  });

  it('preserves top-ranked context anchors when the recall token budget is very tight', async () => {
    const injection = await getContextInjection('Implement PostgreSQL authentication flow', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 22,
      limit: 3,
      inputCompression: true,
    });

    expect(injection).toContain('## Previous Context');
    expect(injection).toContain('Use PostgreSQL');
    expect(injection).toContain('Implement authentication flow');
  });

  it('tightens recall budgets under hard compact pressure while still preserving project anchors', async () => {
    const relaxed = await getContextInjection('', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 160,
      limit: 5,
      inputCompression: true,
    });

    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
      JSON.stringify({
        updatedAt: Date.now(),
        softThreshold: 600,
        hardThreshold: 720,
        estimatedTotalTokens: 860,
        phase: 'hard',
        taskMode: 'coding',
        recentPrompts: [
          {
            kind: 'prompt',
            timestamp: Date.now(),
            tokens: 320,
            summary: 'Implement auth flow in src/auth/login.js and keep PostgreSQL decision intact.',
          },
        ],
        recentOutputs: [],
        stats: {
          thresholdHits: 2,
          softHits: 1,
          hardHits: 1,
        },
      }, null, 2) + '\n',
      'utf8',
    );

    const pressured = await getContextInjection('', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 160,
      limit: 5,
      inputCompression: true,
    });

    expect(relaxed).toContain('user-rules=quality first');
    expect(pressured).toContain('project=Demo Project');
    expect(pressured).toContain('Use PostgreSQL');
    expect(pressured).not.toContain('user-rules=quality first');
    expect(pressured.length).toBeLessThan(relaxed.length);
  });
});


describe('memory forget', () => {
  it('does not delete files outside the sessions memory directory through traversal ids', async () => {
    const outsidePath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'outside.json');
    await fs.writeFile(outsidePath, JSON.stringify({ id: 'outside' }, null, 2));

    const result = await forgetMemoryItem(tmpDir, 'session:../outside');

    expect(result).toEqual({ removed: false, type: 'session', path: null });
    await expect(fs.readFile(outsidePath, 'utf8')).resolves.toContain('outside');
  });

  it('treats url-encoded traversal as a literal memory id only', async () => {
    const outsidePath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'outside.json');
    await fs.writeFile(outsidePath, JSON.stringify({ id: 'outside' }, null, 2));

    const result = await forgetMemoryItem(tmpDir, 'session:..%2Foutside');

    expect(result.removed).toBe(false);
    expect(result.type).toBe('session');
    expect(result.path).toBe(null);
    await expect(fs.readFile(outsidePath, 'utf8')).resolves.toContain('outside');
  });

  it('removes valid session memory ids', async () => {
    const sessionPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 'abc123.json');
    await fs.writeFile(sessionPath, JSON.stringify({ id: 'abc123' }, null, 2));

    const result = await forgetMemoryItem(tmpDir, 'session:abc123');

    expect(result).toEqual({ removed: true, type: 'session', path: sessionPath });
    await expect(fs.stat(sessionPath)).rejects.toThrow();
  });

  it('preserves colon-containing project memory ids as literal filenames', async () => {
    const projectPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'abc:def.json');
    await fs.writeFile(projectPath, JSON.stringify({ id: 'abc:def' }, null, 2));

    const result = await forgetMemoryItem(tmpDir, 'project:abc:def');

    expect(result).toEqual({ removed: true, type: 'project', path: projectPath });
    await expect(fs.stat(projectPath)).rejects.toThrow();
  });
});

describe('memory hygiene', () => {
  it('detects conflicting decisions in the same category', () => {
    const conflict = detectConflict(
      { id: 'db-new', what: 'Use MySQL', why: 'team preference', when: 2 },
      [
        { id: 'db-old', what: 'Use PostgreSQL', why: 'ACID', when: 1 },
        { id: 'auth-old', what: 'Use JWT', why: 'stateless', when: 1 },
      ],
    );

    expect(conflict?.id).toBe('db-old');
  });

  it('does not archive every session or crash with malformed hygiene config values', () => {
    const result = runHygiene({
      id: 'demo-project',
      name: 'Demo Project',
      architecture: 'No secrets here.',
      conventions: [],
      techStack: [],
      activeRules: [],
      decisions: [],
      sessions: [
        { id: 'recent-session', taskDescription: 'Recent', endedAt: Date.now() },
      ],
      updatedAt: Date.now(),
    }, {
      archiveAfterDays: null,
      maxSessionsKept: 0,
      redactPatterns: null,
    });

    expect(result.projectMemory.sessions.map((item) => item.id)).toEqual(['recent-session']);
    expect(result.archivedSessions).toEqual([]);
  });

  it('archives old sessions, redacts secrets, and supersedes older decisions', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-21T00:00:00Z'));

    const result = runHygiene({
      id: 'demo-project',
      name: 'Demo Project',
      architecture: 'Runtime token is sk-SECRET123 and should be redacted.',
      conventions: ['small diffs'],
      techStack: ['node'],
      activeRules: ['quality first'],
      decisions: [
        { id: 'db-old', what: 'Use PostgreSQL', why: 'ACID', when: Date.parse('2026-03-01T00:00:00Z') },
        { id: 'db-new', what: 'Use MySQL', why: 'managed service requirement', when: Date.parse('2026-04-20T00:00:00Z') },
      ],
      sessions: [
        {
          id: 'old-session',
          taskDescription: 'Old task',
          outcome: 'done',
          endedAt: Date.parse('2026-03-01T00:00:00Z'),
        },
        {
          id: 'new-session',
          taskDescription: 'Recent task',
          outcome: 'partial',
          endedAt: Date.parse('2026-04-20T00:00:00Z'),
        },
      ],
      updatedAt: Date.parse('2026-04-20T00:00:00Z'),
    }, {
      archiveAfterDays: 30,
      maxSessionsKept: 5,
      conflictResolution: 'latest_wins',
    });

    expect(result.archivedSessions.map((item) => item.id)).toContain('old-session');
    expect(result.projectMemory.sessions.map((item) => item.id)).toEqual(['new-session']);
    expect(result.projectMemory.architecture).toContain('[REDACTED]');
    expect(result.projectMemory.decisions.find((item) => item.id === 'db-old')?.supersededBy).toBe('db-new');
  });
});
