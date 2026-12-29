// Co-change history is found when the project is a folder inside a git repository.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mineCoChange } from '../../template_project/.claude/ukit/index/edit-graph.mjs';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

describe('co-change in a project subfolder', () => {
  it('names committed files relative to the project folder', async () => {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-cochange-')));
    roots.push(top);
    const git = (...args) => execFileSync('git', ['-c', 'user.email=a@b', '-c', 'user.name=a', ...args], { cwd: top });
    fs.mkdirSync(path.join(top, 'app'));
    fs.writeFileSync(path.join(top, 'app/a.js'), '\n');
    fs.writeFileSync(path.join(top, 'outside.js'), '\n');
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'one');
    const mined = await mineCoChange(path.join(top, 'app'));
    expect(mined.commits).toEqual([['a.js']]);
  });
});
