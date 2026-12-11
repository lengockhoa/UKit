// W5-8 V5-17: project identity across linked worktrees, supported moves, nearby copies, symlinked
// paths and fresh processes, through resolveProjectIdentity and the ukit memory command.
// Temp dirs + temp HOME only; git runs locally with a null global config.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { runMemory } from '../../src/cli/commands/memory.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { search } from '../../src/core/memory/retrieval.js';
import { addRecord } from '../../src/core/memory/storeV2.js';

const REPO = path.resolve(import.meta.dirname, '../..');
let base; let home; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w58id-'))); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

const registryPath = () => path.join(home, '.ukit', 'storage', 'projects', 'registry.json');
const registry = () => JSON.parse(fs.readFileSync(registryPath(), 'utf8'));
function project(prefix) {
  const name = `${prefix}${n++}`;
  const root = path.join(base, `d${n}`, name);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }));
  fs.mkdirSync(path.join(root, '.ukit'), { recursive: true }); // an installed UKit root; stamps are written only there
  return root;
}
function relocate(from, label) {
  const to = path.join(base, `${label}${n++}`, path.basename(from));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  return to;
}
async function seed(root, text, extra = {}) {
  const { projectId } = await resolveProjectIdentity(root, { homeDir: home });
  return addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });
}
async function recallIds(root, q, opts = {}) {
  const id = await resolveProjectIdentity(root, { homeDir: home, mint: false });
  return (await search(q, 'all', 5, { projectRoot: root, projectId: id.projectId, homeDir: home, now: 1, ...opts })).map((h) => h.id);
}
async function cli(root, argv) {
  const lines = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
  vi.spyOn(console, 'warn').mockImplementation((...a) => lines.push(a.join(' ')));
  try { await runMemory({ projectRoot: root, homeDir: home, argv }); } finally { vi.restoreAllMocks(); }
  return lines.join('\n');
}
const git = (cwd, ...args) => execFileSync('git', args, {
  cwd, stdio: 'pipe',
  env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
}).toString();

describe('V5-17 linked worktrees bind facts to their own checkout', () => {
  // V5-17 #64
  it('a linked worktree shares the project id but its task fact stays in that worktree store', async () => {
    const root = project('repo');
    git(root, 'init', '-q'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'init');
    const main = await resolveProjectIdentity(root, { homeDir: home });
    const wt = path.join(path.dirname(root), 'wt-feature');
    git(root, 'worktree', 'add', '-q', wt, '-b', 'feat');
    const linked = await resolveProjectIdentity(wt, { homeDir: home });
    expect(linked).toMatchObject({ projectId: main.projectId, source: 'git-common-dir', ambiguous: false });
    const fact = await addRecord(wt, { type: 'derived_fact', scope: 'task', text: 'feature worktree uses the narwhal flag', createdBy: 'x', projectId: linked.projectId, meta: { taskId: 'T-9' } }, { homeDir: home });
    expect(fact.project_id).toBe(main.projectId);
    expect(await recallIds(wt, 'narwhal flag', { taskId: 'T-9' })).toEqual([fact.id]);
    expect(await recallIds(root, 'narwhal flag', { taskId: 'T-9' })).toEqual([]);
    expect(Object.keys(registry().projects)).toEqual([main.projectId]);
  });
});

describe('V5-17 supported move versus nearby copy', () => {
  // V5-17 #262 #271 #270
  it('a moved project keeps its id, registers the new root once, and the memory command still recalls its rule', async () => {
    const orig = project('shop');
    const rec = await seed(orig, 'shop checkout uses the heron tax table');
    const before = (await resolveProjectIdentity(orig, { homeDir: home })).projectId;
    const moved = relocate(orig, 'moved');
    fs.renameSync(orig, moved);
    const after = await resolveProjectIdentity(moved, { homeDir: home });
    expect(after).toMatchObject({ projectId: before, ambiguous: false });
    expect(registry().projects[before].roots).toEqual([orig, moved]);
    expect(await cli(moved, ['search', 'heron tax table'])).toContain(`${rec.id} — shop checkout uses the heron tax table`);
  });

  // V5-17 #74 #279
  it('a nearby copy is denied while the original exists and becomes the project only after the original is gone', async () => {
    const orig = project('shop');
    const rec = await seed(orig, 'shop refunds use the egret ledger');
    const copy = relocate(orig, 'copy');
    fs.cpSync(orig, copy, { recursive: true });
    expect(await resolveProjectIdentity(copy, { homeDir: home, mint: false })).toEqual({ projectId: null, source: 'alias', ambiguous: true });
    expect(await cli(copy, ['search', 'egret ledger refunds'])).toBe('[UKit] No memory matches found.');
    expect(await cli(orig, ['search', 'egret ledger refunds'])).toContain(rec.id);
    fs.rmSync(orig, { recursive: true });
    expect(await recallIds(copy, 'egret ledger refunds')).toEqual([rec.id]);
  });

  // V5-17 privacy: unrelated same-named repo must not inherit an id once the old root is gone
  it('an unrelated same-named repo without the matching stamp gets a new id after the original root is gone', async () => {
    const orig = project('acct');
    const { projectId } = await resolveProjectIdentity(orig, { homeDir: home });
    expect(JSON.parse(fs.readFileSync(path.join(orig, '.ukit', 'storage', 'project-identity.json'), 'utf8')).projectId).toBe(projectId);
    const stranger = relocate(orig, 'other');
    fs.mkdirSync(stranger, { recursive: true });
    fs.writeFileSync(path.join(stranger, 'package.json'), JSON.stringify({ name: path.basename(orig) }));
    fs.rmSync(orig, { recursive: true });
    expect(await resolveProjectIdentity(stranger, { homeDir: home, mint: false })).toEqual({ projectId: null, source: 'alias', ambiguous: true });
    const denied = await resolveProjectIdentity(stranger, { homeDir: home });
    expect(denied.projectId).not.toBe(projectId);
    expect(denied.ambiguous).toBe(true);
    expect(registry().projects[projectId].roots).not.toContain(stranger);
  });

  // V5-17 #280
  it('resolving a moved root repeatedly appends it once and never mints a second id', async () => {
    const orig = project('shop');
    await seed(orig, 'shop banner uses the ibis palette');
    const id = (await resolveProjectIdentity(orig, { homeDir: home })).projectId;
    const count = Object.keys(registry().projects).length;
    const moved = relocate(orig, 'moved');
    fs.renameSync(orig, moved);
    for (let i = 0; i < 3; i += 1) expect((await resolveProjectIdentity(moved, { homeDir: home })).projectId).toBe(id);
    expect(registry().projects[id].roots.filter((r) => r === moved)).toHaveLength(1);
    expect(Object.keys(registry().projects)).toHaveLength(count);
  });

  // V5-17 #73
  it('the move is recorded only in the home registry while the project record store is left byte-identical', async () => {
    const orig = project('shop');
    await seed(orig, 'shop search uses the kestrel ranking');
    const store = path.join(orig, '.ukit', 'storage', 'memory', 'v2', 'records.json');
    const bytes = fs.readFileSync(store, 'utf8');
    const moved = relocate(orig, 'moved');
    fs.renameSync(orig, moved);
    const regBefore = fs.readFileSync(registryPath(), 'utf8');
    await resolveProjectIdentity(moved, { homeDir: home });
    expect(fs.readFileSync(registryPath(), 'utf8')).not.toBe(regBefore);
    expect(fs.readFileSync(path.join(moved, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8')).toBe(bytes);
    expect(fs.existsSync(path.join(moved, '.ukit', 'storage', 'projects'))).toBe(false);
  });

  // V5-17 #274
  it('moving one project leaves an unrelated registered project with its id and recall unchanged', async () => {
    const other = project('crm');
    const keep = await seed(other, 'crm imports use the plover dedupe');
    const otherId = (await resolveProjectIdentity(other, { homeDir: home })).projectId;
    const orig = project('shop');
    await seed(orig, 'shop tax uses the avocet rule');
    const moved = relocate(orig, 'moved');
    fs.renameSync(orig, moved);
    await resolveProjectIdentity(moved, { homeDir: home });
    expect((await resolveProjectIdentity(other, { homeDir: home, mint: false })).projectId).toBe(otherId);
    expect(await recallIds(other, 'plover dedupe crm imports')).toEqual([keep.id]);
    expect(await recallIds(other, 'avocet rule shop tax')).toEqual([]);
  });

  // V5-17 #72
  it('a symlinked path to the project resolves through its real path to the same id without a new entry', async () => {
    const root = project('shop');
    const id = (await resolveProjectIdentity(root, { homeDir: home })).projectId;
    const link = path.join(base, `link${n++}`);
    fs.symlinkSync(root, link);
    const count = Object.keys(registry().projects).length;
    expect(await resolveProjectIdentity(link, { homeDir: home })).toMatchObject({ projectId: id, source: 'registry' });
    expect(Object.keys(registry().projects)).toHaveLength(count);
  });
});

describe('V5-17 identity resume and missing observation', () => {
  // V5-17 #275 #276
  it('a fresh process after the move resolves the same id and recalls the same record from the registry', async () => {
    const orig = project('shop');
    const rec = await seed(orig, 'shop shipping uses the stilt carrier');
    const id = (await resolveProjectIdentity(orig, { homeDir: home })).projectId;
    const moved = relocate(orig, 'moved');
    fs.renameSync(orig, moved);
    await resolveProjectIdentity(moved, { homeDir: home });
    const script = path.join(base, `resume${n++}.mjs`);
    fs.writeFileSync(script, [
      `import { resolveProjectIdentity } from ${JSON.stringify(path.join(REPO, 'src/core/memory/projectIdentity.js'))};`,
      `import { search } from ${JSON.stringify(path.join(REPO, 'src/core/memory/retrieval.js'))};`,
      `const [root, homeDir] = process.argv.slice(2);`,
      `const r = await resolveProjectIdentity(root, { homeDir, mint: false });`,
      `const h = await search('stilt carrier shipping', 'all', 5, { projectRoot: root, projectId: r.projectId, homeDir, now: 1 });`,
      `console.log(JSON.stringify({ id: r.projectId, source: r.source, hits: h.map((x) => x.id) }));`,
    ].join('\n'));
    const out = spawnSync(process.execPath, [script, moved, home], { encoding: 'utf8' });
    expect(out.status, out.stderr).toBe(0);
    expect(JSON.parse(out.stdout.trim())).toEqual({ id, source: 'registry', hits: [rec.id] });
  });

  // V5-17 #273
  it('a corrupt registry yields an unverified identity and empty recall, never a guessed project, and keeps the file', async () => {
    const root = project('shop');
    await seed(root, 'shop coupons use the dunlin cap');
    const saved = fs.readFileSync(registryPath());
    try {
      fs.writeFileSync(registryPath(), '{not json');
      expect(await resolveProjectIdentity(root, { homeDir: home })).toEqual({ projectId: null, source: 'unverified', ambiguous: false });
      expect(await recallIds(root, 'dunlin cap coupons')).toEqual([]);
      expect(fs.readFileSync(registryPath(), 'utf8')).toBe('{not json');
    } finally {
      fs.writeFileSync(registryPath(), saved);
    }
  });
});
