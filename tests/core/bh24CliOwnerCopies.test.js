import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RETIRED_UKIT_HOOK_SCRIPTS } from '../../src/core/diffPlan.js';
import { tightenOwnCopies } from '../../src/core/copyModes.js';
import { buildPathConfig } from '../../src/core/paths.js';
import { retireLegacyStopHooks } from '../../src/core/retireLegacyStopHooks.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OMP = '.omp/config.yml';
const SETTINGS = '.claude/settings.json';
const LEDGER = '.claude/ukit/.ukit/install.json';
const posix = process.platform !== 'win32';
const created = [];

async function tempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24own-'));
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
  return { root, ukit, read };
}

const mode = async (file) => (await fs.stat(file)).mode & 0o777;
const append = (root, name, text) => fs.appendFile(path.join(root, name), text);

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe('.omp/config.yml keeps the owner text through later installs', () => {
  it('a line added to the owner file between two installs survives uninstall', async () => {
    const w = await world({ [OMP]: 'theme: dark\n' });
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, '# added by owner\nownerKey: 1\n');
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    const left = await w.read(OMP);
    expect(left).toContain('# added by owner');
    expect(left).toContain('ownerKey: 1');
  }, 300000);

  it('a line added to the file UKit created survives a reinstall and uninstall', async () => {
    const w = await world();
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, 'ownerKey: 1\n');
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toContain('ownerKey: 1');
  }, 300000);

  it('the untouched file UKit created is still removed after a reinstall', async () => {
    const w = await world();
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    await expect(w.read(OMP)).rejects.toThrow();
  }, 300000);

  it('the original comes back after an install that stopped at prune', async () => {
    const original = '# owner note\ntheme: dark\n';
    const w = await world({ [OMP]: original });
    expect(w.ukit('install', { UKIT_TEST_FAULT_AT: 'prune' })).not.toBe(0);
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe(original);
  }, 300000);

  it('an edit made after an install that wrote nothing is kept with the rest of the owner file', async () => {
    const w = await world({ [OMP]: '# owner note\ntheme: dark\n' });
    expect(w.ukit('install', { UKIT_TEST_FAULT_AT: 'apply' })).not.toBe(0);
    await append(w.root, OMP, 'ownerKey: 1\n');
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe('# owner note\ntheme: dark\nownerKey: 1\n');
  }, 300000);
});

describe('AGENTS.md after an install that stopped at prune', () => {
  it('keeps what the owner added before the rerun', async () => {
    const w = await world({ 'AGENTS.md': '# Mine\n' });
    expect(w.ukit('install', { UKIT_TEST_FAULT_AT: 'prune' })).not.toBe(0);
    await append(w.root, 'AGENTS.md', '\nownerAdded line\n');
    expect(w.ukit('install')).toBe(0);
    expect(await w.read('AGENTS.md')).toContain('ownerAdded line');
  }, 300000);
});

describe('copies of owner files are no more readable than their source', () => {
  it.runIf(posix)('new copies take the mode and older loose ones are narrowed by the next install', async () => {
    const w = await world();
    await write(w.root, OMP, 'theme: dark\n', 0o600);
    await write(w.root, SETTINGS, '{\n  "custom": "mine"\n}\n', 0o600);
    const gateway = { ANTHROPIC_BASE_URL: 'https://gw.example.test' };
    expect(w.ukit('install', gateway)).toBe(0);
    const copy = path.join(w.root, `${SETTINGS}.ukit-backup`);
    const ledger = path.join(w.root, LEDGER);
    expect(await mode(copy)).toBe(0o600);
    expect(await mode(ledger)).toBe(0o600);
    await fs.chmod(copy, 0o644);
    await fs.chmod(ledger, 0o644);
    expect(w.ukit('install', gateway)).toBe(0);
    expect(await mode(copy)).toBe(0o600);
    expect(await mode(ledger)).toBe(0o600);
  }, 300000);
});

describe.skipIf(!posix)('narrowing older copies', () => {
  it('leaves a file alone that a copy or a folder above it only links to', async () => {
    const root = await tempDir();
    const outside = await tempDir();
    await write(root, SETTINGS, '{}\n', 0o600);
    await write(root, OMP, 'theme: dark\n', 0o600);
    const tool = await write(outside, 'tool.sh', '#!/bin/sh\n', 0o755);
    const below = await write(outside, '.claude/settings.json.1.bak', '{}\n', 0o755);
    await fs.symlink(tool, path.join(root, `${SETTINGS}.ukit-backup`));
    await fs.mkdir(path.dirname(path.join(root, LEDGER)), { recursive: true });
    await fs.symlink(tool, path.join(root, LEDGER));
    const paths = buildPathConfig({ packageRoot: REPO, projectRoot: root });
    await fs.symlink(outside, paths.backupRoot);
    await tightenOwnCopies(paths);
    expect([await mode(tool), await mode(below)]).toEqual([0o755, 0o755]);
    await fs.unlink(paths.backupRoot);
    await fs.unlink(path.join(root, LEDGER));
    await fs.link(tool, path.join(root, LEDGER));
    const own = await write(paths.backupRoot, '.claude/settings.json.1.bak', '{}\n', 0o644);
    await tightenOwnCopies(paths);
    expect([await mode(own), await mode(tool)]).toEqual([0o600, 0o755]);
  });
});

describe('a symlinked .claude/settings.json', () => {
  it.runIf(posix)('stays a link through install and uninstall when it leads inside the project', async () => {
    const w = await world({ 'cfg/settings.json': '{\n  "custom": "mine"\n}\n' });
    const link = path.join(w.root, SETTINGS);
    await fs.mkdir(path.dirname(link), { recursive: true });
    await fs.symlink(path.join(w.root, 'cfg', 'settings.json'), link);
    expect(w.ukit('install')).toBe(0);
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    expect(JSON.parse(await w.read('cfg/settings.json')).hooks).toBeDefined();
    expect(w.ukit('uninstall')).toBe(0);
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    const left = JSON.parse(await w.read('cfg/settings.json'));
    expect(left.custom).toBe('mine');
    expect(left.hooks).toBeUndefined();
  }, 300000);

  it.runIf(posix)('is neither replaced nor written when it leaves the project', async () => {
    const outside = path.join(await tempDir(), 'settings.json');
    const original = '{\n  "custom": "mine"\n}\n';
    await fs.writeFile(outside, original);
    const w = await world();
    const link = path.join(w.root, SETTINGS);
    await fs.mkdir(path.dirname(link), { recursive: true });
    await fs.symlink(outside, link);
    expect(w.ukit('install', { ANTHROPIC_BASE_URL: 'https://gw.example.test' })).toBe(0);
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(outside, 'utf8')).toBe(original);
    expect(w.ukit('uninstall')).toBe(0);
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(outside, 'utf8')).toBe(original);
  }, 300000);
});

describe.skipIf(!posix)('the retired-hook backup of a private settings file', () => {
  it('has the mode of the file it copies', async () => {
    const [script] = RETIRED_UKIT_HOOK_SCRIPTS;
    const root = await tempDir();
    const file = await write(root, '.claude/settings.local.json', JSON.stringify({
      hooks: { Stop: [{ hooks: [{ type: 'command', command: `bash .claude/hooks/${script}` }] }] },
    }), 0o600);
    const result = await retireLegacyStopHooks({ projectRoot: root, includeGlobal: false });
    expect(result.files).toEqual([file]);
    expect(await mode(`${file}.ukit-v4-backup`)).toBe(0o600);
  });
});
