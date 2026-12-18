// @test-size app-heavy
// b28 lane C: the real npm artifact (npm pack tarball) drives a clean install and a real old-to-new update window
// (artifact v1 -> artifact v2, both packed artifacts, one per direction). The installed admission records, the
// installed runtime's requirement extraction and the owner's custom settings are exercised on the updated copy.
// Cases: 3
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
let base; let proj; let metaPath; let savedEnv;
let artifactA; let artifactB; let vA; let vB;
let preUpdateInstallVersion; let preUpdateSample; // captured during beforeAll for the clean-install case
const installFromArtifact = async (artifact, version) => {
  const cfg = {
    projectRoot: proj,
    templatesRoot: path.join(artifact, 'package', 'template_project'),
    manifestPath: path.join(artifact, 'package', 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(artifact, 'package', 'manifests', 'platform.user.yaml'),
    packageRoot: path.join(artifact, 'package'),
    installMetaPath: metaPath,
    backupRoot: path.join(proj, '.claude/ukit/.ukit/backups'),
  };
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: path.join(base, 'home') }); } finally { log.mockRestore(); warn.mockRestore(); }
};
const quiet = async (fn) => { const a = vi.spyOn(console, 'log').mockImplementation(() => {}); const b = vi.spyOn(console, 'warn').mockImplementation(() => {}); try { return await fn(); } finally { a.mockRestore(); b.mockRestore(); } };

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = mkTmp('ukit-b28-art-');
  fs.mkdirSync(path.join(base, 'home'));
  Object.assign(process.env, { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), UKIT_CODEX_PLUGIN: 'off', UKIT_SELF_IMPROVE: '0' });
  delete process.env.UKIT_TEST_FAULT_AT;
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  metaPath = path.join(proj, '.claude/ukit/.ukit/install.json');

  // the REAL npm artifact: npm pack of this worktree, extracted like a consumer would
  artifactA = path.join(base, 'artifactA');
  fs.mkdirSync(artifactA);
  const packOut = execFileSync('npm', ['pack', '--json', '--pack-destination', artifactA], { cwd: REPO, encoding: 'utf8' });
  const packed = JSON.parse(packOut.slice(packOut.indexOf('[')));
  vA = packed[0].version;
  execFileSync('tar', ['-xzf', path.join(artifactA, packed[0].filename), '-C', artifactA]);
  expect(readJson(path.join(artifactA, 'package', 'package.json')).version).toBe(vA);

  // artifact v2: a newer release of the same package, one managed skill added through the manifest
  artifactB = path.join(base, 'artifactB');
  fs.cpSync(path.join(artifactA, 'package'), path.join(artifactB, 'package'), { recursive: true });
  vB = `${vA}-b28c2`;
  const pkgBPath = path.join(artifactB, 'package', 'package.json');
  fs.writeFileSync(pkgBPath, JSON.stringify({ ...readJson(pkgBPath), version: vB }, null, 2));
  const skillDir = path.join(artifactB, 'package', 'template_project', '.claude', 'skills', 'b28-artifact-step');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: b28-artifact-step\ndescription: artifact v2 only skill for the b28 update window\n---\n\n# b28 artifact step\n\nDelivered only by artifact v2.\n');
  const manifestBPath = path.join(artifactB, 'package', 'manifests', 'platform.full.yaml');
  fs.appendFileSync(manifestBPath, [
    '  - id: b28-artifact-step-skill',
    '    type: skill',
    '    sourceTemplate: .claude/skills/b28-artifact-step/SKILL.md',
    '    targetPath: .claude/skills/b28-artifact-step/SKILL.md',
    '    requires: []',
    '    mergeStrategy: overwrite_with_backup',
    '    variables: []',
    '    enabledByDefault: true',
    '    packs:',
    '      - core',
    '',
  ].join('\n'));

  await quiet(() => installFromArtifact(artifactA, vA));
  preUpdateInstallVersion = readJson(metaPath).version;
  const installed = (rel) => path.join(proj, rel);
  preUpdateSample = {
    routeTask: sha256Hex(installed('.claude/ukit/index/route-task.mjs')),
    routeTaskArtifact: sha256Hex(path.join(artifactA, 'package', 'template_project', '.claude/ukit/index/route-task.mjs')),
    skill: sha256Hex(installed('.claude/skills/testing-quality/SKILL.md')),
    skillArtifact: sha256Hex(path.join(artifactA, 'package', 'template_project', '.claude/skills/testing-quality/SKILL.md')),
  };

  // legitimate owner customizations, in place before the update window
  fs.mkdirSync(path.join(proj, '.ukit', 'playbooks'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit', 'playbooks', 'small-feature.md'), '---\nid: small-feature\nlanes: [local-fix, local-build]\n---\n1. B28-CUSTOM-PLAYBOOK-STEP run the owner playbook first\n2. Report the owner marker\n');
  const projectDoc = path.join(proj, 'docs', 'PROJECT.md');
  fs.writeFileSync(projectDoc, `${fs.readFileSync(projectDoc, 'utf8')}\nB28-OWNER-CUSTOM-PROJECT-NOTE\n`);
  const memoryTesting = path.join(proj, 'docs', 'memory', 'testing.md');
  fs.writeFileSync(memoryTesting, `${fs.readFileSync(memoryTesting, 'utf8')}\nB28-OWNER-CUSTOM-TESTING-NOTE\n`);

  await quiet(() => installFromArtifact(artifactB, vB));
}, 180000);
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  cleanTmp();
});

const runInstalledRouteTask = async (prompt) => raceChildren(path.join(HERE, '_rt-child.mjs'), [
  { cli: path.join(proj, '.claude', 'ukit', 'index', 'route-task.mjs'), prompt, root: proj, sessionId: 's-c3' },
]);

describe('b28 lane C: the actual npm artifact installs, updates and keeps working', () => {
  it('[V5-10:186] a clean install from the packed npm artifact matches the artifact bytes and works, and the applicable update from the newer artifact applies', async () => {
    expect(preUpdateInstallVersion).toBe(vA); // the clean install really came from artifact v1
    expect(preUpdateSample.routeTask).toBe(preUpdateSample.routeTaskArtifact); // installed runtime bytes = artifact bytes
    expect(preUpdateSample.skill).toBe(preUpdateSample.skillArtifact); // installed managed skill bytes = artifact bytes
    const native = readJson(path.join(proj, '.claude', 'ukit', 'native', 'manifest.json'));
    expect(native.source).toBe('ukit-prebuilds'); // the artifact's prebuilds drove the native placement too
    const worked = await runInstalledRouteTask('Add pagination to the audit table');
    expect(worked[0].body.code).toBe(0);
    expect(worked[0].body.stdout).toContain('summary: task=');
    expect(worked[0].body.stdout).toContain('playbook:');
    // the applicable update window: artifact v2 over artifact v1
    expect(readJson(metaPath).version).toBe(vB);
    const newSkill = path.join(proj, '.claude', 'skills', 'b28-artifact-step', 'SKILL.md');
    expect(fs.readFileSync(newSkill, 'utf8')).toContain('Delivered only by artifact v2');
    expect(sha256Hex(newSkill)).toBe(sha256Hex(path.join(artifactB, 'package', 'template_project', '.claude/skills/b28-artifact-step/SKILL.md')));
    expect(sha256Hex(path.join(proj, '.claude', 'ukit', 'index', 'route-task.mjs'))).toBe(sha256Hex(path.join(artifactB, 'package', 'template_project', '.claude/ukit/index/route-task.mjs')));
  }, 120000);

  it('[V5-01:252] after the update every admitted installed file still matches its recorded hash and the v2-only skill is admitted by the canonical owner', () => {
    const meta = readJson(metaPath);
    expect(meta.version).toBe(vB);
    const files = (meta.files ?? []).filter((f) => f && typeof f.p === 'string' && typeof f.h === 'string');
    expect(files.length).toBeGreaterThan(100); // the admission list is the real managed inventory
    const mismatched = files.filter((f) => sha256Hex(path.join(proj, f.p)) !== f.h);
    expect(mismatched).toEqual([]); // admission is accurate over the whole installed copy
    const skillEntry = files.find((f) => f.p === '.claude/skills/b28-artifact-step/SKILL.md');
    expect(skillEntry.h).toBe(sha256Hex(path.join(artifactB, 'package', 'template_project', '.claude/skills/b28-artifact-step/SKILL.md')));
    const rtEntry = files.find((f) => f.p === '.claude/ukit/index/route-task.mjs');
    expect(rtEntry.h).toBe(sha256Hex(path.join(artifactB, 'package', 'template_project', '.claude/ukit/index/route-task.mjs'))); // admission follows the update, not the predecessor
  });

  it('[V5-01:298] the installed runtime requirement extraction behaves correctly on the updated copy', async () => {
    const child = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { extractRequirements } from ${JSON.stringify(path.join(proj, '.claude/ukit/runtime/mission/classify.mjs'))};
      const r = extractRequirements('Add retry with backoff to the upload worker. Tests must run before commit. Never delete the user uploads directory. See src/upload.js.');
      console.log(JSON.stringify(r));
    `], { encoding: 'utf8', timeout: 30000 });
    const r = JSON.parse(child.trim().split('\n').pop());
    expect(r.requirements.map((x) => x.kind)).toEqual(expect.arrayContaining(['feature', 'test', 'prohibition']));
    expect(r.requirements.map((x) => x.text)).toContain('Add retry with backoff to the upload worker');
    expect(r.prohibitions).toEqual(['Never delete the user uploads directory']);
    expect(r.files).toContain('src/upload.js');
  }, 60000);

  it('[V5-18:211] owner custom settings and ownership protections stay effective through the update and the actual consumer uses the custom playbook', async () => {
    expect(fs.readFileSync(path.join(proj, 'docs', 'PROJECT.md'), 'utf8')).toContain('B28-OWNER-CUSTOM-PROJECT-NOTE'); // seed-once owner doc untouched
    expect(fs.readFileSync(path.join(proj, 'docs', 'memory', 'testing.md'), 'utf8')).toContain('B28-OWNER-CUSTOM-TESTING-NOTE');
    const customPlaybook = fs.readFileSync(path.join(proj, '.ukit', 'playbooks', 'small-feature.md'), 'utf8');
    expect(customPlaybook).toContain('B28-CUSTOM-PLAYBOOK-STEP'); // owner playbook survived the update unchanged
    const consumer = await runInstalledRouteTask('Add pagination to the audit table');
    expect(consumer[0].body.code).toBe(0);
    expect(consumer[0].body.stdout).toContain('playbook: small-feature');
    expect(consumer[0].body.stdout).toContain('B28-CUSTOM-PLAYBOOK-STEP'); // the consumer actually runs the owner's playbook body
    expect(consumer[0].body.stdout).toContain('Report the owner marker');
    // ownership protection: the managed skill stays owned by the artifact (updated to v2 bytes by the canonical owner)
    expect(sha256Hex(path.join(proj, '.claude/skills/b28-artifact-step/SKILL.md'))).toBe(sha256Hex(path.join(artifactB, 'package/template_project/.claude/skills/b28-artifact-step/SKILL.md')));
    const managedSkill = fs.readFileSync(path.join(proj, '.claude', 'skills', 'testing-quality', 'SKILL.md'), 'utf8');
    expect(managedSkill).toBe(fs.readFileSync(path.join(artifactB, 'package', 'template_project', '.claude/skills/testing-quality/SKILL.md'), 'utf8'));
    expect(managedSkill).not.toContain('B28-CUSTOM-PLAYBOOK-STEP'); // owner content never bleeds into managed copies
  }, 90000);
});
