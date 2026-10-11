import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runHook } from '../../template_project/.claude/hooks/record-execution.mjs';
import { runToolResult } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
let root;
const sessionId = 'pipeline-session';
const hook = path.resolve('template_project/.claude/hooks/skill-router.sh');
const templateLedger = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
const route = (prompt) => {
  execFileSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: sessionId, prompt }), encoding: 'utf8' });
  return JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
};
const emit = (name, response, extra = {}) => runHook({ projectRoot: root, env: { UKIT_EXECUTION_LEDGER_PATH: templateLedger }, payload: { session_id: sessionId, hook_event_name: 'PostToolUse', tool_name: name, tool_use_id: `call-${Math.random()}`, tool_input: name === 'CronDelete' ? { id: 'abcd1234' } : {}, tool_response: response, ...extra } });
const gate = async (state) => evaluateCompletion({ state, ledger: await readExecutionLedger(root, { session_id: sessionId }), cwd: root });
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-completion-pipeline-'));
  fs.mkdirSync(path.join(root, '.claude/skills'), { recursive: true });
  fs.cpSync(path.resolve('template_project/.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
describe('real routing and lifecycle completion', () => {
  it.each(['Delete scheduled cron task abcd1234', 'Xóa cron abcd1234', 'Hủy tác vụ cron abcd1234', 'Cancel scheduled task abcd1234'])('routes and completes: %s', async (prompt) => {
    const state = route(prompt);
    expect(state.routeSummary?.executionContract?.taskKind).toBe('OPERATIONAL');
    await emit('CronDelete', 'Cancelled abcd1234'); await emit('CronList', 'No scheduled jobs');
    expect(await gate(state)).toMatchObject({ complete: true, continue: false });
    const next = route(prompt);
    expect(next.taskInstanceId).not.toBe(state.taskInstanceId);
    expect((await gate(next)).complete).not.toBe(true);
  });
  it('explicit continuation preserves the active task and its operation obligations', async () => {
    const first = route('Delete scheduled cron task abcd1234');
    const continued = route('Continue');
    expect(continued.taskInstanceId).toBe(first.taskInstanceId);
    expect(continued.routeSummary.executionContract.taskKind).toBe('OPERATIONAL');
    expect((await gate(continued)).complete).not.toBe(true);
  });
  it('tool rerouting restores this session from its sidecar after another session routes', () => {
    const first = route('Delete scheduled cron task abcd1234');
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify({ sessionId: 'other', taskInstanceId: 'other-task' }));
    execFileSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: sessionId, tool_name: 'CronList', tool_input: {} }), encoding: 'utf8' });
    const rerouted = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
    expect(rerouted.taskInstanceId).toBe(first.taskInstanceId);
    expect(rerouted.routeSummary.executionContract.taskKind).toBe('OPERATIONAL');
  });
  it('a new informational question does not inherit an earlier operation contract', async () => {
    const first = route('Delete scheduled cron task abcd1234');
    const question = route('What is UKit?');
    expect(question.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(question.routeSummary).toBeUndefined();
    expect(question.routingContext.executionMode).toBe('informational');
    expect((await gate(question)).gateRelease).toBe('no-routable-contract');
  });
  it('actual Stop CLI blocks missing operation proof and releases verified proof', async () => {
    route('Delete scheduled cron task abcd1234');
    const stop = () => execFileSync(process.execPath, [templateLedger, '--evaluate-stop'], {
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      input: JSON.stringify({ session_id: sessionId, hook_event_name: 'Stop' }), encoding: 'utf8',
    });
    expect(JSON.parse(stop()).decision).toBe('block');
    await emit('CronDelete', 'Cancelled abcd1234');
    await emit('CronList', 'No scheduled jobs');
    expect(stop()).not.toContain('"decision":"block"');
  });
  it('records a supported Claude failure event without fabricating acceptance', async () => {
    const state = route('Delete scheduled cron task abcd1234');
    await emit('CronDelete', 'Cancelled abcd1234', { hook_event_name: 'PostToolUseFailure', error: 'permission denied' });
    await emit('CronList', 'No scheduled jobs');
    expect((await gate(state)).complete).not.toBe(true);
    expect((await readExecutionLedger(root, { session_id: sessionId })).operationBank).toBeTruthy();
  });
  it('OMP failed callback cannot turn successful-looking text into acceptance', async () => {
    const state = route('Delete scheduled cron task abcd1234');
    const pi = { exec: async (_node, args) => {
      await runHook({ projectRoot: root, env: { UKIT_EXECUTION_LEDGER_PATH: templateLedger }, payload: JSON.parse(args[1]) });
      return { code: 0, stdout: JSON.stringify({ results: [] }), stderr: '' };
    } };
    await runToolResult(pi, { sessionId, toolName: 'cron_delete', input: { id: 'abcd1234' }, toolCallId: 'omp-failed-delete', isError: true, content: [{ type: 'text', text: 'Cancelled abcd1234' }] }, { projectRoot: root });
    await emit('CronList', 'No scheduled jobs');
    expect((await gate(state)).complete).not.toBe(true);
  });
  it('OMP callback reaches recorder with normalized content/details', async () => {
    const state = route('Delete scheduled cron task abcd1234');
    const pi = { exec: async (_node, args) => {
      const payload = JSON.parse(args[1]);
      await runHook({ projectRoot: root, env: { UKIT_EXECUTION_LEDGER_PATH: templateLedger }, payload });
      return { code: 0, stdout: JSON.stringify({ results: [{ scriptName: 'record-execution.mjs', code: 0, stdout: '' }] }), stderr: '' };
    } };
    await runToolResult(pi, { sessionId, toolName: 'cron_delete', input: { id: 'abcd1234' }, toolCallId: 'omp-delete', content: [{ type: 'text', text: 'Cancelled abcd1234' }] }, { projectRoot: root });
    await runToolResult(pi, { sessionId, toolName: 'cron_list', input: {}, toolCallId: 'omp-list', content: [], details: { jobs: [] } }, { projectRoot: root });
    expect((await gate(state)).complete).toBe(true);
  });
});
