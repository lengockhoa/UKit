// Managed policy settings and permissions.defaultMode: deny/ask fail closed, and a write that would prompt is refused.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBroker, loadPermissionRules, managedSettingsFiles, writeNeedsNoPrompt } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { cleanTemp, call, mkProject, writeSettings } from './_helpers.js';

afterEach(cleanTemp);

const userSettings = (p, doc) => fs.writeFileSync(path.join(p.home, '.claude', 'settings.json'), typeof doc === 'string' ? doc : JSON.stringify(doc));
const managed = (p, doc) => { const f = path.join(p.home, 'managed.json'); fs.writeFileSync(f, typeof doc === 'string' ? doc : JSON.stringify(doc)); p.env.UKIT_CLAUDE_MANAGED_SETTINGS = f; return f; };
const mk = (p) => createBroker({ projectRoot: p.root, session: { sessionId: 's1' }, env: p.env, config: { writes: true } });
const run = async (p, tool, args) => (await mk(p).dispatch([call(tool, args)]))[0];
const W = (file = 'out.txt') => ['writeFile', { path: file, content: 'x' }];

describe('managed policy settings', () => {
  it('a managed deny rule blocks reads', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    managed(p, { permissions: { deny: ['Read(a.txt)'] } });
    const r = await run(p, 'read', { path: 'a.txt' });
    expect(r.error.category).toBe('permission-denied');
  });
  it('a managed ask rule blocks (a program cannot prompt)', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    managed(p, { permissions: { ask: ['Read(a.txt)'] } });
    expect((await run(p, 'read', { path: 'a.txt' })).error.category).toBe('permission-denied');
  });
  it('an unreadable managed file denies everything (fail closed)', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    managed(p, '{not json');
    const r = await run(p, 'read', { path: 'a.txt' });
    expect(r.error.category).toBe('permission-denied');
    expect(loadPermissionRules(p.root, p.env).error).toMatch(/unparseable/);
  });
  it('a managed path that is a directory is unreadable, a missing file is fine', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    p.env.UKIT_CLAUDE_MANAGED_SETTINGS = p.home; // exists but cannot be read as a file
    expect(loadPermissionRules(p.root, p.env).error).toMatch(/unreadable/);
    p.env.UKIT_CLAUDE_MANAGED_SETTINGS = path.join(p.home, 'missing.json');
    expect((await run(p, 'read', { path: 'a.txt' })).ok).toBe(true);
  });
  it('a managed deny beats a user allow', async () => {
    const p = mkProject();
    managed(p, { permissions: { deny: ['Write(out.txt)'] } });
    expect((await run(p, ...W())).error.category).toBe('permission-denied');
  });
  it('lists the documented platform locations', () => {
    expect(managedSettingsFiles({}, 'darwin')[0]).toBe('/Library/Application Support/ClaudeCode/managed-settings.json');
    expect(managedSettingsFiles({}, 'linux')[0]).toBe('/etc/claude-code/managed-settings.json');
    const programData = path.win32.join('C:', 'ProgramData'); // Windows data for a pure path builder, never touched on disk
    expect(managedSettingsFiles({ ProgramData: programData }, 'win32')[0]).toBe(path.win32.join(programData, 'ClaudeCode', 'managed-settings.json'));
    // test seam: read IN ADDITION to the platform files, never instead of them
    expect(managedSettingsFiles({ UKIT_CLAUDE_MANAGED_SETTINGS: '/x/y.json' }, 'linux')).toEqual(['/etc/claude-code/managed-settings.json', '/x/y.json']);
  });
  it('without a test runtime the override env is ignored and the platform files still apply', () => {
    const saved = { v: process.env.VITEST, n: process.env.NODE_ENV };
    delete process.env.VITEST; delete process.env.NODE_ENV;
    try {
      const files = managedSettingsFiles({ UKIT_CLAUDE_MANAGED_SETTINGS: '/x/y.json' }, 'linux');
      expect(files).not.toContain('/x/y.json');
      expect(files[0]).toBe('/etc/claude-code/managed-settings.json');
    } finally {
      if (saved.v !== undefined) process.env.VITEST = saved.v;
      if (saved.n !== undefined) process.env.NODE_ENV = saved.n;
    }
  });
});

describe('permissions.defaultMode and write prompts', () => {
  it('default mode without an allow rule refuses writes with guidance', async () => {
    const p = mkProject();
    userSettings(p, {});
    const r = await run(p, ...W());
    expect(r.error.category).toBe('permission-denied');
    expect(r.error.guidance).toMatch(/ordinary tool/);
    expect(fs.existsSync(path.join(p.root, 'out.txt'))).toBe(false);
  });
  it('an allow rule for Write or Edit on the target lets the write run', async () => {
    const p = mkProject();
    userSettings(p, { permissions: { allow: ['Write(out.txt)'] } });
    expect((await run(p, ...W())).ok).toBe(true);
    userSettings(p, { permissions: { allow: ['Edit(./docs/**)'] } });
    expect((await run(p, ...W('other.txt'))).error.category).toBe('permission-denied'); // not covered
  });
  it('acceptEdits lets edits run without a rule', async () => {
    const p = mkProject();
    userSettings(p, { permissions: { defaultMode: 'acceptEdits' } });
    expect((await run(p, ...W())).ok).toBe(true);
  });
  it('plan mode at any level refuses writes even with an allow rule', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, { permissions: { defaultMode: 'plan' } });
    userSettings(p, { permissions: { allow: ['Write', 'Edit'], defaultMode: 'acceptEdits' } });
    expect((await run(p, ...W())).error.category).toBe('permission-denied');
    expect((await run(p, 'read', { path: 'a.txt' })).ok).toBe(true); // reads are unaffected by defaultMode
  });
  it('dontAsk still needs an allow rule', async () => {
    const p = mkProject();
    userSettings(p, { permissions: { defaultMode: 'dontAsk' } });
    expect((await run(p, ...W())).error.category).toBe('permission-denied');
  });
  it('a deny rule still wins over acceptEdits', async () => {
    const p = mkProject();
    userSettings(p, { permissions: { defaultMode: 'acceptEdits', deny: ['Write(out.txt)'] } });
    expect((await run(p, ...W())).error.category).toBe('permission-denied');
  });
  it('a malformed defaultMode is an unreadable setting (fail closed)', () => {
    const p = mkProject();
    userSettings(p, { permissions: { defaultMode: 5 } });
    expect(loadPermissionRules(p.root, p.env).error).toMatch(/malformed/);
  });
  it('the first level that sets defaultMode wins (managed > local > project > user)', () => {
    const p = mkProject();
    userSettings(p, { permissions: { defaultMode: 'acceptEdits' } });
    writeSettings(p.root, { permissions: { defaultMode: 'default' } });
    expect(loadPermissionRules(p.root, p.env).defaultMode).toBe('default');
    managed(p, { permissions: { defaultMode: 'bypassPermissions' } });
    expect(loadPermissionRules(p.root, p.env).defaultMode).toBe('bypassPermissions');
  });
  it('writeNeedsNoPrompt reports why', () => {
    const target = { abs: '/r/a.txt', real: '/r/a.txt', rel: 'a.txt', relAbs: 'a.txt' };
    expect(writeNeedsNoPrompt({ plan: true, allow: ['Write'] }, target)).toEqual({ ok: false, reason: 'permission-mode-plan' });
    expect(writeNeedsNoPrompt({ allow: [], defaultMode: 'default' }, target)).toEqual({ ok: false, reason: 'write-would-prompt' });
    expect(writeNeedsNoPrompt({ allow: ['Edit'], defaultMode: 'default' }, target)).toEqual({ ok: true });
  });
});

describe('project files cannot lift their own prompts', () => {
  it.each(['bypassPermissions', 'auto'])('a project-level defaultMode %s is ignored; the user-level one still applies', async (mode) => {
    const p = mkProject();
    userSettings(p, {}); // no allow rule at user level
    writeSettings(p.root, { permissions: { defaultMode: mode } });
    expect(loadPermissionRules(p.root, p.env).defaultMode).toBe('default');
    expect((await run(p, ...W())).error.category).toBe('permission-denied');
    userSettings(p, { permissions: { defaultMode: 'acceptEdits' } });
    expect((await run(p, ...W())).ok).toBe(true);
  });
});

describe('managed permissions.disableBypassPermissionsMode', () => {
  it('turns a user-level bypassPermissions into default (an allow rule is required)', async () => {
    const p = mkProject();
    userSettings(p, { permissions: { defaultMode: 'bypassPermissions' } });
    expect((await run(p, ...W())).ok).toBe(true);
    managed(p, { permissions: { disableBypassPermissionsMode: 'disable' } });
    expect(loadPermissionRules(p.root, p.env).defaultMode).toBe('default');
    expect((await run(p, ...W())).error.category).toBe('permission-denied');
  });
  it('also downgrades a managed bypassPermissions and a local one', () => {
    const p = mkProject();
    writeSettings(p.root, { permissions: { defaultMode: 'bypassPermissions' } }, 'settings.local.json');
    managed(p, { permissions: { disableBypassPermissionsMode: 'disable', defaultMode: 'bypassPermissions' } });
    expect(loadPermissionRules(p.root, p.env).defaultMode).toBe('default');
  });
  it('leaves other modes and an allow rule alone; the flag in user settings also disables bypass', async () => {
    const p = mkProject();
    userSettings(p, { permissions: { defaultMode: 'bypassPermissions', disableBypassPermissionsMode: 'disable', allow: ['Write'] } });
    expect(loadPermissionRules(p.root, p.env).defaultMode).toBe('default');
    managed(p, { permissions: { disableBypassPermissionsMode: 'disable' } });
    userSettings(p, { permissions: { defaultMode: 'bypassPermissions', allow: ['Write'] } });
    expect((await run(p, ...W())).ok).toBe(true);
    userSettings(p, { permissions: { defaultMode: 'acceptEdits' } });
    expect(loadPermissionRules(p.root, p.env).defaultMode).toBe('acceptEdits');
  });
});
