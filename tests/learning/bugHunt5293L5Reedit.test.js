import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

import { mineGitReedits } from '../../src/learning/reeditMiner.js';

describe('lane 5 re-edit mining', () => {
  it('mines a project that is a subfolder of the git repo', async () => {
    const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'l5-reedit-'));
    try {
      const env = {
        ...process.env,
        HOME: repo,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.invalid',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.invalid',
      };
      const git = (...args) => execFileSync('git', args, { cwd: repo, env, timeout: 10000, stdio: 'ignore' });
      git('init', '-q');
      await fs.mkdir(path.join(repo, 'app', 'src'), { recursive: true });
      for (let i = 0; i < 3; i += 1) {
        await fs.writeFile(path.join(repo, 'app', 'src', 'a.js'), `${i}\n`);
        git('add', '-A');
        git('commit', '-qm', `fix: a ${i}`);
      }
      const mined = await mineGitReedits(path.join(repo, 'app'));
      expect(mined.map((row) => row.file)).toEqual(['src/a.js']);
    } finally {
      await fs.rm(repo, { recursive: true, force: true });
    }
  });
});
