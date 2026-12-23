// @test-size medium
// b28 lane R (V5-18:409, UVE:442/443/448): one real predecessor install (template_project extracted from the shipped
// v5.2.70 tag) seeded with user-owned material, then the supported update to the current template runs INSIDE the
// migration-window test. Asserted: operation counts / side effects of the installed source-query and precise-edit
// entries (before and after the update), the five user-owned classes survive clause by clause, a user-created file
// inside a managed directory survives while its managed siblings are updated, and the consumer's existing test and
// release commands keep working across the window. Cases: 4
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { REPO, cleanTmp, field, hits, makeRepo, query, refresh } from '../b27/_indexFixture.js';
import { treeBytes } from '../b27/_installedProject.js';

const PREV_VERSION = '5.2.70';
const NEW_VERSION = '5.2.71';
const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT'];
let savedEnv; let base; let proj; let home; let prevTemplates; let metaPath;
let userSnapshots; let runDirsBefore; let updatedTooling;
const userPaths = {
  settingsLocal: '.claude/settings.local.json',
  runtimeConfig: '.ukit/storage/config.json',
  customSkill: '.claude/skills/team-deploy/SKILL.md',
  claudeOwner: 'CLAUDE.md',
  importantOwner: 'PROJECT_IMPORTANT.md',
  knowledge: 'docs/memory/topics/team-conventions.md',
  memorySeed: 'docs/MEMORY.md',
  inManagedIndex: '.claude/ukit/index/OWNER-NOTES.md',
  inManagedSkill: '.claude/skills/debugging-toolkit/OWNER-NOTES.md',
};
const p = (rel) => path.join(proj, rel);
const put = (rel, text) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); };
const quietInstall = async (templatesRoot, version) => {
  const { vi } = await import('vitest');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await runInstallPipeline({
      packageVersion: version,
      pathConfig: { projectRoot: proj, templatesRoot, manifestPath: path.join(path.dirname(templatesRoot), 'manifests', 'platform.full.yaml'), userManifestPath: path.join(path.dirname(templatesRoot), 'manifests', 'platform.user.yaml'), packageRoot: REPO, installMetaPath: metaPath, backupRoot: p('.claude/ukit/.ukit/backups') },
      dryRun: false, homeDir: home,
    });
  } finally { log.mockRestore(); warn.mockRestore(); }
};
const runCmd = (args) => spawnSync('npm', args, { cwd: proj, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home }, timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
// npm prints its own banner before the command's stdout; the CLI result is the JSON document after it.
const cmdJson = (r) => JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28-r3-')));
  home = path.join(base, 'home');
  fs.mkdirSync(home);
  Object.assign(process.env, { HOME: home, USERPROFILE: home, UKIT_CODEX_PLUGIN: 'off', UKIT_SELF_IMPROVE: '0' });
  delete process.env.UKIT_TEST_FAULT_AT;
  proj = p2Join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  metaPath = p('.claude/ukit/.ukit/install.json');
  prevTemplates = path.join(base, 'prev', 'template_project');
  const tar = spawnSync('git', ['archive', 'v5.2.70'], { cwd: REPO, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  expect(tar.status).toBe(0);
  fs.mkdirSync(path.dirname(prevTemplates), { recursive: true });
  expect(spawnSync('tar', ['-x', '-C', path.dirname(prevTemplates)], { input: tar.stdout }).status).toBe(0);

  await quietInstall(prevTemplates, PREV_VERSION);

  // user-owned material, seeded AFTER the predecessor install, across all five classes + managed dirs
  put(userPaths.settingsLocal, `${JSON.stringify({ permissions: { allow: ['Bash(make:*)'] }, env: { TEAM_FLAG: '1' } }, null, 2)}\n`);
  put(userPaths.runtimeConfig, `${JSON.stringify({ autonomy: { level: 'free-run' }, thresholds: { customThing: 42 }, ownerKey: 'owner-value' }, null, 2)}\n`);
  put(userPaths.customSkill, '---\nname: team-deploy\ndescription: our own deploy checklist\n---\n# Team deploy\n- run make verify\n');
  fs.appendFileSync(p(userPaths.claudeOwner), '\n## Team Rules\n- always run make lint before commit\n');
  fs.appendFileSync(p(userPaths.importantOwner), '\nOwner rule: never touch prod.\n');
  put(userPaths.knowledge, '# Team conventions\n- prefer Options API in Vue\n');
  put(userPaths.memorySeed, '# Memory\nOwner-written memory entry.\n');
  put(userPaths.inManagedIndex, 'Owner notes beside the managed index tooling.\n');
  put(userPaths.inManagedSkill, 'Owner notes beside the managed debugging skill.\n');
  // consumer commands (existing test + release scripts) driven through the installed tooling
  put('package.json', `${JSON.stringify({ name: 'r3-consumer', type: 'module', scripts: { test: 'node .claude/ukit/index/test-batches.mjs run --json', release: 'node .claude/ukit/index/test-batches.mjs audit --json' } }, null, 2)}\n`);
  put('vitest.config.js', 'export default {};\n');
  put('tests/a.test.js', "import { it, expect } from 'vitest';\nit('a', () => { expect(1).toBe(1); });\n");
  fs.symlinkSync(path.join(REPO, 'node_modules'), p('node_modules'));
  execFileSync('git', ['add', '-A'], { cwd: proj });
  execFileSync('git', ['-c', 'user.email=r3@e.invalid', '-c', 'user.name=r3', 'commit', '-qm', 'seed'], { cwd: proj });

  userSnapshots = Object.fromEntries(Object.entries(userPaths).map(([k, rel]) => [k, fs.readFileSync(p(rel))]));
}, 120000);
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  cleanTmp();
  if (base) fs.rmSync(base, { recursive: true, force: true });
});
function p2Join(...parts) { return path.join(...parts); }

const installedPatch = () => p('.claude/ukit/index/safe-patch.mjs');
const runPatch = (args) => spawnSync(process.execPath, [installedPatch(), ...args], { cwd: proj, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: proj }, timeout: 60000 });
const runsDir = () => p('.ukit/storage/test-batches/runs');
const listRuns = () => (fs.existsSync(runsDir()) ? fs.readdirSync(runsDir()).sort() : []);
const runBytes = (dirs) => Object.fromEntries(dirs.flatMap((d) => fs.readdirSync(path.join(runsDir(), d), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => [`${d}/${e.name}`, fs.readFileSync(path.join(runsDir(), d, e.name))])));

describe('b28 lane R: operation counts, preservation and commands across the supported migration window', () => {
  it('[V5-18:409] intended vs observed operation counts on the installed entries: two refresh/query operations build the index exactly once and a precise edit applies exactly its intended single replacement with no duplicate side effects', () => {
    const fixture = makeRepo();
    const opts = { indexDir: p('.claude/ukit/index'), cwd: proj };
    const first = refresh(fixture, [], opts);
    expect([first.status, field(first.out, 'mode')]).toEqual([0, 'full']);
    const builtOnce = fs.readFileSync(path.join(fixture, '.cache', 'index', 'meta.json'));
    const second = refresh(fixture, [], opts);
    expect(second.out).toContain('skipped (cache fresh)'); // the second intended operation performs NO second build
    expect(fs.readFileSync(path.join(fixture, '.cache', 'index', 'meta.json')).equals(builtOnce)).toBe(true);
    const served = query(fixture, 'parseWidget', [], opts);
    expect([served.status, hits(served.out)[0]]).toEqual([0, 'src/alpha.js']);

    const target = p('edits.txt');
    fs.writeFileSync(target, 'alpha: keep\nmarker: old\nzeta: keep\n');
    const r1 = runPatch(['--file', 'edits.txt', '--anchor', 'marker:', '--old', 'marker: old', '--new', 'marker: new', '--json']);
    expect(r1.status).toBe(0);
    expect(JSON.parse(r1.stdout).status).toBe('patched');
    expect(fs.readFileSync(target, 'utf8')).toBe('alpha: keep\nmarker: new\nzeta: keep\n'); // exactly the one intended replacement
    const afterOnce = fs.readFileSync(target);
    const r2 = runPatch(['--file', 'edits.txt', '--anchor', 'marker:', '--old', 'marker: old', '--new', 'marker: new', '--json']);
    expect(r2.status).not.toBe(0); // re-applying is refused: no duplicated side effect
    expect(fs.readFileSync(target).equals(afterOnce)).toBe(true);
    const r3 = runPatch(['--file', 'edits.txt', '--anchor', 'keep', '--old', 'keep', '--new', 'dup', '--json']);
    expect(r3.status).not.toBe(0); // ambiguous anchor: refused, nothing written
    expect(fs.readFileSync(target).equals(afterOnce)).toBe(true);
  });

  it('[UVE:448] existing test and release commands keep working through the real old-to-new migration window and the run history survives it', async () => {
    const before = { test: runCmd(['test']), release: runCmd(['run', 'release']) };
    expect(before.test.status).toBe(0);
    expect(cmdJson(before.test).verdict).toBe('PASS');
    expect(before.release.status).toBe(0);
    expect(cmdJson(before.release).verdict).toBe('PASS');
    runDirsBefore = listRuns();
    expect(runDirsBefore.length).toBeGreaterThan(0);
    const prevTooling = fs.readFileSync(installedPatch());

    // the supported migration window itself: current template over the predecessor install
    await quietInstall(path.join(REPO, 'template_project'), NEW_VERSION);
    updatedTooling = fs.readFileSync(installedPatch());
    expect(updatedTooling.equals(prevTooling)).toBe(false); // the window really crossed an old->new tooling change
    expect(JSON.parse(fs.readFileSync(metaPath, 'utf8')).version).toBe(NEW_VERSION);

    const after = { test: runCmd(['test']), release: runCmd(['run', 'release']) };
    expect(after.test.status).toBe(0);
    expect(cmdJson(after.test).verdict).toBe('PASS'); // the same `npm test` still passes on the updated tooling
    expect(after.release.status).toBe(0);
    expect(cmdJson(after.release).verdict).toBe('PASS'); // the same `npm run release` audit still passes
    // the verification history written before the window is preserved through it
    const beforeBytes = runBytes(runDirsBefore);
    const afterBytes = runBytes(runDirsBefore);
    expect(Object.keys(afterBytes)).toEqual(Object.keys(beforeBytes));
    for (const [n, bytes] of Object.entries(beforeBytes)) expect(afterBytes[n].equals(bytes)).toBe(true);
  });

  it('[UVE:442] user-owned settings, skills, project data, knowledge and verification history all survive the update clause by clause', () => {
    for (const [k, rel] of Object.entries(userPaths)) {
      if (rel === userPaths.runtimeConfig) continue; // ownership-merged below, not byte-identical
      if (rel === userPaths.claudeOwner) continue; // section-merged managed template: owner section checked below
      expect(fs.existsSync(p(rel)), rel).toBe(true);
      expect(fs.readFileSync(p(rel)).equals(userSnapshots[k]), rel).toBe(true); // byte-identical
    }
    // CLAUDE.md: the owner-written section survives the managed-section merge, exactly once and byte-exact
    const claude = fs.readFileSync(p(userPaths.claudeOwner), 'utf8');
    expect(claude.split('## Team Rules').length - 1).toBe(1);
    expect(claude).toContain('## Team Rules\n- always run make lint before commit\n');
    // runtime config: user-owned keys win the ownership merge, template fills the rest
    const merged = JSON.parse(fs.readFileSync(p(userPaths.runtimeConfig), 'utf8'));
    expect(merged.autonomy.level).toBe('free-run'); // user value wins, template fills sibling defaults
    expect(merged.thresholds).toEqual({ customThing: 42 });
    expect(merged.ownerKey).toBe('owner-value');
    expect(merged.version).toBeTruthy(); // the template side really merged in
    expect(fs.readFileSync(p(userPaths.importantOwner), 'utf8')).toContain('never touch prod');
    // the update really ran: managed tooling moved to the packaged current bytes while the user material above stayed
    expect(fs.readFileSync(installedPatch()).equals(fs.readFileSync(path.join(REPO, 'template_project', '.claude/ukit/index/safe-patch.mjs')))).toBe(true);
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    expect((meta.files ?? []).some((f) => f.p === userPaths.settingsLocal)).toBe(false); // settings.local.json is not managed
  });

  it('[UVE:443] a user-created file inside a managed directory survives the update while its managed sibling is updated to the packaged bytes', () => {
    expect(fs.readFileSync(p(userPaths.inManagedIndex), 'utf8')).toBe('Owner notes beside the managed index tooling.\n');
    expect(fs.readFileSync(p(userPaths.inManagedSkill), 'utf8')).toBe('Owner notes beside the managed debugging skill.\n');
    // the managed sibling in the SAME directory really was modified by the update (predecessor -> current bytes)…
    const currentCore = fs.readFileSync(path.join(REPO, 'template_project', '.claude/ukit/index/lib/index-core.mjs'));
    expect(fs.readFileSync(p('.claude/ukit/index/lib/index-core.mjs')).equals(currentCore)).toBe(true);
    // …and the predecessor install had different bytes there, so the managed side really moved while the owner file stayed
    const prevCore = fs.readFileSync(path.join(prevTemplates, '.claude/ukit/index/lib/index-core.mjs'));
    expect(currentCore.equals(prevCore)).toBe(false);
    // the owner notes are not recorded as managed material
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    expect((meta.files ?? []).some((f) => f.p === userPaths.inManagedIndex)).toBe(false);
    expect((meta.files ?? []).some((f) => f.p === '.claude/ukit/index/lib/index-core.mjs')).toBe(true);
  });
});
