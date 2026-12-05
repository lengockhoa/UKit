// v4 M6 consolidated JS path: verification-guard.mjs runs in-proc inside hook-chain-runner and must
// produce the same status+stdout as the verification-guard.sh wrapper (7 cases, unit).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vguard-step-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const UKIT = path.join(PROJ, '.claude/ukit');
const STATE = path.join(UKIT, 'skill-router-state.json');
const PROGRESS = path.join(UKIT, 'verification-progress.json');
const RUNNER = path.join(UKIT, 'runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
const run = (step, input) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:8`], { input, env, encoding: 'utf8' });
const mk = (cmd, tool = 'Bash') => JSON.stringify({ session_id: 's', tool_name: tool, tool_input: { command: cmd } });
const setState = (ts) => fs.writeFileSync(STATE, JSON.stringify({
  ts,
  fingerprint: 'fp',
  routeSummary: { policyMode: 'auto-run-targeted', primaryCommands: ['yarn vitest run tests/a.test.js'], fallbackCommands: [], preferredOrder: ['yarn vitest run tests/a.test.js'] },
}));

describe('verification-guard in-proc module step', () => {
  it.each([
    ['non-Bash tool with no command passes', 'fresh', JSON.stringify({ session_id: 's', tool_name: 'Read', tool_input: { file_path: 'x' } }), false],
    ['empty command passes', 'fresh', mk(''), false],
    ['non-verification command passes', 'fresh', mk('ls -la'), false],
    ['broad test command gets the targeted-first advisory', 'fresh', mk('yarn test'), true],
    ['targeted command passes', 'fresh', mk('yarn vitest run tests/other.test.js'), false],
    ['stale state passes', 'stale', mk('yarn test'), false],
  ])('%s — identical to the .sh wrapper', (_name, freshness, input, expectAdvice) => {
    const outs = ['verification-guard.sh', 'verification-guard.mjs'].map((step) => {
      fs.rmSync(PROGRESS, { force: true });
      setState(freshness === 'fresh' ? Date.now() : Date.now() - 3 * 3600 * 1000);
      return run(step, input);
    });
    expect(outs[1].status).toBe(outs[0].status);
    expect(outs[1].stdout).toBe(outs[0].stdout);
    expect(/ADVISORY: Run targeted verification first/.test(outs[1].stdout)).toBe(expectAdvice);
  });

  it('runHook returns the advisory and never writes fd 1', async () => {
    const { runHook } = await import(path.join(PROJ, '.claude/hooks/verification-guard.mjs'));
    fs.rmSync(PROGRESS, { force: true });
    setState(Date.now());
    const writes = [];
    const orig = fs.writeSync;
    fs.writeSync = (fd, ...rest) => { if (fd === 1) writes.push(rest[0]); return orig(fd, ...rest); };
    let out;
    try { out = await runHook({ payload: JSON.parse(mk('yarn test')), projectRoot: PROJ, env: {} }); } finally { fs.writeSync = orig; }
    expect(out.code).toBe(0);
    expect(out.stdout).toMatch(/ADVISORY: Run targeted verification first/);
    expect(writes).toEqual([]);
  });
});
