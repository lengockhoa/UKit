// Host adapters: Codex config.toml reading (fail-closed narrowing only), omp via the Claude provider, and native Claude Code
// Code Mode detection (no duplicate registration). ~18 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBroker, loadCodexPolicy } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { detectNativeCodeMode, registerCodeMode } from '../../src/core/codeModeRegistration.js';
import { cleanTemp, call, mkProject, writeSettings } from './_helpers.js';

afterEach(cleanTemp);

const codexHome = (p, toml) => { fs.mkdirSync(path.join(p.home, '.codex'), { recursive: true }); fs.writeFileSync(path.join(p.home, '.codex', 'config.toml'), toml); };
const codexProject = (p, toml) => { fs.mkdirSync(path.join(p.root, '.codex'), { recursive: true }); fs.writeFileSync(path.join(p.root, '.codex', 'config.toml'), toml); };
const trust = (p) => `[projects."${p.root}"]\ntrust_level = "trusted"\n`;
const mk = (p, integration, extra = {}) => createBroker({ projectRoot: p.root, session: { sessionId: 's1', integration }, env: p.env, config: { writes: true }, ...extra });
const one = async (b, tool, args) => (await b.dispatch([call(tool, args)]))[0];

describe('codex policy reading', () => {
  it('no config file: nothing is read, nothing is restricted', () => {
    const p = mkProject();
    expect(loadCodexPolicy(p.root, p.env)).toMatchObject({ sandboxMode: null, approvalPolicy: null, trusted: false, readOnly: false });
  });
  it('reads sandbox_mode and approval_policy from the user file', () => {
    const p = mkProject(); codexHome(p, 'approval_policy = "on-request"\nsandbox_mode = "workspace-write" # comment\n');
    expect(loadCodexPolicy(p.root, p.env)).toMatchObject({ sandboxMode: 'workspace-write', approvalPolicy: 'on-request', readOnly: false });
  });
  it('a read-only sandbox is recognised', () => {
    const p = mkProject(); codexHome(p, 'sandbox_mode = "read-only"\n');
    expect(loadCodexPolicy(p.root, p.env).readOnly).toBe(true);
  });
  it('the project file is ignored while the project is untrusted', () => {
    const p = mkProject(); codexHome(p, 'sandbox_mode = "workspace-write"\n'); codexProject(p, 'sandbox_mode = "read-only"\n');
    expect(loadCodexPolicy(p.root, p.env)).toMatchObject({ trusted: false, projectConfigRead: false, readOnly: false });
  });
  it('the project file applies once the project is trusted and overrides the user value', () => {
    const p = mkProject(); codexHome(p, `sandbox_mode = "workspace-write"\n${trust(p)}`); codexProject(p, 'sandbox_mode = "read-only"\n');
    expect(loadCodexPolicy(p.root, p.env)).toMatchObject({ trusted: true, projectConfigRead: true, readOnly: true });
  });
  it('trust_level other than trusted does not trust the project', () => {
    const p = mkProject(); codexHome(p, `[projects."${p.root}"]\ntrust_level = "untrusted"\n`); codexProject(p, 'sandbox_mode = "read-only"\n');
    expect(loadCodexPolicy(p.root, p.env).trusted).toBe(false);
  });
  it('keys inside a table are not top-level keys', () => {
    const p = mkProject(); codexHome(p, '[profiles.x]\nsandbox_mode = "read-only"\n');
    expect(loadCodexPolicy(p.root, p.env).readOnly).toBe(false);
  });
  it('an unparseable value is ignored rather than guessed (garbage never widens or invents a restriction)', () => {
    const p = mkProject(); codexHome(p, 'sandbox_mode = [read-only\n\u0000\u0000');
    expect(loadCodexPolicy(p.root, p.env)).toMatchObject({ sandboxMode: null, readOnly: false });
  });
  it('rules/*.rules files (shell execpolicy) are ignored: they do not govern file tools', () => {
    const p = mkProject(); fs.mkdirSync(path.join(p.home, '.codex', 'rules'), { recursive: true });
    fs.writeFileSync(path.join(p.home, '.codex', 'rules', 'default.rules'), 'prefix_rule(pattern=["rm"], decision="forbidden")');
    expect(loadCodexPolicy(p.root, p.env)).toMatchObject({ readOnly: false, sandboxMode: null });
  });
});

describe('codex and omp enforcement in the broker', () => {
  it('a codex session in a read-only sandbox cannot write through Code Mode', async () => {
    const p = mkProject(); codexHome(p, 'sandbox_mode = "read-only"\n');
    const r = await one(mk(p, 'codex'), 'writeFile', { path: 'a.txt', content: 'x' });
    expect(r).toMatchObject({ ok: false, error: { category: 'permission-denied' } });
    expect(r.error.message + JSON.stringify(r.error)).toContain('codex-sandbox-read-only');
    expect(fs.existsSync(path.join(p.root, 'a.txt'))).toBe(false);
  });
  it('the same read-only sandbox does not stop reads', async () => {
    const p = mkProject({ 'a.txt': 'hi' }); codexHome(p, 'sandbox_mode = "read-only"\n');
    expect((await one(mk(p, 'codex'), 'read', { path: 'a.txt' })).ok).toBe(true);
  });
  it('a workspace-write sandbox allows the write', async () => {
    const p = mkProject(); codexHome(p, 'sandbox_mode = "workspace-write"\n');
    expect((await one(mk(p, 'codex'), 'writeFile', { path: 'a.txt', content: 'x' })).ok).toBe(true);
    expect(fs.readFileSync(path.join(p.root, 'a.txt'), 'utf8')).toBe('x');
  });
  it('the codex config is not consulted for other hosts', async () => {
    const p = mkProject(); codexHome(p, 'sandbox_mode = "read-only"\n');
    expect((await one(mk(p, 'claude'), 'writeFile', { path: 'a.txt', content: 'x' })).ok).toBe(true);
  });
  it('omp: the Claude deny rules it reads through its claude provider apply', async () => {
    const p = mkProject({ 'secret.txt': 's' }); writeSettings(p.root, { permissions: { deny: ['Read(secret.txt)'] } });
    expect((await one(mk(p, 'omp'), 'read', { path: 'secret.txt' })).ok).toBe(false);
  });
  it('omp-specific permission files are ignored (no documented format), the Claude rules still bind', async () => {
    const p = mkProject({ 'a.txt': 'hi', '.omp/permissions.json': '{"deny":["a.txt"]}' });
    expect((await one(mk(p, 'omp'), 'read', { path: 'a.txt' })).ok).toBe(true);
  });
});

describe('native Claude Code Code Mode detection', () => {
  const home = (p, doc) => { fs.mkdirSync(path.join(p.home, '.claude'), { recursive: true }); fs.writeFileSync(path.join(p.home, '.claude', 'settings.json'), JSON.stringify(doc)); };
  it('nothing set: not detected', async () => {
    const p = mkProject();
    expect(await detectNativeCodeMode({ env: {}, home: p.home })).toMatchObject({ detected: false });
  });
  it('an enabled env flag is detected; a disabled one is not', async () => {
    const p = mkProject();
    expect(await detectNativeCodeMode({ env: { CLAUDE_CODE_ENABLE_CODE_MODE: '1' }, home: p.home })).toMatchObject({ detected: true, source: 'env' });
    expect(await detectNativeCodeMode({ env: { CLAUDE_CODE_ENABLE_CODE_MODE: '0' }, home: p.home })).toMatchObject({ detected: false });
  });
  it('the flag set in the user settings env block is detected; a corrupt file is not', async () => {
    const p = mkProject(); home(p, { env: { CLAUDE_CODE_CODEMODE: 'true' } });
    expect(await detectNativeCodeMode({ env: {}, home: p.home })).toMatchObject({ detected: true, source: 'settings' });
    fs.writeFileSync(path.join(p.home, '.claude', 'settings.json'), '{oops');
    expect((await detectNativeCodeMode({ env: {}, home: p.home })).detected).toBe(false);
  });
  it('registration skips the .mcp.json entry when native Code Mode is on, and adds it otherwise', async () => {
    const p = mkProject();
    const on = await registerCodeMode({ projectRoot: p.root, env: { CLAUDE_CODE_ENABLE_CODE_MODE: '1' }, home: p.home });
    expect(on.mcp).toBe('skipped-native-code-mode');
    expect(fs.existsSync(path.join(p.root, '.mcp.json'))).toBe(false);
    const off = await registerCodeMode({ projectRoot: p.root, env: {}, home: p.home });
    expect(off.mcp).not.toBe('skipped-native-code-mode');
    expect(fs.existsSync(path.join(p.root, '.mcp.json'))).toBe(true);
  });
});
