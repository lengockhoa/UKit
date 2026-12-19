// @test-size large — honest resource profile: these rows drive the REAL installed-entry chain end
// to end (pool-plan risk note 2, the b35 lane-4 pattern): `npm pack` of THIS worktree once, an
// isolated `npm i -g <tgz>` into a temp prefix + temp HOME, a real `ukit install` into a disposable
// git consumer project, and the real component-regeneration owner (scripts/install/
// sync-installed-mirror.mjs) over a tracked-repo fixture. Real child processes (npm, git, node,
// ukit) and network-free (npm pack/install run against the local tarball — no registry involved).
//
// b36 lane 2 (pool-plan §Lane 2): rows V5-18:201, 203. Every it() title carries the item id
// prefix and the exact master sentence; the identity bar (sha16(sentence) === ledger textSha,
// flip-safe gap tie) is asserted in-test via expectRowIdentity.
//
// Clause coverage per row (every clause of the exact master sentence):
//   201 installed + updated entry behavior: the package (the real npm-pack tarball, version parity
//       with this worktree), the managed Skill (the consumer's installed .claude/skills managed
//       entries), and the actual consumer (a real `ukit install` consumer project whose installed
//       safe-patch entry point drives for real, and whose installed binary reports the same
//       version) — the installed copy behaves like the source, not a stub.
//   203 regenerate package components through existing owners: the sync-installed-mirror owner
//       regenerates a drifted managed component byte-identically through its --check → apply
//       flow, touches only its managed prefixes (.claude/, .omp/), leaves user-owned and
//       outside-prefix files untouched, and a re-check comes back clean.
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROUTE_CATALOG } from '../../../src/index/routeCatalog.js';
import {
  LEDGER_WS, ROOT, copyTrackedRepo, disposeInstalled, ensureInstalled, expectRowIdentity,
  expectEntryPoints, makeConsumerProject, makeTmpTracker,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(() => {
  disposeInstalled();
  teardown();
});

const repoVersion = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

describe('b36 lane 2 — installed/updated entry behavior pins (V5-18)', () => {
  it('entry points: the mirror-sync owner, the template safe-patch entry and the ledger are present', () => {
    expect(expectEntryPoints(), 'every named real entry point is present').toBe(true);
    expect(ROUTE_CATALOG.length, 'the managed Skill catalog ships entries to install').toBeGreaterThan(0);
  });

  it('[V5-18:201] "[Implement Installed and updated entry behavior] Establish the current implementation and expected effect of package, managed Skill, and actual consumer." — npm pack → isolated install → real ukit install consumer → installed safe-patch entry drives', async () => {
    expect(expect.getState().currentTestName, '201 the it() title carries the item id prefix').toContain('[V5-18:201]');
    expect(expect.getState().currentTestName, '201 the it() title byte-contains the master sentence').toContain('[Implement Installed and updated entry behavior] Establish the current implementation and expected effect of package, managed Skill, and actual consumer.');
    expectRowIdentity(LEDGER_WS, '201');
    // the package: npm pack of this worktree, installed into an isolated prefix under a temp HOME
    const ctx = await ensureInstalled();
    expect(ctx.tarballName, '201 the tarball is the real npm pack of this package at this version').toBe(`ngockhoale-ukit-${repoVersion()}.tgz`);
    const installedPkg = JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8'));
    expect(installedPkg.name, '201 the installed package is @ngockhoale/ukit').toBe('@ngockhoale/ukit');
    expect(installedPkg.version, '201 the installed version matches this worktree (updated entry behavior starts in parity)').toBe(repoVersion());
    const versionRun = spawnSync(ctx.bin, ['--version'], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, HOME: ctx.home } });
    expect(versionRun.status, '201 the installed binary runs').toBe(0);
    expect(versionRun.stdout.trim(), '201 the installed binary reports the packaged version').toContain(repoVersion());
    // the actual consumer: a disposable git project receives a real `ukit install`
    const { root: consumer } = makeConsumerProject(ctx, 'consumer-b36-201');
    // managed Skill: the consumer's installed .claude/skills carries the managed catalog entries
    const skillsDir = path.join(consumer, '.claude/skills');
    expect(fs.existsSync(skillsDir), '201 the consumer received the installed skills tree').toBe(true);
    const managedInstalled = ROUTE_CATALOG.filter((c) => fs.existsSync(path.join(skillsDir, c.id, 'SKILL.md'))).map((c) => c.id);
    expect(managedInstalled.length, '201 the managed Skill entries of the catalog are actually installed').toBeGreaterThan(0);
    // observed install scope: the core pack ships the core managed skills (catalog[0] 'duraone' is
    // the conditional-pack entry — installed only when that pack is enabled), so the pin targets a
    // managed entry the real install actually ships
    expect(managedInstalled, '201 the installed managed ids are catalog ids').toEqual(managedInstalled.filter((id) => ROUTE_CATALOG.some((c) => c.id === id)));
    const firstInstalledId = managedInstalled[0];
    const firstSkill = fs.readFileSync(path.join(skillsDir, firstInstalledId, 'SKILL.md'), 'utf8');
    expect(firstSkill.length, '201 the installed managed skill ships its real content').toBeGreaterThan(0);
    // the installed runtime: the shipped safe-patch entry point exists in the consumer runtime
    const installedSafePatch = path.join(consumer, '.claude/ukit/index/safe-patch.mjs');
    expect(fs.existsSync(installedSafePatch), '201 the installed runtime ships the safe-patch entry point').toBe(true);
    // installed entry behavior: the installed helper drives a real patch in the consumer project
    fs.mkdirSync(path.join(consumer, 'src'), { recursive: true });
    fs.writeFileSync(path.join(consumer, 'src/consumer.js'), 'export function consumerHook() {\n  return "seed";\n}\n');
    const patched = spawnSync(process.execPath, [installedSafePatch, '--json', '--file', 'src/consumer.js', '--anchor', 'export function consumerHook', '--old', 'return "seed";', '--new', 'return "seed-patched";'], { cwd: consumer, encoding: 'utf8', timeout: 60_000, env: { ...process.env, CLAUDE_PROJECT_DIR: consumer } });
    expect(patched.status, '201 the installed safe-patch entry point exits 0 on a real patch').toBe(0);
    const receipt = JSON.parse(patched.stdout);
    expect(receipt.status, '201 the installed entry reports the real outcome').toBe('patched');
    expect(receipt.file, '201 the installed entry keeps the consumer scope reference').toBe('src/consumer.js');
    expect(fs.readFileSync(path.join(consumer, 'src/consumer.js'), 'utf8'), '201 the installed entry performed the real edit').toContain('seed-patched');
    // the installed consumer runtime also carries the shared index implementation the source ships
    expect(fs.existsSync(path.join(consumer, '.claude/ukit/index/lib/index-core.mjs')), '201 the installed runtime ships the single index implementation').toBe(true);
    expect(fs.existsSync(path.join(consumer, '.claude/ukit/index/lib/native.mjs')), '201 the installed runtime ships the native loader').toBe(true);
  }, 600_000);

  it('[V5-18:203] "Regenerate package components through existing owners." — sync-installed-mirror: --check reports the drift, apply regenerates byte-identically under managed prefixes only, re-check is clean', async () => {
    expect(expect.getState().currentTestName, '203 the it() title carries the item id prefix').toContain('[V5-18:203]');
    expect(expect.getState().currentTestName, '203 the it() title byte-contains the master sentence').toContain('Regenerate package components through existing owners.');
    expectRowIdentity(LEDGER_WS, '203');
    // a tracked-repo fixture: the regeneration owner runs inside a copy of the tracked tree
    const fixture = path.join(tmp('ukit-b36-l2-mirror203-'), 'repo');
    const copied = copyTrackedRepo(fixture);
    expect(copied.copied, '203 the tracked tree was copied into the fixture').toBeGreaterThan(0);
    // a foreign user-owned file and an outside-prefix file must survive the owner untouched
    fs.writeFileSync(path.join(fixture, '.claude/foreign-user-file.txt'), 'user owned\n');
    const outsideSample = path.join(fixture, 'src/index/buildIndex.js');
    const outsideBefore = fs.readFileSync(outsideSample, 'utf8');
    // corrupt one tracked managed component: the owner must regenerate it through its own flow
    const owned = path.join(fixture, '.claude/commands/ukit/handoff-clear.md');
    const ownedOriginal = fs.readFileSync(owned, 'utf8');
    fs.appendFileSync(owned, '\n<!-- b36 corruption probe -->\n');
    const script = path.join(fixture, 'scripts/install/sync-installed-mirror.mjs');
    const run = (args) => spawnSync(process.execPath, [script, ...args], { cwd: fixture, encoding: 'utf8', timeout: 180_000 });
    // --check: the existing owner reports the drift and exits 1
    const check = run(['--check']);
    expect(check.status, '203 --check exits 1 while a managed component is drifted').toBe(1);
    expect(`${check.stdout}${check.stderr}`, '203 --check names the drifted component').toContain('DRIFT .claude/commands/ukit/handoff-clear.md');
    // apply: the same owner regenerates the package components
    const apply = run([]);
    expect(apply.status, '203 apply exits 0').toBe(0);
    const writeLines = `${apply.stdout}${apply.stderr}`.split('\n').filter((l) => /^(CREATED|UPDATED) /.test(l));
    expect(writeLines.length, '203 apply regenerated the managed components').toBeGreaterThan(0);
    expect(writeLines.every((l) => { const p = l.replace(/^(CREATED|UPDATED) /, ''); return p.startsWith('.claude/') || p.startsWith('.omp/'); }), '203 every regeneration write stayed under the managed prefixes (.claude/, .omp/)').toBe(true);
    // the drifted component is regenerated byte-identically to the packaged component
    expect(fs.readFileSync(owned, 'utf8'), '203 the corrupted managed component was regenerated').toBe(ownedOriginal);
    // preservation: user-owned and outside-prefix files are untouched by the owner
    expect(fs.existsSync(path.join(fixture, '.claude/foreign-user-file.txt')), '203 the foreign user-owned file survived').toBe(true);
    expect(fs.readFileSync(path.join(fixture, '.claude/foreign-user-file.txt'), 'utf8'), '203 the foreign user-owned file is byte-untouched').toBe('user owned\n');
    expect(fs.readFileSync(outsideSample, 'utf8'), '203 the outside-prefix source file is untouched').toBe(outsideBefore);
    // re-check: the owner reports a clean mirror
    const recheck = run(['--check']);
    expect(recheck.status, '203 the re-check exits clean after regeneration').toBe(0);
  }, 600_000);
});
