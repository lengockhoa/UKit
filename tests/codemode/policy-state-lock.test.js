// policy-state.json is read-modify-write: concurrent processes must not drop each other's changes (notably a user suspension).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withFileLock } from '../../template_project/.claude/ukit/codemode/filelock.mjs';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';

let root; let tmp;
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-ps-'))); tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-ps-x-'))); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true }); });

const POLICY = path.resolve('template_project/.claude/ukit/codemode/policy.mjs');
const childScript = (body) => { const f = path.join(tmp, `c-${Math.random().toString(36).slice(2)}.mjs`); fs.writeFileSync(f, `import * as policy from ${JSON.stringify(pathToFileURL(POLICY).href)};\nconst root = ${JSON.stringify(root)};\n${body}\n`); return f; };
const run = (file) => new Promise((resolve) => { const c = spawn(process.execPath, [file], { stdio: 'ignore' }); c.on('close', resolve); });

describe('policy-state lock', () => {
  it('a user suspension survives concurrent outcome recording in other processes', async () => {
    const recorder = () => run(childScript("for (let i = 0; i < 40; i += 1) policy.recordOutcome({ projectRoot: root, sessionId: 's' + i, modelKey: 'anthropic/test', category: i % 2 ? 'timeout' : null, durationMs: 5 });"));
    const suspender = () => run(childScript("for (let i = 0; i < 10; i += 1) policy.suspend({ projectRoot: root, scope: 'session', key: 'user-' + i, by: 'user' });"));
    const codes = await Promise.all([recorder(), recorder(), suspender(), recorder()]);
    expect(codes).toEqual([0, 0, 0, 0]);
    const keys = policy.listSuspensions(root).filter((s) => s.by === 'user').map((s) => s.key);
    for (let i = 0; i < 10; i += 1) expect(keys, `user-${i}`).toContain(`user-${i}`);
  }, 60_000);
  it('leaves no lock file behind and keeps the state parseable', () => {
    policy.suspend({ projectRoot: root, scope: 'global', by: 'user' });
    policy.recordOutcome({ projectRoot: root, sessionId: 's', modelKey: 'anthropic/test', category: null });
    const dir = path.join(root, '.ukit/storage/codemode');
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.lock'))).toEqual([]);
    expect(() => JSON.parse(fs.readFileSync(path.join(dir, 'policy-state.json'), 'utf8'))).not.toThrow();
    expect(policy.listSuspensions(root)).toHaveLength(1);
  });
  it('a lock held by a dead process is reclaimed and recording proceeds', () => {
    const dir = path.join(root, '.ukit/storage/codemode'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'policy-state.json.lock'), JSON.stringify({ owner: { pid: 2147483646, start: null }, token: 'dead' }));
    policy.suspend({ projectRoot: root, scope: 'global', by: 'user' });
    expect(policy.listSuspensions(root)).toHaveLength(1);
    expect(fs.existsSync(path.join(dir, 'policy-state.json.lock'))).toBe(false);
  });
  it('a lock whose recorded pid is alive but whose file is older than the stale window is reclaimed (pid reuse)', () => {
    const dir = path.join(root, '.ukit/storage/codemode'); fs.mkdirSync(dir, { recursive: true });
    const lock = path.join(dir, 'policy-state.json.lock');
    fs.writeFileSync(lock, JSON.stringify({ owner: { pid: process.pid, start: null }, token: 'reused' }));
    const old = new Date(Date.now() - 120_000); fs.utimesSync(lock, old, old);
    const t0 = Date.now();
    policy.suspend({ projectRoot: root, scope: 'global', by: 'user' });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(policy.listSuspensions(root)).toHaveLength(1);
    expect(fs.existsSync(lock)).toBe(false);
  });
  it('a fresh lock held by a live owner is not reclaimed by age', () => {
    const dir = path.join(root, '.ukit/storage/codemode'); fs.mkdirSync(dir, { recursive: true });
    const lock = path.join(dir, 'policy-state.json.lock');
    fs.writeFileSync(lock, JSON.stringify({ owner: { pid: process.pid, start: null }, token: 'live' }));
    let err; try { withFileLock(path.join(dir, 'policy-state.json'), () => 'ran', { timeoutMs: 100 }); } catch (e) { err = e; }
    expect(err?.code).toBe('LOCK_TIMEOUT');
  });
  it('UKIT_CODEMODE_LOADAVG is honoured only under a test runtime', async () => {
    const env = { UKIT_CODEMODE_LOADAVG: '9999' };
    policy.setEnabled(root, true);
    expect(await policy.decide({ projectRoot: root, env, cpus: 1000 })).toMatchObject({ allow: false, reasons: ['host-overloaded'] });
    const saved = { v: process.env.VITEST, n: process.env.NODE_ENV };
    delete process.env.VITEST; delete process.env.NODE_ENV;
    try { expect((await policy.decide({ projectRoot: root, env, cpus: 1000 })).reasons ?? []).not.toContain('host-overloaded'); }
    finally { if (saved.v !== undefined) process.env.VITEST = saved.v; if (saved.n !== undefined) process.env.NODE_ENV = saved.n; }
  });
});
