// v4 M6 consolidated JS path: stale-spec-guard.mjs (fail-closed) and pre-edit-backup.mjs (advisory) run in-proc
// inside hook-chain-runner and must produce the same status+stdout as their .sh wrappers (unit/integration, 12 cases).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-safepatch-step-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
fs.mkdirSync(path.join(PROJ, '.ukit/storage'), { recursive: true });
fs.mkdirSync(path.join(PROJ, 'src'), { recursive: true });
fs.writeFileSync(path.join(PROJ, 'src/small.js'), 'const a = 1;\n');
const BIG = Array.from({ length: 900 }, (_, i) => `line ${i % 3 === 0 ? 'dup' : i}`).join('\n') + '\n';
fs.writeFileSync(path.join(PROJ, 'src/big.js'), BIG);
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const RUNNER = path.join(PROJ, '.claude/ukit/runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
delete env.UKIT_SAFE_PATCH_ADVISORY;
const run = (step, input, extraEnv = {}) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:11`], { input, env: { ...env, ...extraEnv }, encoding: 'utf8' });
const edit = (file, oldString, extra = {}) => JSON.stringify({ session_id: 's', tool_name: 'Edit', tool_input: { file_path: path.join(PROJ, file), old_string: oldString, new_string: 'X', ...extra } });
const backups = () => path.join(PROJ, '.ukit/storage/backups');

describe('stale-spec-guard in-proc module step', () => {
  const both = (input, extraEnv) => ['stale-spec-guard.sh', 'stale-spec-guard.mjs'].map((s) => run(s, input, extraEnv));
  it.each([
    ['low-risk file passes', edit('src/small.js', 'const a'), 0],
    ['large file exact match passes', edit('src/big.js', 'line 1\n'), 0],
    ['large file missing old_string blocks', edit('src/big.js', 'nope not here'), 2],
    ['large file ambiguous old_string blocks', edit('src/big.js', 'line dup'), 2],
    ['worktree-scoped path is skipped', edit('.worktrees/task-1/src/big.js', 'nope'), 0],
    ['malformed payload passes', '{not json', 0],
  ])('%s — identical to the .sh wrapper', (_n, input, status) => {
    const [sh, mjs] = both(input);
    expect(mjs.status).toBe(sh.status);
    expect(mjs.stdout).toBe(sh.stdout);
    expect(sh.status).toBe(status);
  });

  it('advisoryOnly downgrades the block identically', () => {
    const [sh, mjs] = both(edit('src/big.js', 'nope not here'), { UKIT_SAFE_PATCH_ADVISORY: '1' });
    expect(sh.status).toBe(0);
    expect(mjs.status).toBe(0);
    expect(mjs.stdout).toBe(sh.stdout);
  });

  it('runHook never writes fd 1 and a crash is announced, not a silent allow', async () => {
    const { runHook } = await import(path.join(PROJ, '.claude/hooks/stale-spec-guard.mjs'));
    const writes = [];
    const orig = fs.writeSync;
    fs.writeSync = (fd, ...rest) => { if (fd === 1) writes.push(rest[0]); return orig(fd, ...rest); };
    let blocked;
    try { blocked = await runHook({ payloadText: edit('src/big.js', 'nope not here'), projectRoot: PROJ, env: { CLAUDE_PROJECT_DIR: PROJ } }); } finally { fs.writeSync = orig; }
    expect(blocked.code).toBe(2);
    expect(blocked.stdout).toMatch(/systemMessage/);
    expect(writes).toEqual([]);
  });
});

describe('pre-edit-backup in-proc module step', () => {
  const runFresh = (step, input) => { fs.rmSync(backups(), { recursive: true, force: true }); const r = run(step, input); return { ...r, made: fs.existsSync(backups()) }; };
  it.each([
    ['risky (large) file is backed up', edit('src/big.js', 'line 1\n'), true],
    ['low-risk file is not backed up', edit('src/small.js', 'const a'), false],
    ['new file is not backed up', edit('src/new.js', 'x'), false],
  ])('%s — identical to the .sh wrapper', (_n, input, made) => {
    const sh = runFresh('pre-edit-backup.sh', input);
    const mjs = runFresh('pre-edit-backup.mjs', input);
    expect(mjs.status).toBe(sh.status);
    expect(mjs.stdout).toBe(sh.stdout);
    expect(sh.status).toBe(0);
    expect(sh.made).toBe(made);
    expect(mjs.made).toBe(made);
  });

  it('the backup bytes and manifest row match the original file', () => {
    fs.rmSync(backups(), { recursive: true, force: true });
    const r = run('pre-edit-backup.mjs', edit('src/big.js', 'line 1\n'));
    const rel = /backup=(\S+)/.exec(r.stdout)?.[1];
    expect(rel).toBeTruthy();
    expect(fs.readFileSync(path.join(PROJ, rel), 'utf8')).toBe(BIG);
    const day = fs.readdirSync(backups())[0];
    const row = JSON.parse(fs.readFileSync(path.join(backups(), day, 'manifest.jsonl'), 'utf8').trim());
    expect(row).toMatchObject({ event: 'pre-edit', file: 'src/big.js', tool: 'Edit' });
  });
});
