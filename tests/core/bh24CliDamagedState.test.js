import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const created = [];

async function tempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24dmg-'));
  created.push(dir);
  return dir;
}

async function write(root, name, text, mode) {
  const file = path.join(root, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  if (mode) await fs.chmod(file, mode);
  return file;
}

async function world(files = {}) {
  const root = await tempDir();
  const home = await tempDir();
  await write(root, 'package.json', '{"name":"x"}\n');
  for (const [name, text] of Object.entries(files)) await write(root, name, text);
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'),
    XDG_CONFIG_HOME: path.join(home, '.config'), UKIT_CODEX_PLUGIN: 'off', ANTHROPIC_BASE_URL: '',
  };
  const ukit = (command, extra = {}) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'ukit'), command], {
    cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120000,
  }).status;
  const read = (name) => fs.readFile(path.join(root, name), 'utf8');
  const run = (command, extra = {}) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'ukit'), command], { cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120000 });
  return { root, ukit, read, run };
}


afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe('doctor and status on state that parses but holds nothing usable', () => {
  it.each(['null', '[]'])('doctor fails on a config.json that is %s', async (text) => {
    const w = await world();
    expect(w.ukit('install')).toBe(0);
    await write(w.root, '.ukit/storage/config.json', text);
    const doctor = w.run('doctor');
    expect(doctor.status).toBe(1);
    expect(doctor.stdout + doctor.stderr).toContain('not a JSON object');
  });

  it.each(['{"rec', '{"schemaVersion":99,"records":[]}'])('status says it cannot read a memory store holding %s', async (text) => {
    const w = await world();
    expect(w.ukit('install')).toBe(0);
    expect(w.run('status').stdout).not.toContain('NOT counted');
    await write(w.root, '.ukit/storage/memory/v2/records.json', text);
    expect(w.run('status').stdout).toContain('NOT counted');
  });

  it('an install record whose file list is not a list is reported, not passed', async () => {
    const w = await world();
    expect(w.ukit('install')).toBe(0);
    await write(w.root, '.claude/ukit/.ukit/install.json', '{"files":"x"}');
    expect(w.run('status').stdout).toContain('Install record: unreadable');
    expect(w.ukit('doctor')).toBe(1);
    expect(w.ukit('uninstall')).toBe(1);
  });
});

describe.skipIf(process.platform === 'win32')('a .claude/settings.json link install will not write through', () => {
  it('says so without claiming a write, and doctor does not advise a reinstall', async () => {
    const w = await world();
    const outside = path.join(await tempDir(), 's.json');
    await fs.mkdir(path.join(w.root, '.claude'), { recursive: true });
    await fs.symlink(outside, path.join(w.root, '.claude', 'settings.json'));
    const install = w.run('install', { ANTHROPIC_BASE_URL: 'http://gateway.invalid' });
    expect(install.status).toBe(0);
    expect(install.stdout + install.stderr).toContain('then run `ukit install`');
    expect(install.stdout).not.toContain('Writing resilience env defaults');
    const doctor = w.run('doctor');
    expect(doctor.status).toBe(1);
    expect(doctor.stdout).toContain('[owner-action] .claude/settings.json is a link');
  });
});
