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

function install(root, home) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), XDG_CONFIG_HOME: path.join(home, '.config'), UKIT_CODEX_PLUGIN: 'off' };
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
