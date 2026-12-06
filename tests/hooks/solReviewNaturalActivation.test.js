// Sol review without retyping: plain-words activation on UserPromptSubmit, automatic retry after a failed
// preflight, automatic re-attach when the live task id changes (same ledger), owner STOP wins, duplicate
// delivery activates once. Integration (fake codex CLI on PATH), own mkdtemp per test, removed in afterEach.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const sol = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const mode = process.env.FAKE_CODEX_MODE || 'ok';
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === '--version') { console.log('codex 9.9'); process.exit(0); }
if (a[0] === 'exec' && a.includes('--help')) { console.log('--output-schema --sandbox'); process.exit(0); }
if (a[0] === 'login') { if (mode === 'not-logged-in') { console.error('Not logged in'); process.exit(1); } console.log('Logged in'); process.exit(0); }
if (a[0] === 'exec') {
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, (val('--output-schema') ? 'review' : 'probe') + '\\n');
  const schema = val('--output-schema');
  if (!schema) { console.log('OK'); process.exit(0); }
  const plan = fs.readFileSync(schema, 'utf8').includes('PHẢN BIỆN');
  fs.writeFileSync(val('-o'), JSON.stringify({ verdict: plan ? 'ĐỒNG Ý' : 'ĐẠT', grounds: ['g'], findings: [] }));
  process.exit(0);
}
process.exit(1);
`;

const SHIM = `#!/bin/bash
case "$1" in
  --version) echo 'codex 9.9'; exit 0 ;;
  login) if [ "\${FAKE_CODEX_MODE:-ok}" = not-logged-in ]; then echo 'Not logged in' >&2; exit 1; fi; echo 'Logged in'; exit 0 ;;
  exec) for x in "$@"; do [ "$x" = --help ] && { echo '--output-schema --sandbox'; exit 0; }; done ;;
esac
exec node "$(dirname "$0")/codex.js" "$@"
`;

let tmp; let saved; let SID; let n = 0;
beforeEach(() => {
  SID = `nl-${process.pid}-${++n}`;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solnl-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  // Preflight probes (--version, exec --help, login) are answered by a bash shim so a loaded
  // full-suite run cannot trip the 3s preflight budget on node start-up; review/probe exec goes to node.
  fs.writeFileSync(path.join(tmp, 'bin/codex.js'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'bin/codex'), SHIM, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  fs.mkdirSync(path.join(tmp, 'codexhome'));
  fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), '[models.unic-sol]\nx = 1\n');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.CODEX_HOME = path.join(tmp, 'codexhome');
  process.env.FAKE_CODEX_MODE = 'ok';
  process.env.FAKE_CODEX_LOG = path.join(tmp, 'codex.log');
  delete process.env.UKIT_HARNESS;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

const route = (obj) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', ...obj }));
};
const say = (text, extra = {}) => gate.runHook({
  projectRoot: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
  payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt: text, ...extra },
});
const probes = () => (fs.existsSync(process.env.FAKE_CODEX_LOG) ? fs.readFileSync(process.env.FAKE_CODEX_LOG, 'utf8').split('\n').filter((l) => l === 'probe').length : 0);
const solDir = () => path.join(tmp, '.ukit/storage/sol-review');
const NO_RETYPE = /gõ lại|retype \/ukit|type \/ukit/i;

describe('plain-words activation', () => {
  it('"nhờ Sol phản biện <goal>" activates like the slash command (goal = rest of the prompt)', async () => {
    const r = await say('nhờ Sol phản biện plan refactor billing');
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/sol-review ACTIVE/);
    expect(r.stdout).not.toMatch(/hookSpecificOutput/); // plain text: skill-router still runs in the chain
    const st = sol.readSolState(tmp, SID);
    expect(st.activeTaskId).toBe('pending');
    expect(st.tasks.pending.goal).toBe('plan refactor billing');
    expect(sol.takeTurnMarker(tmp, { sessionId: SID, prompt: 'nhờ Sol phản biện plan refactor billing' })).toMatchObject({ kind: 'activate', goal: 'plan refactor billing' });
  });
  it.each(['sol là gì?', 'sol review hoạt động ra sao', 'fix the bug in sol review gate', 'review the sol module', 'cho sol biết kết quả'])(
    'never triggers on a question or an unrelated mention: %s', async (text) => {
      const r = await say(text);
      expect(r).toEqual({ code: 0, stdout: '', stderr: '' });
      expect(fs.existsSync(solDir())).toBe(false);
      expect(probes()).toBe(0);
    });
  it('"cho Sol review" mid-task reviews the live task itself (no new task, router continues)', async () => {
    route({ taskInstanceId: 'T1' });
    const r = await say('cho Sol review');
    expect(r.stdout).toMatch(/sol-review ACTIVE/);
    const st = sol.readSolState(tmp, SID);
    expect(st.activeTaskId).toBe('T1');
    expect(sol.takeTurnMarker(tmp, { sessionId: SID, prompt: 'cho Sol review' })).toMatchObject({ kind: 'continue' });
  });
  it('a duplicate delivery of the same prompt in the same turn activates once', async () => {
    await say('dùng sol review: thêm validate email');
    const first = probes();
    expect(first).toBe(1);
    const again = await say('dùng sol review: thêm validate email');
    expect(again.stdout).toBe('');
    expect(probes()).toBe(first);
  });
  it('omp / Codex: Sol review is Claude-Code-only, the prompt passes untouched', async () => {
    expect((await say('cho Sol review thêm cache', { ukit_harness: 'omp' })).stdout).toBe('');
    expect(fs.existsSync(solDir())).toBe(false);
  });
});

describe('failed preflight: reported, retried automatically, never a retype', () => {
  it('codex login missing -> cause reported; the next owner turn retries by itself', async () => {
    process.env.FAKE_CODEX_MODE = 'not-logged-in';
    const r = await say('cho Sol review thêm cache cho API');
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/codex login/);
    expect(r.stdout).toMatch(/retries automatically/);
    // only negated mentions ("không cần gõ lại", "never ask … retype") may appear — never an instruction to retype
    expect(r.stdout.replace(/không cần gõ lại lệnh|never ask the owner to retype \/ukit:sol-review/g, '')).not.toMatch(NO_RETYPE);
    expect(sol.readSolState(tmp, SID)).toBeNull();
    expect(sol.readRetryIntent(tmp, SID)).toMatchObject({ goal: 'thêm cache cho API', attempts: 1 });
    process.env.FAKE_CODEX_MODE = 'ok';
    const r2 = await say('đã login rồi');
    expect(r2.stdout).toMatch(/sol-review ACTIVE — advisor mode\] \(automatic retry\)/);
    expect(sol.readSolState(tmp, SID).tasks.pending.goal).toBe('thêm cache cho API');
    expect(sol.readRetryIntent(tmp, SID)).toBeNull();
  });
  it('an owner STOP drops the automatic retry', async () => {
    process.env.FAKE_CODEX_MODE = 'not-logged-in';
    await say('cho Sol review thêm cache cho API');
    process.env.FAKE_CODEX_MODE = 'ok';
    expect((await say('dừng lại')).stdout).toBe('');
    expect(sol.readRetryIntent(tmp, SID)).toBeNull();
    expect(sol.readSolState(tmp, SID)).toBeNull();
  });
});

describe('automatic re-attach (no proposal, no question)', () => {
  const bindT1 = async () => {
    expect((await say('nhờ Sol phản biện thêm cache')).stdout).toMatch(/ACTIVE/);
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    route({ taskInstanceId: 'T1' });
  };
  it('the live task id changes -> runReview re-attaches and proceeds with the same ledger', async () => {
    await bindT1();
    const r1 = await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'plan v1' });
    expect(r1.verdict).toBe('ĐỒNG Ý');
    route({ taskInstanceId: 'T2' }); // new task id for the same goal (compact / re-route)
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    const r2 = await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'final' });
    expect(r2.status).not.toBe('failed');
    const st = sol.readSolState(tmp, SID);
    expect(st.activeTaskId).toBe('T2');
    expect(st.tasks.T1.supersededBy).toBe('T2');
    expect(st.tasks.T2.plan.verdict).toBe('ĐỒNG Ý'); // plan + ledger carried over
    expect(sol.taskGoals(st.tasks.T2).map((g) => g.text ?? g)).toContain('thêm cache');
    expect(sol.planApprovedFor(tmp, SID, 'T2')).toBe(true);
  });
  it('an owner STOP since the activation blocks the re-attach (nothing spawned)', async () => {
    await bindT1();
    route({ taskInstanceId: 'T2', ownerControl: { kind: 'stop', sessionId: SID, ts: Date.now() + 1000 } });
    const r = await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p', spawn: () => { throw new Error('must not spawn'); } });
    expect(r.status).toBe('failed');
    expect(r.reason).toMatch(/^task-mismatch: .*refused/);
    expect(sol.readSolState(tmp, SID).activeTaskId).toBe('T1');
  });
  it('an unbound activation binds itself to the verified live task at the edit gate', async () => {
    await say('nhờ Sol phản biện thêm cache');
    route({ taskInstanceId: 'T7' });
    const r = await gate.runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp }, payload: { hook_event_name: 'PreToolUse', session_id: SID, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/a.js') }, cwd: tmp } });
    expect(sol.readSolState(tmp, SID).activeTaskId).toBe('T7');
    expect(r.code ?? 0).toBe(0);
    expect(r.stdout || '').toBe('');
    expect(r.stdout).not.toMatch(NO_RETYPE);
  });
});
