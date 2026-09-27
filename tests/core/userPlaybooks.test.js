import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  loadPlaybooks,
  resolvePlaybook,
  listPlaybooks,
} from '../../src/core/userPlaybooks.js';
import { WORKFLOW_POLICIES } from '../../src/index/taskRouting.js';

let tmpDir;
let homeDir;
let projectRoot;
let userPlaybooksDir;
let projectPlaybooksDir;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbooks-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
  userPlaybooksDir = path.join(homeDir, '.ukit', 'playbooks');
  projectPlaybooksDir = path.join(projectRoot, '.ukit', 'playbooks');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('loadPlaybooks', () => {
  it('loads a playbook dir into a Map keyed by id', async () => {
    await writePlaybook(
      userPlaybooksDir,
      'bug-fix.md',
      '---\nid: bug-fix\nlanes: [find-cause, local-fix]\n---\nReproduce first.\nThen fix.\n',
    );

    const map = await loadPlaybooks(userPlaybooksDir);

    const entry = map.get('bug-fix');
    expect(entry).toBeDefined();
    expect(entry.id).toBe('bug-fix');
    expect(entry.lanes).toEqual(['find-cause', 'local-fix']);
    expect(entry.body).toBe('Reproduce first.\nThen fix.');
    expect(entry.sourcePath).toBe(path.join(userPlaybooksDir, 'bug-fix.md'));
  });

  it('uses filename stem and whole file when there is no frontmatter', async () => {
    await writePlaybook(userPlaybooksDir, 'custom.md', 'Just do the thing.\n');
    await writePlaybook(userPlaybooksDir, 'notes.txt', 'not a playbook');

    const map = await loadPlaybooks(userPlaybooksDir);

    expect(map.size).toBe(1);
    expect(map.get('custom')).toMatchObject({
      id: 'custom',
      lanes: [],
      body: 'Just do the thing.',
    });
  });

  it('skips files with an empty body after frontmatter', async () => {
    await writePlaybook(
      userPlaybooksDir,
      'bug-fix.md',
      '---\nid: bug-fix\nlanes: [find-cause]\n---\n   \n',
    );

    const map = await loadPlaybooks(userPlaybooksDir);

    expect(map.has('bug-fix')).toBe(false);
  });

  it('skips unreadable files and files with unterminated frontmatter', async () => {
    await writePlaybook(userPlaybooksDir, 'good.md', 'good body');
    await writePlaybook(userPlaybooksDir, 'broken.md', '---\nid: broken\nno closing fence\n');
    const unreadable = path.join(userPlaybooksDir, 'unreadable.md');
    await fs.writeFile(unreadable, 'secret body');
    await fs.chmod(unreadable, 0o000);

    const map = await loadPlaybooks(userPlaybooksDir);

    expect(map.has('good')).toBe(true);
    expect(map.has('broken')).toBe(false);
    expect(map.has('unreadable')).toBe(false);
  });

  it('returns an empty Map for a missing dir', async () => {
    const map = await loadPlaybooks(path.join(tmpDir, 'does-not-exist'));
    expect(map.size).toBe(0);
  });
});

describe('resolvePlaybook', () => {
  it('resolves project over user over builtin', async () => {
    // builtin only
    let resolved = await resolvePlaybook('bug-fix', { projectRoot, homeDir });
    expect(resolved).toEqual({
      id: 'bug-fix',
      body: WORKFLOW_POLICIES['bug-fix'],
      source: 'builtin',
    });

    // user overrides builtin
    await writePlaybook(userPlaybooksDir, 'bug-fix.md', '---\n---\nUSER BODY\n');
    resolved = await resolvePlaybook('bug-fix', { projectRoot, homeDir });
    expect(resolved.source).toBe('user');
    expect(resolved.body).toBe('USER BODY');

    // project overrides user
    await writePlaybook(projectPlaybooksDir, 'bug-fix.md', 'PROJECT BODY\n');
    resolved = await resolvePlaybook('bug-fix', { projectRoot, homeDir });
    expect(resolved.source).toBe('project');
    expect(resolved.body).toBe('PROJECT BODY');
  });

  it('falls through to the next level when a file has an empty body', async () => {
    await writePlaybook(projectPlaybooksDir, 'bug-fix.md', '---\nid: bug-fix\n---\n');
    await writePlaybook(userPlaybooksDir, 'bug-fix.md', 'USER BODY\n');

    const resolved = await resolvePlaybook('bug-fix', { projectRoot, homeDir });

    expect(resolved.source).toBe('user');
    expect(resolved.body).toBe('USER BODY');
  });

  it('returns builtin when no playbook dirs exist', async () => {
    const resolved = await resolvePlaybook('bug-fix', {
      projectRoot: path.join(tmpDir, 'empty-project'),
      homeDir: path.join(tmpDir, 'empty-home'),
    });
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toBe(WORKFLOW_POLICIES['bug-fix']);
  });

  it('returns null for an unknown policy name', async () => {
    const resolved = await resolvePlaybook('no-such-policy', { projectRoot, homeDir });
    expect(resolved).toBeNull();
  });
});

describe('listPlaybooks', () => {
  it('merges builtin + user + project with project winning id collisions', async () => {
    await writePlaybook(
      userPlaybooksDir,
      'bug-fix.md',
      '---\nlanes: [find-cause]\n---\nuser bug-fix\n',
    );
    await writePlaybook(
      userPlaybooksDir,
      'custom.md',
      '---\nlanes: [local-fix]\n---\nuser custom\n',
    );
    await writePlaybook(projectPlaybooksDir, 'bug-fix.md', 'project bug-fix\n');

    const rows = await listPlaybooks({ projectRoot, homeDir });
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

    expect(byId['bug-fix'].source).toBe('project');
    expect(byId['feature-implementation'].source).toBe('builtin');
    expect(byId['custom'].source).toBe('user');
    expect(byId['custom'].lanes).toEqual(['local-fix']);
    expect(rows.every((row) => ['builtin', 'user', 'project'].includes(row.source))).toBe(true);
  });

  it('lists packaged builtins when no playbook dirs exist', async () => {
    const rows = await listPlaybooks({
      projectRoot: path.join(tmpDir, 'empty-project'),
      homeDir: path.join(tmpDir, 'empty-home'),
    });
    // TASK-007: template_user/playbooks files resolve as builtin — the inline
    // constant table plus every shipped file (investigation).
    expect(rows.length).toBeGreaterThanOrEqual(Object.keys(WORKFLOW_POLICIES).length);
    expect(rows.every((row) => row.source === 'builtin')).toBe(true);
    expect(rows.some((row) => row.id === 'investigation')).toBe(true);
  });
});
