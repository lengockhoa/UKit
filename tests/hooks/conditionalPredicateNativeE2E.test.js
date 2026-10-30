import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { evidencePromptKey } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Native chain: real router hook -> REAL shell result (fake `yarn` on PATH) -> record-execution.sh
// receipt -> real completion-gate.sh Stop. No hand-built tool_response, no hand-built contract.
const TEMPLATE = path.resolve('template_project/.claude');
const PROMPT = 'Verify the candidate. If yarn test passes, publish to npm.';
let root; let bin;

const env = () => ({ ...process.env, CLAUDE_PROJECT_DIR: root, PATH: `${bin}:${process.env.PATH}` });
const hook = (name, input) => spawnSync('bash', [path.join(root, '.claude/hooks', name)], {
  cwd: root, env: env(), input: JSON.stringify(input), encoding: 'utf8', timeout: 60000 });
const stop = (sid) => {
  fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
  const out = hook('completion-gate.sh', { session_id: sid, hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim();
  return out ? JSON.parse(out) : {};
};
const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
// Run a real shell command; return what the host would report to PostToolUse.
const shell = (command) => {
  const r = spawnSync('bash', ['-c', command], { cwd: root, env: env(), encoding: 'utf8' });
  return { exit_code: r.status, stdout: r.stdout, stderr: r.stderr };
};
const record = (sid, command, extraInput = {}, response = shell(command)) => hook('record-execution.sh', {
  session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Bash',
  tool_input: { command, ...extraInput }, tool_response: response });
const message = (r) => JSON.stringify(r);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-predicate-e2e-'));
  bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-predicate-bin-'));
  fs.writeFileSync(path.join(bin, 'yarn'), '#!/bin/sh\nif [ "$YARN_FAIL" = 1 ] || [ -f "$CLAUDE_PROJECT_DIR/.yarn-fail" ]; then echo failing; exit 1; fi\necho passing; exit 0\n', { mode: 0o755 });
  fs.cpSync(TEMPLATE, path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/a.js'), 'export default 1;\n');
  fs.writeFileSync(path.join(root, '.gitignore'), '.claude/\n.ukit/\n.yarn-fail\n');
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
  git('init', '-q'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'candidate');
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(bin, { recursive: true, force: true }); });

describe('native predicate chain: shell result -> receipt -> activation -> Stop', () => {
  it('routes the prompt with a pending, unauthorized obligation and blocks Stop before any predicate', () => {
    hook('skill-router.sh', { session_id: 'E1', prompt: PROMPT });
    const obligation = state().routeSummary.executionContract.conditionalObligations;
    expect(obligation).toEqual([expect.objectContaining({ category: 'publication', activation: 'pending', authorization: 'not-evaluated' })]);
    expect(message(stop('E1'))).toContain('conditional obligation unresolved');
  });
  it('PASS: real exit 0 activates publication debt only; authorization stays separate; owner prompt is unchanged', () => {
    hook('skill-router.sh', { session_id: 'E1', prompt: PROMPT });
    const before = JSON.stringify(state().routingContext);
    const keyBefore = evidencePromptKey(state());
    record('E1', 'yarn test');
    const out = stop('E1');
    expect(out.decision === 'block' || out.continue === false).toBe(true);
    expect(message(out)).toMatch(/release-publication/);
    expect(message(out)).not.toContain('conditional obligation unresolved');
    expect(state().routeSummary.executionContract.conditionalObligations[0].authorization).toBe('not-evaluated');
    expect(JSON.stringify(state().routingContext)).toBe(before);
    expect(state().routingContext.lastExplicitUserPromptText).toBe(PROMPT);
    expect(evidencePromptKey(state())).toBe(keyBefore);
  });
  it('FAIL: real exit 1 leaves the untaken publication branch with no debt', () => {
    hook('skill-router.sh', { session_id: 'E1', prompt: PROMPT });
    fs.writeFileSync(path.join(root, '.yarn-fail'), '1');
    record('E1', 'yarn test');
    const out = stop('E1');
    expect(message(out)).not.toMatch(/release-publication|conditional obligation unresolved/);
  });
  it.each([
    ['masked exit (pipeline)', (sid) => record(sid, 'yarn test | tail -1')],
    ['missing exit status', (sid) => record(sid, 'yarn test', {}, { stdout: 'passing' })],
    ['background receipt', (sid) => record(sid, 'yarn test', { run_in_background: true }, { backgroundTaskId: 'bg-1', stdout: 'started' })],
    ['unrelated command', (sid) => record(sid, 'yarn test:unit')],
    ['foreign session receipt', () => record('OTHER', 'yarn test')],
    ['stale workspace', (sid) => { record(sid, 'yarn test'); fs.writeFileSync(path.join(root, 'src/a.js'), 'changed'); }],
    ['untracked drift', (sid) => { record(sid, 'yarn test'); fs.writeFileSync(path.join(root, 'new.js'), 'x'); }],
  ])('%s never activates the consequence', (_name, act) => {
    hook('skill-router.sh', { session_id: 'E1', prompt: PROMPT });
    act('E1');
    const out = stop('E1');
    // The terminal blocked outcome no longer emits the host continue:false control.
    expect(out.decision === 'block' || (out.outcome === 'blocked' && out.complete === false)).toBe(true);
    expect(message(out)).toContain('conditional obligation unresolved');
    expect(message(out)).not.toMatch(/npm view/);
  });
});
