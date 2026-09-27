import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runPlaybook } from '../../src/cli/commands/playbook.js';
import { WORKFLOW_POLICIES } from '../../src/index/taskRouting.js';

let tmpDir;
let homeDir;
let projectRoot;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
  await fs.mkdir(path.join(homeDir, '.ukit', 'playbooks'), { recursive: true });
  await fs.mkdir(projectRoot, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function capture(fn) {
  const lines = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => lines.push(args.join(' ')));
  const errSpy = vi.spyOn(console, 'error').mockImplementation((...args) => lines.push(args.join(' ')));
  try {
    await fn();
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return lines.join('\n');
}

async function writeUserPlaybook(id, body, { lanes } = {}) {
  const frontmatter = lanes ? `---\nid: ${id}\nlanes: [${lanes.join(', ')}]\n---\n` : '';
  await fs.writeFile(path.join(homeDir, '.ukit', 'playbooks', `${id}.md`), `${frontmatter}${body}`);
}

describe('runPlaybook', () => {
  it('list shows builtin + user rows with a source column', async () => {
    await writeUserPlaybook('bug-fix', 'My personal bug-fix playbook.', { lanes: ['find-cause'] });

    const out = await capture(() => runPlaybook({ projectRoot, homeDir, argv: ['list'] }));

    expect(out).toContain('bug-fix');
    expect(out).toContain('feature-implementation');
    expect(out).toContain('user');
    expect(out).toContain('builtin');
    // user file overrides the builtin row for the same id
    expect(out).toMatch(/bug-fix\s+\|\s+user\s+\|\s+find-cause/);
    expect(out).toMatch(/feature-implementation\s+\|\s+builtin/);
  });

  it('show prints source: user + user body when a user file exists', async () => {
    await writeUserPlaybook('bug-fix', 'USER BODY: reproduce first.');

    const out = await capture(() => runPlaybook({ projectRoot, homeDir, argv: ['show', 'bug-fix'] }));

    expect(out).toContain('source: user');
    expect(out).toContain('USER BODY: reproduce first.');
    expect(out).not.toContain('You own this bug.');
  });

  it('show prints source: builtin + builtin body when no user/project file exists', async () => {
    const out = await capture(() => runPlaybook({ projectRoot, homeDir, argv: ['show', 'bug-fix'] }));

    expect(out).toContain('source: builtin');
    expect(out).toContain(WORKFLOW_POLICIES['bug-fix']);
  });

  it('show with unknown id throws Unknown playbook', async () => {
    await expect(
      runPlaybook({ projectRoot, homeDir, argv: ['show', 'nope'] }),
    ).rejects.toThrow('Unknown playbook: nope');
  });

  it('list with no playbooks at all prints the empty-state line naming the builtins', async () => {
    const out = await capture(() =>
      runPlaybook({ projectRoot, homeDir, argv: ['list'], builtins: {}, builtinDir: null }),
    );

    expect(out).toContain('No playbooks found (built-ins: bug-fix, feature-implementation)');
  });

  it('--help documents list and show', async () => {
    const out = await capture(() => runPlaybook({ projectRoot, homeDir, argv: ['--help'] }));

    expect(out).toContain('list');
    expect(out).toContain('show');
  });
});
