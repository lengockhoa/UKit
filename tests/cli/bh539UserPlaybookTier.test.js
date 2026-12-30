import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Routing reads ~/.ukit/playbooks (route-task and the prompt hook pass os.homedir()); `ukit playbook show`
// and `ukit mission reply-check --playbook` must read the same user tier instead of skipping it.
const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../bin/ukit');
const PLAYBOOK = '---\nid: team-deploy\nlanes: [review-release]\n---\nTeam deploy checklist.\n1. Build.\nReply: what shipped.\n';

describe('user-tier playbooks in the CLI', () => {
  let home;
  let project;
  const ukit = (...argv) => spawnSync(process.execPath, [BIN, ...argv], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_CODEX_PLUGIN: 'off' },
  });
  beforeEach(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'bh539-pb-home-'));
    project = await fs.mkdtemp(path.join(os.tmpdir(), 'bh539-pb-proj-'));
    await fs.mkdir(path.join(home, '.ukit', 'playbooks'), { recursive: true });
    await fs.writeFile(path.join(home, '.ukit', 'playbooks', 'team-deploy.md'), PLAYBOOK);
  });
  afterEach(async () => {
    await fs.rm(home, { recursive: true, force: true });
    await fs.rm(project, { recursive: true, force: true });
  });

  it('playbook show names the user file routing uses', () => {
    const r = ukit('playbook', 'show', 'team-deploy');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`routing: user (${path.join(home, '.ukit', 'playbooks', 'team-deploy.md')})`);
    expect(r.stdout).not.toContain('routing: none');
  });

  it('mission reply-check finds a user playbook', () => {
    const r = ukit('mission', 'reply-check', '--playbook', 'team-deploy', 'What shipped: v1.');
    expect(`${r.stdout}${r.stderr}`).not.toContain('unknown playbook');
    expect(r.stdout).toContain('team-deploy Reply contract covered');
    expect(r.status).toBe(0);
  });
});
