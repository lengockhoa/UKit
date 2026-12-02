import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveModelRoles } from '../../src/core/runtimeConfig.js';
import { runMemory } from '../../src/cli/commands/memory.js';
import { runIndexTools } from '../../src/cli/commands/indexTools.js';
import { runCode } from '../../src/cli/commands/code.js';
import { runAdvisor } from '../../src/cli/commands/advisor.js';

let tmp;
let home;
let logs;
let errs;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r8-proj-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r8-home-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'demo' }));
  fs.mkdirSync(path.join(tmp, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.ukit', 'storage', 'config.json'), JSON.stringify({ version: '1', agent: 'claude-code' }));
  logs = [];
  errs = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); });
  vi.spyOn(console, 'error').mockImplementation((...a) => { errs.push(a.join(' ')); });
  vi.spyOn(process.stderr, 'write').mockImplementation((s) => { errs.push(String(s)); return true; });
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

describe('round8: resolveModelRoles prototype keys', () => {
  it.each(['toString', 'hasOwnProperty', 'constructor'])('treats "%s" as an unknown role', (key) => {
    const { roles, warnings } = resolveModelRoles({ modelRoles: { [key]: 'code' } });
    expect(Object.hasOwn(roles, key)).toBe(false);
    expect(warnings.some((w) => w.includes(`modelRoles.${key} is not a known role`))).toBe(true);
  });
});

describe('round8: memory list --pending honours homeDir', () => {
  it('reads the injected user config (memoryV2 disabled) instead of the real home', async () => {
    fs.mkdirSync(path.join(home, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(home, '.ukit', 'storage', 'config.json'), JSON.stringify({ memoryV2: { enabled: false } }));
    const spy = vi.spyOn(fs.promises, 'readFile');
    await runMemory({ projectRoot: tmp, homeDir: home, argv: ['list', '--pending'] });
    const touchedHome = spy.mock.calls.some((c) => String(c[0]).startsWith(home));
    expect(touchedHome).toBe(true);
  });
});

describe('round8: memory --project requires a value', () => {
  it('hygiene --project with no value throws instead of using the next flag', async () => {
    await expect(runMemory({ projectRoot: tmp, homeDir: home, argv: ['hygiene', '--project'] })).rejects.toThrow('Missing value for --project');
    await expect(runMemory({ projectRoot: tmp, homeDir: home, argv: ['hygiene', '--project', '--bogus'] })).rejects.toThrow('Missing value for --project');
    expect(fs.readdirSync(path.join(tmp, '.ukit', 'storage', 'memory', 'projects'))).not.toContain('--bogus.json');
  });

  it('approve/reject --project with no value throws', async () => {
    await expect(runMemory({ projectRoot: tmp, homeDir: home, argv: ['approve', 'c1', '--project'] })).rejects.toThrow('Missing value for --project');
    await expect(runMemory({ projectRoot: tmp, homeDir: home, argv: ['reject', 'c1', '--project', '--x'] })).rejects.toThrow('Missing value for --project');
  });
});

describe('round8: index query --limit validation', () => {
  it.each(['0', '-3', '2abc', 'abc'])('rejects --limit %s', async (v) => {
    await expect(runIndexTools({ projectRoot: tmp, argv: ['query', 'package', '--limit', v] })).rejects.toThrow('Invalid --limit');
  });
});

describe('round8: code numeric flags validation', () => {
  it.each([
    [['search', 'x', '--limit', '0'], '--limit'],
    [['search', 'x', '--limit=abc'], '--limit'],
    [['context', 'x', '--budget', '-5'], '--budget'],
    [['impact', 'src/a.js', '--depth', '0'], '--depth'],
  ])('rejects %j', async (argv, flag) => {
    await expect(runCode({ projectRoot: tmp, argv })).rejects.toThrow(`Invalid ${flag}`);
  });
});

describe('round8: advisor unknown flags', () => {
  it('install --dryrun (typo) throws instead of installing for real', async () => {
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
    await expect(runAdvisor({ argv: ['install', '--dryrun'], homeDir: home, env: {} })).rejects.toThrow('Unknown option');
    expect(fs.existsSync(path.join(home, '.codex', 'AGENTS.md'))).toBe(false);
  });

  it('uninstall --bogus throws', async () => {
    await expect(runAdvisor({ argv: ['uninstall', '--bogus'], homeDir: home, env: {} })).rejects.toThrow('Unknown option');
  });
});
