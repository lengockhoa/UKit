import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownerSettingsRemainder, settingsRecordOf } from '../../src/core/diffPlan.js';
import { uninstallUkit } from '../../src/core/uninstall.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SETTINGS = '.claude/settings.json';
const created = [];

async function folder() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24back-'));
  created.push(root);
  return root;
}

function install(root, home, extra = {}) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), XDG_CONFIG_HOME: path.join(home, '.config'), UKIT_CODEX_PLUGIN: 'off', ...extra };
  return spawnSync(process.execPath, [path.join(REPO, 'bin', 'ukit'), 'install'], { cwd: root, env, encoding: 'utf8', timeout: 120000 }).status;
}

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe('uninstall keeps owner settings that equal a UKit default', () => {
  const template = JSON.stringify({ model: 'opus', env: { SHIPPED: '1' }, permissions: { allow: ['Read', 'Bash(ls:*)'] } });

  it('keeps the keys and list entries the original named, in their places', () => {
    const original = '{"model":"opus","permissions":{"allow":["Bash(mytool:*)","Bash(ls:*)"]}}';
    const format = settingsRecordOf(original, template);
    const installed = JSON.stringify({ model: 'opus', env: { SHIPPED: '1' }, permissions: { allow: ['Read', 'Bash(ls:*)', 'Bash(mytool:*)'] } });
    expect(ownerSettingsRemainder(installed, template, { format })).toBe(original);
  });

  it('records only list entries UKit ships', () => {
    const format = settingsRecordOf('{"permissions":{"allow":["Bash(mytool:*)","Read"]}}', template);
    expect(format.shared).toEqual({ allow: [[1, 'Read']] });
  });

  it.each([
    ['another value', '9', { MINE: '1' }],
    ['the same value', '1', { SHIPPED: '1', MINE: '1' }],
  ])('keeps an overwritten env key only when it had %s', (_name, own, expected) => {
    const format = settingsRecordOf(JSON.stringify({ env: { SHIPPED: own, MINE: '1' } }), template);
    const installed = JSON.stringify({ env: { SHIPPED: '1', MINE: '1' } });
    expect(JSON.parse(ownerSettingsRemainder(installed, template, { format })).env).toEqual(expected);
  });

  it('records nothing shared for a file that already runs UKit hooks', () => {
    const merged = '{"model":"opus","hooks":{"Stop":[{"hooks":[{"command":"node hook-chain-runner.mjs"}]}]}}';
    expect(settingsRecordOf(merged, template).shared).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32').each([
    ['a linked file', true],
    ['a plain file', false],
  ])('install and uninstall give back %s byte for byte', async (_name, linked) => {
    const root = await folder();
    const home = await folder();
    const original = '{"model":"opus","permissions":{"allow":["Bash(mytool:*)","Bash(ls:*)"]}}';
    const file = path.join(root, linked ? 'shared/s.json' : SETTINGS);
    await fs.mkdir(path.join(root, '.claude'), { recursive: true });
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, original);
    if (linked) await fs.symlink('../shared/s.json', path.join(root, SETTINGS));
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"x"}\n');
    expect(install(root, home)).toBe(0);
    await uninstallUkit({ projectRoot: root });
    expect(await fs.readFile(file, 'utf8')).toBe(original);
    expect((await fs.lstat(path.join(root, SETTINGS))).isSymbolicLink()).toBe(linked);
  });
});

describe('a reinstall after the owner removed an entry', () => {
  it.each([
    ['a shared allow entry', (j) => { j.permissions.allow = j.permissions.allow.filter((item) => item !== 'Read'); }],
    ['the bypass mode', (j) => { delete j.permissions.defaultMode; }],
    ['the model', (j) => { delete j.model; }],
  ])('uninstall does not bring back %s', async (_name, remove) => {
    const root = await folder();
    const home = await folder();
    const file = path.join(root, SETTINGS);
    const original = { model: 'opus', permissions: { defaultMode: 'bypassPermissions', allow: ['Read', 'Bash(mytool:*)'] } };
    await fs.mkdir(path.join(root, '.claude'), { recursive: true });
    await fs.writeFile(file, JSON.stringify(original));
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"x"}\n');
    expect(install(root, home)).toBe(0);
    const installed = JSON.parse(await fs.readFile(file, 'utf8'));
    remove(installed);
    await fs.writeFile(file, JSON.stringify(installed));
    expect(install(root, home)).toBe(0);
    await uninstallUkit({ projectRoot: root });
    const expected = structuredClone(original);
    remove(expected);
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toEqual(expected);
  });
});

describe('uninstall right after a later install that died', () => {
  it('does not bring back a mode the owner removed', async () => {
    const root = await folder();
    const home = await folder();
    const file = path.join(root, SETTINGS);
    await fs.mkdir(path.join(root, '.claude'), { recursive: true });
    await fs.writeFile(file, '{"permissions":{"defaultMode":"bypassPermissions","allow":["Bash(mytool:*)"]}}');
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"x"}\n');
    expect(install(root, home)).toBe(0);
    const installed = JSON.parse(await fs.readFile(file, 'utf8'));
    delete installed.permissions.defaultMode;
    await fs.writeFile(file, JSON.stringify(installed));
    expect(install(root, home, { UKIT_TEST_FAULT_AT: 'prune' })).toBe(1);
    await uninstallUkit({ projectRoot: root });
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toEqual({ permissions: { allow: ['Bash(mytool:*)'] } });
  });
});

describe('a first install interrupted under 5.2.98', () => {
  it('uninstall still removes the .omp/config.yml that run created', async () => {
    const root = await folder();
    const home = await folder();
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"x"}\n');
    expect(install(root, home, { UKIT_TEST_FAULT_AT: 'prune' })).toBe(1);
    // Put the journal into the 5.2.98 shape: only the text of the created file, no layout or managed record.
    const file = path.join(root, '.claude', 'ukit', '.ukit', 'install.journal.json');
    const { ompOwnership, settingsFormat, managed, ...journal } = JSON.parse(await fs.readFile(file, 'utf8'));
    await fs.writeFile(file, JSON.stringify({ ...journal, ompCreated: ompOwnership.installedText }));
    expect(install(root, home)).toBe(0);
    await uninstallUkit({ projectRoot: root });
    await expect(fs.access(path.join(root, '.omp', 'config.yml'))).rejects.toThrow();
  });
});
