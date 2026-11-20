import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Field #14: "route state for this session was lost before the stop was evaluated".
// The shared route file can be an unstamped (no sessionId) document or carry another
// session's stamp while this session's ledger already has activity. The gate must recover the
// route by task identity instead of announcing a loss.

const ledgerScript = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
const SESSION = 'sess-lost-1';
const baseState = {
  requestKey: 'req-1',
  taskInstanceId: 'task-lost-1',
  routingContext: { lastExplicitUserPromptText: 'fix the bug' },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

let root;
const sharedPath = () => path.join(root, '.claude/ukit/skill-router-state.json');
const record = () => recordExecutionReceipt({
  projectRoot: root,
  harness: 'claude-code',
  payload: { hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: SESSION, tool_input: { file_path: 'src/a.js' }, tool_output: { output: 'done' } },
});
const stop = () => spawnSync(process.execPath, [ledgerScript, '--evaluate-stop'], {
  input: JSON.stringify({ hook_event_name: 'Stop', session_id: SESSION }),
  cwd: root,
  env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HARNESS: 'claude-code' },
  encoding: 'utf8',
});
const bindLedgerToTask = () => {
  const ledgerFile = path.join(root, '.ukit/storage/cache/exec-ledger', `${SESSION}.json`);
  const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
  ledger.taskInstanceId = 'task-lost-1';
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger));
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-lost-route-'));
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('completion gate: route state that looks lost is recovered', () => {
  it('unstamped shared route of the ledger task -> evaluated, not "lost"', async () => {
    fs.writeFileSync(sharedPath(), JSON.stringify(baseState));
    await record();
    bindLedgerToTask();
    const r = stop();
    expect(r.stdout).not.toContain('route state for this session was lost');
    expect(JSON.parse(r.stdout)).toMatchObject({ decision: 'block' });
  });

  it('shared route stamped by another session, same task id in ledger -> evaluated, not "lost"', async () => {
    fs.writeFileSync(sharedPath(), JSON.stringify({ ...baseState, sessionId: 'sess-other' }));
    await record();
    bindLedgerToTask();
    const r = stop();
    expect(r.stdout).not.toContain('route state for this session was lost');
    expect(JSON.parse(r.stdout)).toMatchObject({ decision: 'block' });
  });

  it('shared route of an unrelated task and session still announces the loss', async () => {
    fs.writeFileSync(sharedPath(), JSON.stringify({ ...baseState, sessionId: 'sess-other', taskInstanceId: 'task-unrelated' }));
    await record();
    bindLedgerToTask();
    expect(stop().stdout).toContain('route state for this session was lost');
  });

  it('no route state anywhere still announces the loss', async () => {
    await record();
    expect(stop().stdout).toContain('route state for this session was lost');
  });
});
