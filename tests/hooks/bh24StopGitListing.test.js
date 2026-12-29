import { describe, expect, it } from 'vitest';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';

const goal = { domain: 'git-integrity', requiredTargets: ['tag'] };
const receipt = (command) => bashOperationReceipt(command, { stdout: '' }, true, goal, { sessionId: 's', harness: 'claude' });

describe('git listing forms are not a mutation proof', () => {
  it.each([
    'git tag', 'git tag -l "v*"', 'git tag --list', 'git tag -v v1.0.0', 'git tag --contains HEAD',
    'git branch', 'git branch -a', 'git branch -vv', 'git branch --show-current', 'git stash list', 'git stash show -p',
    'git tag -n5', 'git branch -avv', 'git tag --sort -v:refname', "git branch --format '%(refname)'", 'git tag -h', 'git commit --help',
  ])('%s', (command) => {
    expect(receipt(command)).toBeNull();
  });

  it.each([
    'git tag v1.0.0', 'git tag -a v1.0.0 -m "x -l"', 'git tag -d v1', 'git branch new-feature', 'git branch -d old',
    'git stash', 'git stash pop', 'git branch -v new-feature', 'git tag --sort version:refname v2',
  ])('%s still counts', (command) => {
    expect(receipt(command)?.operation.role).toBe('mutation');
  });
});
