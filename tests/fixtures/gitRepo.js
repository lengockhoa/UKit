import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// SPEC-typed-verdicts §4 fixture: a real git repo so verdictCurrent can exercise
// head-move, patch-id rebase, and tests/docs-only-diff cases against real SHAs.
// Not a vitest fixture file — a helper imported by hook tests.

export function makeGitRepo(prefix = 'ukit-verdict-git-') {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git(['init', '-q']);
  git(['config', 'user.email', 'ukit-test@example.com']);
  git(['config', 'user.name', 'ukit-test']);
  git(['config', 'commit.gpgsign', 'false']);

  const commitFile = (file, content, message) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    git(['add', file]);
    git(['commit', '-q', '-m', message]);
    return git(['rev-parse', 'HEAD']);
  };

  const patchIdOf = (base, head) => {
    const diff = git(['diff', `${base}..${head}`]);
    if (!diff) return null;
    return execFileSync('git', ['patch-id', '--stable'], {
      cwd: root,
      input: diff,
      encoding: 'utf8',
    }).trim().split(/\s+/)[0] || null;
  };

  return {
    root,
    git,
    commitFile,
    patchIdOf,
    head: () => git(['rev-parse', 'HEAD']),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
