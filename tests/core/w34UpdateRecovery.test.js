import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runInstallAfterUpdate, readInstalledGlobalVersion, isPublishedVersion, rollbackGlobalPackage, UKIT_PACKAGE_NAME,
} from '../../src/core/update.js';
import { preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot } from '../../src/core/updateSafety.js';
import { recordGlobalRollback, readJournal, describeInterruption } from '../../src/core/installJournal.js';

let tmp; let proj; let globalRoot; let logs;
const META = '.claude/ukit/.ukit/install.json';
const put = (rel, c) => { const a = path.join(proj, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); return a; };
const read = (rel) => fs.readFileSync(path.join(proj, rel), 'utf8');
const USER = {
  '.claude/settings.json': '{"model":"opus","permissions":{"allow":["Bash(ls)"]}}\n',
  '.ukit/storage/config.json': '{"autonomy":{"level":"free-run"}}\n',
  '.omp/config.yml': 'model: custom\n',
  'CLAUDE.md': '# owner notes\n',
  'AGENTS.md': '# owner agents\n',
};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w34-upd-'));
  proj = path.join(tmp, 'proj');
  globalRoot = path.join(tmp, 'global', 'node_modules');
  for (const [rel, c] of Object.entries(USER)) put(rel, c);
  put(META, JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [{ p: '.claude/settings.json', t: 'config' }] }));
  // owner content that is not tracked by the UKit ledger
  put('.claude/skills/my-skill/SKILL.md', 'my skill');
  put('.ukit/playbooks/my-flow.md', 'my playbook');
  put('docs/memory/topics/owner-knowledge.md', 'knowledge');
  put('src/app.js', 'export const app = 1;\n');
  logs = [];
});
afterEach(() => { vi.restoreAllMocks(); vi.doUnmock('../../src/core/update.js'); process.exitCode = undefined; fs.rmSync(tmp, { recursive: true, force: true }); });

// npm stub: `npm root -g` answers the temp global root; everything else is recorded.
function npmStub({ install = 0, view = (args) => ({ status: 0, stdout: `${args[1].split('@').pop()}\n` }) } = {}) {
  const calls = [];
  const fn = vi.fn((cmd, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'root') return { status: 0, stdout: `${globalRoot}\n` };
    if (args[0] === 'view') return view(args);
    if (args[0] === 'install') return { status: install };
    if (args[0] === '--version') return { status: 0, stdout: '10.0.0' };
    return { status: 0, stdout: '' };
  });
  fn.calls = calls;
  return fn;
}
function writeGlobal(version) {
  const dir = path.join(globalRoot, '@ngockhoale', 'ukit');
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bin', 'ukit'), '#!/usr/bin/env node\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: UKIT_PACKAGE_NAME, version }));
}

async function loadRun({ installed = '4.0.1', install, order = [], updateThrows = null }) {
  vi.resetModules();
  const runInstall = vi.fn((a) => { order.push('install'); return install(a); });
  vi.doMock('../../src/core/update.js', () => ({
    UKIT_PACKAGE_NAME,
    updateUkit: vi.fn(() => { order.push('npm-install-g'); if (updateThrows) throw new Error(updateThrows); }),
    readInstalledGlobalVersion: () => installed,
    runInstallAfterUpdate: runInstall,
    runAdvisorRefreshAfterUpdate: vi.fn(),
  }));
  const { runUpdate } = await import('../../src/cli/commands/update.js');
  vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
  return { runUpdate, runInstall };
}
function realSafety(npm, over = {}, order = []) {
  return {
    preflightUpdate: async (a) => { order.push('preflight'); return preflightUpdate({ ...a, spawnSync: npm }); },
    createUpdateSnapshot: async (a) => { order.push('snapshot'); return createUpdateSnapshot(a); },
    restoreUpdateSnapshot: async (a) => { order.push('restore'); return restoreUpdateSnapshot(a); },
    verifyInstalledPackage: () => { order.push('verify'); return { status: 'ok', problems: [], notes: [] }; },
    isGlobalUkitLinked: () => false,
    isPublishedVersion: (v) => isPublishedVersion(v, { spawnSync: npm }),
    rollbackGlobalPackage: (v) => rollbackGlobalPackage(v, { spawnSync: npm }),
    recordGlobalRollback,
    refreshAdvisor: vi.fn(),
    ...over,
  };
}
// A half-applied refresh: corrupts owner configs, records a new managed file in its ledger, then exits non-zero.
const brokenInstall = () => {
  for (const rel of Object.keys(USER)) put(rel, 'CORRUPT');
  put('.claude/ukit/new-runtime.mjs', 'new');
  put(META, JSON.stringify({ tool: 'ukit', version: '4.0.1', files: [{ p: '.claude/settings.json' }, { p: '.claude/ukit/new-runtime.mjs' }] }));
  return { ran: false, reason: 'install-exited-1' };
};

describe('update failure handling keeps exact recovery conditions', () => {
  // V5-11 #57
  it('each failure kind gets its own recovery: preflight aborts, npm failure leaves the project, refresh failure restores and rolls back', async () => {
    const npm = npmStub();
    // preflight failure: corrupt metadata
    put(META, '{ broken');
    let r = await loadRun({ install: brokenInstall });
    await r.runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm) });
    expect(logs.join('\n')).toMatch(/Update NOT started — preflight failed, nothing was changed/);
    expect(r.runInstall).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(proj, '.claude/ukit/.ukit/update-snapshots'))).toBe(false);
    // npm failure: project untouched
    put(META, JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    logs = [];
    r = await loadRun({ install: brokenInstall, updateThrows: 'EACCES' });
    await r.runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm) });
    expect(logs.join('\n')).toMatch(/npm update failed: EACCES/);
    expect(logs.join('\n')).toMatch(/The project was not touched/);
    expect(r.runInstall).not.toHaveBeenCalled();
    // CLI located failure: no restore, retry hint only
    logs = [];
    r = await loadRun({ install: () => ({ ran: false, reason: 'global-bin-not-found' }) });
    await r.runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm) });
    expect(logs.join('\n')).toMatch(/upgraded CLI could not be located/);
    expect(logs.join('\n')).not.toMatch(/PROJECT files restored/);
    // refresh failure: project restored and global rolled back
    logs = [];
    r = await loadRun({ install: brokenInstall });
    await r.runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm) });
    const out = logs.join('\n');
    expect(out).toMatch(/PROJECT files restored from the snapshot and verified/);
    expect(out).toMatch(/Global CLI rolled back to 4\.0\.0/);
    expect(process.exitCode).toBe(1);
  });

  // V5-11 #96
  it('validation happens before any downstream effect: preflight, snapshot, npm, provenance check, then refresh', async () => {
    const order = [];
    const npm = npmStub();
    const { runUpdate } = await loadRun({ install: () => ({ ran: true, reason: null }), order });
    await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm, {}, order) });
    expect(order).toEqual(['preflight', 'snapshot', 'npm-install-g', 'verify', 'install']);
    const order2 = [];
    const r2 = await loadRun({ install: () => ({ ran: true, reason: null }), order: order2 });
    await r2.runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm, { verifyInstalledPackage: () => { order2.push('verify'); return { status: 'mismatch', problems: ['integrity differs'], notes: [] }; } }, order2) });
    expect(order2).toEqual(['preflight', 'snapshot', 'npm-install-g', 'verify']);
  });
});

describe('owner state survives a failed update', () => {
  // V5-11 #63
  // V5-13 #186
  it('restores owner settings and configs byte for byte and never touches custom skills, playbooks, knowledge or project data', async () => {
    const npm = npmStub();
    const { runUpdate } = await loadRun({ install: brokenInstall });
    await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm, { isPublishedVersion: () => false }) });
    for (const [rel, c] of Object.entries(USER)) expect(read(rel)).toBe(c);
    expect(read('.claude/skills/my-skill/SKILL.md')).toBe('my skill');
    expect(read('.ukit/playbooks/my-flow.md')).toBe('my playbook');
    expect(read('docs/memory/topics/owner-knowledge.md')).toBe('knowledge');
    expect(read('src/app.js')).toBe('export const app = 1;\n');
    // the file the failed refresh created is removed, and the old ledger is back
    expect(fs.existsSync(path.join(proj, '.claude/ukit/new-runtime.mjs'))).toBe(false);
    expect(JSON.parse(read(META)).version).toBe('4.0.0');
  });

  // V5-11 #489
  it('recovering twice from the same snapshot does not double apply or corrupt state', async () => {
    const snap = await createUpdateSnapshot({ projectRoot: proj, previousGlobalVersion: '4.0.0', now: 1000 });
    brokenInstall();
    const first = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: snap.dir });
    const after1 = Object.fromEntries(Object.keys(USER).map((r) => [r, read(r)]));
    const second = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: snap.dir });
    expect(first).toMatchObject({ ok: true, mismatches: [], failures: [] });
    expect(second).toMatchObject({ ok: true, mismatches: [], failures: [], restored: first.restored });
    expect(Object.fromEntries(Object.keys(USER).map((r) => [r, read(r)]))).toEqual(after1);
    expect(after1['.claude/settings.json']).toBe(USER['.claude/settings.json']);
  });
});

describe('supported rollback path', () => {
  // V5-11 #285
  it('a failed refresh runs the real rollback command and a failing rollback is reported, never claimed', async () => {
    const npm = npmStub({ install: 1 });
    const { runUpdate } = await loadRun({ install: brokenInstall });
    await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm) });
    expect(npm.calls).toContain(`install -g ${UKIT_PACKAGE_NAME}@4.0.0`);
    const out = logs.join('\n');
    expect(out).toMatch(/Global rollback failed \(npm exited with code 1\)/);
    expect(out).toMatch(/GLOBAL package was NOT rolled back — it is still 4\.0\.1/);
    expect(out).not.toMatch(/Global CLI rolled back to/);
  });

  // V5-11 #227
  it('a rollback leaves traceable evidence: journal entry with from, to and result, plus the snapshot manifest', async () => {
    const npm = npmStub();
    const { runUpdate } = await loadRun({ install: brokenInstall });
    await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm) });
    const j = await readJournal(path.join(proj, META));
    expect(j.globalRollback).toMatchObject({ from: '4.0.1', to: '4.0.0', ok: true, reason: null });
    expect(describeInterruption(j)).toBeNull();
    const snaps = fs.readdirSync(path.join(proj, '.claude/ukit/.ukit/update-snapshots'));
    expect(snaps).toHaveLength(1);
    const manifest = JSON.parse(fs.readFileSync(path.join(proj, '.claude/ukit/.ukit/update-snapshots', snaps[0], 'manifest.json'), 'utf8'));
    expect(manifest.previousGlobalVersion).toBe('4.0.0');
    expect(manifest.files.find((f) => f.rel === '.claude/settings.json')).toMatchObject({ existed: true });
  });

  // V5-11 #187
  it('the rollback effect is retried only when supported: unchanged version, linked install or unpublished previous version skip it', async () => {
    const npm = npmStub();
    let r = await loadRun({ installed: '4.0.0', install: brokenInstall });
    await r.runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm) });
    r = await loadRun({ install: brokenInstall });
    await r.runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety: realSafety(npm, { isGlobalUkitLinked: () => true }) });
    r = await loadRun({ install: brokenInstall });
    await r.runUpdate({ packageVersion: '4.0.0-local', argv: [], cwd: proj, safety: realSafety(npmStub({ view: () => ({ status: 1, stdout: '' }) })) });
    expect(npm.calls.filter((c) => c.startsWith('install -g'))).toEqual([]);
    const out = logs.join('\n');
    expect(out).toMatch(/linked\/dev \(symlinked\) — skipping automatic global rollback/);
    expect(out).toMatch(/Previous version 4\.0\.0-local is not a known published release/);
    // a non-semver version is refused without asking the registry
    const probe = npmStub();
    expect(isPublishedVersion('latest', { spawnSync: probe })).toBe(false);
    expect(probe).not.toHaveBeenCalled();
  });
});

describe('install child invocation semantics', () => {
  // V5-11 #58
  it('keeps each failure reason distinct and never scaffolds a directory without UKit markers', () => {
    const plain = path.join(tmp, 'plain');
    fs.mkdirSync(plain);
    fs.writeFileSync(path.join(plain, 'CLAUDE.md'), 'x');
    const probe = npmStub();
    expect(runInstallAfterUpdate({ projectRoot: plain, spawnSync: probe })).toEqual({ ran: false, reason: 'not-a-ukit-project' });
    expect(probe).not.toHaveBeenCalled();
    expect(fs.readdirSync(plain)).toEqual(['CLAUDE.md']);
    const timeout = vi.fn(() => ({ error: Object.assign(new Error('t'), { code: 'ETIMEDOUT' }) }));
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: timeout }).reason).toBe('global-root-query-timeout');
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: npmStub() }).reason).toBe('global-bin-not-found');
    writeGlobal('4.0.1');
    const child = (res) => vi.fn((cmd, args) => (args[0] === 'root' ? { status: 0, stdout: `${globalRoot}\n` } : res));
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: child({ error: new Error('spawn EPERM') }) }).reason).toBe('install-failed: spawn EPERM');
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: child({ status: 3 }) }).reason).toBe('install-exited-3');
    const ok = child({ status: 0 });
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: ok, execPath: '/node' })).toEqual({ ran: true, reason: null });
    const [cmd, args, opts] = ok.mock.calls.at(-1);
    expect(cmd).toBe('/node');
    expect(args).toEqual([path.join(globalRoot, '@ngockhoale', 'ukit', 'bin', 'ukit'), 'install']);
    expect(opts.cwd).toBe(proj);
  });

  // V5-11 #245
  // V5-11 #477
  it('reads the destination version from the installed package on disk, not from the running process', () => {
    writeGlobal('4.2.7');
    expect(readInstalledGlobalVersion({ spawnSync: npmStub() })).toBe('4.2.7');
    writeGlobal('4.2.8');
    expect(readInstalledGlobalVersion({ spawnSync: npmStub() })).toBe('4.2.8');
    fs.rmSync(path.join(globalRoot, '@ngockhoale'), { recursive: true });
    expect(readInstalledGlobalVersion({ spawnSync: npmStub() })).toBeNull();
  });
});
