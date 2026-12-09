// A33 / V5-11 / V5-17 — the GLOBAL half of `ukit update`: published 5.1.0 is
// installed with `npm install -g --prefix <tmp>` (never the real system), a
// project is set up and memory written, the candidate (npm pack of this repo)
// is installed into the same prefix, and `<prefix>/bin/ukit update` runs in the
// project. A local registry serving the candidate tgz (migration-check.mjs
// --serve) keeps `update`'s own `npm install -g` deterministic. Skips with an
// explicit reason when the registry/network is unavailable.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadRecordsDetailed } from '../../src/core/memory/storeV2.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OLD_VERSION = process.env.UKIT_A33_GLOBAL_OLD_VERSION || '5.1.0';
const PKG = '@ngockhoale/ukit';
const candidateVersion = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;

let tmp; let home; let root; let prefix; let env; let reg;
let skipReason = null;
let ids; let before; let oldSeen; let updateOut = '';

const globalPkg = () => path.join(prefix, 'lib', 'node_modules', '@ngockhoale', 'ukit');
const ukit = (args, timeout = 300_000) => {
  const r = spawnSync(path.join(prefix, 'bin', 'ukit'), args, { cwd: root, encoding: 'utf8', timeout, env, input: '' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const npm = (args, cwd, e = env) => spawnSync('npm', args, { cwd, encoding: 'utf8', timeout: 480_000, env: e });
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
  { op: 'add', payload: { type: 'derived_fact', scope: 'repo', text, createdBy: 'a33g', projectId: id.projectId, ...extra }, idempotencyKey: 'g-' + text }, { classifyAdd: c });
const keep = await add('gu keeps the okapi rollout checklist in docs');
const old = await add('gu deploy target is the legacy tapir cluster');
const next = await add('gu deploy target is the new tapir cluster', { supersedes: [old.record.id] }, () => ({ action: 'SUPERSEDE', targetId: old.record.id }));
const gone = await add('gu forgettable quokka credential rotation note');
console.log(JSON.stringify({ projectId: id.projectId, keep: keep.record.id, old: old.record.id, next: next.record.id, gone: gone.record.id }));
`;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a33g-'));
  home = path.join(tmp, 'home'); root = path.join(tmp, 'project'); prefix = path.join(tmp, 'prefix');
  const dl = path.join(tmp, 'dl');
  for (const d of [home, root, prefix, dl]) fs.mkdirSync(d, { recursive: true });
  const npmrcDefault = path.join(tmp, 'npmrc-default');
  fs.writeFileSync(npmrcDefault, '');
  env = {
    ...process.env, HOME: home, USERPROFILE: home, CI: '1', npm_config_prefix: prefix,
    NPM_CONFIG_USERCONFIG: npmrcDefault, npm_config_cache: path.join(tmp, 'npm-cache'),
    UKIT_CODEX_PLUGIN: 'off', UKIT_NO_UPDATE_CHECK: '1',
    PATH: `${path.join(prefix, 'bin')}${path.delimiter}${process.env.PATH}`,
  };
  delete env.CLAUDE_PROJECT_DIR;

  const oldInst = npm(['install', '-g', '--prefix', prefix, '--no-audit', '--no-fund', `${PKG}@${OLD_VERSION}`], tmp);
  if (oldInst.status !== 0) { skipReason = `cannot install ${PKG}@${OLD_VERSION} globally (offline / registry unavailable)`; return; }
  oldSeen = JSON.parse(fs.readFileSync(path.join(globalPkg(), 'package.json'), 'utf8')).version;

  spawnSync('git', ['init', '-q'], { cwd: root });
  expect(ukit(['install', '--tools=claude']).status).toBe(0);
  const w = path.join(tmp, 'writer.mjs');
  fs.writeFileSync(w, WRITER);
  const wr = spawnSync(process.execPath, [w, pathToFileURL(globalPkg()).href, root, home], { cwd: root, encoding: 'utf8', timeout: 120_000, env });
  expect(wr.status, wr.stderr).toBe(0);
  ids = JSON.parse(wr.stdout.trim().split('\n').pop());
  expect(ukit(['memory', 'forget', ids.gone]).status).toBe(0);
  before = await snapshot();

  const pack = npm(['pack', REPO, '--silent', '--pack-destination', dl], tmp);
  const tgz = pack.status === 0 ? fs.readdirSync(dl).find((f) => f.endsWith('.tgz')) : null;
  expect(tgz, pack.stderr).toBeTruthy();
  const tgzPath = path.join(dl, tgz);

  // Local registry for the @ngockhoale scope so `ukit update`'s own npm install -g gets the candidate.
  reg = spawn(process.execPath, [path.join(REPO, 'scripts', 'release', 'migration-check.mjs'), '--serve', tgzPath], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((res, rej) => { reg.once('error', rej); reg.stdout.once('data', (d) => res(Number(String(d).trim()))); });

  const candInst = npm(['install', '-g', '--prefix', prefix, '--no-audit', '--no-fund', tgzPath], tmp);
  expect(candInst.status, candInst.stderr).toBe(0);
  // `update`'s own `npm install -g` resolves the @ngockhoale scope to the local registry.
  env['npm_config_@ngockhoale:registry'] = `http://127.0.0.1:${port}/`;
  updateOut = ukit(['update'], 600_000).out;
}, 1_500_000);

afterAll(() => {
  if (reg) reg.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

describe('A33 global update (published 5.1.0 -> candidate, isolated prefix)', { timeout: 300_000 }, () => {
  const guard = (fn) => async (ctx) => (skipReason ? ctx.skip(skipReason) : fn(ctx));

  it('starts from the old published version, differing from the candidate', guard(() => {
    expect(oldSeen).toBe(OLD_VERSION);
    expect(oldSeen).not.toBe(candidateVersion);
    expect(before.byId[ids.old].superseded_by).toBe(ids.next);
    expect(before.byId[ids.gone].status).toBe('archived');
  }));

  it('global install in the prefix now equals the candidate package.json version', guard(() => {
    const v = JSON.parse(fs.readFileSync(path.join(globalPkg(), 'package.json'), 'utf8')).version;
    expect(v).toBe(candidateVersion);
    expect(ukit(['--version']).out).toContain(candidateVersion);
    expect(updateOut.length).toBeGreaterThan(0);
  }));

  it('memory records, forget and supersession survive the global update', guard(async () => {
    const after = await snapshot();
    expect(after.state).toBe('ok');
    for (const id of Object.keys(before.byId)) {
      expect(after.byId[id], id).toBeTruthy();
      expect(after.byId[id].text).toBe(before.byId[id].text);
      expect(after.byId[id].status).toBe(before.byId[id].status);
    }
    expect(after.byId[ids.next].supersedes).toEqual([ids.old]);
  }));

  it('candidate CLI recall returns old records and honours forget/supersession', guard(() => {
    expect(ukit(['memory', 'recall', 'okapi rollout checklist']).out).toContain('okapi');
    const sup = ukit(['memory', 'recall', 'deploy target tapir cluster']).out;
    expect(sup).toContain('new tapir');
    expect(sup).not.toContain('legacy tapir');
    expect(ukit(['memory', 'recall', 'quokka credential rotation']).out).not.toContain('quokka');
  }));
});
