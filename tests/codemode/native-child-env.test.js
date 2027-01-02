// The engine child must not inherit the server's environment (API keys, tokens): only a minimal allowlist is passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { minimalChildEnv } from '../../template_project/.claude/ukit/codemode/native-bridge.mjs';
import { createNativeQuickJsEngine } from '../../template_project/.claude/ukit/codemode/engine.mjs';
import { DEFAULT_BUDGETS } from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import { openNativeSession, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';

// Env values are data handed to a pure allowlist filter; the home dir is a temp-based name, never created or read.
const FAKE_HOME = path.join(os.tmpdir(), 'cm-env-home');
const SECRET_ENV = { PATH: '/usr/bin', HOME: FAKE_HOME, TMPDIR: '/tmp', LANG: 'en_US.UTF-8', ANTHROPIC_API_KEY: 'sk-ant-secret', OPENAI_API_KEY: 'sk-secret', GITHUB_TOKEN: 'ghp_x', NODE_OPTIONS: '--inspect' };
let dir;
afterEach(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); dir = null; resetNativeBackendCache?.(); });

describe('minimalChildEnv', () => {
  it('keeps only the allowlist and drops secrets', () => {
    const e = minimalChildEnv(SECRET_ENV);
    expect(e).toEqual({ PATH: '/usr/bin', HOME: FAKE_HOME, TMPDIR: '/tmp', LANG: 'en_US.UTF-8' });
    expect(JSON.stringify(e)).not.toMatch(/secret|ghp_/);
  });
  it('carries the Windows basics and skips empty values', () => {
    const e = minimalChildEnv({ SystemRoot: 'C:\\Windows', WINDIR: 'C:\\Windows', TEMP: path.win32.join('C:', 'T'), TMP: path.win32.join('C:', 'T'), Path: path.win32.join('C:', 'x'), LANG: '', ANTHROPIC_API_KEY: 'k' });
    expect(Object.keys(e).sort()).toEqual(['Path', 'SystemRoot', 'TEMP', 'TMP', 'WINDIR']);
  });
});

describe('engine and loader pass the minimal env to the child', () => {
  it('createNativeQuickJsEngine opens the session with childEnv and no secrets', async () => {
    let opts = null;
    const native = {
      resolveNativeBackend: () => ({ ok: true, bin: 'fake' }), getNativeCapabilities: async () => ['codemode'],
      openNativeSession(_op, _payload, o) { opts = o; return { pid: null, send() {}, kill() {}, done: Promise.resolve({ ok: false, reason: 'crashed' }) }; },
    };
    await createNativeQuickJsEngine({ native, env: SECRET_ENV }).execute({ program: 'return 1', tools: [], budgets: { ...DEFAULT_BUDGETS, deadlineMs: 200 }, signal: new AbortController().signal, onToolCall: async () => [] });
    expect(opts.childEnv).toEqual(minimalChildEnv(SECRET_ENV));
    expect(opts.childEnv.ANTHROPIC_API_KEY).toBeUndefined();
  });
  it('openNativeSession spawns with exactly childEnv when given, and inherits when not', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-env-'));
    const bin = path.join(dir, 'fake-native'); fs.writeFileSync(bin, '');
    const seen = [];
    const spawnImpl = (_bin, _args, o) => { seen.push(o); throw Object.assign(new Error('stop here'), { code: 'STOP' }); };
    const env = { UKIT_NATIVE_BIN: bin };
    const a = openNativeSession('codemode', {}, { env, spawnImpl, childEnv: { PATH: '/x' } });
    const b = openNativeSession('codemode', {}, { env, spawnImpl });
    expect(seen[0].env).toEqual({ PATH: '/x' });
    expect('env' in seen[1]).toBe(false);
    expect(a.pid).toBeNull(); expect(b.pid).toBeNull();
  });
});
