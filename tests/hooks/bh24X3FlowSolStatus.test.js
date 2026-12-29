import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as sol from '../../template_project/.claude/ukit/runtime/sol-review.mjs';

const RUNNER = fileURLToPath(new URL('../../template_project/.claude/ukit/runtime/sol-review.mjs', import.meta.url));
let root; beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solstatus-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const status = (jobs, extra = {}) => {
  const f = sol.solStateFile(root, 's1'); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-sol-review/1', sessionId: 's1', activeTaskId: 'T1', tasks: { T1: { goal: 'g', review: {}, jobs, ...extra } } }));
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: root, USERPROFILE: root, CLAUDE_CODE_SESSION_ID: 's1' };
  return JSON.parse(spawnSync(process.execPath, [RUNNER, 'status', '--root', root], { env, encoding: 'utf8', timeout: 30_000 }).stdout).reviewer;
};
const job = (pid) => ({ id: 'j1', phase: 'final', attempt: 1, status: 'running', pid, startedAt: new Date().toISOString() });
const deadPid = () => spawnSync(process.execPath, ['-e', '0']).pid;

it('status does not wait for a review whose process was killed', () => {
  expect(status([job(deadPid())])).toMatchObject({ state: 'failed', nextAction: expect.stringMatching(/run it again/) });
  expect(status([job(deadPid()), { id: 'j2', phase: 'final', status: 'done' }], { final: { verdict: 'ĐẠT' } }).state).toBe('done');
});
it('status still names a review that is running', () => {
  expect(status([job(process.pid)])).toMatchObject({ state: 'running', nextAction: expect.stringContaining('j1') });
});
