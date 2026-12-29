import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const VERIFIER = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), 'scripts/release/verify-release.mjs');
const temps = [];
const phases = [];
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (done) => { for (let i = 0; i < 200 && !done(); i += 1) await new Promise((r) => setTimeout(r, 50)); };

afterEach(() => {
  for (const pid of phases.splice(0)) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// A project whose `yarn` only records its pid and waits: each phase of the verifier is one such process.
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-signal-'));
  temps.push(dir);
  const [root, bin, home] = ['project', 'bin', 'home'].map((name) => path.join(dir, name));
  for (const d of [root, bin, home]) fs.mkdirSync(d);
  const pids = path.join(dir, 'pids');
  fs.writeFileSync(path.join(root, 'package.json'), '{"version":"0.0.0"}');
  execFileSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(bin, 'yarn'), `#!${process.execPath}\nrequire('fs').appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n'); setTimeout(() => {}, 20000);\n`, { mode: 0o755 });
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home, USERPROFILE: home, TMPDIR: dir, UKIT_VERIFY_NO_TMP_PREFLIGHT: '1' };
  return { root, pids, env };
}

describe.skipIf(process.platform === 'win32')('a stopped release verifier', () => {
  it.each(['SIGINT', 'SIGTERM', 'SIGHUP'])('takes its running phases with it on %s', async (signal) => {
    const { root, pids, env } = project();
    const verifier = spawn(process.execPath, [VERIFIER], { cwd: root, env, stdio: 'ignore' });
    const ended = new Promise((resolve) => verifier.on('exit', (code, sig) => resolve(sig ?? code)));
    const read = () => (fs.existsSync(pids) ? fs.readFileSync(pids, 'utf8').trim().split('\n').filter(Boolean).map(Number) : []);
    await until(() => read().length > 0);
    await new Promise((r) => setTimeout(r, 500));
    verifier.kill(signal);
    expect(await ended).toBe(130);
    phases.push(...read());
    expect(phases.length).toBeGreaterThan(0);
    await until(() => !phases.some(alive));
    expect(phases.filter(alive)).toEqual([]);
  });
});
