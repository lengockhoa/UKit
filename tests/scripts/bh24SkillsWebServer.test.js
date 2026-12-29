// Regression for webapp-testing/scripts/with_server.py (5.2.x bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills');
const dirs = [];
const leftovers = [];

afterAll(() => {
  for (const pid of leftovers) {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  }
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Polls until the check holds; false after ~20 seconds.
async function until(check) {
  for (let i = 0; i < 200; i += 1) {
    if (await check()) return true;
    await sleep(100);
  }
  return false;
}

const freePort = () => new Promise((resolve) => {
  const probe = net.createServer().listen(0, () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

const listening = (port) => new Promise((resolve) => {
  const socket = net.connect(port, 'localhost', () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
});

describe('webapp-testing with_server.py', () => {
  it.skipIf(process.platform === 'win32')('stops its server when it is terminated', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-server-'));
    dirs.push(dir);
    const python = cachedTestPythonSite().python;
    const port = await freePort();
    const child = spawn(python, ['-I', '-B', path.join(SKILLS, 'webapp-testing/scripts/with_server.py'),
      '--server', `echo $$ > server.pid; exec "${python}" -I -m http.server ${port} >/dev/null 2>&1`,
      '--port', String(port), '--', 'sh', '-c', 'echo up > command.started; exec sleep 20'],
    { cwd: dir, stdio: 'ignore', env: { ...process.env, HOME: dir, USERPROFILE: dir } });
    leftovers.push(child.pid);
    const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));

    expect(await until(() => fs.existsSync(path.join(dir, 'command.started')))).toBe(true);
    leftovers.push(Number(fs.readFileSync(path.join(dir, 'server.pid'), 'utf8')));
    child.kill('SIGTERM');

    expect(await exited).toBe(143);
    expect(await until(async () => !(await listening(port)))).toBe(true);
  }, 60_000);

  it.skipIf(process.platform === 'win32')('finishes stopping when its output is gone and a second signal arrives', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-server-'));
    dirs.push(dir);
    const python = cachedTestPythonSite().python;
    const port = await freePort();
    // the server ignores SIGTERM, so cleanup is still waiting when SIGINT lands
    const child = spawn(python, ['-I', '-B', '-u', path.join(SKILLS, 'webapp-testing/scripts/with_server.py'),
      '--server', `echo $$ > server.pid; trap '' TERM; exec "${python}" -I -m http.server ${port} >/dev/null 2>&1`,
      '--port', String(port), '--', 'sh', '-c', 'echo up > command.started; exec sleep 20'],
    { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: dir, USERPROFILE: dir } });
    leftovers.push(child.pid);
    const exited = new Promise((resolve) => child.on('exit', resolve));

    expect(await until(() => fs.existsSync(path.join(dir, 'command.started')))).toBe(true);
    leftovers.push(Number(fs.readFileSync(path.join(dir, 'server.pid'), 'utf8')));
    child.stdout.destroy();
    child.stderr.destroy();
    child.kill('SIGTERM');
    await sleep(500);
    const secondSignal = Date.now();
    child.kill('SIGINT');

    await exited;
    // the second signal ends the 5 s grace period instead of being ignored
    expect(Date.now() - secondSignal).toBeLessThan(3000);
    expect(await until(async () => !(await listening(port)))).toBe(true);
  }, 60_000);

  it.skipIf(process.platform === 'win32')('gives all servers one grace period, not one each', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-server-'));
    dirs.push(dir);
    const python = cachedTestPythonSite().python;
    const ports = [await freePort(), await freePort()];
    const servers = ports.flatMap((port, i) => ['--server',
      `echo $$ > server${i}.pid; trap '' TERM; exec "${python}" -I -m http.server ${port} >/dev/null 2>&1`, '--port', String(port)]);
    const child = spawn(python, ['-I', '-B', path.join(SKILLS, 'webapp-testing/scripts/with_server.py'),
      ...servers, '--', 'sh', '-c', 'echo up > command.started; exec sleep 20'],
    { cwd: dir, stdio: 'ignore', env: { ...process.env, HOME: dir, USERPROFILE: dir } });
    leftovers.push(child.pid);
    const exited = new Promise((resolve) => child.on('exit', resolve));

    expect(await until(() => fs.existsSync(path.join(dir, 'command.started')))).toBe(true);
    for (let i = 0; i < ports.length; i += 1) leftovers.push(Number(fs.readFileSync(path.join(dir, `server${i}.pid`), 'utf8')));
    const signalled = Date.now();
    child.kill('SIGTERM');

    await exited;
    // one after another this takes 10 s or more
    expect(Date.now() - signalled).toBeLessThan(8500);
    for (const port of ports) expect(await until(async () => !(await listening(port)))).toBe(true);
  }, 60_000);

  it('ends the whole server tree on Windows', () => {
    const code = `
import importlib.util, subprocess, sys, types
spec = importlib.util.spec_from_file_location('with_server', sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
calls = []
def run(args, **kwargs):
    calls.append(args)
    if len(calls) > 2:
        raise FileNotFoundError('taskkill')
mod.os = types.SimpleNamespace(name='nt')
mod.subprocess = types.SimpleNamespace(run=run, DEVNULL=subprocess.DEVNULL, SubprocessError=subprocess.SubprocessError)
server = types.SimpleNamespace(pid=4321, terminate=lambda: calls.append('terminate'), kill=lambda: calls.append('kill'))
mod._terminate_group(server)
mod._kill_group(server)
mod._terminate_group(server)
for call in calls:
    print(call if isinstance(call, str) else ' '.join(call))
`;
    const res = spawnSync(cachedTestPythonSite().python,
      ['-I', '-B', '-c', code, path.join(SKILLS, 'webapp-testing/scripts/with_server.py')],
      { encoding: 'utf8', timeout: 30_000 });
    expect(res.status, res.stderr).toBe(0);
    const tree = 'taskkill /PID 4321 /T /F';
    expect(res.stdout.trim().split(/\r?\n/)).toEqual([tree, tree, tree, 'kill']);
  });

  it('refuses a port that an older server still holds', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-server-'));
    dirs.push(dir);
    const stale = net.createServer((socket) => socket.destroy());
    await new Promise((resolve) => stale.listen(0, 'localhost', resolve));
    const { port } = stale.address();

    // spawn, not spawnSync: this process has to keep accepting connections
    const child = spawn(cachedTestPythonSite().python, ['-I', '-B', path.join(SKILLS, 'webapp-testing/scripts/with_server.py'),
      '--server', 'echo up > server.started', '--port', String(port), '--', 'sh', '-c', 'echo up > command.started'],
    { cwd: dir, stdio: 'ignore', env: { ...process.env, HOME: dir, USERPROFILE: dir } });
    leftovers.push(child.pid);
    const code = await new Promise((resolve) => child.on('exit', resolve));
    stale.close();

    expect(code).toBe(1);
    expect(fs.existsSync(path.join(dir, 'server.started'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'command.started'))).toBe(false);
  }, 60_000);
});
