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
