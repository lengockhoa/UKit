// A33 / V5-17 — memory written by an OLDER published UKit survives a real
// cross-version refresh by the current CLI. The old package is fetched with
// `npm pack @ngockhoale/ukit@<OLD>` (registry read only); when it cannot be
// obtained (offline) the suite skips with an explicit reason. Records are
// written with the old package's own modules + CLI (isolated HOME, temp git
// project); the current `bin/ukit install` (the project half of `ukit update`;
// the global `npm install -g` half would mutate the machine) then runs on the
// same project and HOME.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadRecordsDetailed } from '../../src/core/memory/storeV2.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NEW_BIN = path.join(REPO, 'bin', 'ukit');
const OLD_VERSION = process.env.UKIT_A33_OLD_VERSION || '5.2.24';
const ENV_BASE = { PATH: process.env.PATH, UKIT_CODEX_PLUGIN: 'off', UKIT_NO_UPDATE_CHECK: '1' };

let tmp;
let home;
let root;
let oldPkg;
let skipReason = null;
let ids;
let before;
let projectIdBefore;
let oldVersionSeen;
let cliVersion;

const run = (bin, args) => {
  const r = spawnSync(process.execPath, [bin, ...args], {
    cwd: root, encoding: 'utf8', timeout: 120_000,
    env: { ...ENV_BASE, HOME: home, USERPROFILE: home },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const snapshot = async () => {
  const { state, records } = await loadRecordsDetailed(root, { homeDir: home });
  return { state, byId: Object.fromEntries(records.map((r) => [r.id, r])) };
};

const WRITER = `
const [,, pkg, root, home] = process.argv;
const { mutateMemory } = await import(pkg + '/src/core/memory/mutateMemory.js');
const { resolveProjectIdentity } = await import(pkg + '/src/core/memory/projectIdentity.js');
const id = await resolveProjectIdentity(root, { homeDir: home });
const add = (text, extra = {}, c = () => null) => mutateMemory({ kind: 'project', projectRoot: root, homeDir: home },
  { op: 'add', payload: { type: 'derived_fact', scope: 'repo', text, createdBy: 'a33x', projectId: id.projectId, ...extra }, idempotencyKey: 'x-' + text }, { classifyAdd: c });
const keep = await add('xv keeps the zebra deployment checklist in docs');
const old = await add('xv deploy target is the legacy walrus cluster');
const next = await add('xv deploy target is the new walrus cluster', { supersedes: [old.record.id] }, () => ({ action: 'SUPERSEDE', targetId: old.record.id }));
const gone = await add('xv forgettable narwhal credential rotation note');
console.log(JSON.stringify({ projectId: id.projectId, keep: keep.record.id, old: old.record.id, next: next.record.id, gone: gone.record.id }));
`;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a33x-'));
  home = path.join(tmp, 'home');
  root = path.join(tmp, 'project');
  const dl = path.join(tmp, 'dl');
  for (const d of [home, root, dl]) fs.mkdirSync(d, { recursive: true });

  const pack = spawnSync('npm', ['pack', `@ngockhoale/ukit@${OLD_VERSION}`, '--silent'], {
    cwd: dl, encoding: 'utf8', timeout: 120_000, env: { ...process.env },
  });
  const tgz = pack.status === 0 ? fs.readdirSync(dl).find((f) => f.endsWith('.tgz')) : null;
  if (!tgz) { skipReason = `cannot obtain @ngockhoale/ukit@${OLD_VERSION} (offline / registry unavailable)`; return; }
  const ex = path.join(tmp, 'old');
  fs.mkdirSync(ex);
  if (spawnSync('tar', ['xzf', path.join(dl, tgz), '-C', ex]).status !== 0) { skipReason = 'old tarball could not be extracted'; return; }
  oldPkg = path.join(ex, 'package');
  const inst = spawnSync('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: oldPkg, encoding: 'utf8', timeout: 240_000, env: { ...process.env },
  });
  if (inst.status !== 0) { skipReason = 'old package dependencies could not be installed (offline)'; return; }
  oldVersionSeen = JSON.parse(fs.readFileSync(path.join(oldPkg, 'package.json'), 'utf8')).version;
  cliVersion = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;

  spawnSync('git', ['init', '-q'], { cwd: root });
  const oldBin = path.join(oldPkg, 'bin', 'ukit');
  expect(run(oldBin, ['install', '--tools=claude']).status).toBe(0);
  const w = path.join(tmp, 'writer.mjs');
  fs.writeFileSync(w, WRITER);
  const wr = spawnSync(process.execPath, [w, pathToFileURL(oldPkg).href, root, home], {
    cwd: root, encoding: 'utf8', timeout: 120_000, env: { ...ENV_BASE, HOME: home, USERPROFILE: home },
  });
  expect(wr.status, wr.stderr).toBe(0);
  ids = JSON.parse(wr.stdout.trim().split('\n').pop());
  projectIdBefore = ids.projectId;
  expect(run(oldBin, ['memory', 'forget', ids.gone]).status).toBe(0);
  before = await snapshot();

  // Cross-version refresh with the CURRENT worktree CLI, same project + HOME.
  expect(run(NEW_BIN, ['install', '--tools=claude']).status).toBe(0);
}, 480_000);

afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

describe('A33 cross-version memory survival (old published CLI -> current)', { timeout: 120_000 }, () => {
  const guard = (fn) => async (ctx) => {
    if (skipReason) return ctx.skip(skipReason);
    return fn(ctx);
  };

  it('old and current versions differ and old setup is as expected', guard(() => {
    expect(oldVersionSeen).toBe(OLD_VERSION);
    expect(oldVersionSeen).not.toBe(cliVersion);
    expect(before.byId[ids.keep].status).toBe('active');
    expect(before.byId[ids.old].superseded_by).toBe(ids.next);
    expect(before.byId[ids.gone].status).toBe('archived');
  }));

  it('every record written by the old CLI survives the update with identical content', guard(async () => {
    const after = await snapshot();
    expect(after.state).toBe('ok');
    for (const id of Object.keys(before.byId)) {
      expect(after.byId[id], id).toBeTruthy();
      expect(after.byId[id].text).toBe(before.byId[id].text);
      expect(after.byId[id].status).toBe(before.byId[id].status);
    }
  }));

  it('forgotten state and supersession links survive the update', guard(async () => {
    const after = await snapshot();
    expect(after.byId[ids.gone].status).toBe('archived');
    expect(after.byId[ids.old].superseded_by).toBe(ids.next);
    expect(after.byId[ids.next].supersedes).toEqual([ids.old]);
    expect(after.byId[ids.next].status).toBe('active');
  }));

  it('project id is unchanged by the update', guard(async () => {
    const identity = await resolveProjectIdentity(root, { homeDir: home, mint: false });
    expect(identity?.projectId).toBe(projectIdBefore);
  }));

  it('current CLI recall returns old-version records, honours forget and supersession', guard(() => {
    expect(run(NEW_BIN, ['memory', 'recall', 'zebra deployment checklist']).out).toContain('zebra');
    const sup = run(NEW_BIN, ['memory', 'recall', 'deploy target walrus cluster']).out;
    expect(sup).toContain('new walrus');
    expect(sup).not.toContain('legacy walrus');
    expect(run(NEW_BIN, ['memory', 'recall', 'narwhal credential rotation']).out).not.toContain('narwhal');
  }));
});
