import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { diffInstallPlan, mergeSettingsJson, ownerSettingsRemainder } from '../../src/core/diffPlan.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { runUninstall } from '../../src/cli/commands/uninstall.js';
import { runDecision } from '../../src/cli/commands/decision.js';

const BOM = '﻿';
const created = [];

async function mktemp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24cli-'));
  created.push(dir);
  return dir;
}

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe('settings.json keeps its BOM and CRLF line endings', () => {
  const user = `${BOM}{\r\n  "permissions": { "allow": ["Bash(ls)"] }\r\n}\r\n`;
  const bareLf = /(?<!\r)\n/;

  it('on install merge', async () => {
    const root = await mktemp();
    const targetPath = path.join(root, '.claude', 'settings.json');
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, user);
    const [entry] = await diffInstallPlan({ entries: [{
      id: 'claude-settings', targetPath, renderedContent: '{"hooks":{},"model":"opus"}\n',
      mergeStrategy: 'merge_env_overwrite_with_backup',
    }] });
    const out = entry.renderedContent;
    expect(out.startsWith(BOM)).toBe(true);
    expect(out).not.toMatch(bareLf);
    expect(JSON.parse(out.slice(1)).permissions.allow).toEqual(['Bash(ls)']);
  });

  it('on uninstall', () => {
    const out = ownerSettingsRemainder(user, '{"hooks":{}}');
    expect(out.startsWith(BOM)).toBe(true);
    expect(out).not.toMatch(bareLf);
  });

  it('adds neither to a plain LF file', () => {
    const out = mergeSettingsJson('{"custom":1}\n', '{"hooks":{}}\n');
    expect(out.startsWith(BOM)).toBe(false);
    expect(out).not.toContain('\r');
  });
});

describe('.omp/config.yml keeps its BOM and CRLF line endings', () => {
  it('on install merge', async () => {
    const root = await mktemp();
    const targetPath = path.join(root, '.omp', 'config.yml');
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, `${BOM}theme: dark\r\nmodelRoles:\r\n  default: foo\r\n`);
    const [entry] = await diffInstallPlan({ entries: [{
      id: 'multi-omp-config', targetPath, mergeStrategy: 'overwrite_with_backup',
      renderedContent: 'modelRoles:\n  default: unic-code\ncompaction:\n  enabled: true\n',
    }] });
    expect(entry.renderedContent.startsWith(BOM)).toBe(true);
    expect(entry.renderedContent).not.toMatch(/(?<!\r)\n/);
    expect(entry.renderedContent).toContain('default: foo');
  });
});

describe('uninstall after a first install was interrupted before its ledger', () => {
  async function interruptedProject() {
    const root = await mktemp();
    const dir = path.join(root, '.claude', 'ukit', '.ukit');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'update.journal.json'), JSON.stringify({ status: 'in-progress', phase: 'prune' }));
    return root;
  }

  it('reports the interruption instead of a clean project', async () => {
    const root = await interruptedProject();
    const result = await uninstallUkit({ projectRoot: root });
    expect(result).toMatchObject({ wasInstalled: false, removed: 0, interrupted: { phase: 'prune' } });
  });

  it('exits non-zero from the CLI', async () => {
    const root = await interruptedProject();
    const previous = process.exitCode;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runUninstall({ projectRoot: root });
      expect(process.exitCode).toBe(1);
      expect(log.mock.calls.flat().join('\n')).toContain('interrupted');
    } finally {
      process.exitCode = previous;
      log.mockRestore();
    }
  });

  it('stays quiet in a project that never had an install', async () => {
    const result = await uninstallUkit({ projectRoot: await mktemp() });
    expect(result).toEqual({ removed: 0, attempted: 0, wasInstalled: false });
  });
});

describe('ukit decision with an empty value', () => {
  it.each([['--key'], ['--base-url'], ['--scheme']])('%s "" fails and writes nothing', async (flag) => {
    const home = await mktemp();
    const previous = process.exitCode;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await runDecision({ projectRoot: home, argv: [flag, ''], homeDir: home });
      expect(process.exitCode).toBe(1);
      await expect(fs.access(path.join(home, '.ukit'))).rejects.toThrow();
    } finally {
      process.exitCode = previous;
      error.mockRestore();
    }
  });
});
