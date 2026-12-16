// @test-size medium
// b25 lane D V5-11:045 - package and project ownership distinctions survive a migration: the real install/update pipeline
// (src/core/runInstallPipeline.js, the `ukit update` engine) in a disposable consumer replaces package-managed files from an
// older installed layout, leaves project-owned files byte-identical, and the install.json ownership manifest classifies each
// path the same way before and after. 1 case. The older layout is a genuine v3 install record (schema 1, no tombstones, the retired v3 gate hook
// tracked as managed) over a real pipeline tree - the same synthesized predecessor as tests/integration/mixedV3V4Update.test.js (no packed v3/v4 tarball exists).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
let tmp; let project; let home; let before; let after; let update; let templateDebug;
const pc = () => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests/platform.full.yaml'),
  userManifestPath: path.join(ROOT, 'manifests/platform.user.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
  backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const run = async (packageVersion) => {
  const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {};
  try { return await runInstallPipeline({ packageVersion, pathConfig: pc(), dryRun: false, homeDir: home }); } finally { console.log = l; console.warn = w; }
};
const P = (rel) => path.join(project, rel);
const read = (rel) => fs.readFile(P(rel), 'utf8');
const meta = async () => JSON.parse(await fs.readFile(pc().installMetaPath, 'utf8'));

const OWNED = {
  '.claude/skills/team-deploy/SKILL.md': '---\nname: team-deploy\ndescription: our own deploy checklist\n---\n# Team deploy\n',
  '.claude/settings.local.json': `${JSON.stringify({ permissions: { allow: ['Bash(make:*)'] } }, null, 2)}\n`,
  'docs/PROJECT.md': '# Project\nOwner-written project description.\n',
  'PROJECT_IMPORTANT.md': '# Project Important Instructions\nOwner rule: never touch prod.\n',
};
const OWNER_SECTION = '\n## Team Rules\n- always run make lint before commit\n';
const OLD_GATE = '.claude/hooks/completion-gate.sh'; // v3 managed hook, replaced by the coordinator-delegating gate in the current layout
const OLD_GATE_BODY = '#!/bin/sh\n# v3 completion gate\nexit 2\n';
const MANAGED = '.claude/skills/debugging-toolkit/SKILL.md';

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'b25-d-own-'));
  project = path.join(tmp, 'project'); home = path.join(tmp, 'home');
  await fs.mkdir(project, { recursive: true }); await fs.mkdir(home, { recursive: true });
  await run('3.10.4');
  for (const [rel, text] of Object.entries(OWNED)) { await fs.mkdir(path.dirname(P(rel)), { recursive: true }); await fs.writeFile(P(rel), text); }
  await fs.appendFile(P('CLAUDE.md'), OWNER_SECTION);
  await fs.writeFile(P(MANAGED), '---\nname: debugging-toolkit\n---\n# OLD managed debugging rules\n'); // stale package-managed file
  // regress the install record to the genuine older (v3) layout: schema 1, no tombstones, the old gate tracked as package-managed
  await fs.writeFile(P(OLD_GATE), OLD_GATE_BODY);
  const m3 = await meta();
  delete m3.schemaVersion; delete m3.tombstones;
  m3.version = '3.10.4';
  m3.files = [...m3.files.filter((f) => f.p !== OLD_GATE), { p: OLD_GATE, t: 'hook', h: createHash('sha256').update(OLD_GATE_BODY).digest('hex') }];
  await fs.writeFile(pc().installMetaPath, JSON.stringify(m3));
  before = await meta();
  update = await run('5.0.0');
  after = await meta();
  templateDebug = await fs.readFile(path.join(ROOT, 'template_project', MANAGED), 'utf8');
}, 120_000);
afterAll(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('V5-11:045 migration keeps package and project ownership distinct', () => {
  it('[V5-11:045] update replaces package-managed files to the packaged bytes, keeps project-owned files byte-identical, and the ownership manifest classifies every path the same after migration', async () => {
    // package-managed: the stale managed file is replaced to match the packaged source and the manifest advances
    expect(await read(MANAGED)).toBe(templateDebug);
    expect(before.version).toBe('3.10.4');
    expect(after.version).toBe('5.0.0');
    // the layout really changed: the v3 record (schema 1, no tombstones) becomes the current schema, and the old managed hook is replaced
    expect(before.schemaVersion).toBeUndefined();
    expect(after.schemaVersion).toBe(2);
    expect(await read(OLD_GATE)).toContain('stop-coordinator.mjs');
    expect(await read(OLD_GATE)).not.toBe(OLD_GATE_BODY);
    expect(await read(OLD_GATE)).toBe(await fs.readFile(path.join(ROOT, 'template_project', OLD_GATE), 'utf8'));
    // project-owned: every owner file and the owner CLAUDE.md section is byte-identical and was never written
    for (const [rel, text] of Object.entries(OWNED)) {
      expect(await read(rel), rel).toBe(text);
      expect(update.writes.some((w) => w.targetPath === P(rel)), rel).toBe(false);
    }
    const claude = await read('CLAUDE.md');
    expect(claude.split('## Team Rules').length - 1).toBe(1);
    expect(claude).toContain('- always run make lint before commit');
    // ownership manifest: managed paths stay managed, project-owned paths are never claimed, before or after
    const managedBefore = new Set(before.files.map((f) => f.p));
    const managedAfter = new Set(after.files.map((f) => f.p));
    expect(managedBefore.has(MANAGED) && managedAfter.has(MANAGED)).toBe(true);
    for (const rel of Object.keys(OWNED)) expect([managedBefore.has(rel), managedAfter.has(rel)], rel).toEqual([false, false]);
    expect([...managedBefore].filter((p) => !managedAfter.has(p))).toEqual([]);
    // the owner section is not recorded as a package-managed section
    expect(Object.keys(before.managedSections['CLAUDE.md'])).not.toContain('## Team Rules');
    expect(Object.keys(after.managedSections['CLAUDE.md'])).not.toContain('## Team Rules');
  });
});
