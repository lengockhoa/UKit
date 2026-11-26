// Fixture tests: a fake spawn scripts `claude` output; no real claude CLI is ever invoked.
import { describe, it, expect } from 'vitest';
import { claudeInvocation, installCodexPlugin, formatCodexPluginReport } from '../../src/core/codexPlugin.js';

const ID = 'codex@openai-codex';
const ok = (obj) => ({ status: 0, stdout: typeof obj === 'string' ? obj : JSON.stringify(obj), stderr: '' });

function fake(script) {
  const calls = [];
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    const key = args.join(' ');
    const h = script.find(([prefix]) => key.startsWith(prefix));
    const v = h ? h[1] : ok([]);
    return typeof v === 'function' ? v(calls) : v;
  };
  return { spawn, calls };
}
const keys = (calls) => calls.map((c) => c.args.join(' '));
const base = { projectRoot: '/tmp/my proj', env: {}, platform: 'linux' };

describe('installCodexPlugin (fixture spawn)', () => {
  it('skips when claude is missing', async () => {
    const { spawn } = fake([['--version', { error: Object.assign(new Error('x'), { code: 'ENOENT' }), status: null }]]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r.status).toBe('skipped');
    expect(r.reason).toBe('claude-cli-not-found');
  });

  it('keeps an existing user install untouched', async () => {
    const { spawn, calls } = fake([['--version', ok('2.0')], ['plugin list', ok([{ id: ID, version: '9.9.9', scope: 'user', enabled: true }])]]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r.status).toBe('already-installed');
    expect(r.scope).toBe('user');
    expect(keys(calls).some((k) => k.includes('install'))).toBe(false);
  });

  it('never re-enables a user-disabled plugin', async () => {
    const { spawn, calls } = fake([['--version', ok('2.0')], ['plugin list', ok([{ id: ID, scope: 'user', enabled: false }])]]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r.status).toBe('disabled-by-user');
    expect(keys(calls)).toEqual(['--version', 'plugin list --json']);
  });

  it('repairs a half install (marketplace present, plugin missing)', async () => {
    let listed = 0;
    const { spawn, calls } = fake([
      ['--version', ok('2.0')],
      ['plugin list', () => ok(listed++ === 0 ? [] : [{ id: ID, scope: 'local', enabled: true }])],
      ['plugin marketplace list', ok([{ name: 'openai-codex' }])],
      ['plugin install', ok({})],
    ]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r.status).toBe('repaired');
    expect(r.reloadHint).toBe(true);
    expect(keys(calls).some((k) => k.includes('marketplace add'))).toBe(false);
  });

  it('clean install: marketplace add + install --scope local + verify', async () => {
    let listed = 0;
    const { spawn, calls } = fake([
      ['--version', ok('2.0')],
      ['plugin list', () => ok(listed++ === 0 ? [] : [{ id: ID, scope: 'local', enabled: true }])],
      ['plugin marketplace list', ok([])],
      ['plugin marketplace add', ok({})],
      ['plugin install', ok({})],
    ]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r.status).toBe('installed');
    expect(r.scope).toBe('local');
    const k = keys(calls);
    expect(k).toContain('plugin marketplace add openai/codex-plugin-cc --json');
    expect(k).toContain(`plugin install ${ID} --scope local --json`);
    expect(calls.every((c) => c.options.cwd === '/tmp/my proj')).toBe(true);
  });

  it('policy refusal fails with policy: prefix and redacts secrets', async () => {
    const { spawn } = fake([
      ['--version', ok('2.0')], ['plugin list', ok([])], ['plugin marketplace list', ok([{ name: 'openai-codex' }])],
      ['plugin install', { status: 1, stdout: '', stderr: 'blocked by managed policy token sk-abcdef1234567890 Bearer abc.def\nmore' }],
    ]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r.status).toBe('failed');
    expect(r.reason.startsWith('policy:')).toBe(true);
    expect(r.reason).not.toMatch(/sk-abcdef|abc\.def/);
  });

  it('timeout fails', async () => {
    const { spawn } = fake([
      ['--version', ok('2.0')], ['plugin list', ok([])], ['plugin marketplace list', ok([{ name: 'openai-codex' }])],
      ['plugin install', { status: null, error: Object.assign(new Error('t'), { code: 'ETIMEDOUT' }) }],
    ]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r.status).toBe('failed');
    expect(r.reason).toContain('timeout');
  });

  it('fails when plugin is not listed after install', async () => {
    const { spawn } = fake([
      ['--version', ok('2.0')], ['plugin list', ok([])], ['plugin marketplace list', ok([{ name: 'openai-codex' }])], ['plugin install', ok({})],
    ]);
    const r = await installCodexPlugin({ ...base, spawn });
    expect(r).toMatchObject({ status: 'failed', reason: 'not-listed-after-install' });
  });

  it('dryRun spawns nothing; env off skips', async () => {
    const { spawn, calls } = fake([]);
    expect((await installCodexPlugin({ ...base, spawn, dryRun: true })).status).toBe('dry-run');
    expect((await installCodexPlugin({ ...base, spawn, env: { UKIT_CODEX_PLUGIN: 'off' } })).reason).toBe('disabled-by-config');
    expect((await installCodexPlugin({ ...base, spawn, enabled: false })).status).toBe('skipped');
    expect(calls).toHaveLength(0);
  });

  it('never throws on invalid JSON', async () => {
    const { spawn } = fake([['--version', ok('2.0')], ['plugin list', ok('not json')]]);
    expect((await installCodexPlugin({ ...base, spawn })).status).toBe('failed');
  });
});

describe('claudeInvocation', () => {
  it('uses cmd.exe on win32 and spawns directly on POSIX', () => {
    const w = claudeInvocation(['plugin', 'list', '--json'], { platform: 'win32', env: {} });
    expect(w.command).toBe('cmd.exe');
    expect(w.args).toEqual(['/d', '/s', '/c', 'claude plugin list --json']);
    expect(w.options.windowsVerbatimArguments).toBe(true);
    expect(claudeInvocation([ID], { platform: 'linux' })).toMatchObject({ command: 'claude', args: [ID] });
  });
  it('rejects unsafe args', () => {
    for (const bad of ['a&b', 'a b', '$(x)', 'a|b', '']) {
      expect(() => claudeInvocation([bad], { platform: 'win32' })).toThrow(/unsafe/);
    }
  });
});

describe('formatCodexPluginReport', () => {
  it('states plugin-only scope', () => {
    const lines = formatCodexPluginReport({ status: 'installed', pluginId: ID, scope: 'local', reloadHint: true });
    expect(lines[0]).toContain('/reload-plugins');
    expect(lines.join(' ')).toContain('plugin only');
    expect(formatCodexPluginReport({ status: 'failed', reason: 'x' })[0]).toContain('UKit install continued');
  });
});
