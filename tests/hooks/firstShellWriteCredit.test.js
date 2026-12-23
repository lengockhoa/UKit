// The first shell command of a new request may be the one that writes the code. Its files count as that request's
// edit: the router stores what the checkout looked like when the request started, and new untracked files are seen too.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { persistSharedRouteState } from '../../template_project/.claude/ukit/index/route-task.mjs';

let root; let bytes; let n;
const SID = 's-first';
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const sidecar = () => path.join(root, '.ukit/storage/cache/route-state', `${SID}.json`);
const route = async (task) => {
  const res = await persistSharedRouteState(path.join(root, '.claude/ukit/skill-router-state.json'),
    { sessionId: SID, taskInstanceId: task, requestKey: `r-${task}`, routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence'] } } },
    { expectedRouteBytes: bytes });
  expect(res.ok).toBe(true);
  bytes = fs.readFileSync(sidecar(), 'utf8');
};
const bash = (command) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', toolName: 'Bash', payload: {
  hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SID, tool_use_id: `t${n += 1}`, tool_input: { command }, tool_output: { output: 'ok', exitCode: 0 } } });
const ledger = () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/exec-ledger', `${SID}.json`), 'utf8'));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-first-write-')); bytes = null; n = 0;
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
  git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
  put('src/a.js', 'one\n'); put('.gitignore', 'secret.txt\n'); git('add', 'src', '.gitignore'); git('commit', '-qm', 'init');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('files written by the first shell command of a request', () => {
  it('a tracked source file changed by the first command counts as the edit', async () => {
    await route('task-1'); put('src/a.js', 'two\n'); await bash("printf 'two\\n' > src/a.js");
    expect(ledger()).toMatchObject({ writeSucceeded: true, substantiveWrite: true, inferredWrite: true });
  });

  it('a new file git does not track yet counts, on the first command and on a later one', async () => {
    await route('task-1'); put('tests/a.test.js', 'x\n'); await bash("cat > tests/a.test.js <<'EOF'\nx\nEOF");
    expect(ledger().writeSucceeded).toBe(true);
    await route('task-2'); await bash('ls'); expect(ledger().writeSucceeded).toBe(false);
    put('tests/a.test.js', 'x\ny\n'); await bash('echo y >> tests/a.test.js');
    expect(ledger().writeSucceeded).toBe(true);
  });

  it('what was already there when the request started is not its edit, and a later route of the same task keeps the first look', async () => {
    put('src/a.js', 'by the user\n'); put('note.md', 'by the user\n');
    await route('task-1'); const first = JSON.parse(bytes).workspaceBaseline;
    await bash('node -e 1'); expect(ledger().writeSucceeded).toBe(false);
    put('src/a.js', 'later\n'); await route('task-1');
    expect(JSON.parse(bytes).workspaceBaseline).toEqual(first);
    await route('task-2'); expect(JSON.parse(bytes).workspaceBaseline.fp).not.toBe(first.fp);
  });

  it('runtime folders, generated output, logs, ignored files, living docs and read-only commands never count', async () => {
    await route('task-1');
    for (const f of ['.ukit/x.json', '.claude/y', 'coverage/index.html', 'dist/a.js', 'server.log', 'data.sqlite', 'secret.txt', 'docs/WORKLOG.md']) put(f, 'x\n');
    await bash('node server.js'); expect(ledger().writeSucceeded).toBe(false);
    put('src/new.js', 'x\n'); await bash('cat src/a.js'); expect(ledger().writeSucceeded).toBe(false);
  });
});
