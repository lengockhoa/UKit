import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// TASK-002's real storeV2.js lands in another worktree; retrieval consumes it
// via storeV2Loader.loadV2Records — mock that seam against a fixture file at
// .ukit/storage/memory/v2/records.json. Auto-migration side effects live in
// the real store (ensureMigrated inside queryRecords) — the stub never migrates.
vi.mock('../../src/core/memory/storeV2Loader.js', () => ({
  loadV2Records: async (projectRoot, { type, scope, status, projectId } = {}) => {
    const filePath = path.join(projectRoot, '.ukit', 'storage', 'memory', 'v2', 'records.json');
    let doc;
    try {
      doc = JSON.parse(await fs.readFile(filePath, 'utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return { state: 'missing', records: [] };
      }
      return { state: 'corrupt', records: [] };
    }
    const all = Array.isArray(doc?.records) ? doc.records : [];
    const records = all.filter((record) => (
      (!type || record.type === type)
      && (!scope || record.scope === scope)
      && (!status || record.status === status)
      && (!projectId || record.project_id === projectId)
    ));
    return {
      state: all.length > 0 ? 'ok' : 'empty',
      records,
      generation: Number.isInteger(doc?.generation) ? doc.generation : 0,
    };
  },
}));

import { search, expand, getContextInjection } from '../../src/core/memory/retrieval.js';
import { createRecord } from '../../src/core/memory/records.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { detectConflict, runHygiene } from '../../src/core/memory/hygiene.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memory-retrieval-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });

  // Pin autoMigrate off: with it on, the store facade migrates the v1 fixtures
  // mid-test and races the mocked loadV2Records seam. memoryV2 stays enabled so
  // the "v2 records" describe can still exercise the v2 path via an explicit
  // records.json fixture.
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
    memoryV2: { autoMigrate: false },
  }, null, 2));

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
    // `..%2Foutside` is a plain file name inside the sessions folder (a name that only begins with two dots is not
    // traversal, 79cf4bb2d): it is looked up there, found missing, and the outside file stays.
    expect(path.relative(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), result.path)).toBe('..%2Foutside.json');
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

async function writeV2Records(root, records, { generation = 1 } = {}) {
  const dir = path.join(root, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'records.json'),
    JSON.stringify({ schemaVersion: 2, generation, records }, null, 2),
  );
}

describe('memory retrieval v2 records', () => {
  it('ranks a matching project_rule above an episode sharing the same token', async () => {
    const rule = createRecord({
      type: 'project_rule',
      scope: 'repo',
      text: 'Always run lintfix before committing',
      createdBy: 'test',
      projectId: 'demo-project',
    });
    const episode = createRecord({
      type: 'episode',
      scope: 'session',
      text: 'Touched lintfix config once',
      createdBy: 'test',
      projectId: 'demo-project',
    });
    await writeV2Records(tmpDir, [rule, episode]);

    const results = await search('lintfix', 'all', 5, { projectRoot: tmpDir, projectId: 'demo-project' });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.id).toBe(rule.id);
    expect(results[0]?.relevanceScore).toBeGreaterThan(0);
    expect(results[0]?.source).toBe('project_rule');
  });

  it('excludes stale, archived, contradicted and expired records from search and injection', async () => {
    const usable = createRecord({
      type: 'project_rule',
      scope: 'repo',
      text: 'Use yarn for every install',
      createdBy: 'test',
      projectId: 'demo-project',
    });
    const now = Date.now();
    const nonUsable = [
      { status: 'stale', valid_until: null },
      { status: 'archived', valid_until: null },
      { status: 'contradicted', valid_until: null },
      { status: 'active', valid_until: now - 1000 },
    ].map((patch) => ({
      ...createRecord({
        type: 'project_rule',
        scope: 'repo',
        text: 'Use yarn for every install',
        createdBy: 'test',
        projectId: 'demo-project',
      }),
      ...patch,
    }));
    await writeV2Records(tmpDir, [usable, ...nonUsable]);

    const results = await search('yarn install', 'all', 10, { projectRoot: tmpDir, projectId: 'demo-project' });
    const resultIds = results.map((item) => item.id);

    expect(resultIds).toContain(usable.id);
    for (const record of nonUsable) {
      expect(resultIds).not.toContain(record.id);
    }

    const injection = await getContextInjection('yarn install workflow', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 300,
      limit: 8,
    });
    for (const record of nonUsable) {
      expect(injection).not.toContain(record.id);
    }
    expect(injection).toContain('## Previous Context');
  });

  it('falls back to the legacy path when the v2 store is empty and autoMigrate is off', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ memoryV2: { enabled: true, autoMigrate: false } }, null, 2),
    );

    const results = await search('postgresql auth', 'all', 5, { projectRoot: tmpDir });

    expect(results.length).toBeGreaterThan(0);
    expect(results.map((item) => item.id)).toContain('project:demo-project');

    const injection = await getContextInjection('PostgreSQL auth', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 200,
    });
    expect(injection).toContain('## Previous Context');
    expect(injection).toContain('Demo Project');
  });
  it('keeps the ## Previous Context header and honors maxTokens with v2 records', async () => {
    const records = [
      createRecord({
        type: 'project_rule',
        scope: 'repo',
        text: 'Prefer atomic writes for state files',
        createdBy: 'test',
        projectId: 'demo-project',
      }),
      createRecord({
        type: 'episode',
        scope: 'session',
        text: 'Refactored state file writes to tmp+rename for durability',
        createdBy: 'test',
        projectId: 'demo-project',
      }),
    ];
    await writeV2Records(tmpDir, records);

    const injection = await getContextInjection('atomic state writes', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 200,
      limit: 4,
    });

    expect(injection.startsWith('## Previous Context')).toBe(true);
    expect(injection).toContain('atomic writes');
    // ~4 chars/token upper bound gives a generous bounded-length check
    expect(injection.length).toBeLessThanOrEqual(200 * 8);
  });

  it('repo query with resolved projectId returns only matching-project records', async () => {
    const mine = createRecord({
      type: 'project_rule',
      scope: 'repo',
      text: 'Use pnpm workspaces for this monorepo',
      createdBy: 'test',
      projectId: 'demo-project',
    });
    const foreign = createRecord({
      type: 'project_rule',
      scope: 'repo',
      text: 'Use pnpm workspaces for this monorepo',
      createdBy: 'test',
      projectId: 'other-project',
    });
    await writeV2Records(tmpDir, [mine, foreign]);

    const results = await search('pnpm workspaces', 'all', 10, {
      projectRoot: tmpDir,
      projectId: 'demo-project',
    });
    const ids = results.map((item) => item.id);

    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(foreign.id);
  });

  it('project_id:null record is denied by default and allowed under compat policy', async () => {
    const nullId = createRecord({
      type: 'project_rule',
      scope: 'repo',
      text: 'Prefer pnpm workspaces for installs',
      createdBy: 'test',
      projectId: null,
    });
    const bound = createRecord({
      type: 'project_rule',
      scope: 'repo',
      text: 'Prefer pnpm workspaces for installs',
      createdBy: 'test',
      projectId: 'demo-project',
    });
    await writeV2Records(tmpDir, [nullId, bound]);

    const denied = await search('pnpm workspaces', 'all', 10, {
      projectRoot: tmpDir,
      projectId: 'demo-project',
    });
    expect(denied.map((item) => item.id)).not.toContain(nullId.id);
    expect(denied.map((item) => item.id)).toContain(bound.id);

    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        memoryV2: { autoMigrate: false, policy: { legacyNullProjectId: 'compat' } },
      }, null, 2),
    );

    const compat = await search('pnpm workspaces', 'all', 10, {
      projectRoot: tmpDir,
      projectId: 'demo-project',
    });
    expect(compat.map((item) => item.id)).toContain(nullId.id);
  });

  it('corrupt v2 store returns no records and never falls back to legacy items', async () => {
    const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(v2Dir, { recursive: true });
    const corruptPath = path.join(v2Dir, 'records.json');
    await fs.writeFile(corruptPath, 'not-json{{{');

    const results = await search('postgresql auth', 'all', 10, {
      projectRoot: tmpDir,
      projectId: 'demo-project',
    });
    expect(results).toEqual([]);

    const injection = await getContextInjection('PostgreSQL auth', 'demo-project', {
      projectRoot: tmpDir,
      maxTokens: 200,
    });
    expect(injection).toBe('');

    // Corrupt file is never rewritten by the read path.
    expect(await fs.readFile(corruptPath, 'utf8')).toBe('not-json{{{');
  });

  it('expand filters related v2 records through the eligibility policy', async () => {
    const target = createRecord({
      type: 'procedure',
      scope: 'repo',
      text: 'Run the migration checklist before deploy',
      createdBy: 'test',
      projectId: 'demo-project',
    });
    const related = createRecord({
      type: 'procedure',
      scope: 'repo',
      text: 'Rollback steps for the migration checklist',
      createdBy: 'test',
      projectId: 'demo-project',
    });
    const foreign = createRecord({
      type: 'procedure',
      scope: 'repo',
      text: 'Foreign project migration checklist',
      createdBy: 'test',
      projectId: 'other-project',
    });
    await writeV2Records(tmpDir, [target, related, foreign]);

    const expanded = await expand(target.id, { projectRoot: tmpDir, projectId: 'demo-project' });

    expect(expanded.id).toBe(target.id);
    expect(expanded.relatedItems).toContain(related.id);
    expect(expanded.relatedItems).not.toContain(foreign.id);
  });
});

describe('memory retrieval v2 inverted index', () => {
  it('case 6: indexed search returns identical result ids as forced scan on the same store', async () => {
    const records = [
      createRecord({
        type: 'project_rule', scope: 'repo',
        text: 'Always run lintfix before committing',
        createdBy: 'test', projectId: 'demo-project',
      }),
      createRecord({
        type: 'procedure', scope: 'repo',
        text: 'lintfix config lives in tools directory',
        createdBy: 'test', projectId: 'demo-project',
      }),
      createRecord({
        type: 'episode', scope: 'session',
        text: 'unrelated database migration notes',
        createdBy: 'test', projectId: 'demo-project',
      }),
    ];
    await writeV2Records(tmpDir, records, { generation: 4 });

    const indexed = await search('lintfix', 'all', 10, { projectRoot: tmpDir, projectId: 'demo-project' });
    const scanned = await search('lintfix', 'all', 10, {
      projectRoot: tmpDir, projectId: 'demo-project', index: false,
    });

    expect(indexed.map((item) => item.id)).toEqual(scanned.map((item) => item.id));
    expect(indexed.length).toBeGreaterThan(0);
  });

  it('case 7: a write bumping generation after index build never serves pre-write hits', async () => {
    const before = createRecord({
      type: 'project_rule', scope: 'repo',
      text: 'oldtoken guidance before the write',
      createdBy: 'test', projectId: 'demo-project',
    });
    await writeV2Records(tmpDir, [before], { generation: 7 });

    const first = await search('oldtoken', 'all', 10, { projectRoot: tmpDir, projectId: 'demo-project' });
    expect(first.map((item) => item.id)).toContain(before.id);

    const after = createRecord({
      type: 'project_rule', scope: 'repo',
      text: 'newtoken guidance after the write',
      createdBy: 'test', projectId: 'demo-project',
    });
    await writeV2Records(tmpDir, [after], { generation: 8 });

    const staleQuery = await search('oldtoken', 'all', 10, { projectRoot: tmpDir, projectId: 'demo-project' });
    expect(staleQuery.map((item) => item.id)).not.toContain(before.id);

    const freshQuery = await search('newtoken', 'all', 10, { projectRoot: tmpDir, projectId: 'demo-project' });
    expect(freshQuery.map((item) => item.id)).toContain(after.id);
  });
});

describe('memory retrieval v2 MemoryHit + freshness (TASK-003)', () => {
  async function writeEvidenceFile(root, relPath, content = 'evidence body') {
    const abs = path.join(root, relPath);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content);
    return abs;
  }

  async function fsFingerprint(abs) {
    const st = await fs.stat(abs);
    return `fs:${st.mtimeMs}:${st.size}`;
  }

  it('case 1: search() returns MemoryHit[] with citation, freshness, reasons, compat fields', async () => {
    const abs = await writeEvidenceFile(tmpDir, 'src/rules.js');
    const rule = createRecord({
      type: 'project_rule', scope: 'repo',
      text: 'Always run lintfix before committing',
      createdBy: 'test', projectId: 'demo-project',
      evidence: [{
        kind: 'file', locator: 'src/rules.js',
        observed_at: Date.now(), fingerprint: await fsFingerprint(abs),
          trust_tier: 'verified',
      }],
    });
    await writeV2Records(tmpDir, [rule]);

    const results = await search('lintfix', 'all', 5, {
      projectRoot: tmpDir, projectId: 'demo-project',
    });

    expect(results).toHaveLength(1);
    const hit = results[0];
    expect(hit.id).toBe(rule.id);
    expect(hit.type).toBe('project_rule');
    expect(hit.scope).toBe('repo');
    expect(hit.projectId).toBe('demo-project');
    expect(hit.snippet).toContain('lintfix');
    expect(hit.citation).toEqual({
      kind: 'file', locator: 'src/rules.js', observedAt: expect.any(Number),
    });
    expect(hit.freshness).toEqual({ state: 'fresh', detail: expect.any(String) });
    expect(hit.reasons).toContain('lexical');
    expect(hit.reasons).toContain('evidence');
    expect(hit.relevanceScore).toBeGreaterThan(0);
    // backward-compat fields
    expect(hit.summary).toBe(hit.snippet);
    expect(hit.source).toBe('project_rule');
    expect(hit.timestamp).toBe(rule.created_at);
  });

  it('case 2: index path and scan path produce identical hits (ids, scores, freshness)', async () => {
    const abs = await writeEvidenceFile(tmpDir, 'src/rules.js');
    const records = [
      createRecord({
        type: 'project_rule', scope: 'repo',
        text: 'Always run lintfix before committing',
        createdBy: 'test', projectId: 'demo-project',
        evidence: [{
          kind: 'file', locator: 'src/rules.js',
          observed_at: Date.now(), fingerprint: await fsFingerprint(abs),
          trust_tier: 'verified',
        }],
      }),
      createRecord({
        type: 'procedure', scope: 'repo',
        text: 'lintfix config lives in tools directory',
        createdBy: 'test', projectId: 'demo-project',
      }),
      createRecord({
        type: 'episode', scope: 'session',
        text: 'unrelated database migration notes',
        createdBy: 'test', projectId: 'demo-project',
      }),
    ];
    await writeV2Records(tmpDir, records, { generation: 3 });

    // rankHits' recency bonus is time-dependent; pin `now` so the index and
    // scan paths score on the same clock — exact score equality is the
    // parity contract, not tolerance.
    const now = Date.now();
    const indexed = await search('lintfix', 'all', 10, {
      projectRoot: tmpDir, projectId: 'demo-project', now,
    });
    const scanned = await search('lintfix', 'all', 10, {
      projectRoot: tmpDir, projectId: 'demo-project', index: false, now,
    });

    expect(indexed.length).toBeGreaterThan(0);
    expect(indexed.map((h) => h.id)).toEqual(scanned.map((h) => h.id));
    expect(indexed.map((h) => h.relevanceScore)).toEqual(scanned.map((h) => h.relevanceScore));
    expect(indexed.map((h) => h.freshness?.state)).toEqual(scanned.map((h) => h.freshness?.state));
  });

  it('case 3: getContextInjection tags a record line [stale] when file evidence is deleted', async () => {
    const abs = await writeEvidenceFile(tmpDir, 'src/deleted.js');
    const rule = createRecord({
      type: 'project_rule', scope: 'repo',
      text: 'Prefer atomic writes for state files',
      createdBy: 'test', projectId: 'demo-project',
      evidence: [{
        kind: 'file', locator: 'src/deleted.js',
        observed_at: Date.now(), fingerprint: await fsFingerprint(abs),
          trust_tier: 'verified',
      }],
    });
    await writeV2Records(tmpDir, [rule]);
    await fs.unlink(abs);

    const injection = await getContextInjection('atomic state writes', 'demo-project', {
      projectRoot: tmpDir, maxTokens: 300, limit: 4,
    });

    expect(injection).toContain('## Previous Context');
    expect(injection).toContain('[stale]');
  });

  it('case 4: record with no evidence adds no freshness token to the injection line', async () => {
    const rule = createRecord({
      type: 'project_rule', scope: 'repo',
      text: 'Prefer atomic writes for state files',
      createdBy: 'test', projectId: 'demo-project',
    });
    await writeV2Records(tmpDir, [rule]);

    const injection = await getContextInjection('atomic state writes', 'demo-project', {
      projectRoot: tmpDir, maxTokens: 300, limit: 4,
    });

    expect(injection).toContain('## Previous Context');
    expect(injection).not.toContain('[stale]');
    expect(injection).not.toContain('[unknown]');
  });

  it('case 5: prompt cache busts when file evidence changes between calls', async () => {
    const abs = await writeEvidenceFile(tmpDir, 'src/watched.js', 'v1 body');
    const rule = createRecord({
      type: 'project_rule', scope: 'repo',
      text: 'Prefer atomic writes for state files',
      createdBy: 'test', projectId: 'demo-project',
      evidence: [{
        kind: 'file', locator: 'src/watched.js',
        observed_at: Date.now(), fingerprint: await fsFingerprint(abs),
          trust_tier: 'verified',
      }],
    });
    await writeV2Records(tmpDir, [rule]);

    const opts = {
      projectRoot: tmpDir, maxTokens: 300, limit: 4,
      promptCache: true, inputCompression: false,
    };
    const first = await getContextInjection('atomic state writes', 'demo-project', opts);
    expect(first).toContain('## Previous Context');
    expect(first).not.toContain('[stale]');

    // Mutate the evidence file → freshness flips to stale → request key must
    // change so the cached fresh block is never served.
    await fs.writeFile(abs, 'v2 body — changed');
    const second = await getContextInjection('atomic state writes', 'demo-project', opts);
    expect(second).toContain('[stale]');
  });

  it('case 6: expand() returns a hit MemoryHit alongside fullContent/relatedItems', async () => {
    const abs = await writeEvidenceFile(tmpDir, 'src/proc.js');
    const target = createRecord({
      type: 'procedure', scope: 'repo',
      text: 'Run the migration checklist before deploy',
      createdBy: 'test', projectId: 'demo-project',
      evidence: [{
        kind: 'file', locator: 'src/proc.js',
        observed_at: Date.now(), fingerprint: await fsFingerprint(abs),
          trust_tier: 'verified',
      }],
    });
    const related = createRecord({
      type: 'procedure', scope: 'repo',
      text: 'Rollback steps for the migration checklist',
      createdBy: 'test', projectId: 'demo-project',
    });
    await writeV2Records(tmpDir, [target, related]);

    const expanded = await expand(target.id, {
      projectRoot: tmpDir, projectId: 'demo-project',
    });

    expect(expanded.id).toBe(target.id);
    expect(expanded.hit).toBeDefined();
    expect(expanded.hit.id).toBe(target.id);
    expect(expanded.hit.citation?.locator).toBe('src/proc.js');
    expect(expanded.hit.freshness?.state).toBe('fresh');
    expect(expanded.fullContent).toContain('migration checklist');
    expect(expanded.relatedItems).toContain(related.id);
  });

  it('case 7: legacy lane keeps its result shape — no MemoryHit fields', async () => {
    // No v2 records.json → state 'missing' → legacy lane.
    const results = await search('postgresql auth', 'all', 5, { projectRoot: tmpDir });

    expect(results.length).toBeGreaterThan(0);
    for (const item of results) {
      expect(item.id).toBeTruthy();
      expect(item.summary).toBeTruthy();
      expect(item.citation).toBeUndefined();
      expect(item.freshness).toBeUndefined();
      expect(item.reasons).toBeUndefined();
    }

    const expanded = await expand('project:demo-project', { projectRoot: tmpDir });
    expect(expanded.id).toBe('project:demo-project');
    expect(expanded.hit).toBeUndefined();
    expect(expanded.fullContent).toBeTruthy();
  });
});
