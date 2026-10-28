import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

// Native chain (real router + record-execution + completion-gate): an owner hands over a long implementation task, then adds
// acceptance criteria in the same session. The follow-up ("Thêm ... test ... Kiểm tra PASS/FAIL") must route as
// implementation, own its own debt, never inherit the prior task's write/verification receipts, and never complete early.
const TEMPLATE = path.resolve('template_project/.claude');
const LONG = 'Implement the conditional predicate resolver in src/resolver.js, then add regression tests and verify with yarn test.';
const FOLLOW_UP = 'Bổ sung hai acceptance checks cho resolver:\n1. Bảo toàn prompt gốc.\n2. Bắt buộc thêm native E2E test. Kiểm tra PASS/FAIL, masked exit.\n\nTiếp tục nhiệm vụ hiện tại, không mở review vòng mới.';
let root; let bin;

const env = () => ({ ...process.env, CLAUDE_PROJECT_DIR: root, PATH: `${bin}:${process.env.PATH}` });
const hook = (name, input) => spawnSync('bash', [path.join(root, '.claude/hooks', name)], { cwd: root, env: env(), input: JSON.stringify(input), encoding: 'utf8', timeout: 60000 });
const route = (sid, prompt) => hook('skill-router.sh', { session_id: sid, prompt });
const stop = (sid) => {
  fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
  const out = hook('completion-gate.sh', { session_id: sid, hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim();
  return out ? JSON.parse(out) : {};
};
const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
const blocked = (out) => out.decision === 'block' || out.continue === false;
const write = (sid, file) => {
  fs.writeFileSync(path.join(root, file), `export default ${Date.now()};\n`);
  hook('record-execution.sh', { session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(root, file) }, tool_response: 'ok' });
};
const verify = (sid, command = 'yarn test') => {
  const r = spawnSync('bash', ['-c', command], { cwd: root, env: env(), encoding: 'utf8' });
  hook('record-execution.sh', { session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { exit_code: r.status, stdout: r.stdout } });
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-followup-'));
  bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-followup-bin-'));
  fs.writeFileSync(path.join(bin, 'yarn'), '#!/bin/sh\necho passing\nexit 0\n', { mode: 0o755 });
  fs.cpSync(TEMPLATE, path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, '.gitignore'), '.claude/\n.ukit/\n');
  execFileSync('git', ['init', '-q'], { cwd: root });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(bin, { recursive: true, force: true }); });

describe('owner follow-up acceptance criteria during a long implementation task', () => {
  it('routes the follow-up as implementation under its own task and does not complete on the prior task evidence', () => {
    route('F1', LONG);
    const first = state();
    expect(first.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    write('F1', 'src/resolver.js');
    verify('F1');
    expect(blocked(stop('F1'))).toBe(false); // the original task has its own write + verification: complete

    route('F1', FOLLOW_UP);
    const second = state();
    expect(second.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(second.routeSummary.executionContract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(second.routingContext.lastExplicitUserPromptText).toBe(FOLLOW_UP);

    const early = stop('F1');
    expect(blocked(early)).toBe(true);
    expect(JSON.stringify(early)).toMatch(/write-evidence|verification-evidence/);
    verify('F1');
    expect(blocked(stop('F1'))).toBe(true); // verification alone, without a write for THIS task, is still incomplete
    write('F1', 'tests-resolver.js');
    verify('F1');
    expect(blocked(stop('F1'))).toBe(false);
    expect(state().routingContext.lastExplicitUserPromptText).toBe(FOLLOW_UP);
  });
  it('a pure verification clause stays read-only, so a status check never invents write debt', () => {
    route('F2', 'Kiểm tra PASS/FAIL của yarn test và báo cáo.');
    expect(state().routeSummary.executionContract.completionEvidence).not.toContain('write-evidence');
  });
});
