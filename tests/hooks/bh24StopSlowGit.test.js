import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readExecutionLedger, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let base;
let root;
let other;
const PATH_BEFORE = process.env.PATH;

const repo = (dir) => {
  fs.mkdirSync(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
};

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-slowgit-')));
  root = repo(path.join(base, 'own-project'));
  other = repo(path.join(base, 'other-project'));
});
afterEach(() => {
  process.env.PATH = PATH_BEFORE;
  delete process.env.SLOW_GIT_IN;
  fs.rmSync(base, { recursive: true, force: true });
});

// A git that never answers rev-parse in time inside the named folder.
function slowGitIn(dir) {
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const bin = path.join(base, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\ncase "$1:$(pwd -P)" in rev-parse:*"$SLOW_GIT_IN"*) exec sleep 7;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
  process.env.SLOW_GIT_IN = dir;
  process.env.PATH = `${bin}${path.delimiter}${PATH_BEFORE}`;
}

async function kindOf(command) {
  const payload = {
    hook_event_name: 'PostToolUse', session_id: 'bh24-slow', cwd: root, tool_name: 'Bash', tool_use_id: 't-1',
    tool_input: { command }, tool_response: { stdout: '# pass 3\n# fail 0\n', stderr: '', interrupted: false },
  };
  await recordExecutionReceipt({ projectRoot: root, payload, toolName: 'Bash', harness: 'claude-code' });
  const ledger = await readExecutionLedger(root, payload);
  return (ledger?.receipts || []).find((r) => r.kind === 'verification')?.verdict?.kind ?? null;
}

describe.skipIf(process.platform === 'win32')('a git that does not answer proves no folder is this project', () => {
  it('does not count another repository\'s tests as this project\'s', async () => {
    slowGitIn(other);
    expect(await kindOf(`npm --prefix ${other} test`)).toBeNull();
  }, 30_000);

  it('still counts a run in the project folder itself', async () => {
    slowGitIn(other);
    expect(await kindOf('npm test')).toBe('test-verified');
  }, 30_000);
});
