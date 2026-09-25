// TASK-007 (SPEC FR-006/FR-010): the shipped route-task.mjs mirror must read the
// merged (user + project) runtime config and resolve workflow policies through
// project > user > builtin playbook precedence — same behavior as
// src/index/taskRouting.js, self-contained (no src/ imports).
// os.homedir() reads $HOME/$USERPROFILE at call time, so tests inject a tmp home
// via process.env (restored in afterEach).
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

let workRoot;
let homeDir;
let savedHome;
let savedUserProfile;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-user-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-home-'));
  savedHome = process.env.HOME;
  savedUserProfile = process.env.USERPROFILE;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
});

afterEach(async () => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = savedUserProfile;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeProjectFile(relativePath, contents) {
  const absolutePath = path.join(workRoot, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

async function writeUserFile(relativePath, contents) {
  const absolutePath = path.join(homeDir, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

async function routeFindCause(promptText = 'Debug why this test is flaky in fileOps') {
  const { routeTask } = await loadRouteTaskModule();
  return routeTask(
    {
      rootDir: workRoot,
      promptText,
      targetFile: 'src/core/fileOps.js',
      adapter: 'claude',
      commandNamespace: '.claude',
    },
    { deadlineMs: 20_000 },
  );
}

describe('route-task.mjs — user-level playbook layer', () => {
  it('emits the user playbook body with workflowPolicySource user', async () => {
    await writeProjectFile('src/core/fileOps.js', 'export function writeFileAtomic(input) { return input; }\n');
    await writeUserFile(
      '.ukit/playbooks/bug-fix.md',
      '---\nid: bug-fix\nlanes: [find-cause]\n---\nUSER BUG FIX PLAYBOOK\n',
    );

    const result = await routeFindCause();

    expect(result.routeSummary.executionMode).toBe('find-cause');
    expect(result.routeSummary.workflowPolicyName).toBe('bug-fix');
    expect(result.routeSummary.workflowPolicy).toBe('USER BUG FIX PLAYBOOK');
    expect(result.routeSummary.workflowPolicySource).toBe('user');
  });

  it('project playbook beats user playbook', async () => {
    await writeProjectFile('src/core/fileOps.js', 'export function writeFileAtomic(input) { return input; }\n');
    await writeUserFile(
      '.ukit/playbooks/bug-fix.md',
      '---\nid: bug-fix\n---\nUSER BUG FIX PLAYBOOK\n',
    );
    await writeProjectFile(
      '.ukit/playbooks/bug-fix.md',
      '---\nid: bug-fix\n---\nPROJECT BUG FIX PLAYBOOK\n',
    );

    const result = await routeFindCause();

    expect(result.routeSummary.executionMode).toBe('find-cause');
    expect(result.routeSummary.workflowPolicy).toBe('PROJECT BUG FIX PLAYBOOK');
    expect(result.routeSummary.workflowPolicySource).toBe('project');
  });

  it('falls back to the builtin policy when no playbook files exist', async () => {
    await writeProjectFile('src/core/fileOps.js', 'export function writeFileAtomic(input) { return input; }\n');
    const { WORKFLOW_POLICIES } = await loadRouteTaskModule();

    const result = await routeFindCause();

    expect(result.routeSummary.executionMode).toBe('find-cause');
    expect(result.routeSummary.workflowPolicy).toBe(WORKFLOW_POLICIES['bug-fix']);
    expect(result.routeSummary.workflowPolicySource).toBe('builtin');
  });
});

describe('route-task.mjs — merged user+project runtime config', () => {
  it('user config supplies routing.routeSchema.stage when the project has none', async () => {
    await writeUserFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: { routeSchema: { stage: 'shadow' } } }),
    );

    const result = await routeFindCause('fix the typo in the label');

    expect(result.routeSummary.routeVersion).toBe(1);
    expect(result.routeSummary.intent).toBeTruthy();
  });

  it('project config wins over user config per key', async () => {
    await writeUserFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: { routeSchema: { stage: 'shadow' } } }),
    );
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: { routeSchema: { stage: 'off' } } }),
    );

    const result = await routeFindCause('fix the typo in the label');

    expect(result.routeSummary.routeVersion).toBeUndefined();
  });

  it('malformed user config falls back to the project config without throwing', async () => {
    await writeUserFile('.ukit/storage/config.json', '{bad json');
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: { routeSchema: { stage: 'shadow' } } }),
    );

    const result = await routeFindCause('fix the typo in the label');

    expect(result.routeMeta?.reduced).not.toBe(true);
    expect(result.routeSummary.routeVersion).toBe(1);
  });
});

// TASK-005 (M01-05, SPEC §5 FR-007/FR-008): the previous-context snapshot must
// consume memory-policy.mjs — repo-bound records require project_id === the
// resolved registry id, null-id records are denied by default, and a v2 record
// plus its legacy-lane twin collapse to a single entry.
describe('route-task.mjs — memory policy on previousContext snapshot', () => {
  function makeRecord({ id, projectId, text, meta = {} }) {
    return {
      id,
      type: 'episode',
      scope: 'session',
      text,
      provenance: 'manual',
      source_fingerprint: null,
      confidence: 1,
      created_by: 'test',
      created_at: Date.now(),
      valid_until: null,
      status: 'active',
      project_id: projectId,
      meta,
    };
  }

  // No targetFile: shouldIncludePreviousContext() gates the snapshot out for
  // simple/trivial typed tasks that carry an explicit target.
  async function routeForMemory(promptText) {
    const { routeTask } = await loadRouteTaskModule();
    return routeTask(
      {
        rootDir: workRoot,
        promptText,
        adapter: 'claude',
        commandNamespace: '.claude',
      },
      { deadlineMs: 20_000 },
    );
  }

  async function writeRecords(records) {
    await writeProjectFile(
      '.ukit/storage/memory/v2/records.json',
      JSON.stringify({ schemaVersion: 2, records }, null, 2),
    );
  }

  async function writeRegistry(projectId) {
    const realRoot = await fs.realpath(workRoot);
    await writeUserFile(
      '.ukit/storage/projects/registry.json',
      JSON.stringify({
        schemaVersion: 1,
        projects: {
          [projectId]: {
            roots: [realRoot],
            gitCommonDirs: [],
            aliases: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
        aliasIndex: {},
      }, null, 2),
    );
  }

  it('excludes a record whose project_id belongs to a foreign project', async () => {
    await writeRegistry('prj_aaaaaaaaaaaaaaaa');
    await writeRecords([
      makeRecord({ id: 'mem_111111111111', projectId: 'prj_aaaaaaaaaaaaaaaa', text: 'own project uses postgresql' }),
      makeRecord({ id: 'mem_222222222222', projectId: 'prj_9999999999999999', text: 'foreign project uses postgresql' }),
    ]);

    const result = await routeForMemory('postgresql');

    const line = result.previousContext?.line ?? '';
    expect(line).toContain('own project uses postgresql');
    expect(line).not.toContain('foreign project uses postgresql');
    expect(result.previousContext?.selectedIds ?? []).not.toContain('record:mem_222222222222');
  });

  it('collapses a v2 record and its legacy session twin into a single entry', async () => {
    await writeRegistry('prj_aaaaaaaaaaaaaaaa');
    // package.json supplies the legacy display-name binding for session:s1.
    await writeProjectFile('package.json', JSON.stringify({ name: 'demo-project' }));
    await writeRecords([
      makeRecord({
        id: 'mem_333333333333',
        projectId: 'prj_aaaaaaaaaaaaaaaa',
        text: 'Implement postgresql auth flow — done',
        meta: { legacyId: 's1' },
      }),
    ]);
    await writeProjectFile(
      '.ukit/storage/memory/sessions/s1.json',
      JSON.stringify({
        id: 's1',
        projectId: 'demo-project',
        startedAt: Date.now() - 1000,
        endedAt: Date.now(),
        taskDescription: 'Implement postgresql auth flow',
        outcome: 'done',
        keyActions: ['added login endpoint'],
        decisionsMade: [],
        filesChanged: [],
        nextSteps: [],
      }, null, 2),
    );

    const result = await routeForMemory('postgresql auth');

    const ids = result.previousContext?.selectedIds ?? [];
    const line = result.previousContext?.line ?? '';
    expect(line).toContain('postgresql');
    // The logical item appears once: either lane, never both.
    const occurrences = ids.filter((id) => id === 'session:s1' || id === 'record:mem_333333333333');
    expect(occurrences).toHaveLength(1);
    expect(line.match(/postgresql/g)?.length ?? 0).toBeLessThanOrEqual(2);
  });
});
