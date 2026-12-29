import { describe, it, expect, afterEach } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readInstallMetadata } from '../../src/core/metadata.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const created = [];

async function tempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24exit-'));
  created.push(dir);
  return dir;
}

function ukit(cwd, home, args) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), XDG_CONFIG_HOME: path.join(home, '.config'), UKIT_CODEX_PLUGIN: 'off' };
  return spawnSync(process.execPath, [path.join(REPO, 'bin', 'ukit'), ...args], { cwd, env, encoding: 'utf8', timeout: 120000 });
}

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe('failures are reported as failures', () => {
  it('code peek of a file that does not exist exits 1', async () => {
    const root = await tempDir();
    const result = ukit(root, await tempDir(), ['code', 'peek', 'no/such.js']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no/such.js');
  });

  it.each(['[]', '"x"', '7'])('install.json holding %s is rejected as corrupt', async (text) => {
    const file = path.join(await tempDir(), 'install.json');
    await fs.writeFile(file, text);
    await expect(readInstallMetadata(file)).rejects.toThrow(/corrupt/);
  });

  it('doctor exits 1 when CLAUDE.md is gone or .claude/agents is not a folder', async () => {
    const root = await tempDir();
    const home = await tempDir();
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"x"}\n');
    expect(ukit(root, home, ['install']).status).toBe(0);
    expect(ukit(root, home, ['doctor']).status).toBe(0);
    await fs.rename(path.join(root, 'CLAUDE.md'), path.join(root, 'CLAUDE.md.moved'));
    expect(ukit(root, home, ['doctor']).status).toBe(1);
    await fs.rename(path.join(root, 'CLAUDE.md.moved'), path.join(root, 'CLAUDE.md'));
    await fs.rename(path.join(root, '.claude', 'agents'), path.join(root, 'agents.moved'));
    await fs.writeFile(path.join(root, '.claude', 'agents'), 'x\n');
    expect(ukit(root, home, ['doctor']).status).toBe(1);
  }, 300000);

  it('a reader that closes early does not crash doctor or change its exit code', async () => {
    const root = await tempDir();
    const home = await tempDir();
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"x"}\n');
    expect(ukit(root, home, ['install']).status).toBe(0);
    const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), XDG_CONFIG_HOME: path.join(home, '.config'), UKIT_CODEX_PLUGIN: 'off' };
    const result = await new Promise((done) => {
      const child = spawn(process.execPath, [path.join(REPO, 'bin', 'ukit'), 'doctor'], { cwd: root, env });
      let stderr = '';
      child.stderr.on('data', (data) => { stderr += data; });
      child.stdout.destroy();
      child.on('close', (status) => done({ status, stderr }));
    });
    expect(result.stderr).not.toContain('EPIPE');
    expect(result.status).toBe(0);
  }, 300000);
});
