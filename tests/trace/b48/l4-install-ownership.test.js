// Real `bin/ukit install` processes in disposable projects: who owns a run, where each side of the state came from, and
// what two runs at once do.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { runInstallAfterUpdate } from '../../../src/core/update.js';

const BIN = path.resolve(import.meta.dirname, '../../../bin/ukit');
const roots = [];
const META = '.claude/ukit/.ukit/install.json';
const JOURNAL = '.claude/ukit/.ukit/install.journal.json';
const LOCK = '.claude/ukit/.ukit/install.lock';
const read = (p, rel) => JSON.parse(fs.readFileSync(path.join(p, rel), 'utf8'));
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-own-')));
  roots.push(root);
  const p = path.join(root, 'proj');
  for (const d of [path.join(root, 'home'), path.join(p, 'docs')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(p, 'docs/PROJECT.md'), '# owner notes 4417\n');
  fs.writeFileSync(path.join(p, 'package.json'), '{"name":"own","version":"1.0.0"}\n');
  return p;
}
function install(p, env = {}) {
  const c = spawn(process.execPath, [BIN, 'install'], { cwd: p, env: { PATH: process.env.PATH, TMPDIR: os.tmpdir(), HOME: path.join(p, '../home'), USERPROFILE: path.join(p, '../home'), CODEX_HOME: path.join(p, '../home/.codex'), CI: '1', ...env } });
  let out = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  return new Promise((resolve) => c.on('close', (code) => resolve({ code, out, pid: c.pid })));
}

let own; let first; let interrupted; let leftover; let finished; let race; let busy; let held;
beforeAll(async () => {
  own = project();
  interrupted = await install(own, { UKIT_TEST_FAULT_AT: 'apply', UKIT_UPDATE_OPERATION: 'update-aaaaaaaa-111' });
  leftover = read(own, JOURNAL);
  finished = await install(own);
  first = read(own, META);
  const shared = project();
  const both = await Promise.all([install(shared), install(shared)]);
  race = { p: shared, both, meta: read(shared, META) };
  held = project();
  fs.mkdirSync(path.join(held, path.dirname(LOCK)), { recursive: true });
  fs.writeFileSync(path.join(held, LOCK), JSON.stringify({ pid: process.pid, operation: { id: 'update-bbbbbbbb-222' } }));
  busy = await install(held, { UKIT_INSTALL_LOCK_WAIT_MS: '400' });
  busy.files = fs.readdirSync(held).sort();
}, 180_000);
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

describe('install and update runs: owner, provenance, one at a time', () => {
  it('V5-11:060 work of an interrupted update stays attributed to that update and its controller after another run finishes it', () => {
    expect(interrupted.code).not.toBe(0);
    expect(leftover).toMatchObject({ status: 'in-progress', operation: { id: 'update-aaaaaaaa-111', kind: 'update', pid: interrupted.pid, controllerPid: process.pid } });
    expect(finished.code).toBe(0);
    expect(finished.out).toMatch(/Continuing interrupted operation update-aaaaaaaa-111\./);
    expect(first.operation).toMatchObject({ kind: 'install', pid: finished.pid });
    expect(first.operation.id).toMatch(/^install-/);
    expect(first.operation.resumes).toEqual([leftover.operation]);
    expect(fs.existsSync(path.join(own, JOURNAL))).toBe(false);
  });

  it('V5-11:060 `ukit update` hands its own operation id to the refresh it starts', () => {
    const p = project(); fs.mkdirSync(path.join(p, '.ukit'));
    const calls = [];
    const bin = path.join(p, 'lib/@ngockhoale/ukit/bin/ukit'); fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.writeFileSync(bin, '');
    const spawnSync = (cmd, args, o) => { calls.push({ args, env: o?.env }); return { status: 0, stdout: `${path.join(p, 'lib')}\n` }; };
    expect(runInstallAfterUpdate({ projectRoot: p, spawnSync, operationId: 'update-cccccccc-333' })).toEqual({ ran: true, reason: null });
    expect(calls.at(-1).args).toEqual([bin, 'install']);
    expect(calls.at(-1).env.UKIT_UPDATE_OPERATION).toBe('update-cccccccc-333');
  });

  it('V5-11:069 the install record keeps package, host and owner provenance apart, and names the owner file it left alone', () => {
    const { version } = JSON.parse(fs.readFileSync(path.join(BIN, '../../package.json'), 'utf8'));
    expect(first.provenance.managed).toEqual({ source: 'package', name: '@ngockhoale/ukit', version });
    expect(first.provenance.host).toEqual({ platform: process.platform, arch: process.arch, node: process.version });
    expect(first.provenance.owner).toEqual({ source: 'project', kept: ['docs/PROJECT.md'] });
    expect(leftover.provenance).toEqual(first.provenance);
    expect(fs.readFileSync(path.join(own, 'docs/PROJECT.md'), 'utf8')).toBe('# owner notes 4417\n');
    // An owner file never carries a package hash; a managed file does, and it is the hash of the bytes on disk.
    const entry = (rel) => first.files.find((e) => e.p === rel);
    expect(entry('docs/PROJECT.md')?.h).toBeUndefined();
    const managed = entry('.claude/ukit/index/route-task.mjs');
    expect(managed.h.replace('sha256:', '')).toBe(sha(path.join(own, managed.p)));
  });

  it('V5-11:075 two runs at once take turns: the second waits for the named holder and finds nothing left to write', () => {
    expect(race.both.map((r) => r.code)).toEqual([0, 0]);
    const waited = race.both.filter((r) => /Waiting for another install\/update of this project/.test(r.out));
    expect(waited).toHaveLength(1);
    const [holder] = race.both.filter((r) => r !== waited[0]);
    expect(waited[0].out).toContain(`pid ${holder.pid}) to finish`);
    expect(race.meta.operation.pid).toBe(waited[0].pid);
    expect(race.meta.summary).toMatchObject({ create: 0, update: 0 });
    expect(waited[0].out).not.toMatch(/was interrupted/);
    expect(fs.existsSync(path.join(race.p, LOCK))).toBe(false);
  });

  it('V5-11:075 a run that cannot get its turn changes nothing, says who holds the project, and never triggers a restore', async () => {
    expect(busy.code).toBe(75);
    expect(busy.out).toContain(`another UKit install/update (update-bbbbbbbb-222, pid ${process.pid}) is still changing this project`);
    expect(busy.files).toEqual(['.claude', 'docs', 'package.json']);
    expect(fs.existsSync(path.join(held, META))).toBe(false);
    fs.writeFileSync(path.join(held, LOCK), JSON.stringify({ pid: 2 ** 30, operation: { id: 'update-dead' } }));
    expect((await install(held)).code).toBe(0); // the holder is dead: taken over
    const bin = path.join(held, 'lib/@ngockhoale/ukit/bin/ukit'); fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.writeFileSync(bin, '');
    const spawnSync = (cmd, args) => (args.at(-1) === 'install' ? { status: 75 } : { status: 0, stdout: `${path.join(held, 'lib')}\n` });
    // Not an install failure: `ukit update` restores its snapshot only for install-failed / install-exited.
    expect(runInstallAfterUpdate({ projectRoot: held, spawnSync })).toEqual({ ran: false, reason: 'install-busy' });
  }, 60_000);
});
