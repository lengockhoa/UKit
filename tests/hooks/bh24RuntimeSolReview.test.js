import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as sol from '../../template_project/.claude/ukit/runtime/sol-review.mjs';

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-sol-review-'));
  execFileSync('git', ['init', '-q'], { cwd: tmp });
  const routes = path.join(tmp, '.ukit/storage/cache/route-state');
  fs.mkdirSync(routes, { recursive: true });
  fs.writeFileSync(path.join(routes, 's1.json'), JSON.stringify({ sessionId: 's1', taskInstanceId: 'T1', engine: 'claude' }));
  sol.writeActivation(tmp, { sessionId: 's1', goal: 'fix parser' });
  sol.bindActivation(tmp, { sessionId: 's1', taskInstanceId: 'T1' });
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('sol-review cancel and Codex thread identity', () => {
  it('a reviewer killed by cancel reports cancelled, not a failed round', async () => {
    const spawn = () => {
      const child = new EventEmitter();
      child.pid = null; child.kill = () => {}; child.stderr = new EventEmitter(); child.stdin = new EventEmitter();
      // the cancel lands while the reviewer runs; its exit (signal, no code) arrives before the next poll
      child.stdin.end = () => setImmediate(() => { sol.cancelSession(tmp, 's1'); child.emit('close', null); });
      return child;
    };
    const result = await sol.runReview({ projectRoot: tmp, sessionId: 's1', phase: 'plan', planText: 'plan A', spawn });
    expect(result.status).toBe('cancelled');
    const task = sol.readSolState(tmp, 's1').tasks.T1;
    expect(task.jobs[0].status).toBe('cancelled');
    expect(task.review.plan.failStreak || 0).toBe(0);
  });

  it('a Codex thread inside a Claude shell is not attributed to the Claude session', () => {
    const claude = { CLAUDE_CODE_SESSION_ID: 'c1' };
    expect(sol.hostIdentity({ ...claude, CODEX_THREAD_ID: 't' })).toBeNull();
    expect(sol.hostIdentity({ ...claude, CODEX_SANDBOX: 'seatbelt' })).toBeNull();
    expect(sol.hostIdentity({ ...claude, CODEX_THREAD_ID: 't', CODEX_SESSION_ID: 'x' })).toEqual({ id: 'x', engine: 'codex' });
    expect(sol.hostIdentity({ ...claude, CODEX_THREAD_ID: 't', UKIT_HARNESS: 'claude-code' })).toEqual({ id: 'c1', engine: 'claude' });
    expect(sol.adapterCapabilities({ ...claude, CLAUDECODE: '1', CODEX_THREAD_ID: 't' }).engine).toBe('codex');
  });
});

describe('plan/final refused because both hosts left their markers', () => {
  const cli = path.resolve('template_project/.claude/ukit/runtime/sol-review.mjs');
  const refusal = (args) => {
    const env = { PATH: process.env.PATH, HOME: tmp, USERPROFILE: tmp, CLAUDE_CODE_SESSION_ID: 'c1', CODEX_THREAD_ID: 't1' };
    const r = spawnSync(process.execPath, [cli, ...args, '--root', tmp], { env, encoding: 'utf8', timeout: 20_000 });
    return JSON.parse(r.stdout.trim());
  };

  it.each([['plan', '--session', 'c1'], ['final', '--session', 'c1'], ['plan'], ['final']])('says what to do: %s %s %s', (...args) => {
    expect(refusal(args.filter(Boolean)).reason).toContain('set UKIT_HARNESS=claude-code for a Claude started inside a Codex shell');
  });
});
