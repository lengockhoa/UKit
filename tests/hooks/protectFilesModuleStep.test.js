// v4 M6 consolidated JS path: protect-files.mjs (fail-closed) runs in-proc inside hook-chain-runner and must
// produce the same status+stdout+stderr as protect-files.sh (unit/integration, 17 cases incl. it.each expansion).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-protect-step-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const RUNNER = path.join(PROJ, '.claude/ukit/runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
delete env.UKIT_HOOK_CHAIN_RUNNER;
const run = (step, input) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:8`], { input, env, encoding: 'utf8' });
const edit = (filePath) => JSON.stringify({ session_id: 's', tool_name: 'Edit', tool_input: { file_path: filePath, old_string: 'a', new_string: 'b' } });

describe('protect-files in-proc module step — parity with the .sh', () => {
  it.each([
    ['plain source file passes', edit('src/a.js'), false],
    ['.env blocks', edit('/p/.env'), true],
    ['.env.staging blocks', edit('/p/.env.staging'), true],
    ['.env.example passes', edit('/p/.env.example'), false],
    ['.env.d.ts passes', edit('/p/src/.env.d.ts'), false],
    ['Yarn.LOCK passes (lockfiles are ordinary files in v4)', edit('/p/Yarn.LOCK'), false],
    ['ID_RSA blocks (ASCII case fold)', edit('/p/keys/ID_RSA'), true],
    ['.GIT/config blocks', edit('/p/.GIT/config'), true],
    ['node_modules component passes (v4)', edit('/p/node_modules/x/index.js'), false],
    ['backslash Windows path blocks', edit('C:\\p\\.git\\config'), true],
    ['.claude/settings.local.json blocks', edit('/p/.claude/settings.local.json'), true],
    ['.ukit/storage/security blocks', edit('/p/.ukit/storage/security/batch.json'), true],
    ['app.envrc is source, passes', edit('/p/app.envrc'), false],
    ['no file_path passes', JSON.stringify({ tool_name: 'Edit', tool_input: {} }), false],
  ])('%s', (_n, input, blocked) => {
    const sh = run('protect-files.sh', input);
    const mjs = run('protect-files.mjs', input);
    expect(mjs.status).toBe(sh.status);
    expect(mjs.stdout).toBe(sh.stdout);
    expect(sh.stdout.includes('"permissionDecision":"deny"')).toBe(blocked);
    // The stdout reason never leaks the path.
    expect(mjs.stdout).not.toMatch(/node_modules|settings\.local|\.env\b/);
  });
});

describe('protect-files runHook contract', () => {
  const load = () => import(path.join(PROJ, '.claude/hooks/protect-files.mjs'));

  it('chain marker turns a protected edit into ask + code 2; direct host is deny + code 0', async () => {
    const { runHook } = await load();
    const chained = await runHook({ payloadText: edit('/p/.env'), env: { UKIT_HOOK_CHAIN_RUNNER: '1' } });
    expect(chained.code).toBe(2);
    expect(chained.stdout).toContain('"permissionDecision":"ask"');
    const direct = await runHook({ payloadText: edit('/p/.env'), env: {} });
    expect(direct.code).toBe(0);
    expect(direct.stdout).toContain('"permissionDecision":"deny"');
  });

  it('truncated payload: complete file_path is judged normally, an incomplete one is refused deny', async () => {
    const { runHook } = await load();
    const complete = await runHook({ payloadText: '{"tool_input":{"file_path":"/p/src/a.js","old_string":"aaa', env: {} });
    expect(complete).toEqual({ code: 0, stdout: '', stderr: '' });
    const protectedCut = await runHook({ payloadText: '{"tool_input":{"file_path":"/p/.env","old_string":"aa', env: {} });
    expect(protectedCut.stdout).toContain('"permissionDecision":"deny"');
    const cut = await runHook({ payloadText: '{"tool_input":{"file_path":"/p/.en', env: {} });
    expect(cut.stdout).toContain('"permissionDecision":"deny"');
    expect(cut.stdout).toContain('could not be recovered');
  });

  it('an aborted step refuses fail-closed (code 2), never a silent allow', async () => {
    const { runHook } = await load();
    const ac = new AbortController();
    ac.abort();
    const out = await runHook({ payloadText: edit('src/a.js'), env: {}, signal: ac.signal });
    expect(out.code).toBe(2);
    expect(out.stdout).toContain('systemMessage');
  });

  it('non-JSON garbage has nothing to check and passes, like jq failing on the .sh path', async () => {
    const { runHook } = await load();
    expect(await runHook({ payloadText: 'not json', env: {} })).toEqual({ code: 0, stdout: '', stderr: '' });
  });
});
