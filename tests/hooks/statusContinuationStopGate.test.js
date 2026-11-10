import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

const TEMPLATE = path.resolve('template_project/.claude');
const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
const STATUS = 'Check /tmp/final5.exit and /tmp/final5.out (full vitest suite); then give the final report';
let root;

const run = (hook, input) => spawnSync('bash', [path.join(root, '.claude/hooks', hook)], {
  cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8', timeout: 60000 });
const route = (sid, extra) => run('skill-router.sh', { session_id: sid, ...extra });
// The Stop coordinator debounces rapid repeats per session; clear only that file between probes.
const stop = (sid) => {
  fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
  const out = run('completion-gate.sh', { session_id: sid, hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim();
  return out ? JSON.parse(out) : {};
};
const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-status-stop-'));
  fs.cpSync(TEMPLATE, path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: root });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('real router + Stop hook: status request vs implementation (log chain)', () => {
  it('owner-approval reminder does not inherit verification debt from the prior lane', () => {
    route('S1', { prompt: 'Verify the candidate with yarn vitest run tests/a.test.js' });
    expect(stop('S1').decision).toBe('block');
    route('S1', { prompt: 'One-shot reminder only: full-verifier allowance remains0. Read /tmp/checkpoint.json. Do NOT auto-run verifier/publish, spawn agents, mutate candidate or repeat research. State waiting on allowance and leave work unchanged. This reminder is not authorization.' });
    expect(state().routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(state().routeSummary.executionContract.completionEvidence).not.toContain('verification-evidence');
    const released = stop('S1');
    expect(released.decision).toBeUndefined();
    expect(JSON.stringify(released)).not.toMatch(/missing verification-evidence|operation-verification/);
  });
  it('implementation blocks Stop; a status request after it is released with no fake write', () => {
    route('S1', { prompt: CODING });
    expect(stop('S1').decision).toBe('block');
    const impl = state().taskInstanceId;
    route('S1', { prompt: STATUS });
    expect(state().taskInstanceId).not.toBe(impl);
    expect(state().routeSummary.executionContract).toMatchObject({ taskKind: 'READ_ONLY', completionEvidence: [] });
    const released = stop('S1');
    expect(released.decision).toBeUndefined();
    expect(JSON.stringify(released)).not.toMatch(/write-evidence|operation-verification|no completion contract/);
  });
  it('a read during the status turn does not resurrect write debt; "continue" restores the implementation obligation', () => {
    route('S1', { prompt: CODING });
    const impl = state().taskInstanceId;
    route('S1', { prompt: STATUS });
    route('S1', { tool_name: 'Read', tool_input: { file_path: '/tmp/final5.out' } });
    expect(stop('S1').decision).toBeUndefined();
    route('S1', { prompt: 'continue' });
    expect(state().taskInstanceId).toBe(impl);
    const blocked = stop('S1');
    expect(blocked.decision).toBe('block');
    expect(blocked.reason).toMatch(/write-evidence, verification-evidence/);
  });
  it('a bare acknowledgement after a status turn stays read-only', () => {
    route('S1', { prompt: CODING });
    route('S1', { prompt: STATUS });
    route('S1', { prompt: 'ok' });
    // 3.4.82: an acknowledgement is a social turn — it carries no contract of its own (none routed, or the
    // status turn's empty one) and the implementation contract parked by the status turn stays parked.
    expect(state().routeSummary?.executionContract?.completionEvidence ?? []).toEqual([]);
    expect(state().suspendedContract?.routeSummary?.executionContract?.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(stop('S1').decision).toBeUndefined();
    // ...and it is not lost: an explicit continuation re-arms it.
    route('S1', { prompt: 'continue' });
    expect(stop('S1').decision).toBe('block');
  });
  it('a request that mixes status wording with a change order stays fail-closed', () => {
    route('S2', { prompt: 'Check the suite output and fix the bug in src/auth/login.js' });
    expect(state().routeSummary.executionContract.statusReport).toBeUndefined();
    expect(stop('S2').decision).toBe('block');
  });
  it('sessions are isolated: S1 status release does not relax S2 implementation', () => {
    route('S2', { prompt: CODING });
    route('S1', { prompt: STATUS });
    route('S2', { tool_name: 'Read', tool_input: { file_path: 'src/auth/login.js' } });
    expect(stop('S2').decision).toBe('block');
  });
});
