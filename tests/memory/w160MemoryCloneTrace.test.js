// @test-size small
// V5-17 #500: a REAL separate clone (git init + commit, then `git clone` of the local path) is
// traced against the canonical store and the derived BM25 index of the original project.
// Unlike the w92 harness copy (fs.cpSync, which drags .ukit and the identity stamp along), a
// clone has a different git common dir and no untracked .ukit, so it must never inherit the
// original's identity or private records, and its work must not touch the original's files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

import { makeSandbox, memIds } from './w92Harness.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

let sb;
afterEach(() => { sb?.cleanup(); sb = null; });

const git = (cwd, args) => {
  const r = spawnSync('git', args, {
    cwd, encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', HOME: sb.home },
  });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout;
};
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

describe('w160 memory clone trace', () => {
  it('git clone of a project stays a separate, denied identity and never touches the original store or index', async () => {
    sb = makeSandbox('w160-clone-');
    const root = sb.project('a');
    // tracked source only: runtime state (.ukit/.claude) is untracked, as in a real repo
    fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.claude/\n');
    git(root, ['init', '-q']);
    git(root, ['add', '.gitignore', 'package.json']);
    git(root, ['commit', '-q', '-m', 'init']);

    const old = await sb.add(root, 'zebra lint runs eslint strict');
    const fresh = await sb.add(root, 'zebra lint runs biome strict', { supersedes: [old.id] });
    const origId = (await resolveProjectIdentity(root, { homeDir: sb.home })).projectId;
    expect(origId).toMatch(/^prj_/);
    expect(memIds(await sb.cli(root, ['search', 'zebra', 'lint']))).toEqual([fresh.id]);

    const cloneParent = path.join(sb.base, 'c');
    fs.mkdirSync(cloneParent);
    const clone = path.join(cloneParent, 'app');
    git(sb.base, ['clone', '-q', root, clone]);
    // proves this is a real clone, not a copy: own git dir, no runtime state
    expect(fs.statSync(path.join(clone, '.git')).isDirectory()).toBe(true);
    expect(fs.existsSync(path.join(clone, '.ukit'))).toBe(false);
    expect(fs.existsSync(path.join(clone, '.claude'))).toBe(false);
    expect(fs.realpathSync(path.join(clone, '.git'))).not.toBe(fs.realpathSync(path.join(root, '.git')));

    // a fresh clone needs its own `ukit install`: stand in with the runtime dir + config only
    fs.mkdirSync(path.join(clone, '.claude', 'ukit'), { recursive: true });
    fs.mkdirSync(path.join(clone, '.ukit', 'storage'), { recursive: true });
    fs.copyFileSync(path.join(root, '.ukit', 'storage', 'config.json'), path.join(clone, '.ukit', 'storage', 'config.json'));

    const store = path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
    const registry = path.join(sb.home, '.ukit', 'storage', 'projects', 'registry.json');
    const idx = bm25IndexPath(root);
    expect(fs.existsSync(idx)).toBe(true);
    const before = { store: sha(store), idx: sha(idx), registry: sha(registry) };

    // identity: the clone shares the name but not the project -> ambiguous deny, no id, no mint
    const ident = await resolveProjectIdentity(clone, { homeDir: sb.home });
    expect(ident).toMatchObject({ projectId: null, ambiguous: true, source: 'alias' });
    expect((await resolveProjectIdentity(root, { homeDir: sb.home })).projectId).toBe(origId);

    // recall lanes in the clone see none of the original's private records
    expect(memIds(await sb.cli(clone, ['search', 'zebra', 'lint']))).toEqual([]);
    expect(await sb.cli(clone, ['recall', 'zebra', 'lint'])).not.toMatch(/biome|eslint/);
    expect(sb.precompact(clone, 'zebra lint').previous).toBe('');
    expect(fs.existsSync(path.join(clone, '.ukit', 'storage', 'project-identity.json'))).toBe(false);

    // the original's canonical store and derived index are byte-identical after clone work
    expect(sha(store)).toBe(before.store);
    expect(sha(idx)).toBe(before.idx);
    expect(sha(registry)).toBe(before.registry);
    expect(memIds(await sb.cli(root, ['search', 'zebra', 'lint']))).toEqual([fresh.id]);
    expect(sb.precompact(root, 'zebra lint').previous).toContain('biome strict');
  });
});
