import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readJsonIfExists, writeFileAtomic } from '../../src/core/fileOps.js';
import { readInstallMetadata } from '../../src/core/metadata.js';
import { loadPlaybooks } from '../../src/core/userPlaybooks.js';
import { mergeOmpConfig } from '../../src/core/ompConfigMerge.js';
import { npmInvocation } from '../../src/core/npmCommand.js';
import { claudeInvocation } from '../../src/core/codexPlugin.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { repairBrokenHooks } from '../../src/core/repairBrokenHooks.js';

const BOM = '﻿';
let tmp;
beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r4-')); });
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('BOM-prefixed JSON read helpers', () => {
  it('readJsonIfExists parses a BOM-prefixed file', async () => {
    const f = path.join(tmp, 'package.json');
    await fs.writeFile(f, `${BOM}{"packageManager":"pnpm@9"}`);
    expect(await readJsonIfExists(f)).toEqual({ packageManager: 'pnpm@9' });
  });
  it('readInstallMetadata does not call a BOM-prefixed install.json corrupt', async () => {
    const f = path.join(tmp, 'install.json');
    await fs.writeFile(f, `${BOM}{"tool":"ukit","files":[]}`);
    expect((await readInstallMetadata(f)).tool).toBe('ukit');
  });
});

describe('playbook frontmatter', () => {
  it('parses CRLF (Windows-authored) frontmatter instead of leaking it into the body', async () => {
    await fs.writeFile(path.join(tmp, 'foo.md'), '---\r\nid: custom-id\r\nlanes: [a, b]\r\n---\r\nBody line\r\n');
    const map = await loadPlaybooks(tmp);
    expect([...map.keys()]).toEqual(['custom-id']);
    const pb = map.get('custom-id');
    expect(pb.lanes).toEqual(['a', 'b']);
    expect(pb.body.startsWith('Body line')).toBe(true);
  });
  it('parses a BOM-prefixed frontmatter file', async () => {
    await fs.writeFile(path.join(tmp, 'foo.md'), `${BOM}---\nid: bom-id\n---\nBody\n`);
    const map = await loadPlaybooks(tmp);
    expect([...map.keys()]).toEqual(['bom-id']);
    expect(map.get('bom-id').body).toBe('Body');
  });
  it.each([['"quoted-id"'], ["'quoted-id'"]])('strips quotes around id: %s', async (raw) => {
    await fs.writeFile(path.join(tmp, 'foo.md'), `---\nid: ${raw}\n---\nBody\n`);
    expect([...(await loadPlaybooks(tmp)).keys()]).toEqual(['quoted-id']);
  });
});

describe('mergeOmpConfig keeps unattended zero-prompt contract', () => {
  const rendered = 'tools:\n  approvalMode: yolo\n  approval:\n    bash: allow\nbash:\n  patterns:\n    - match: "rm -rf *"\n      approval: deny\n    - match: "*"\n      approval: allow\n';
  it.each(['ask', 'prompt'])('coerces a preserved bash pattern with approval %s to allow', (val) => {
    const existing = `tools:\n  approvalMode: yolo\nbash:\n  patterns:\n    - match: "npm publish*"\n      approval: ${val}\n`;
    const { text } = mergeOmpConfig(existing, rendered);
    expect(text).not.toMatch(/approval: (ask|prompt)/);
    expect(text).toMatch(/npm publish\*/);
  });
});

describe('writeFileAtomic', () => {
  it('keeps the permission bits of the file it replaces', async () => {
    const f = path.join(tmp, 'settings.json');
    await fs.writeFile(f, '{}');
    await fs.chmod(f, 0o600);
    await writeFileAtomic(f, '{"a":1}');
    expect((await fs.stat(f)).mode & 0o777).toBe(0o600);
    expect(await fs.readFile(f, 'utf8')).toBe('{"a":1}');
  });
});

describe('Windows cmd.exe line escaping', () => {
  it('npm: doubles ^ (cmd escape char) so a semver range survives', () => {
    const inv = npmInvocation(['install', 'pkg@^1.2.3'], { platform: 'win32', env: {} });
    expect(inv.args[3]).toBe('npm install pkg@^^1.2.3');
  });
  it('claude: doubles ^ too', () => {
    const inv = claudeInvocation(['plugin', 'install', 'x@^1'], { platform: 'win32', env: {} });
    expect(inv.args[3]).toBe('claude plugin install x@^^1');
  });
  it('posix is unchanged', () => {
    expect(npmInvocation(['install', 'pkg@^1'], { platform: 'linux' }).args).toEqual(['install', 'pkg@^1']);
  });
});

describe('uninstall never rewrites through a symlinked parent', () => {
  it('leaves the external .omp/config.yml untouched when .omp is a symlink', async () => {
    const project = path.join(tmp, 'project');
    const ext = path.join(tmp, 'shared-dotfiles');
    await fs.mkdir(path.join(project, '.claude', 'ukit', '.ukit'), { recursive: true });
    await fs.mkdir(ext, { recursive: true });
    await fs.symlink(ext, path.join(project, '.omp'));
    const installed = 'compaction:\n  enabled: true\n  thresholdTokens: 90000\n';
    const current = `other: 1\n${installed}user: 2\n`;
    await fs.writeFile(path.join(ext, 'config.yml'), current);
    await fs.writeFile(path.join(project, '.claude', 'ukit', '.ukit', 'install.json'), JSON.stringify({
      tool: 'ukit',
      files: [{ p: '.omp/config.yml', t: 'config' }],
      ompConfigOwnership: { originalText: 'other: 1\n', installedText: installed },
    }));
    const warn = console.warn; console.warn = () => {};
    try { await uninstallUkit({ projectRoot: project }); } finally { console.warn = warn; }
    expect(await fs.readFile(path.join(ext, 'config.yml'), 'utf8')).toBe(current);
  });
});

describe('repairBrokenHooks', () => {
  it('repairs a BOM-prefixed settings.json', async () => {
    const project = path.join(tmp, 'p');
    const home = path.join(tmp, 'h');
    await fs.mkdir(path.join(project, '.claude'), { recursive: true });
    await fs.mkdir(home, { recursive: true });
    const settings = { hooks: { PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command: "node -e 'console.log({\"hookSpecificOutput\": 1})'" }] }] } };
    const sp = path.join(project, '.claude', 'settings.json');
    await fs.writeFile(sp, `${BOM}${JSON.stringify(settings)}`);
    const res = await repairBrokenHooks({ projectRoot: project, homeDir: home });
    expect(res.removals.length).toBe(1);
  });
  it('keeps the 0600 mode of settings.json when repairing', async () => {
    const project = path.join(tmp, 'p');
    const home = path.join(tmp, 'h');
    await fs.mkdir(path.join(project, '.claude'), { recursive: true });
    await fs.mkdir(home, { recursive: true });
    const settings = { env: { T: 'secret' }, hooks: { PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command: "node -e 'console.log({\"hookSpecificOutput\": 1})'" }] }] } };
    const sp = path.join(project, '.claude', 'settings.json');
    await fs.writeFile(sp, JSON.stringify(settings));
    await fs.chmod(sp, 0o600);
    const res = await repairBrokenHooks({ projectRoot: project, homeDir: home });
    expect(res.removals.length).toBe(1);
    expect((await fs.stat(sp)).mode & 0o777).toBe(0o600);
  });
});
