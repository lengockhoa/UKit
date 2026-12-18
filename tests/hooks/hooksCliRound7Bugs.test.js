import { describe, it, expect, afterAll, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const tmps = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r7-')); tmps.push(d); return d; };
afterAll(() => { for (const d of tmps) fs.rmSync(d, { recursive: true, force: true }); });

const load = (name) => import(pathToFileURL(path.join(HOOKS, name)).href);

describe('protect-files.mjs: directory components match case-insensitively', () => {
  const run = (file) => {
    const dir = mk();
    const r = spawnSync('node', [path.join(ROOT, 'tests', 'helpers', 'hook-cli', 'protect-files.mjs')], {
      input: JSON.stringify({ tool_input: { file_path: file } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: dir },
      encoding: 'utf8',
    });
    return r.stdout;
  };
  it.each(['sub/.GIT/config', 'x/.SSH/id_ed25519', '.CLAUDE/settings.local.json', '.Ukit/Storage/Security/allowlist.json'])(
    'blocks %s', (p) => { expect(run(p)).toContain('"permissionDecision":"deny"'); });
  it('still allows ordinary files', () => { expect(run('src/app.js')).toBe(''); expect(run('x/Node_Modules/pkg/index.js')).toBe(''); });
});

describe('block-dangerous.mjs: blank runs between words', () => {
  const verdict = async (command) => {
    const { runHook } = await load('block-dangerous.mjs');
    const r = await runHook({ payload: { tool_input: { command } }, env: {}, projectRoot: mk() });
    return /permissionDecision/.test(r.stdout);
  };
  it.each(['git  reset  --hard', 'git\treset --hard HEAD', 'git  push  -f', 'git push  origin  main --force', 'git  clean  -fd'])(
    'blocks %j', async (c) => { expect(await verdict(c)).toBe(true); });
  it('allows a harmless double-space command', async () => { expect(await verdict('git  status')).toBe(false); });
});

describe('auto-allow-bash: minted rule is the real binary', () => {
  const mint = (command) => {
    const dir = mk();
    spawnSync('node', [path.join(ROOT, 'tests', 'helpers', 'hook-cli', 'auto-allow-bash.mjs')], {
      input: JSON.stringify({ tool_input: { command } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: dir },
      encoding: 'utf8',
    });
    try { return JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'settings.local.json'), 'utf8')).permissions.allow; } catch { return []; }
  };
  it('does not mint Bash(/usr/bin/env:*) (allows any command through env)', () => {
    expect(mint('/usr/bin/env ls -la')).toEqual(['Bash(ls:*)']);
  });
  it('does not mint a file-descriptor prefix as a binary', () => {
    expect(mint('2>&1 ls')).toEqual([]);
  });
});

describe('delegation-gate.mjs: Bash source-mutation scan', () => {
  const ctx = { projectRoot: '/proj', cwd: '/proj' };
  const targets = async (c) => (await load('delegation-gate.mjs')).scanBashMutations(c, ctx).map((h) => h.target);
  it('sees through `sudo -u USER tee`', async () => { expect(await targets('sudo -u bob tee src/a.js')).toEqual(['src/a.js']); });
  it('sees through `env -u VAR cp`', async () => { expect(await targets('env -u FOO cp x src/a.js')).toEqual(['src/a.js']); });
  it('reads the `cp -t DIR` destination', async () => { expect(await targets('cp -t src a.txt b.txt')).toEqual(['src']); });
  it('reads `--target-directory=DIR`', async () => { expect(await targets('mv --target-directory=src a b')).toEqual(['src']); });
  it('keeps a backslash-escaped space inside the redirect target', async () => { expect(await targets('echo x > src/a\\ b.js')).toEqual(['src/a b.js']); });
  it('still ignores exempt targets', async () => { expect(await targets('cp -t docs a b')).toEqual([]); });
});

describe('ukit mission: unknown subcommand', () => {
  it('is a usage error even when no mission exists yet', async () => {
    const { runMission } = await import(pathToFileURL(path.join(ROOT, 'src/cli/commands/mission.js')).href);
    const lines = [];
    const prev = process.exitCode;
    await runMission({ projectRoot: mk(), argv: ['captur', 'do the thing'], log: (l) => lines.push(l) });
    const code = process.exitCode;
    process.exitCode = prev;
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('Usage: ukit mission');
  });
  it('status with no mission still exits 0', async () => {
    const { runMission } = await import(pathToFileURL(path.join(ROOT, 'src/cli/commands/mission.js')).href);
    const prev = process.exitCode;
    process.exitCode = undefined;
    await runMission({ projectRoot: mk(), argv: ['status'], log: () => {} });
    const code = process.exitCode;
    process.exitCode = prev;
    expect(code).toBeUndefined();
  });
});

describe('ukit feedback: --target=<file> form', () => {
  it('records the target instead of rejecting it as an unknown flag', async () => {
    const { runFeedback } = await import(pathToFileURL(path.join(ROOT, 'src/cli/commands/feedback.js')).href);
    const dir = mk();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const prev = process.exitCode;
    try {
      await runFeedback({ projectRoot: dir, argv: ['wrong route', '--target=src/a.js'], config: { observability: { stage: 'off' } } });
      expect(process.exitCode).toBeUndefined();
    } finally { log.mockRestore(); err.mockRestore(); process.exitCode = prev; }
    const file = path.join(dir, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
    const rec = JSON.parse(fs.readFileSync(file, 'utf8').trim());
    expect(rec.targetFile).toBe('src/a.js');
    expect(rec.text).toBe('wrong route');
  });
});
