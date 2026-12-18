// @test-size small
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { checkStaleManagedFiles, findDuplicateHooks, findStaleManagedFiles, readInstallManifest } from '../../scripts/e2e/lib/update-hygiene.mjs';
import { makeSandbox, install, cleanupAll } from './journeys/_harness.js';

const dirs = [];
afterEach(() => { cleanupAll(); for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w160-')); dirs.push(d); return d; };
const put = (dir, rel, content) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const settings = (dir, hooks, rel = '.claude/settings.json') => put(dir, rel, JSON.stringify({ hooks }));
const h = (command) => ({ type: 'command', command });

describe('findDuplicateHooks', () => {
  it('reports nothing for an empty or hook-less project', () => {
    const d = tmp();
    expect(findDuplicateHooks(d)).toEqual([]);
    settings(d, {});
    expect(findDuplicateHooks(d)).toEqual([]);
  });

  it('flags the same command twice in one event + matcher group', () => {
    const d = tmp();
    settings(d, { Stop: [{ hooks: [h('node a.mjs'), h('node a.mjs')] }] });
    expect(findDuplicateHooks(d)).toEqual([expect.objectContaining({ event: 'Stop', command: 'node a.mjs', count: 2 })]);
  });

  it('flags the same command in two separate groups with the same matcher', () => {
    const d = tmp();
    settings(d, { PreToolUse: [{ matcher: 'Bash', hooks: [h('x')] }, { matcher: 'Bash', hooks: [h('x')] }] });
    expect(findDuplicateHooks(d)).toHaveLength(1);
  });

  it('does not flag the same command under different matchers or different events', () => {
    const d = tmp();
    settings(d, { PreToolUse: [{ matcher: 'Bash', hooks: [h('x')] }, { matcher: 'Edit', hooks: [h('x')] }], PostToolUse: [{ matcher: 'Bash', hooks: [h('x')] }] });
    expect(findDuplicateHooks(d)).toEqual([]);
  });

  it('scans the Codex settings hooks and omp config hooks too', () => {
    const d = tmp();
    settings(d, { Stop: [{ hooks: [h('c')] }, { hooks: [h('c')] }] }, '.codex/settings.json');
    put(d, '.omp/config.yml', 'hooks:\n  Stop:\n    - hooks:\n        - command: o\n        - command: o\n');
    const got = findDuplicateHooks(d).map((x) => x.file).sort();
    expect(got).toEqual(['.codex/settings.json', '.omp/config.yml']);
  });

  it('flags one command registered in both settings.json and settings.local.json of one engine (merged by the host)', () => {
    const d = tmp();
    settings(d, { Stop: [{ hooks: [h('node a.mjs')] }] });
    settings(d, { Stop: [{ hooks: [h('node a.mjs')] }] }, '.claude/settings.local.json');
    settings(d, { Stop: [{ hooks: [h('node a.mjs')] }] }, '.codex/settings.json'); // other engine: not merged with .claude
    expect(findDuplicateHooks(d)).toEqual([expect.objectContaining({ count: 2, files: ['.claude/settings.json', '.claude/settings.local.json'] })]);
  });
});

describe('findStaleManagedFiles', () => {
  const before = { files: [{ p: '.claude/skills/old/SKILL.md', h: sha('old') }, { p: '.claude/keep.md', h: sha('k') }] };

  it('reports a recorded file dropped from the new manifest that is still on disk unchanged', () => {
    const d = tmp(); put(d, '.claude/skills/old/SKILL.md', 'old'); put(d, '.claude/keep.md', 'k');
    expect(findStaleManagedFiles(d, before, { files: [{ p: '.claude/keep.md', h: sha('k') }] })).toEqual(['.claude/skills/old/SKILL.md']);
  });

  it('passes when the dropped file is gone, or still in the new manifest', () => {
    const d = tmp(); put(d, '.claude/keep.md', 'k');
    expect(findStaleManagedFiles(d, before, { files: [{ p: '.claude/keep.md' }] })).toEqual([]);
    put(d, '.claude/skills/old/SKILL.md', 'old');
    expect(findStaleManagedFiles(d, before, { files: before.files })).toEqual([]);
  });

  it('honors explicitly kept paths and owner-modified bytes', () => {
    const d = tmp(); put(d, '.claude/skills/old/SKILL.md', 'old'); put(d, '.claude/keep.md', 'owner edit');
    const after = { files: [] };
    expect(findStaleManagedFiles(d, before, after, { kept: ['.claude/skills/old/SKILL.md'] })).toEqual([]);
    expect(findStaleManagedFiles(d, before, after)).toEqual(['.claude/skills/old/SKILL.md']); // keep.md differs from its hash => owner-modified
  });

  it('a tombstone never excuses UKit bytes left on disk; only owner bytes or an unhashed tombstone are allowed', () => {
    const d = tmp(); put(d, '.claude/skills/old/SKILL.md', 'old');
    const tomb = { files: [{ p: '.claude/keep.md' }], tombstones: [{ p: '.claude/skills/old/SKILL.md', h: sha('old') }] };
    expect(findStaleManagedFiles(d, before, tomb)).toEqual(['.claude/skills/old/SKILL.md']);
    put(d, '.claude/skills/old/SKILL.md', 'owner rewrote it');
    expect(checkStaleManagedFiles(d, before, tomb)).toMatchObject({ stale: [], ownerModified: ['.claude/skills/old/SKILL.md'] });
    const unhashed = { files: ['y.txt'] };
    put(d, 'y.txt', 'v');
    expect(checkStaleManagedFiles(d, unhashed, { files: [], tombstones: [{ p: 'y.txt' }] })).toMatchObject({ stale: [], unverifiable: ['y.txt'], retired: ['y.txt'] });
    put(d, 'z.txt', 'zz');
    expect(findStaleManagedFiles(d, { files: ['z.txt'] }, { files: [], tombstones: [{ p: 'z.txt', h: sha('zz') }] })).toEqual(['z.txt']); // hash from the tombstone
  });

  it('flags a recorded path without a hash (symlink or unhashed) that is still present', () => {
    const d = tmp(); put(d, 'x.txt', 'v');
    expect(findStaleManagedFiles(d, { files: ['x.txt'] }, { files: [] })).toEqual(['x.txt']);
  });
});

describe('real install of this checkout', () => {
  it('has zero duplicate hooks and no stale files after a fresh install and after a re-install (update path)', () => {
    const sb = makeSandbox();
    install(sb, 'all');
    expect(findDuplicateHooks(sb.project)).toEqual([]);
    const first = readInstallManifest(sb.project);
    expect(first?.files?.length).toBeGreaterThan(10);
    install(sb, 'all');
    expect(findDuplicateHooks(sb.project)).toEqual([]);
    const second = readInstallManifest(sb.project);
    expect(findStaleManagedFiles(sb.project, first, second)).toEqual([]);
    // sanity: the checker sees the real hooks (not vacuous)
    const claude = JSON.parse(fs.readFileSync(path.join(sb.project, '.claude/settings.json'), 'utf8'));
    expect(Object.keys(claude.hooks).length).toBeGreaterThan(5);
  }, 240_000);

  it('a path retired by a real re-install is removed and counted; leaving its bytes behind is caught', () => {
    const sb = makeSandbox();
    install(sb, 'claude');
    const rel = '.claude/skills/retired-w160/SKILL.md';
    const body = 'ukit retired bytes\n';
    const mf = ['.claude/ukit/.ukit/install.json', '.ukit/install.json', '.ukit/storage/install.json'].map((r) => path.join(sb.project, r)).find((f) => fs.existsSync(f));
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    m.files.push({ p: rel, t: 'skill', h: sha(body) }); // an older version managed this path; the current template does not ship it
    fs.writeFileSync(mf, JSON.stringify(m, null, 2));
    put(sb.project, rel, body);
    const before = readInstallManifest(sb.project);
    install(sb, 'claude');
    const after = readInstallManifest(sb.project);
    expect(after.tombstones.map((t) => t.p)).toContain(rel);
    expect(checkStaleManagedFiles(sb.project, before, after)).toMatchObject({ stale: [], retired: [rel], removed: [rel] });
    put(sb.project, rel, body); // an update that failed to delete it
    expect(findStaleManagedFiles(sb.project, before, after)).toEqual([rel]);
  }, 240_000);

  it('detects a duplicate injected into a real install', () => {
    const sb = makeSandbox();
    install(sb, 'claude');
    const f = path.join(sb.project, '.claude/settings.json');
    const s = JSON.parse(fs.readFileSync(f, 'utf8'));
    s.hooks.Stop[0].hooks.push({ ...s.hooks.Stop[0].hooks[0] });
    fs.writeFileSync(f, JSON.stringify(s));
    expect(findDuplicateHooks(sb.project)).toHaveLength(1);
  }, 120_000);
});
