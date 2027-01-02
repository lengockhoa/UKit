// @test-size medium
// Code Mode install/upgrade smoke: one real install (runInstallPipeline) into a temp project with an isolated HOME, then enable, the
// MCP server over stdio, an update that keeps the owner's choice, disable and uninstall that removes only our entry. Stateful on purpose:
// the cases run in order on one project. Cases: 8
import './_env.js';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { runCodeMode } from '../../src/cli/commands/codemode.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE'];
const OTHER = { command: 'other-server', args: ['x'] };

let base; let proj; let cfg; let savedEnv;
const mcpPath = () => path.join(proj, '.mcp.json');
const readMcp = () => (fs.existsSync(mcpPath()) ? JSON.parse(fs.readFileSync(mcpPath(), 'utf8')) : null);
const install = (version) => runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: path.join(base, 'home') });
const quiet = async (fn) => {
  const spies = ['log', 'warn'].map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
  try { return await fn(); } finally { spies.forEach((s) => s.mockRestore()); }
};
const codemode = (...argv) => quiet(() => runCodeMode({ projectRoot: proj, argv, log: () => {} }));

// Speaks newline-delimited JSON-RPC to the installed server and resolves the replies by id.
function talk(messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['.claude/ukit/codemode/server.mjs'], { cwd: proj, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home') } });
    const replies = new Map(); let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('the server did not answer in 20 s')); }, 20000);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.stdout.on('data', (d) => {
      buf += d;
      for (let nl = buf.indexOf('\n'); nl !== -1; nl = buf.indexOf('\n')) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.id !== undefined) replies.set(msg.id, msg);
        if (replies.size === messages.filter((m) => m.id !== undefined).length) { clearTimeout(timer); child.stdin.end(); child.kill(); resolve(replies); }
      }
    });
    for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
  });
}

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  // .native expands a Windows 8.3 short name (RUNNER~1): the `~` of it breaks vite's import of a file URL
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-smoke-')));
  fs.mkdirSync(path.join(base, 'home'));
  process.env.HOME = path.join(base, 'home');
  process.env.USERPROFILE = path.join(base, 'home');
  process.env.UKIT_CODEX_PLUGIN = 'off';
  process.env.UKIT_SELF_IMPROVE = '0';
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  const meta = path.join(proj, '.claude/ukit/.ukit/install.json');
  cfg = { projectRoot: proj, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'), installMetaPath: meta, backupRoot: path.join(proj, '.claude/ukit/.ukit/backups') };
  // an owner's own server, which every later step must leave alone
  fs.writeFileSync(mcpPath(), JSON.stringify({ mcpServers: { other: OTHER } }));
  await quiet(() => install('9.9.0-cm1'));
}, 60000);

afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

describe('Code Mode install smoke', () => {
  it('a fresh install puts the runtime files in place', () => {
    for (const f of ['server.mjs', 'run.mjs', 'engine.mjs', 'broker.mjs', 'policy.mjs', 'native-bridge.mjs']) {
      expect(fs.existsSync(path.join(proj, '.claude/ukit/codemode', f)), f).toBe(true);
    }
  });

  it('is off by default: no ukit-codemode entry in .mcp.json, the owner server untouched', () => {
    expect(readMcp().mcpServers).toEqual({ other: OTHER });
    expect(fs.existsSync(path.join(proj, '.codex/config.toml')) ? fs.readFileSync(path.join(proj, '.codex/config.toml'), 'utf8') : '').not.toContain('ukit-codemode');
  });

  it('enable registers the server next to the owner entry and records the choice', async () => {
    await codemode('enable');
    expect(readMcp().mcpServers).toEqual({ other: OTHER, 'ukit-codemode': { command: 'node', args: ['.claude/ukit/codemode/server.mjs'] } });
    expect(JSON.parse(fs.readFileSync(path.join(proj, '.ukit/storage/config.json'), 'utf8')).codeMode.enabled).toBe(true);
  });

  it('the registered server answers initialize and tools/list over stdio', async () => {
    const replies = await talk([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ]);
    expect(replies.get(1).result.serverInfo.name).toBe('ukit-codemode');
    const names = replies.get(2).result.tools.map((t) => t.name);
    expect(names).toContain('run');
  });

  it('an update keeps the enabled state and the registration', async () => {
    await quiet(() => install('9.9.1-cm1'));
    expect(JSON.parse(fs.readFileSync(path.join(proj, '.ukit/storage/config.json'), 'utf8')).codeMode.enabled).toBe(true);
    expect(Object.keys(readMcp().mcpServers).sort()).toEqual(['other', 'ukit-codemode']);
  });

  it('disable removes only our entry and the update after it does not bring it back', async () => {
    await codemode('disable');
    expect(readMcp().mcpServers).toEqual({ other: OTHER });
    await quiet(() => install('9.9.2-cm1'));
    expect(readMcp().mcpServers).toEqual({ other: OTHER });
  });

  it('enable again, then uninstall takes our entry and leaves the owner server', async () => {
    await codemode('enable');
    expect(readMcp().mcpServers['ukit-codemode']).toBeDefined();
    await quiet(() => uninstallUkit({ projectRoot: proj }));
    const after = readMcp();
    expect(after.mcpServers).toEqual({ other: OTHER });
  });

  it('uninstall removed the runtime directory', () => {
    expect(fs.existsSync(path.join(proj, '.claude/ukit/codemode/server.mjs'))).toBe(false);
  });
});
