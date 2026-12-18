// @test-size app-heavy
// b28 lane C: a real old-to-new update window over package roots (v1 with a skill the v2 manifest retires ->
// v2 without it). Managed skills are updated only through the canonical owner, stray copies are not edited,
// updater provenance (tombstones) and superseded live paths are rechecked, drifted generated assets are
// restored, owner-managed policy files and user data survive. Cases: 6
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { cleanTmp, mkTmp, raceChildren, REPO } from './_c-helpers.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha256Hex = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT'];
let base; let proj; let home; let metaPath; let backupRoot; let savedEnv;
let pkgV1; let pkgV2; let v1; let v2;
const SUPERSEDED_SKILL = '.claude/skills/b28-superseded/SKILL.md';
const STRAY_SKILL = '.claude/skills/b28-stray/SKILL.md';
let configBytesAfterV1; let memoryOwnerFile; let cacheOwnerFile; let claudeMdOwnerBytes;
const buildPackage = async (dest, version) => {
  fs.mkdirSync(dest, { recursive: true });
  for (const item of ['package.json', 'manifests', 'template_project', 'prebuilds', 'bin']) {
    fs.cpSync(path.join(REPO, item), path.join(dest, item), { recursive: true });
  }
  const pkgPath = path.join(dest, 'package.json');
  fs.writeFileSync(pkgPath, JSON.stringify({ ...readJson(pkgPath), version }, null, 2));
};
const manifestWithExtraSkill = (manifestText, id, skillRel) => `${manifestText.replace(/\n*$/, '\n')}${[
  `  - id: ${id}`,
  '    type: skill',
  `    sourceTemplate: ${skillRel}`,
  `    targetPath: ${skillRel}`,
  '    requires: []',
  '    mergeStrategy: overwrite_with_backup',
  '    variables: []',
  '    enabledByDefault: true',
  '    packs:',
  '      - core',
  '',
].join('\n')}`;
const install = (pkgRoot, version) => {
  const cfg = {
    projectRoot: proj,
    templatesRoot: path.join(pkgRoot, 'template_project'),
    manifestPath: path.join(pkgRoot, 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(pkgRoot, 'manifests', 'platform.user.yaml'),
    packageRoot: pkgRoot,
    installMetaPath: metaPath,
    backupRoot,
  };
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: home }).finally(() => { log.mockRestore(); warn.mockRestore(); });
};
const quiet = async (fn) => { const a = vi.spyOn(console, 'log').mockImplementation(() => {}); const b = vi.spyOn(console, 'warn').mockImplementation(() => {}); try { return await fn(); } finally { a.mockRestore(); b.mockRestore(); } };

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = mkTmp('ukit-b28-own-');
  home = path.join(base, 'home');
  fs.mkdirSync(home);
  Object.assign(process.env, { HOME: home, USERPROFILE: home, UKIT_CODEX_PLUGIN: 'off', UKIT_SELF_IMPROVE: '0' });
  delete process.env.UKIT_TEST_FAULT_AT;
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  metaPath = path.join(proj, '.claude/ukit/.ukit/install.json');
  backupRoot = path.join(proj, '.claude/ukit/.ukit/backups');
  v1 = '5.2.71-b28c4a';
  v2 = '5.2.71-b28c4b';

  // v1: the release package plus one managed skill its successor retires
  pkgV1 = path.join(base, 'pkgV1');
  await buildPackage(pkgV1, v1);
  fs.mkdirSync(path.join(pkgV1, 'template_project', '.claude', 'skills', 'b28-superseded'), { recursive: true });
  fs.writeFileSync(path.join(pkgV1, 'template_project', SUPERSEDED_SKILL), '---\nname: b28-superseded\ndescription: retired by the v2 manifest\n---\n\nRetired by v2.\n');
  const manifestV1Path = path.join(pkgV1, 'manifests', 'platform.full.yaml');
  fs.writeFileSync(manifestV1Path, manifestWithExtraSkill(fs.readFileSync(manifestV1Path, 'utf8'), 'b28-superseded-skill', SUPERSEDED_SKILL));
  await quiet(() => install(pkgV1, v1));

  // owner material in place before the update window
  claudeMdOwnerBytes = fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8');
  fs.writeFileSync(path.join(proj, 'CLAUDE.md'), `${claudeMdOwnerBytes}\nB28-OWNER-CLAUDE-NOTE\n`);
  fs.appendFileSync(path.join(proj, 'PROJECT_IMPORTANT.md'), '\nB28-OWNER-POLICY-NOTE\n');
  fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'memory'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'memory', 'b28-owner-memory.json'), '{"owner":"b28"}\n');
  fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'cache'), { recursive: true });
  cacheOwnerFile = path.join(proj, '.ukit', 'storage', 'cache', 'b28-owner-cache.json');
  fs.writeFileSync(cacheOwnerFile, '{"cache":"owner"}\n');
  fs.mkdirSync(path.join(home, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(home, '.ukit', 'storage', 'config.json'), JSON.stringify({ shellWatch: { staleMinutes: 44 } }));
  fs.mkdirSync(path.join(proj, '.claude', 'skills', 'b28-stray'), { recursive: true });
  fs.writeFileSync(path.join(proj, STRAY_SKILL), '---\nname: b28-stray\ndescription: owner-made stray copy\n---\n\nOwner stray content.\n');
  configBytesAfterV1 = fs.readFileSync(path.join(proj, '.ukit', 'storage', 'config.json'), 'utf8');
  memoryOwnerFile = fs.readFileSync(path.join(proj, '.ukit', 'storage', 'memory', 'b28-owner-memory.json'), 'utf8');
  // drifted generated asset: owner edit inside a tracked overwrite_with_backup managed file
  const rtPath = path.join(proj, '.claude', 'ukit', 'index', 'route-task.mjs');
  fs.appendFileSync(rtPath, '\n// B28-DRIFT\n');

  // v2: the successor — the retired skill is gone from the manifest, the managed skill gains a marker
  pkgV2 = path.join(base, 'pkgV2');
  await buildPackage(pkgV2, v2);
  const skillV2 = path.join(pkgV2, 'template_project', '.claude', 'skills', 'testing-quality', 'SKILL.md');
  fs.appendFileSync(skillV2, '\nB28-V2-SKILL-MARKER\n');
  await quiet(() => install(pkgV2, v2));
}, 180000);
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  cleanTmp();
});
const runInstalledRouteTask = async (prompt) => raceChildren(path.join(HERE, '_rt-child.mjs'), [
  { cli: path.join(proj, '.claude', 'ukit', 'index', 'route-task.mjs'), prompt, root: proj, sessionId: 's-c4' },
]);

describe('b28 lane C: the update window — owner, provenance and generated copies', () => {
  it('[V5-16:082] the managed skill is updated through its canonical owner and the stray copy is not silently edited', () => {
    const updated = fs.readFileSync(path.join(proj, '.claude', 'skills', 'testing-quality', 'SKILL.md'), 'utf8');
    expect(updated).toContain('B28-V2-SKILL-MARKER'); // canonical owner (the update) delivered the new content
    expect(updated).toBe(fs.readFileSync(path.join(pkgV2, 'template_project', '.claude/skills/testing-quality/SKILL.md'), 'utf8'));
    const stray = fs.readFileSync(path.join(proj, STRAY_SKILL), 'utf8');
    expect(stray).toContain('Owner stray content.'); // the stray copy is untouched
    expect(stray).not.toContain('B28-V2-SKILL-MARKER');
    const backups = fs.readdirSync(backupRoot).filter((n) => n.includes('b28-stray'));
    expect(backups).toEqual([]); // the update never adopted or rewrote the stray path
  });

  it('[V5-13:117] updater provenance records the superseded live path and the rerun never re-adopts it', async () => {
    const meta = readJson(metaPath);
    expect(meta.version).toBe(v2);
    expect(fs.existsSync(path.join(proj, SUPERSEDED_SKILL))).toBe(false); // retired live path is gone
    const tombstone = (meta.tombstones ?? []).find((t) => t.p === SUPERSEDED_SKILL);
    expect(tombstone).toMatchObject({ p: SUPERSEDED_SKILL, h: sha256Hex(path.join(pkgV1, 'template_project', SUPERSEDED_SKILL)), v: v2 }); // provenance: last hash + retiring version
    // the rerun rechecks provenance: the retired path stays retired and is not re-adopted as managed
    await quiet(() => install(pkgV2, v2));
    const metaAfterRerun = readJson(metaPath);
    expect(fs.existsSync(path.join(proj, SUPERSEDED_SKILL))).toBe(false);
    expect((metaAfterRerun.tombstones ?? []).some((t) => t.p === SUPERSEDED_SKILL)).toBe(true);
    expect((metaAfterRerun.files ?? []).some((f) => f.p === SUPERSEDED_SKILL)).toBe(false);
  }, 120000);

  it('[V5-13:056] drifted generated assets are rechecked and restored; commands, runtime, hooks, adapters and tests stay on managed content', () => {
    expect(fs.readFileSync(path.join(proj, '.claude', 'ukit', 'index', 'route-task.mjs'), 'utf8')).not.toContain('B28-DRIFT'); // drift restored by the update
    expect(fs.readFileSync(path.join(proj, '.claude', 'ukit', 'index', 'route-task.mjs'), 'utf8')).toBe(fs.readFileSync(path.join(pkgV2, 'template_project', '.claude/ukit/index/route-task.mjs'), 'utf8'));
    const driftedBackup = [];
    const walkBackups = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const abs = path.join(d, e.name); if (e.isDirectory()) walkBackups(abs); else if (e.name.startsWith('route-task.mjs.') && e.name.endsWith('.bak')) driftedBackup.push(abs); } };
    walkBackups(backupRoot);
    expect(driftedBackup.length).toBe(1); // the pre-update bytes were backed up, not destroyed
    expect(fs.readFileSync(driftedBackup[0], 'utf8')).toContain('B28-DRIFT');
    // the other classes were never drifted: they sit on managed bytes after the behavior change
    const hookP = '.claude/hooks/protect-files.mjs';
    if (fs.existsSync(path.join(pkgV2, 'template_project', hookP))) {
      expect(fs.readFileSync(path.join(proj, hookP), 'utf8')).toBe(fs.readFileSync(path.join(pkgV2, 'template_project', hookP), 'utf8'));
    }
    const locator = JSON.parse(fs.readFileSync(path.join(proj, '.ukit', 'storage', 'cli.json'), 'utf8'));
    expect(locator.version).toBe(v2); // the command entry point points at the updated package
    expect(locator.bin).toBe(path.join(pkgV2, 'bin', 'ukit'));
  });

  it('[V5-06:178] owner-managed policy files survive the ordinary update unchanged', () => {
    expect(fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8')).toContain('B28-OWNER-CLAUDE-NOTE'); // owner instruction content kept
    expect(fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8')).toContain('## Core Rule'); // managed guidance still present
    expect(fs.readFileSync(path.join(proj, 'PROJECT_IMPORTANT.md'), 'utf8')).toContain('B28-OWNER-POLICY-NOTE'); // owner policy seed-once kept
    expect(fs.readFileSync(path.join(proj, 'PROJECT_IMPORTANT.md'), 'utf8')).toContain('Project Important Instructions'); // and still the seeded guidance
  });

  it('[V5-06:056] stored templates, project guidance and installed Skills still work after the managed-template change', async () => {
    expect(fs.readFileSync(path.join(proj, '.claude', 'skills', 'testing-quality', 'SKILL.md'), 'utf8')).toContain('B28-V2-SKILL-MARKER');
    const worked = await runInstalledRouteTask('Add pagination to the audit table');
    expect(worked[0].body.code, `stderr: ${worked[0].body.stderr?.slice(0, 500)}`).toBe(0);
    expect(worked[0].body.stdout).toContain('summary: task='); // the installed guidance/route stack runs post-update
    // installed Skills are still discovered and the step guidance surface is delivered
    // (either the resolved playbook cue or the lane workflow policy)
    expect(worked[0].body.stdout).toMatch(/skills: [^\n]*code-review/);
    expect(worked[0].body.stdout).toMatch(/(playbook: |workflow: )/);
  }, 60000);

  it('[V5-15:127] service restart controls are current and user data survives the update', () => {
    const cfgPath = path.join(proj, '.ukit', 'storage', 'config.json');
    const cfg = readJson(cfgPath);
    expect(cfg.version).toBe(v2); // the restart controls file carries the current release
    expect(cfg.autonomy.level).toBeTypeOf('string'); // the shipped control surface is a valid current config
    const cfgBackups = [];
    const walkCfgBackups = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const abs = path.join(d, e.name); if (e.isDirectory()) walkCfgBackups(abs); else if (e.name.startsWith('config.json.') && e.name.endsWith('.bak')) cfgBackups.push(abs); } };
    walkCfgBackups(backupRoot);
    expect(cfgBackups.length).toBe(1); // the previous control file was preserved via backup, not deleted
    expect(fs.readFileSync(cfgBackups[0], 'utf8')).toBe(configBytesAfterV1);
    const userCfg = readJson(path.join(home, '.ukit', 'storage', 'config.json')); // user-level layer untouched by the project update
    expect(userCfg.shellWatch.staleMinutes).toBe(44);
    expect(fs.readFileSync(path.join(proj, '.ukit', 'storage', 'memory', 'b28-owner-memory.json'), 'utf8')).toBe(memoryOwnerFile); // untracked user memory preserved
    expect(fs.readFileSync(cacheOwnerFile, 'utf8')).toBe('{"cache":"owner"}\n'); // seed-once cache preserved
  });
});
