// V5-09: end-to-end keep/lift of an owner STOP through the REAL router hook (skill-router.sh) and the real PreToolUse
// gate (owner-stop-gate.mjs: route-state marker OR mission journal). omp reuses the same hooks via its bridge; Codex has no hooks.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const CODING = 'Fix the bug in src/auth/login.js where the config merge crashes, then add regression tests and verify';
let root;
const route = (prompt, extra = {}) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: 'S1', prompt, ...extra }), encoding: 'utf8' });
const agent = (harness) => gate({ projectRoot: root, env: { UKIT_HARNESS: harness, UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { prompt: 'x' }, session_id: 'S1' } });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-keep-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  const dir = path.dirname(CATALOG);
  for (const f of ['route-catalog.mjs', 'lane-signals.mjs', 'publication-intent.mjs', 'execution-contracts.mjs']) fs.copyFileSync(path.join(dir, f), path.join(root, '.claude/ukit/index', f));
  route(CODING);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('owner STOP keep/lift through the real router + PreToolUse gate', () => {
  it('baseline: Agent dispatch allowed before STOP, denied after STOP (claude-code and omp)', async () => {
    for (const h of ['claude-code', 'omp']) expect((await agent(h)).code).toBe(0);
    route('STOP.');
    for (const h of ['claude-code', 'omp']) expect((await agent(h)).code, h).toBe(2);
  });
  for (const ack of ['ok', 'ừ', 'được', 'yes', '👍']) {
    it(`bare acknowledgement "${ack}" keeps the STOP`, async () => {
      route('STOP.');
      route(ack);
      expect((await agent('claude-code')).code).toBe(2);
    });
  }
  it('a question and a prohibition keep the STOP', async () => {
    route('STOP.');
    route('Did it stop?');
    expect((await agent('omp')).code).toBe(2);
    route('Do not touch src/auth/login.js');
    expect((await agent('omp')).code).toBe(2);
  });
  it('only an explicit resume order lifts the STOP; Agent allowed again', async () => {
    route('STOP.');
    route('ok');
    route('Do not edit anything');
    expect((await agent('claude-code')).code).toBe(2);
    route('Continue fixing the bug in src/auth/login.js and add the regression test');
    expect((await agent('claude-code')).code).toBe(0);
    expect((await agent('omp')).code).toBe(0);
  });
});
