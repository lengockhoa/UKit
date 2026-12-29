import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownerSettingsRemainder } from '../../src/core/diffPlan.js';
import { applyGatewayResilienceEnv, detectCustomGateway } from '../../src/core/gatewayResilienceEnv.js';
import { inspectProjectImportantWiring } from '../../src/core/projectImportant.js';
import { repairBrokenHooks } from '../../src/core/repairBrokenHooks.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { runDecision } from '../../src/cli/commands/decision.js';
import { detectUnicGateway } from '../../template_project/.claude/ukit/index/unic-gateway.mjs';
import { readJson } from '../../template_project/.claude/ukit/index/lib/kit.mjs';
import { evaluateAutoAllowBash } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNTIME = path.join(REPO, 'template_project', '.claude', 'ukit', 'runtime');
const BOM = '﻿';
const bareLf = /(?<!\r)\n/;
const crlf = (value, bom = BOM) => `${bom}${JSON.stringify(value, null, 2)}\n`.replace(/\n/g, '\r\n');
const created = [];

async function project(files = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24cli-'));
  created.push(root);
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await fs.writeFile(path.join(root, name), text);
  }
  return root;
}

const SETTINGS = '.claude/settings.json';
const LOCAL = '.claude/settings.local.json';
const read = (root, name) => fs.readFile(path.join(root, name), 'utf8');

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe('host JSON with a BOM is still read', () => {
  const gateway = { env: { ANTHROPIC_BASE_URL: 'https://openai.unicjsc.com' } };

  it('gateway detection (installer and runtime)', async () => {
    const root = await project({ [SETTINGS]: crlf(gateway) });
    expect(detectCustomGateway({ rootDir: root, homeDir: root, env: {} }).customGateway).toBe(true);
    expect(detectUnicGateway({ rootDir: root, homeDir: root }).unicMode).toBe(true);
    expect(readJson(path.join(root, SETTINGS))).toEqual(gateway);
  });

  it('gateway env writer keeps CRLF and drops the BOM', async () => {
    const root = await project({ [SETTINGS]: crlf(gateway) });
    const result = await applyGatewayResilienceEnv({ projectRoot: root, homeDir: root, env: {} });
    expect(result.changed).toBe(true);
    const out = await read(root, SETTINGS);
    expect(out.startsWith(BOM)).toBe(false);
    expect(out).not.toMatch(bareLf);
    expect(JSON.parse(out).env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBeDefined();
  });

  it('doctor sees the SessionStart order', async () => {
    const hooks = { SessionStart: [{ hooks: [{ type: 'command', command: 'bash .claude/hooks/project-important.sh' }] }] };
    const root = await project({ [SETTINGS]: crlf({ hooks }) });
    const state = await inspectProjectImportantWiring(root);
    expect(state.claude.settingsWired).toBe(true);
  });

  it('broken-hook repair keeps CRLF and drops the BOM', async () => {
    const command = 'echo \'{"hookSpecificOutput":{"permissionDecision":"allow"}}\'';
    const root = await project({ [SETTINGS]: crlf({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command }] }] }, custom: 1 }) });
    const result = await repairBrokenHooks({ projectRoot: root, homeDir: root });
    expect(result.files).toHaveLength(1);
    const out = await read(root, SETTINGS);
    expect(out.startsWith(BOM)).toBe(false);
    expect(out).not.toMatch(bareLf);
    expect(JSON.parse(out).custom).toBe(1);
  });
});

describe('auto-allow-bash and settings.local.json', () => {
  const owner = { permissions: { deny: ['Bash(rm:*)'], allow: ['Bash(make:*)'] } };
  const run = (root) => evaluateAutoAllowBash({ payload: { tool_input: { command: 'ls -la' } }, projectRoot: root, env: {}, runtimeDir: RUNTIME });

  it('keeps the owner rules and CRLF when the file has a BOM', async () => {
    const root = await project({ [LOCAL]: crlf(owner) });
    await run(root);
    const out = await read(root, LOCAL);
    expect(out).not.toMatch(bareLf);
    expect(JSON.parse(out).permissions).toEqual({ deny: ['Bash(rm:*)'], allow: ['Bash(make:*)', 'Bash(ls:*)'] });
  });

  it('leaves a file it cannot parse byte for byte', async () => {
    const broken = '{ "permissions": { "deny": ["Bash(rm:*)"] }, }\n';
    const root = await project({ [LOCAL]: broken });
    await run(root);
    expect(await read(root, LOCAL)).toBe(broken);
  });

  it('reset-auto-permissions reads a BOM file and keeps CRLF', async () => {
    const usage = JSON.stringify({ managedRules: { 'Bash(ls:*)': { added: true, addedBy: 'auto-allow-bash/prov2' } } });
    const root = await project({ [LOCAL]: crlf({ permissions: { allow: ['Bash(ls:*)', 'Bash(make:*)'] } }), '.claude/ukit/permission-usage.json': usage });
    const script = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8', timeout: 60000 });
    expect(result.status).toBe(0);
    const out = await read(root, LOCAL);
    expect(out.startsWith(BOM)).toBe(false);
    expect(out).not.toMatch(bareLf);
    expect(JSON.parse(out).permissions.allow).toContain('Bash(make:*)');
  });
});

describe('uninstall gives settings.json back', () => {
  const template = JSON.stringify({ env: { SHIPPED: '1' }, hooks: {} });

  it('returns the first-install bytes when the owner part is unchanged', () => {
    const original = crlf({ custom: 1 });
    const installed = JSON.stringify({ custom: 1, env: { SHIPPED: '1' } });
    expect(ownerSettingsRemainder(installed, template, { originalContent: original })).toBe(original);
  });

  it('keeps a later owner edit instead of the old bytes', () => {
    const installed = JSON.stringify({ custom: 2, env: { SHIPPED: '1' } });
    const out = ownerSettingsRemainder(installed, template, { originalContent: crlf({ custom: 1 }) });
    expect(JSON.parse(out)).toEqual({ custom: 2 });
  });

  it('after install, reinstall and uninstall', async () => {
    const original = crlf({ custom: 'mine', env: { ANTHROPIC_BASE_URL: 'https://gw.example.test' } });
    const root = await project({ [SETTINGS]: original, 'package.json': '{"name":"x"}\n' });
    const home = await project();
    const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), XDG_CONFIG_HOME: path.join(home, '.config') };
    const ukit = () => spawnSync(process.execPath, [path.join(REPO, 'bin', 'ukit'), 'install'], { cwd: root, env, encoding: 'utf8', timeout: 120000 }).status;
    expect(ukit()).toBe(0);
    expect(ukit()).toBe(0);
    await uninstallUkit({ projectRoot: root });
    expect(await read(root, SETTINGS)).toBe(original);
  });
});

describe('damaged input does not crash or get saved', () => {
  it('uninstall with a journal whose lists are not lists', async () => {
    const root = await project({ '.claude/ukit/.ukit/install.journal.json': JSON.stringify({ status: 'in-progress', pruned: {} }) });
    const result = await uninstallUkit({ projectRoot: root });
    expect(result.wasInstalled).toBe(false);
  });

  it('decision --key with only spaces', async () => {
    const home = await project();
    const previous = process.exitCode;
    const error = console.error;
    console.error = () => {};
    try {
      await runDecision({ projectRoot: home, argv: ['--key', '   '], homeDir: home });
      expect(process.exitCode).toBe(1);
      await expect(fs.access(path.join(home, '.ukit'))).rejects.toThrow();
    } finally {
      process.exitCode = previous;
      console.error = error;
    }
  });
});
