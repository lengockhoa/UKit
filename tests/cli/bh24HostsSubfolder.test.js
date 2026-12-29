import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { installedRoot, typedPath } from '../../src/core/projectRoot.js';

const bin = fileURLToPath(new URL('../../bin/ukit', import.meta.url));

const dirs = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function project() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-sub-')));
  dirs.push(root);
  const proj = path.join(root, 'proj');
  await fs.mkdir(path.join(proj, '.claude/ukit/runtime'), { recursive: true });
  await fs.mkdir(path.join(proj, 'pkg/app'), { recursive: true });
  await fs.writeFile(path.join(proj, 'pkg/app/a.js'), '');
  return { home: path.join(root, 'home'), proj, sub: path.join(proj, 'pkg/app') };
}

describe('state commands run from a subfolder', () => {
  it('uses the installed project above the folder', async () => {
    const { home, proj, sub } = await project();
    expect(installedRoot(sub, { homeDir: home })).toBe(proj);
    expect(installedRoot(proj, { homeDir: home })).toBe(proj);
  });

  it('lets a nested install, a submodule and a worktree keep their own root', async () => {
    const { home, proj } = await project();
    const nested = path.join(proj, 'nested');
    await fs.mkdir(path.join(nested, '.claude/ukit/index'), { recursive: true });
    await fs.mkdir(path.join(nested, 'deep'));
    expect(installedRoot(path.join(nested, 'deep'), { homeDir: home })).toBe(nested);
    const module = path.join(proj, 'module');
    await fs.mkdir(path.join(module, 'deep'), { recursive: true });
    await fs.writeFile(path.join(module, '.git'), 'gitdir: ../x\n');
    expect(installedRoot(path.join(module, 'deep'), { homeDir: home })).toBe(path.join(module, 'deep'));
  });

  it('never treats HOME as a project', async () => {
    const { proj, sub } = await project();
    expect(installedRoot(sub, { homeDir: proj })).toBe(sub);
  });

  it('reads a typed path against the folder it was typed in', async () => {
    const { proj, sub } = await project();
    expect(typedPath('a.js', sub, proj)).toBe('pkg/app/a.js');
    expect(typedPath('..', sub, proj)).toBe('pkg');
    expect(typedPath('a.js', proj, proj)).toBe('a.js');
    expect(typedPath(undefined, sub, proj)).toBe(undefined);
  });
});

// The real CLI entry, typed in a subfolder of the installed project.
async function cli() {
  const { home, proj, sub } = await project();
  await fs.mkdir(home, { recursive: true });
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, 'codex'),
    XDG_CONFIG_HOME: path.join(home, 'xdg'), PI_CODING_AGENT_DIR: path.join(home, 'omp'), UKIT_CODEX_PLUGIN: 'off',
  };
  delete env.CLAUDE_PROJECT_DIR;
  const run = (...args) => {
    const result = spawnSync(process.execPath, [bin, ...args], { cwd: sub, env, encoding: 'utf8', timeout: 60000 });
    return { status: result.status, out: result.stdout + result.stderr };
  };
  run.env = env;
  return { proj, sub, run };
}

describe('file arguments and runs stay in the typed folder', () => {
  it('runs verify --run there, so a failing package test is not recorded as passed', async () => {
    const { proj, sub, run } = await cli();
    await fs.writeFile(path.join(proj, 'check.js'), 'console.log("Tests 9 passed (ROOT)")');
    await fs.writeFile(path.join(sub, 'check.js'), 'console.log("Tests 1 failed (SUB)"); process.exit(1)');
    await fs.writeFile(path.join(sub, 'good.js'), 'console.log("Tests 3 passed (SUB)")');
    expect(run('mission', 'capture', '- add a footer to a.js').status).toBe(0);
    const failed = run('mission', 'verify', 'all', 'test', 'node check.js', '--run');
    expect(failed.status).toBe(1);
    expect(failed.out).toContain('Tests 1 failed (SUB)');
    expect(run('mission', 'verify', 'all', 'test', 'node good.js', '--run', '--files', 'a.js').status).toBe(0);
  });

  it('finds a file typed after a flag, and keeps a flag value as typed', async () => {
    const { proj, sub, run } = await cli();
    await fs.mkdir(path.join(sub, 'auth'));
    await fs.writeFile(path.join(proj, 'only.js'), 'export const rootOnly = 1;\n');
    await fs.writeFile(path.join(sub, 'only.js'), 'export function subOnly() {}\n');
    await fs.writeFile(path.join(sub, 'inner.js'), 'export const inner = 1;\n');
    expect(run('code', 'peek', '--json', 'inner.js').status).toBe(0);
    expect(run('code', 'peek', '--lines', '1-1', 'inner.js').status).toBe(0);
    expect(run('code', 'impact', '--depth', '1', '--json', 'only.js').status).toBe(0);
    const recon = run('intel', 'recon', 'only.js', '--question', 'auth');
    expect(recon.out).toContain('pkg/app/only.js');
    expect(recon.out).not.toContain('pkg/app/auth');
  });

  it('reads a mission file argument behind --session', async () => {
    const { sub, run } = await cli();
    await fs.writeFile(path.join(sub, 'plan.json'), '{}');
    expect(run('mission', '--session', 'X', 'capture', '- add a footer to a.js').status).toBe(0);
    expect(run('mission', '--session', 'X', 'plan', 'set', 'plan.json').out).not.toContain('cannot read');
  });
});

describe('a passing run proves only the folder it ran in', () => {
  const items = '- add a footer to a.js\n- add a header to a.js';
  const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, timeout: 30000 });

  it('does not rest a subfolder receipt on the root --run of the same words', async () => {
    const { proj, sub, run } = await cli();
    await fs.writeFile(path.join(proj, 'check.js'), 'console.log("Tests 9 passed (ROOT)")');
    await fs.writeFile(path.join(sub, 'check.js'), 'console.log("Tests 1 failed (SUB)"); process.exit(1)');
    git(proj, 'init', '-q');
    git(proj, 'add', '-A');
    git(proj, 'commit', '-qm', 'x');
    const atRoot = (...args) => {
      const result = spawnSync(process.execPath, [bin, 'mission', ...args], { cwd: proj, env: run.env, encoding: 'utf8', timeout: 60000 });
      return { status: result.status, out: result.stdout + result.stderr };
    };
    expect(atRoot('capture', items).status).toBe(0);
    expect(atRoot('verify', 'AC-1', 'test', 'node check.js', '--run').status).toBe(0);
    run('mission', 'verify', 'AC-2', 'receipt', 'node check.js');
    expect(run('mission', 'close-check').status).not.toBe(0);
    expect(atRoot('verify', 'AC-2', 'receipt', 'node check.js').status).toBe(0);
    expect(atRoot('close-check').status).toBe(0);
  });

  it.each(['root', 'sub'])('takes a recorded host run from the %s only there, without --run', async (where) => {
    const { proj, sub, run } = await cli();
    expect(run('mission', 'capture', items).status).toBe(0);
    const ledger = new URL('../../template_project/.claude/ukit/runtime/execution-ledger.mjs', import.meta.url).href;
    const input = {
      projectRoot: proj,
      payload: { session_id: 'S1', tool_use_id: 't1', tool_name: 'Bash', cwd: where === 'sub' ? sub : proj,
        tool_input: { command: 'npm test' }, tool_response: { stdout: 'Tests 1 passed', exitCode: 0 } },
    };
    const recorded = spawnSync(process.execPath, ['--input-type=module', '-e',
      `const m = await import(${JSON.stringify(ledger)}); await m.recordExecutionReceipt(${JSON.stringify(input)});`,
    ], { cwd: proj, env: run.env, encoding: 'utf8', timeout: 60000 });
    expect(recorded.status).toBe(0);
    const verify = (cwd) => spawnSync(process.execPath, [bin, 'mission', 'verify', 'AC-1', 'test', 'npm test'], { cwd, env: run.env, encoding: 'utf8', timeout: 60000 }).status;
    expect(verify(where === 'sub' ? proj : sub)).not.toBe(0);
    expect(verify(where === 'sub' ? sub : proj)).toBe(0);
  });
});

describe('a project below the git top level', () => {
  it('counts a host run at the project root as a root run', async () => {
    const { proj, run } = await cli();
    expect(spawnSync('git', ['init', '-q'], { cwd: path.dirname(proj), timeout: 30000 }).status).toBe(0);
    const at = (...args) => spawnSync(process.execPath, args, { cwd: proj, env: run.env, encoding: 'utf8', timeout: 60000 });
    expect(at(bin, 'mission', 'capture', '- add a footer to a.js').status).toBe(0);
    const ledger = new URL('../../template_project/.claude/ukit/runtime/execution-ledger.mjs', import.meta.url).href;
    const input = {
      projectRoot: proj,
      payload: { session_id: 'S1', tool_use_id: 't1', tool_name: 'Bash', cwd: proj,
        tool_input: { command: 'npm test' }, tool_response: { stdout: 'Tests 1 passed', exitCode: 0 } },
    };
    expect(at('--input-type=module', '-e',
      `const m = await import(${JSON.stringify(ledger)}); await m.recordExecutionReceipt(${JSON.stringify(input)});`).status).toBe(0);
    expect(at(bin, 'mission', 'verify', 'AC-1', 'test', 'npm test').status).toBe(0);
  });
});
