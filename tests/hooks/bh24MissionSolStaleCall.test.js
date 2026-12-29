import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as adv from '../../template_project/.claude/ukit/runtime/sol-advisor.mjs';
import * as sol from '../../template_project/.claude/ukit/runtime/sol-review.mjs';

const OLD = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
const SID = 'bh24-stale';
let root; let other; let ended;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-sol-'));
  // an unrelated program that now owns the pid a killed review left behind
  other = spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)'], { stdio: 'ignore' });
  ended = new Promise((r) => other.on('exit', (_code, signal) => r(signal)));
});
afterEach(async () => { other.kill('SIGKILL'); await ended; fs.rmSync(root, { recursive: true, force: true }); });

const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); };
const seedAdvisor = () => write(adv.advisorStateFile(root, SID), { sessionId: SID, idv: 2, advisor: { session: { findings: [], calls: [{ id: 'adv-old', status: 'running', pid: other.pid, at: OLD }] } } });
const seedReview = (pid) => write(sol.solStateFile(root, SID), { schema: 'ukit-sol-review/1', sessionId: SID, activeTaskId: 'T1', tasks: { T1: { goal: 'g', activatedAt: OLD, review: {}, jobs: [{ id: 'job-old', phase: 'plan', status: 'running', pid, startedAt: OLD }] } } });

describe('a "running" call older than its timeout', () => {
  it('does not make the advisor busy', async () => {
    seedAdvisor();
    const r = await adv.runAdvise({ projectRoot: root, sessionId: SID, question: 'q?', env: {}, ownerStop: async () => false, spawn: () => { throw new Error('spawn-reached'); } });
    expect(r.reason).toContain('spawn-reached');
  });

  it('does not keep the review task from moving to the next route, with or without a pid', () => {
    for (const pid of [null, other.pid]) {
      seedReview(pid);
      expect(sol.attachTask(root, { sessionId: SID, fromTaskId: 'T1', toTaskId: 'T2' })).toBe(true);
    }
  });

  it('is cancelled in the ledger without signalling the program that reused its pid', async () => {
    seedAdvisor();
    seedReview(other.pid);
    adv.cancelAdvisor(root, SID);
    expect(sol.cancelSession(root, SID, 'owner-stop').cancelled).toBeGreaterThan(0);
    other.kill('SIGKILL'); // had it been signalled before, that signal would be the one reported
    expect(await ended).toBe('SIGKILL');
  });

  it('stays running while the limit it started with has not passed, even if the config now allows less', async () => {
    const timeoutMs = 3 * 24 * 3600 * 1000;
    write(adv.advisorStateFile(root, SID), { sessionId: SID, idv: 2, advisor: { session: { findings: [], calls: [{ id: 'adv-long', status: 'running', pid: other.pid, at: OLD, timeoutMs }] } } });
    write(sol.solStateFile(root, SID), { schema: 'ukit-sol-review/1', sessionId: SID, activeTaskId: 'T1', tasks: { T1: { goal: 'g', activatedAt: OLD, review: {}, jobs: [{ id: 'job-long', phase: 'plan', status: 'running', pid: other.pid, startedAt: OLD, timeoutMs }] } } });
    const r = await adv.runAdvise({ projectRoot: root, sessionId: SID, question: 'q?', env: {}, ownerStop: async () => false, spawn: () => { throw new Error('spawn-reached'); } });
    expect(r.status).toBe('busy');
    expect(sol.attachTask(root, { sessionId: SID, fromTaskId: 'T1', toTaskId: 'T2' })).toBe(false);
  });
});
