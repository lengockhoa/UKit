import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { runHook } from '../../template_project/.claude/hooks/session-episode-start.mjs';
import {
  triggerEpisodeStart, resolveEpisodeCli, compareVersions, EPISODE_START_MIN_INTERVAL_MS,
} from '../../template_project/.claude/ukit/runtime/self-improve-trigger.mjs';
import { writeEpisode, recordedEpisodeKeys } from '../../src/core/memory/episodes.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';
import { inspectEpisodeCli } from '../../src/cli/commands/doctor.js';

const LEDGER_MOD = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
const REPO_BIN = path.resolve('bin/ukit');
const SESSION = 'sess-open';

let root;
let home;
let savedHome;
let ledger;

const store = () => path.join(root, '.ukit', 'storage');
const episodes = async () => (await loadRecords(root, { homeDir: home })).filter((r) => r.type === 'episode');
const receipt = (r) => ledger.recordLedgerEvent(
  { type: 'receipt', receipt: { ts: Date.now(), toolUseId: `tu-${Math.random()}`, ...r } },
  { projectRoot: root, payload: { session_id: SESSION }, harness: 'test' },
);
async function route(taskInstanceId, prompt) {
  const dir = path.join(root, '.claude', 'ukit');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'skill-router-state.json'), JSON.stringify({
    sessionId: SESSION, requestKey: `req-${taskInstanceId}`, taskInstanceId, fingerprint: `fp-${taskInstanceId}`,
    routingContext: { lastExplicitUserPromptText: prompt },
  }));
}
async function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  return null;
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-epstart-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-epstart-home-'));
  savedHome = process.env.HOME;
  process.env.HOME = home;
  ledger = await import(`${pathToFileURL(LEDGER_MOD).href}?${Math.random()}`);
  await fs.mkdir(store(), { recursive: true });
  await fs.writeFile(path.join(store(), 'config.json'), JSON.stringify({ learning: { episodes: { autoWrite: true } } }));
  await fs.writeFile(path.join(store(), 'cli.json'), JSON.stringify({ node: process.execPath, bin: REPO_BIN, version: '0.0.0' }));
  // Open session: task-1 finished (spooled), task-2 still running.
  await route('task-1', 'add retry to uploader');
  await receipt({ kind: 'write', success: true, toolName: 'Edit', file: path.join(root, 'src/up.js') });
  await route('task-2', 'fix the parser crash');
  await receipt({ kind: 'write', success: true, toolName: 'Edit', file: path.join(root, 'src/parse.js') });
});
afterEach(async () => {
  process.env.HOME = savedHome;
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

describe('SessionStart episode trigger', () => {
  it('a compact-source start writes the finished task while the session stays open; throttled repeat spawns nothing; SessionEnd adds no duplicate', async () => {
    const payload = { hook_event_name: 'SessionStart', source: 'compact', session_id: SESSION };
    expect((await runHook({ payload, projectRoot: root })).code).toBe(0);

    const written = await waitFor(async () => { const e = await episodes(); return e.length > 0 ? e : null; });
    expect(written?.map((e) => e.meta.taskInstanceId)).toEqual(['task-1']);
    expect(written[0].text).toContain('Task: add retry to uploader');

    // (2) inside the throttle window: nothing spawned, nothing written.
    let spawned = 0;
    const markerBefore = await fs.readFile(path.join(store(), 'learning', 'episode-start.json'), 'utf8');
    const again = await triggerEpisodeStart({ projectRoot: root, spawnImpl: () => { spawned += 1; return { on() {}, unref() {} }; } });
    expect(again).toBe(false);
    expect(spawned).toBe(0);
    expect((await runHook({ payload, projectRoot: root })).code).toBe(0);
    expect(await fs.readFile(path.join(store(), 'learning', 'episode-start.json'), 'utf8')).toBe(markerBefore);
    expect(await episodes()).toHaveLength(1);

    // Past the window it launches again (and is still idempotent).
    const later = Date.now() + EPISODE_START_MIN_INTERVAL_MS + 1000;
    expect(await triggerEpisodeStart({ projectRoot: root, now: later, spawnImpl: () => { spawned += 1; return { on() {}, unref() {} }; } })).toBe(true);
    expect(spawned).toBe(1);

    // (3) SessionEnd afterwards: the already-written task is a no-op; only the open task is new.
    const { ledger: live, ledgerKey } = await (await import('../../src/core/memory/episodes.js')).resolveLedger(root, SESSION);
    const res = await writeEpisode(root, { ledger: live, ledgerKey, homeDir: home });
    expect(res.spooled).toBe(0);
    const keys = (await episodes()).map((e) => e.meta.taskKey);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
    expect(recordedEpisodeKeys(await loadRecords(root, { homeDir: home })).size).toBe(2);
  });

  it('Codex-shaped run (no SessionStart/SessionEnd): the next routed prompt records the finished task; worker outcome is recorded for doctor', async () => {
    const idx = path.join(root, '.claude', 'ukit', 'index');
    const rt = path.join(root, '.claude', 'ukit', 'runtime');
    await fs.mkdir(idx, { recursive: true });
    await fs.mkdir(rt, { recursive: true });
    await fs.copyFile(path.resolve('template_project/.claude/ukit/index/route-catalog.mjs'), path.join(idx, 'route-catalog.mjs'));
    await fs.copyFile(path.resolve('template_project/.claude/ukit/runtime/self-improve-trigger.mjs'), path.join(rt, 'self-improve-trigger.mjs'));
    await fs.writeFile(path.join(store(), 'config.json'), JSON.stringify({
      learning: { episodes: { autoWrite: true }, selfImprove: { enabled: false } },
    }));
    const { execFileSync } = await import('node:child_process');
    const env = { ...process.env, HOME: home };
    delete env.UKIT_SELF_IMPROVE;
    execFileSync(process.execPath, [path.resolve('template_project/.claude/ukit/index/route-task.mjs'), '--root', root, 'continue the parser fix'], {
      cwd: root, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    });
    const written = await waitFor(async () => { const e = await episodes(); return e.length > 0 ? e : null; });
    expect(written?.map((e) => e.meta.taskInstanceId)).toContain('task-1');
    const result = await waitFor(async () => {
      try { const r = JSON.parse(await fs.readFile(path.join(store(), 'learning', 'episode-start-result.json'), 'utf8')); return r.ok === null ? null : r; } catch { return null; }
    });
    expect(result).toMatchObject({ ok: true });
    expect(result.recorded).toBeGreaterThanOrEqual(1);
    expect((await inspectEpisodeCli({ projectRoot: root, runtimeVersion: '0.0.0' })).join('\n')).toMatch(/last run ok \(recorded=/);
  });

  it('a worker that cannot run leaves its failure where doctor shows it', async () => {
    await fs.rm(path.join(store(), 'cli.json'));
    const { runEpisodeStartWorker } = await import('../../template_project/.claude/ukit/runtime/self-improve-trigger.mjs');
    const savedPath = process.env.PATH;
    process.env.PATH = path.join(root, 'empty');
    let out;
    try { out = await runEpisodeStartWorker(root); } finally { process.env.PATH = savedPath; }
    expect(out.ok).toBe(false);
    expect((await inspectEpisodeCli({ projectRoot: root, runtimeVersion: null })).join('\n')).toMatch(/episode start trigger: last run failed - cli\.json missing/);
  });

  it('is a silent no-op when autoWrite is off and never throws on a bad root', async () => {
    await fs.writeFile(path.join(store(), 'config.json'), JSON.stringify({ learning: { episodes: { autoWrite: false } } }));
    expect(await triggerEpisodeStart({ projectRoot: root, spawnImpl: () => { throw new Error('must not spawn'); } })).toBe(false);
    expect((await runHook({ payload: {}, projectRoot: path.join(root, 'nope') })).code).toBe(0);
    expect((await runHook(undefined)).code).toBe(0);
  });
});

describe('episode CLI resolver (stale CLI fallback)', () => {
  it('compares versions', () => {
    expect(compareVersions('3.5.3', '3.5.4')).toBe(-1);
    expect(compareVersions('ukit 3.5.4', '3.5.4')).toBe(0);
    expect(compareVersions('3.10.0', '3.9.9')).toBe(1);
    expect(compareVersions('x', '3.5.4')).toBeNull();
  });

  async function fakePathCli(version) {
    const bindir = path.join(root, 'fakebin');
    await fs.mkdir(bindir, { recursive: true });
    const file = path.join(bindir, 'ukit');
    await fs.writeFile(file, `#!/bin/sh\necho "${version}"\n`);
    await fs.chmod(file, 0o755);
    return bindir;
  }
  async function installMeta(version) {
    const dir = path.join(root, '.claude', 'ukit', '.ukit');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'install.json'), JSON.stringify({ version }));
  }

  it('with cli.json missing and an older PATH ukit: refuses, records a reason doctor shows', async () => {
    await fs.rm(path.join(store(), 'cli.json'));
    await installMeta('3.5.4');
    const bindir = await fakePathCli('3.5.1');
    const res = await resolveEpisodeCli(root, { PATH: bindir });
    expect(res.reason).toMatch(/older than the project runtime 3\.5\.4/);
    const lines = await inspectEpisodeCli({ projectRoot: root, runtimeVersion: '3.5.4' });
    expect(lines.join('\n')).toMatch(/cli\.json\) missing or invalid - rerun ukit install/);
    expect(lines.join('\n')).toMatch(/episodes not written by hooks: .*older than the project runtime/);
    // The probe result is cached by binary path + mtime.
    const cache = JSON.parse(await fs.readFile(path.join(store(), 'cache', 'ukit-cli-probe.json'), 'utf8'));
    expect(cache.version).toBe('3.5.1');
  });

  it('accepts a PATH ukit that is not older, and a valid cli.json always wins', async () => {
    await installMeta('3.5.4');
    const bindir = await fakePathCli('3.5.4');
    expect((await resolveEpisodeCli(root, { PATH: bindir })).source).toBe('cli.json');
    await fs.rm(path.join(store(), 'cli.json'));
    const res = await resolveEpisodeCli(root, { PATH: bindir });
    expect(res.source).toBe('path');
    expect(res.reason).toBeUndefined();
  });

  it('POSIX: spawns the probed ABSOLUTE path with no shell (so the 20s SIGKILL reaches the real process)', async () => {
    await installMeta('3.5.4');
    const bindir = await fakePathCli('3.5.4');
    await fs.rm(path.join(store(), 'cli.json'));
    const res = await resolveEpisodeCli(root, { PATH: bindir }, 'linux');
    expect(res).toMatchObject({ cmd: path.join(bindir, 'ukit'), pre: [], shell: false, source: 'path' });
  });

  // Injected platform/env: the win32 branch is exercised off Windows (NOT run on real Windows).
  // The lookup uses host-native path.join (identical to win32 on Windows), so a real `ukit.cmd`
  // file on a `;`-separated PATH proves PATHEXT order here.
  it('win32 (injected): PATHEXT finds ukit.cmd, spawns it through a shell with the path quoted', async () => {
    await fs.rm(path.join(store(), 'cli.json'));
    await installMeta('0.0.1'); // older runtime: the probe may fail to run a .cmd here, which must not refuse
    const bindir = path.join(root, 'win bin');
    await fs.mkdir(bindir, { recursive: true });
    const posixShim = path.join(bindir, 'ukit'); // extensionless sh shim: must NOT be picked on win32
    await fs.writeFile(posixShim, '#!/bin/sh\necho 9.9.9\n');
    const winName = path.join(bindir, 'ukit.cmd');
    await fs.writeFile(winName, '@echo off\r\n');
    const res = await resolveEpisodeCli(root, { Path: bindir, PATHEXT: '.EXE;.cmd' }, 'win32');
    expect(res.source).toBe('path');
    expect(res.shell).toBe(true);
    // PATHEXT is spelled like the file here: only Windows itself promises to ignore case (a Linux disk does not).
    expect(res.cmd.toLowerCase()).toBe(`"${winName}"`.toLowerCase());
  });

  it('win32 (injected): no PATH entry means a recorded reason, never a bare-name spawn', async () => {
    await fs.rm(path.join(store(), 'cli.json'));
    const res = await resolveEpisodeCli(root, { Path: path.join(root, 'nowhere'), PATHEXT: '.CMD' }, 'win32');
    expect(res.reason).toMatch(/no ukit on PATH/);
  });

  it('M2: importing self-improve-trigger.mjs runs no sync fs (it is imported inside an armed SessionStart deadline)', async () => {
    const src = await fs.readFile(path.resolve('template_project/.claude/ukit/runtime/self-improve-trigger.mjs'), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    // Top-level (column 0) statements that execute at import: the `if (isMainModule())` guard and
    // module-scope consts. Collect isMainModule's body and every column-0 non-declaration line.
    const fnBody = /function isMainModule\(\)\s*\{[\s\S]*?\n\}/.exec(code)?.[0] ?? '';
    expect(fnBody).not.toBe('');
    expect(fnBody).not.toMatch(/\b\w*Sync\s*\(/);
    const topLevel = code.split('\n').filter((l) => /^(?:const|let|var)\s/.test(l)).join('\n');
    expect(topLevel).not.toMatch(/\b\w*Sync\s*\(/);
    expect(code).not.toMatch(/import\s*\{[^}]*\w+Sync[^}]*\}\s*from\s*'node:fs'/);
  });

  it('worker launched through a SYMLINKED entry path still runs (argv[1] keeps the link spelling)', async () => {
    const { spawnSync } = await import('node:child_process');
    const realDir = path.resolve('template_project/.claude/ukit/runtime');
    const link = path.join(root, 'linked-runtime');
    await fs.symlink(realDir, link);
    const bare = path.join(root, 'proj');
    await fs.mkdir(path.join(bare, '.ukit', 'storage'), { recursive: true });
    const res = spawnSync(process.execPath, [path.join(link, 'self-improve-trigger.mjs'), '--episode-start', bare], {
      encoding: 'utf8', timeout: 30000, env: { ...process.env, PATH: '' },
    });
    expect(res.status).toBe(0);
    // A worker that really ran leaves its outcome (here: no ukit resolvable) next to the marker.
    const out = JSON.parse(await fs.readFile(path.join(bare, '.ukit', 'storage', 'learning', 'episode-start-result.json'), 'utf8'));
    expect(out.ok).toBe(false);
  });

  it('doctor flags a stale cli.json', async () => {
    const lines = await inspectEpisodeCli({ projectRoot: root, runtimeVersion: '3.5.4' });
    expect(lines.join('\n')).toMatch(/stale \(cli\.json 0\.0\.0 < runtime 3\.5\.4\) - rerun ukit install/);
  });
});

describe('a vanished project is never resurrected by the background trigger', () => {
  it('worker and state writes create nothing once <root>/.ukit/storage is gone', async () => {
    const { runEpisodeStartWorker } = await import('../../template_project/.claude/ukit/runtime/self-improve-trigger.mjs');
    const gone = path.join(root, 'deleted-project');
    const res = await runEpisodeStartWorker(gone);
    expect(res).toMatchObject({ ok: false, reason: 'project gone' });
    // resolveEpisodeCli writes episode-cli.json/probe cache: with the storage dir missing it must drop them
    await resolveEpisodeCli(gone, { PATH: '' });
    await expect(fs.stat(gone)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('a live project still gets its marker and cli state written', async () => {
    await resolveEpisodeCli(root, { PATH: '' });
    await expect(fs.stat(path.join(store(), 'learning', 'episode-cli.json'))).resolves.toBeTruthy();
  });
});
