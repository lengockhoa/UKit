// @test-size app-heavy
// b28 lane C: the runtime packaging selector (native prebuild placement) races REAL installers on separate OS
// processes, the install journal gives operator recovery with provenance (interrupted prune never re-deletes an
// owner-recreated file), and native package / cache schema changes keep provenance-aware rollback + upgrade
// recovery on the installed copy. Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { REPO, cleanTmp, mkTmp, raceChildren } from './_c-helpers.js';
import { makeRepo, query, read, idx, refresh } from '../b27/_indexFixture.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha256Hex = (s) => createHash('sha256').update(s).digest('hex');

const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT'];
let base; let proj; let metaPath; let cfg; let savedEnv;
const install = (version) => runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: path.join(base, 'home') });
const quiet = async (fn) => { const a = vi.spyOn(console, 'log').mockImplementation(() => {}); const b = vi.spyOn(console, 'warn').mockImplementation(() => {}); try { return await fn(); } finally { a.mockRestore(); b.mockRestore(); } };

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = mkTmp('ukit-b28-jrn-');
  fs.mkdirSync(path.join(base, 'home'));
  Object.assign(process.env, { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), UKIT_CODEX_PLUGIN: 'off', UKIT_SELF_IMPROVE: '0' });
  delete process.env.UKIT_TEST_FAULT_AT;
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  metaPath = path.join(proj, '.claude/ukit/.ukit/install.json');
  cfg = { projectRoot: proj, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'), installMetaPath: metaPath, backupRoot: path.join(proj, '.claude/ukit/.ukit/backups') };
  await quiet(() => install('9.9.0-b28c'));
}, 90000);
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  cleanTmp();
});
const installedIndexDir = () => path.join(proj, '.claude', 'ukit', 'index');

const prebuildRace = async (projectRoot) => {
  return raceChildren(path.join(HERE, '_prebuild-child.mjs'), [0, 1].map((i) => ({
    prebuildsModule: path.join(REPO, 'src', 'native', 'prebuilds.js'),
    packageRoot: REPO,
    projectRoot,
  })));
};
const manifestOf = () => JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));

describe('b28 lane C: packaging selector race, operator recovery, provenance retention', () => {
  it('[V5-16:197] two real installers select and place the same prebuilt at once and converge on verified bytes; an interrupted prune journals provenance and the rerun preserves the owner-recreated file', async () => {
    // packaging selector race: fresh native dir, two OS processes run the real selector concurrently
    fs.rmSync(path.join(proj, '.claude', 'ukit', 'native'), { recursive: true, force: true });
    const race = await prebuildRace(proj);
    for (const r of race) expect(r.body?.status, `child stderr: ${r.err.slice(0, 300)}`).toMatch(/installed|unchanged/);
    const manifest = manifestOf();
    expect(manifest.platform).toBe(`${process.platform}-${process.arch}`);
    expect(manifest.source).toBe('ukit-prebuilds'); // provenance stays with the canonical packaging selector
    const bin = path.join(proj, '.claude', 'ukit', 'native', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
    expect(sha256Hex(fs.readFileSync(bin))).toBe(manifest.sha256); // placed bytes are the verified manifest bytes
    const residues = fs.readdirSync(path.join(proj, '.claude', 'ukit', 'native')).filter((n) => n.includes('.ukit-tmp'));
    expect(residues).toEqual([]); // unique temp names: no shared-temp clobber, nothing left behind
    const want = JSON.parse(fs.readFileSync(path.join(REPO, 'prebuilds', 'manifest.json'), 'utf8')).targets[manifest.target];
    expect(want.sha256).toBe(manifest.sha256);

    // operator recovery: an interrupted prune with provenance, then a rerun that preserves the owner's file
    const A = '.claude/skills/c-b28-obsolete/SKILL.md';
    const absA = path.join(proj, A);
    fs.mkdirSync(path.dirname(absA), { recursive: true });
    fs.writeFileSync(absA, 'obsolete but was shipped once');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    meta.files.push({ p: A, t: 'file', h: sha256Hex('obsolete but was shipped once') });
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
    process.env.UKIT_TEST_FAULT_AT = 'pruneDone';
    let interrupted = null;
    try { await quiet(() => install('9.9.1-b28c')).catch((e) => { interrupted = e; }); } finally { delete process.env.UKIT_TEST_FAULT_AT; }
    expect(String(interrupted?.message ?? '')).toContain('UKIT_TEST_FAULT: interrupted at pruneDone');
    const journalFile = path.join(proj, '.claude/ukit/.ukit/install.journal.json');
    const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    expect(journal).toMatchObject({ schemaVersion: 1, status: 'in-progress', phase: 'prune', version: '9.9.1-b28c' });
    expect(journal.pruned).toContainEqual({ p: A, h: sha256Hex('obsolete but was shipped once'), done: true }); // provenance recorded before deletion
    expect(fs.existsSync(absA)).toBe(false);
    fs.writeFileSync(absA, 'owner recreated this file'); // the owner puts new content at the retired path
    fs.writeFileSync(path.join(proj, '.claude/ukit/.ukit/owner-note.txt'), 'owner data');
    const resumed = await quiet(() => install('9.9.1-b28c'));
    expect(resumed.interruptedRun).toMatchObject({ interrupted: true, phase: 'prune', version: '9.9.1-b28c', prunedPaths: [A] }); // explicit operator recovery status
    expect(fs.readFileSync(absA, 'utf8')).toBe('owner recreated this file'); // never deleted again
    expect(fs.existsSync(journalFile)).toBe(false); // the recovered run completes the journal
    expect(resumed.prune.removed).toBe(0);
  }, 240000);

  it('[UVE:769] a native package change is refused without provenance and keeps the verified artifact; a cache schema change is recovered by a proven-safe rebuild', async () => {
    // native package change with no provenance: the packaging selector refuses the unverified candidate and the
    // installed (rollback) artifact keeps its verified manifest provenance
    const nativeDir = path.join(proj, '.claude', 'ukit', 'native');
    const before = fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8');
    const badPkg = mkTmp('ukit-b28-badpkg-');
    fs.mkdirSync(path.join(badPkg, 'prebuilds', manifestOf().target), { recursive: true });
    fs.writeFileSync(path.join(badPkg, 'prebuilds', 'manifest.json'), JSON.stringify({
      protocol: 1, version: '9.9.2-evil', targets: { [manifestOf().target]: { sha256: sha256Hex('not the real binary'), size: 3 } },
    }));
    fs.writeFileSync(path.join(badPkg, 'prebuilds', manifestOf().target, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'), 'tampered');
    const { installNativePrebuild } = await import(path.join(REPO, 'src', 'native', 'prebuilds.js'));
    const refused = await installNativePrebuild({ packageRoot: badPkg, projectRoot: proj });
    expect(refused).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch', key: manifestOf().target });
    expect(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8')).toBe(before); // verified provenance retained
    // a package change that IS the verified artifact keeps working: re-place is provenance-consistent
    const again = await installNativePrebuild({ packageRoot: REPO, projectRoot: proj });
    expect(again.status).toBe('unchanged');
    expect(manifestOf().sha256).toBe(sha256Hex(fs.readFileSync(path.join(nativeDir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'))));

    // cache schema change on the installed copy: downgraded artifacts are not trusted; the real query path rebuilds them
    const fixture = makeRepo();
    const opts = { indexDir: installedIndexDir(), cwd: proj };
    expect(refresh(fixture, [], opts).status).toBe(0);
    const good = idx(fixture, 'meta').schemaVersion;
    for (const name of fs.readdirSync(path.join(fixture, '.cache', 'index')).filter((n) => n.endsWith('.json'))) {
      const f = path.join(fixture, '.cache', 'index', name);
      const o = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (typeof o.schemaVersion === 'number') o.schemaVersion -= 1;
      fs.writeFileSync(f, JSON.stringify(o));
    }
    const q = query(fixture, 'parseWidget', [], opts);
    expect(q.status).toBe(0);
    expect(q.out).toContain('stale index refreshed'); // upgrade-recovery: rebuilt, never served stale
    expect(idx(fixture, 'meta').schemaVersion).toBe(good);
    expect(read(fixture, 'src/alpha.js')).toContain('parseWidget');
    fs.rmSync(fixture, { recursive: true, force: true });
  }, 120000);
});
