// Registering the ukit-codemode MCP server: .mcp.json + .codex/config.toml merge, idempotence, removal of only our entry.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { codeModeRegistrationState, mergeCodexToml, mergeMcpJson, registerCodeMode, unregisterCodeMode } from '../../src/core/codeModeRegistration.js';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (root, rel) => fs.existsSync(path.join(root, rel));
const OURS = { command: 'node', args: ['.claude/ukit/codemode/server.mjs'] };

describe('mergeMcpJson', () => {
  it('creates the file content when there is none', () => {
    const r = mergeMcpJson(null, true);
    expect(r.status).toBe('written');
    expect(JSON.parse(r.text)).toEqual({ mcpServers: { 'ukit-codemode': OURS } });
  });
  it('keeps the other servers and other keys', () => {
    const cur = JSON.stringify({ extra: 1, mcpServers: { other: { command: 'x' } } });
    const doc = JSON.parse(mergeMcpJson(cur, true).text);
    expect(doc.extra).toBe(1);
    expect(doc.mcpServers.other).toEqual({ command: 'x' });
    expect(doc.mcpServers['ukit-codemode']).toEqual(OURS);
  });
  it('is idempotent', () => {
    const once = mergeMcpJson(null, true).text;
    const again = mergeMcpJson(once, true);
    expect(again.status).toBe('unchanged');
    expect(again.text).toBe(once);
  });
  it('keeps an owner entry of the same name', () => {
    const cur = JSON.stringify({ mcpServers: { 'ukit-codemode': { command: 'mine' } } });
    const r = mergeMcpJson(cur, true);
    expect(r.status).toBe('kept');
    expect(r.text).toBe(cur);
    expect(mergeMcpJson(cur, false).status).toBe('absent'); // and never removes it
  });
  it('removes only our entry', () => {
    const cur = mergeMcpJson(JSON.stringify({ mcpServers: { other: { command: 'x' } } }), true).text;
    const r = mergeMcpJson(cur, false);
    expect(r.status).toBe('removed');
    expect(JSON.parse(r.text)).toEqual({ mcpServers: { other: { command: 'x' } } });
  });
  it('reports an unreadable file and leaves it', () => {
    for (const bad of ['{nope', '[]', '{"mcpServers":[]}']) {
      const r = mergeMcpJson(bad, true);
      expect(r.status).toBe('unreadable');
      expect(r.text).toBe(bad);
    }
  });
});

describe('mergeCodexToml', () => {
  const owner = '# my settings\nmodel = "x"\n\n[mcp_servers.other]\ncommand = "y" # keep\n';
  it('appends a marked block and preserves everything else', () => {
    const r = mergeCodexToml(owner, true);
    expect(r.status).toBe('written');
    expect(r.text.startsWith(owner)).toBe(true);
    expect(r.text).toContain('[mcp_servers.ukit-codemode]');
    expect(r.text).toContain('args = [".claude/ukit/codemode/server.mjs"]');
  });
  it('is idempotent and round-trips to the original text', () => {
    const once = mergeCodexToml(owner, true).text;
    expect(mergeCodexToml(once, true)).toMatchObject({ status: 'unchanged', text: once });
    const off = mergeCodexToml(once, false);
    expect(off.status).toBe('removed');
    expect(off.text).toBe(owner);
  });
  it('keeps an owner table of the same name', () => {
    const cur = '[mcp_servers."ukit-codemode"]\ncommand = "mine"\n';
    expect(mergeCodexToml(cur, true)).toMatchObject({ status: 'kept', text: cur });
  });
  it('preserves CRLF and a BOM', () => {
    const cur = '﻿model = "x"\r\n';
    const r = mergeCodexToml(cur, true);
    expect(r.text.startsWith('﻿')).toBe(true);
    expect(r.text).not.toMatch(/[^\r]\n/);
    expect(mergeCodexToml(r.text, false).text).toBe(cur);
  });
  it('removing from a file without our block changes nothing', () => {
    expect(mergeCodexToml(owner, false)).toMatchObject({ status: 'absent', text: owner });
  });
});

describe('registerCodeMode / unregisterCodeMode', () => {
  it('registers .mcp.json, skips Codex without a .codex directory, and is idempotent', async () => {
    const { root } = mkProject();
    expect(await registerCodeMode({ projectRoot: root })).toEqual({ mcp: 'written', codex: 'no-host' });
    expect(await registerCodeMode({ projectRoot: root })).toEqual({ mcp: 'unchanged', codex: 'no-host' });
    expect(JSON.parse(read(root, '.mcp.json')).mcpServers['ukit-codemode']).toEqual(OURS);
    expect(exists(root, '.codex')).toBe(false);
  });
  it('writes .codex/config.toml when the project has .codex', async () => {
    const { root } = mkProject({ '.codex/config.toml': '# mine\n' });
    expect((await registerCodeMode({ projectRoot: root })).codex).toBe('written');
    expect(read(root, '.codex/config.toml')).toContain('# mine\n');
    expect(await codeModeRegistrationState({ projectRoot: root })).toEqual({ mcp: 'registered', codex: 'registered' });
  });
  it('disable removes only ours and keeps the owner file and entries', async () => {
    const { root } = mkProject({ '.mcp.json': JSON.stringify({ mcpServers: { other: { command: 'x' } } }), '.codex/config.toml': 'model = "x"\n' });
    await registerCodeMode({ projectRoot: root });
    expect(await unregisterCodeMode({ projectRoot: root })).toEqual({ mcp: 'removed', codex: 'removed' });
    expect(JSON.parse(read(root, '.mcp.json'))).toEqual({ mcpServers: { other: { command: 'x' } } });
    expect(read(root, '.codex/config.toml')).toBe('model = "x"\n');
  });
  it('deletes .mcp.json only when UKit created it and nothing else is in it', async () => {
    const a = mkProject();
    await registerCodeMode({ projectRoot: a.root });
    await unregisterCodeMode({ projectRoot: a.root });
    expect(exists(a.root, '.mcp.json')).toBe(false);
    const b = mkProject({ '.mcp.json': '{}\n' });
    await registerCodeMode({ projectRoot: b.root });
    await unregisterCodeMode({ projectRoot: b.root });
    expect(JSON.parse(read(b.root, '.mcp.json'))).toEqual({});
  });
  it('an owner-defined same-name entry is kept on register and on unregister', async () => {
    const own = JSON.stringify({ mcpServers: { 'ukit-codemode': { command: 'mine' } } });
    const { root } = mkProject({ '.mcp.json': own });
    expect((await registerCodeMode({ projectRoot: root })).mcp).toBe('kept');
    expect((await unregisterCodeMode({ projectRoot: root })).mcp).toBe('absent');
    expect(read(root, '.mcp.json')).toBe(own);
  });
  it('unregister on a project that never registered touches nothing', async () => {
    const { root } = mkProject({ 'a.txt': 'x' });
    expect(await unregisterCodeMode({ projectRoot: root })).toEqual({ mcp: 'absent', codex: 'no-host' });
    expect(exists(root, '.mcp.json')).toBe(false);
  });
  it('an unreadable .mcp.json is reported and left alone', async () => {
    const { root } = mkProject({ '.mcp.json': '{nope' });
    expect((await registerCodeMode({ projectRoot: root })).mcp).toBe('unreadable');
    expect(read(root, '.mcp.json')).toBe('{nope');
  });
});

describe('install, update and uninstall wiring', () => {
  it('uninstall removes the registration and leaves unrelated entries', async () => {
    const { uninstallUkit } = await import('../../src/core/uninstall.js');
    const { root } = mkProject({ '.mcp.json': JSON.stringify({ mcpServers: { other: { command: 'x' } } }), '.claude/ukit/.ukit/install.json': JSON.stringify({ tool: 'ukit', version: '0', files: [] }) });
    await registerCodeMode({ projectRoot: root });
    await uninstallUkit({ projectRoot: root });
    expect(JSON.parse(read(root, '.mcp.json'))).toEqual({ mcpServers: { other: { command: 'x' } } });
  });
  it('the install pipeline registers only when codeMode.enabled is true', () => {
    const src = fs.readFileSync('src/core/runInstallPipeline.js', 'utf8');
    expect(src).toMatch(/\.enabled === true/);
    expect(src).toContain('registerCodeMode');
  });
  it('the template config leaves Code Mode disabled so a fresh install registers nothing', () => {
    expect(JSON.parse(fs.readFileSync('template_project/ukit/storage/config.json', 'utf8')).codeMode.enabled).toBe(false);
  });
});
