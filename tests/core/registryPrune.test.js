import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  mountAncestorOf,
  classifyRoot,
  pruneRegistry,
  maybeAutoPrune,
} from '../../src/core/memory/registryPrune.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { assertIsolatedTestHome } from '../helpers/testHomeIsolation.mjs';

let home;
let work;
const regFile = () => path.join(home, '.ukit', 'storage', 'projects', 'registry.json');

async function writeRegistry(projects) {
  const aliasIndex = {};
  for (const [id, e] of Object.entries(projects)) {
    for (const a of e.aliases ?? []) aliasIndex[a] = [...(aliasIndex[a] ?? []), id];
  }
  await fs.mkdir(path.dirname(regFile()), { recursive: true });
  await fs.writeFile(regFile(), JSON.stringify({ schemaVersion: 1, projects, aliasIndex }));
}
const entry = (root, aliases = []) => ({ roots: [root], gitCommonDirs: [], aliases, createdAt: 'x', updatedAt: 'x' });
const readReg = async () => JSON.parse(await fs.readFile(regFile(), 'utf8'));

beforeEach(async () => {
  work = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prune-'));
  home = path.join(work, 'home');
  await fs.mkdir(home, { recursive: true });
  // never operate on the real home
  expect(home.startsWith(os.tmpdir()) || home.startsWith(await fs.realpath(os.tmpdir()))).toBe(true);
  assertIsolatedTestHome();
});
afterEach(async () => { await fs.rm(work, { recursive: true, force: true }); });

describe('mountAncestorOf (pure path rules)', () => {
  it('macOS /Volumes', () => {
    expect(mountAncestorOf('/Volumes/KHOA/a/b', 'darwin')).toEqual({ path: '/Volumes/KHOA', emptyIsUnmounted: false });
  });
  it('Linux mnt/media/run-media', () => {
    expect(mountAncestorOf('/mnt/disk/x/y', 'linux').path).toBe('/mnt/disk');
    expect(mountAncestorOf('/media/me/usb/x', 'linux').path).toBe('/media/me/usb');
    expect(mountAncestorOf('/run/media/me/usb/x', 'linux').path).toBe('/run/media/me/usb');
    expect(mountAncestorOf('/mnt/disk/x', 'linux').emptyIsUnmounted).toBe(true);
  });
  it('Windows drive root and UNC share', () => {
    expect(mountAncestorOf('D:\\proj\\a', 'win32').path).toBe('D:\\');
    expect(mountAncestorOf('\\\\srv\\share\\p', 'win32').path).toBe('\\\\srv\\share\\');
  });
  it('plain local path has no mount ancestor', () => {
    expect(mountAncestorOf('/home/me/p', 'linux')).toBeNull();
    expect(mountAncestorOf('/private/tmp/x', 'darwin')).toBeNull();
  });
});

describe('classifyRoot (injected io)', () => {
  const enoent = Object.assign(new Error('x'), { code: 'ENOENT' });
  it('present', async () => {
    expect(await classifyRoot('/a', { platform: 'linux', io: { stat: async () => ({}), readdir: async () => [] } })).toBe('present');
  });
  it('ENOENT on plain path -> missing; ENOTDIR -> missing', async () => {
    const io = { stat: async () => { throw enoent; }, readdir: async () => [] };
    expect(await classifyRoot('/home/a', { platform: 'linux', io })).toBe('missing');
    const io2 = { stat: async () => { throw Object.assign(new Error(), { code: 'ENOTDIR' }); }, readdir: async () => [] };
    expect(await classifyRoot('/home/a', { platform: 'linux', io: io2 })).toBe('missing');
  });
  it('EACCES / EIO / timeout -> unproven', async () => {
    for (const code of ['EACCES', 'EIO', 'ETIMEDOUT']) {
      const io = { stat: async () => { throw Object.assign(new Error(), { code }); }, readdir: async () => [] };
      expect(await classifyRoot('/home/a', { platform: 'linux', io })).toBe('unproven');
    }
  });
  it('missing root under an absent mount -> unproven; under empty /mnt dir -> unproven; populated -> missing', async () => {
    const absent = { stat: async () => { throw enoent; }, readdir: async () => [] };
    expect(await classifyRoot('/Volumes/X/p', { platform: 'darwin', io: absent })).toBe('unproven');
    const emptyMnt = { stat: async (p) => { if (p === '/mnt/d') return {}; throw enoent; }, readdir: async () => [] };
    expect(await classifyRoot('/mnt/d/p', { platform: 'linux', io: emptyMnt })).toBe('unproven');
    const populated = { stat: async (p) => { if (p === '/mnt/d') return {}; throw enoent; }, readdir: async () => ['a'] };
    expect(await classifyRoot('/mnt/d/p', { platform: 'linux', io: populated })).toBe('missing');
    const volOk = { stat: async (p) => { if (p === '/Volumes/X') return {}; throw enoent; }, readdir: async () => [] };
    expect(await classifyRoot('/Volumes/X/p', { platform: 'darwin', io: volOk })).toBe('missing');
  });
});

describe('pruneRegistry (isolated home)', () => {
  it('prunes missing, keeps existing, current project and unmounted-volume roots', async () => {
    const live = path.join(work, 'live'); await fs.mkdir(live);
    const current = path.join(work, 'current-gone');
    await writeRegistry({
      a: entry(path.join(work, 'gone'), ['gone']),
      b: entry(live, ['live']),
      c: entry(current, ['cur']),
      d: entry('/Volumes/definitely-not-mounted-xyz/proj', ['vol']),
    });
    const r = await pruneRegistry({ homeDir: home, keepRoots: [current] });
    expect(r).toMatchObject({ status: 'ok', total: 4, stale: 1, removed: 1 });
    const reg = await readReg();
    expect(Object.keys(reg.projects).sort()).toEqual(['b', 'c', 'd']);
    expect(reg.aliasIndex.gone).toBeUndefined();
    expect(reg.aliasIndex.live).toEqual(['b']);
  });

  it('stat error keeps the entry', async () => {
    await writeRegistry({ a: entry('/home/x/p') });
    const io = { stat: async () => { throw Object.assign(new Error(), { code: 'EACCES' }); }, readdir: async () => [] };
    const r = await pruneRegistry({ homeDir: home, io });
    expect(r.removed).toBe(0);
    expect(r.unproven).toBe(1);
    expect(Object.keys((await readReg()).projects)).toEqual(['a']);
  });

  it('dry-run changes nothing', async () => {
    await writeRegistry({ a: entry(path.join(work, 'gone')) });
    const before = await fs.readFile(regFile(), 'utf8');
    const r = await pruneRegistry({ homeDir: home, dryRun: true });
    expect(r).toMatchObject({ stale: 1, removed: 0 });
    expect(await fs.readFile(regFile(), 'utf8')).toBe(before);
  });

  it('entry with user memory is kept and reported', async () => {
    await writeRegistry({ a: entry(path.join(work, 'gone')), b: entry(path.join(work, 'gone2')) });
    const memDir = path.join(home, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(memDir, { recursive: true });
    const rec = { id: 'r1', type: 'decision', scope: 'project', text: 't', provenance: 'manual', created_by: 'user',
      created_at: 1, valid_until: null, status: 'active', project_id: 'a', meta: {}, schema_version: 2, confidence: 1 };
    await fs.writeFile(path.join(memDir, 'records.json'), JSON.stringify({ schemaVersion: 2, records: [rec] }));
    const r = await pruneRegistry({ homeDir: home });
    expect(r.keptWithMemory).toBe(1);
    expect(Object.keys((await readReg()).projects)).toEqual(['a']);
  });

  it('corrupt registry is reported and never rewritten', async () => {
    await fs.mkdir(path.dirname(regFile()), { recursive: true });
    await fs.writeFile(regFile(), '{not json');
    const r = await pruneRegistry({ homeDir: home });
    expect(r.status).toBe('registry-corrupt');
    expect(await fs.readFile(regFile(), 'utf8')).toBe('{not json');
  });

  it('concurrent registrations and prune do not lose entries', async () => {
    const projects = {};
    for (let i = 0; i < 30; i += 1) projects[`g${i}`] = entry(path.join(work, `gone${i}`));
    await writeRegistry(projects);
    const roots = [];
    for (let i = 0; i < 6; i += 1) {
      const p = path.join(work, `real${i}`); await fs.mkdir(p); roots.push(p);
    }
    await Promise.all([
      pruneRegistry({ homeDir: home }),
      ...roots.map((p) => resolveProjectIdentity(p, { homeDir: home })),
    ]);
    const reg = await readReg();
    const realRoots = new Set((await Promise.all(roots.map((p) => fs.realpath(p)))));
    const found = new Set(Object.values(reg.projects).flatMap((e) => e.roots));
    for (const r of realRoots) expect(found.has(r)).toBe(true);
    expect(Object.keys(reg.projects).some((id) => id.startsWith('g'))).toBe(false);
  });
});

describe('pruneRegistry honours gitCommonDirs', () => {
  const gitEntry = (roots, gitCommonDirs) => ({ roots, gitCommonDirs, aliases: [], createdAt: 'x', updatedAt: 'x' });

  it('worktree registered first, then removed: main project keeps its id', async () => {
    const { execFileSync } = await import('node:child_process');
    const git = (cwd, ...args) => execFileSync('git', args, {
      cwd, stdio: 'pipe',
      env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
    });
    const main = path.join(work, 'main'); await fs.mkdir(main);
    git(main, 'init', '-q');
    git(main, 'commit', '-q', '--allow-empty', '-m', 'init');
    const wt = path.join(work, 'wt');
    git(main, 'worktree', 'add', '-q', wt);
    const first = await resolveProjectIdentity(wt, { homeDir: home });
    const viaMain = await resolveProjectIdentity(main, { homeDir: home });
    expect(first.projectId).toBeTruthy();
    expect(viaMain.projectId).toBe(first.projectId);
    git(main, 'worktree', 'remove', '--force', wt);

    const r = await pruneRegistry({ homeDir: home });
    expect(r.removed).toBe(0);
    const again = await resolveProjectIdentity(main, { homeDir: home });
    expect(again.projectId).toBe(first.projectId);
  });

  it('gitCommonDir on an unmounted volume keeps the entry as unproven', async () => {
    await writeRegistry({ a: gitEntry([path.join(work, 'gone')], ['/Volumes/definitely-not-mounted-xyz/p/.git']) });
    const r = await pruneRegistry({ homeDir: home });
    expect(r).toMatchObject({ removed: 0, stale: 0, unproven: 1 });
    expect(Object.keys((await readReg()).projects)).toEqual(['a']);
  });

  it('roots and gitCommonDirs all gone: removed', async () => {
    await writeRegistry({ a: gitEntry([path.join(work, 'gone')], [path.join(work, 'gone-main', '.git')]) });
    const r = await pruneRegistry({ homeDir: home });
    expect(r).toMatchObject({ stale: 1, removed: 1 });
    expect(Object.keys((await readReg()).projects)).toEqual([]);
  });

  it('malformed gitCommonDirs keeps the entry', async () => {
    await writeRegistry({ a: gitEntry([path.join(work, 'gone')], [42]) });
    const r = await pruneRegistry({ homeDir: home });
    expect(r.removed).toBe(0);
  });

  it('gitCommonDirs changed between scan and lock: not removed', async () => {
    await writeRegistry({ a: gitEntry([path.join(work, 'gone')], []) });
    const live = path.join(work, 'live-git'); await fs.mkdir(live);
    let mutated = false;
    const io = {
      stat: async (p) => {
        if (!mutated) { // concurrent writer adds a git dir after the scan's first stat
          mutated = true;
          const reg = await readReg();
          reg.projects.a.gitCommonDirs = [live];
          await fs.writeFile(regFile(), JSON.stringify(reg));
        }
        return fs.stat(p);
      },
      readdir: (p) => fs.readdir(p),
    };
    const r = await pruneRegistry({ homeDir: home, io });
    expect(r.removed).toBe(0);
    expect(Object.keys((await readReg()).projects)).toEqual(['a']);
  });
});

describe('maybeAutoPrune', () => {
  it('skips below threshold; runs above it once per day', async () => {
    await writeRegistry({ a: entry(path.join(work, 'gone')) });
    expect(await maybeAutoPrune({ homeDir: home, entryCount: 10 })).toBeNull();
    const first = await maybeAutoPrune({ homeDir: home, entryCount: 5000 });
    expect(first).toMatchObject({ removed: 1 });
    expect(await maybeAutoPrune({ homeDir: home, entryCount: 5000 })).toBeNull();
  });

  it('never throws on an unwritable home', async () => {
    await expect(maybeAutoPrune({ homeDir: path.join(work, 'nope', '\0bad'), entryCount: 5000 })).resolves.toBeNull();
  });
});
