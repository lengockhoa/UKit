// V5-17: a project that moved keeps its memory even when a byte copy of it was asked, or bound, first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { resolveProjectIdentityMirror } from '../../../template_project/.claude/ukit/runtime/memory-policy.mjs';

let base; let homeDir;
beforeEach(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-moved-'))); homeDir = path.join(base, 'home'); fs.mkdirSync(homeDir); });
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (rel, name = 'shop') => { const r = path.join(base, rel); fs.mkdirSync(r, { recursive: true }); fs.writeFileSync(path.join(r, 'package.json'), JSON.stringify({ name })); return r; };
const at = (rel) => { const r = path.join(base, rel); fs.mkdirSync(path.dirname(r), { recursive: true }); return r; };
const regFile = () => path.join(homeDir, '.ukit/storage/projects/registry.json');
const reg = () => JSON.parse(fs.readFileSync(regFile(), 'utf8'));
const read = async (r) => {
  const before = fs.readFileSync(regFile(), 'utf8');
  const a = await resolveProjectIdentity(r, { homeDir, mint: false });
  const b = await resolveProjectIdentityMirror(r, { homeDir });
  expect(fs.readFileSync(regFile(), 'utf8')).toBe(before);
  expect([b.projectId, b.ambiguous]).toEqual([a.projectId, a.ambiguous]);
  return a;
};

describe('V5-17 a moved project against its copies', () => {
  it('V5-17:066 the moved original keeps its id after a copy of it was bound to the registry first', async () => {
    const orig = mk('a/shop');
    const { projectId } = await resolveProjectIdentity(orig, { homeDir });
    const copy = at('b/shop'); fs.cpSync(orig, copy, { recursive: true });
    expect(await read(copy)).toEqual({ projectId: null, source: 'alias', ambiguous: true });
    const moved = at('d/shop'); fs.renameSync(orig, moved);
    expect((await resolveProjectIdentity(copy, { homeDir })).projectId).toBe(projectId); // copy writes first
    expect(reg().projects[projectId].roots).toEqual([orig, copy]);
    expect((await read(moved)).projectId).toBe(projectId);
    await resolveProjectIdentity(moved, { homeDir });
    expect(reg().projects[projectId].roots).toEqual([orig, copy, moved]);
  });

  it('V5-17:261 once the moved original is bound a copy made before the move is denied by both readers', async () => {
    const orig = mk('a/shop');
    const { projectId } = await resolveProjectIdentity(orig, { homeDir });
    const copy = at('b/shop'); fs.cpSync(orig, copy, { recursive: true });
    const moved = at('d/shop'); fs.renameSync(orig, moved);
    expect((await read(moved)).projectId).toBe(projectId);
    await resolveProjectIdentity(moved, { homeDir });
    expect(await read(copy)).toEqual({ projectId: null, source: 'alias', ambiguous: true });
    expect((await resolveProjectIdentity(copy, { homeDir })).projectId).toBeNull();
  });

  it('V5-17:066 an inode match without the stamp of that project is never enough', async () => {
    const orig = mk('a/shop');
    const { projectId } = await resolveProjectIdentity(orig, { homeDir });
    const copy = at('b/shop'); fs.cpSync(orig, copy, { recursive: true });
    const moved = at('d/shop'); fs.renameSync(orig, moved);
    await resolveProjectIdentity(copy, { homeDir });
    const stamp = path.join(moved, '.ukit/storage/project-identity.json');
    fs.writeFileSync(stamp, JSON.stringify({ schemaVersion: 1, projectId: 'prj_other' }));
    expect((await read(moved)).projectId).toBeNull();
    fs.rmSync(stamp);
    expect((await read(moved)).projectId).toBeNull();
    expect(reg().projects[projectId].roots).not.toContain(moved);
  });

  it('V5-17:261 a registry written before inodes were kept learns them on the next write and then survives a move', async () => {
    const orig = mk('a/shop');
    const { projectId } = await resolveProjectIdentity(orig, { homeDir });
    const old = reg(); delete old.projects[projectId].rootIds; fs.writeFileSync(regFile(), JSON.stringify(old));
    await read(orig); // a reader never writes it
    await resolveProjectIdentity(orig, { homeDir });
    expect(Object.keys(reg().projects[projectId].rootIds)).toEqual([orig]);
    const copy = at('b/shop'); fs.cpSync(orig, copy, { recursive: true });
    const moved = at('d/shop'); fs.renameSync(orig, moved);
    await resolveProjectIdentity(copy, { homeDir });
    expect((await read(moved)).projectId).toBe(projectId);
  });
});
