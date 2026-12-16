// @test-size small
// Regression (5.2.67 review): a project-root entry whose NAME starts with ".." (e.g. "..foo") is inside the project — not
// flagged outside-project, and its uncommitted user edit is still reported; a real parent-relative target still is outside. 3 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { declaredPathProblems, userDirtyFiles } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

let repo; let root;
beforeAll(() => {
  repo = makeGitRepo('ukit-dotdot-'); root = repo.root;
  repo.commitFile('..foo', 'base\n', 'base');
});
afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('".."-prefixed names inside the project', () => {
  it('does not flag an in-project file named "..foo" (relative or absolute)', () => {
    expect(declaredPathProblems(root, ['..foo', path.join(root, '..foo'), '..bar/new.js'])).toEqual([]);
  });

  it('still flags a real parent-relative target as outside-project', () => {
    expect(declaredPathProblems(root, ['../escape.js', '..'])).toEqual([
      { file: '../escape.js', problem: 'outside-project' }, { file: '..', problem: 'outside-project' }]);
  });

  it('reports an uncommitted user edit of "..foo" as dirty', () => {
    fs.writeFileSync(path.join(root, '..foo'), 'user edit\n');
    expect(userDirtyFiles(root, ['..foo'])).toEqual(['..foo']);
  });
});
