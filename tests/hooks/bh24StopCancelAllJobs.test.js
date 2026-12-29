import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

const goal = { domain: 'scheduled-job', desiredState: 'absent', target: null, scope: 'session:s', completionSemantics: 'execute-and-verify' };
const proof = (role, sequence, target, extra = {}) => ({ success: true, sequence, toolUseId: `t${sequence}`, taskInstanceId: 'task', sessionKey: 'k',
  operation: { domain: 'scheduled-job', role, scope: 'session:s', target, complete: role === 'state', ...extra } });
const ledger = (jobsLeft, deleted) => ({ taskInstanceId: 'task', sessionKey: 'k', operationBank: Object.fromEntries([
  ...deleted.map((id, i) => [id, { mutation: proof('mutation', i + 1, id) }]),
  ['list', { state: proof('state', 9, null, { state: 'absent', presentTargets: jobsLeft }) }],
]) });

describe('cancelling every scheduled job', () => {
  it('completes once each tried job was deleted and the list is empty', () => {
    expect(operationEvidenceStatus(goal, ledger([], ['aaaaaaaa', 'bbbbbbbb'])).complete).toBe(true);
  });
  it('is not held open by a failed delete beside one that worked', () => {
    const l = ledger([], ['aaaaaaaa', 'bbbbbbbb']);
    l.operationBank.bbbbbbbb.mutation.success = false;
    expect(operationEvidenceStatus(goal, l).complete).toBe(true);
    l.operationBank.aaaaaaaa.mutation.success = false;
    expect(operationEvidenceStatus(goal, l).complete).toBe(false);
  });
  it('stays open while a job is left, or when nothing was deleted', () => {
    expect(operationEvidenceStatus(goal, ledger(['cccccccc'], ['aaaaaaaa'])).complete).toBe(false);
    expect(operationEvidenceStatus(goal, ledger([], [])).complete).toBe(false);
  });
});

const claude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude');

describe('a second cron order in the same session', () => {
  it('records its proofs under its own task and can finish', () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-cron-')));
    try {
      const root = path.join(base, 'proj');
      fs.mkdirSync(path.join(base, 'home'));
      fs.cpSync(claude, path.join(root, '.claude'), { recursive: true });
      const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), TMPDIR: base, CLAUDE_PROJECT_DIR: root };
      execFileSync('git', ['init', '-q'], { cwd: root, env });
      const settings = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8'));
      let n = 0;
      const hook = (event, payload) => (settings.hooks[event] ?? [])
        .filter((g) => !g.matcher || g.matcher === '.*' || new RegExp(`^(?:${g.matcher})$`).test(payload.tool_name ?? ''))
        .flatMap((g) => g.hooks)
        .map((h) => spawnSync('bash', ['-c', h.command], { cwd: root, env, encoding: 'utf8', timeout: (h.timeout ?? 30) * 1000,
          input: JSON.stringify({ hook_event_name: event, cwd: root, session_id: 's1', ...payload }) }).stdout.trim())
        .join('');
      const call = (name, input, response) => {
        const id = `toolu_${++n}`;
        hook('PreToolUse', { tool_name: name, tool_input: input, tool_use_id: id });
        hook('PostToolUse', { tool_name: name, tool_input: input, tool_use_id: id, tool_response: response });
      };
      for (const prompt of ['cancel the scheduled job abc12345', 'cancel the scheduled job def67890']) {
        const id = prompt.split(' ').pop();
        hook('UserPromptSubmit', { prompt });
        call('CronList', {}, { jobs: [{ id, cron: '*/5 * * * *', prompt: 'check', recurring: true }] });
        call('CronDelete', { id }, `Cancelled ${id}`);
        call('CronList', {}, { jobs: [] });
        expect(hook('Stop', { last_assistant_message: 'The job is cancelled.' })).not.toContain('"block"');
      }
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }, 120000);
});
