// b21 lane 4 — V5-06 user customization through a normal `ukit update` (the real install/update
// pipeline, src/core/runInstallPipeline.js) in a disposable consumer project + home. A first
// install at an older version seeds managed material; the owner then adds a custom Skill,
// project-local settings, an owner CLAUDE.md section, a custom runtime toggle, a permission-mode
// choice and edits a managed Skill; old managed rule material is planted; then update runs.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
let tmp; let project; let home; let update;
const pc = () => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests/platform.full.yaml'),
  userManifestPath: path.join(ROOT, 'manifests/platform.user.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
  backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const run = (packageVersion) => runInstallPipeline({ packageVersion, pathConfig: pc(), dryRun: false, homeDir: home });
const P = (rel) => path.join(project, rel);
const read = (rel) => fs.readFile(P(rel), 'utf8');

const CUSTOM_SKILL = '---\nname: team-deploy\ndescription: our own deploy checklist\n---\n# Team deploy\n- run make verify\n';
const LOCAL_SETTINGS = `${JSON.stringify({ permissions: { allow: ['Bash(make:*)'] }, env: { TEAM_FLAG: '1' } }, null, 2)}\n`;
const OWNER_SECTION = '\n## Team Rules\n- always run make lint before commit\n';
const OLD_MANAGED_SKILL = '---\nname: debugging-toolkit\n---\n# OLD managed debugging rules v4\n';
const PROJECT_DOC = '# Project\nOwner-written project description.\n';
const IMPORTANT_DOC = '# Project Important Instructions\nOwner rule: never touch prod.\n';
const OWNER_SKILL_EDIT = '\nOWNER EDIT: our review checklist addition\n';
let ownerEditedReview; let templateReview; let templateDebug; let oldVersionHeadingBefore;

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'b21-l4-upd-'));
  project = path.join(tmp, 'project'); home = path.join(tmp, 'home');
  await fs.mkdir(project, { recursive: true }); await fs.mkdir(home, { recursive: true });
  await run('4.9.0');
  oldVersionHeadingBefore = (await read('CLAUDE.md')).includes('## UKit v4.9.0 Shared Runtime');
  // owner customizations
  await fs.mkdir(P('.claude/skills/team-deploy'), { recursive: true });
  await fs.writeFile(P('.claude/skills/team-deploy/SKILL.md'), CUSTOM_SKILL);
  await fs.writeFile(P('.claude/settings.local.json'), LOCAL_SETTINGS);
  await fs.appendFile(P('CLAUDE.md'), OWNER_SECTION);
  await fs.appendFile(P('AGENTS.md'), OWNER_SECTION);
  await fs.writeFile(P('docs/PROJECT.md'), PROJECT_DOC);
  await fs.writeFile(P('PROJECT_IMPORTANT.md'), IMPORTANT_DOC);
  // a managed section of the canonical rule source is stale in the consumer (older generated text)
  // (simulated as the previous release's generated text: its recorded section hash is the old text's)
  const agents = await read('AGENTS.md');
  const OLD_CORE = '## Core Rule\n- OLD generated core rule text\n\n';
  await fs.writeFile(P('AGENTS.md'), agents.replace(/## Core Rule\n[\s\S]*?\n(?=## )/, OLD_CORE));
  const meta = JSON.parse(await fs.readFile(pc().installMetaPath, 'utf8'));
  meta.managedSections['AGENTS.md']['## Core Rule'] = createHash('sha256').update(OLD_CORE.trimEnd(), 'utf8').digest('hex');
  await fs.writeFile(pc().installMetaPath, JSON.stringify(meta, null, 2));
  // the owner edits the same managed section in CLAUDE.md (no recorded hash matches) — this one is theirs
  const claudeMd = await read('CLAUDE.md');
  await fs.writeFile(P('CLAUDE.md'), claudeMd.replace(/## Core Rule\n/, '## Core Rule\n- OWNER core addition: answer in short bullets\n'));
  const cfg = JSON.parse(await read('.ukit/storage/config.json'));
  cfg.autonomy.level = 'free-run';
  await fs.writeFile(P('.ukit/storage/config.json'), `${JSON.stringify(cfg, null, 2)}\n`);
  const settings = JSON.parse(await read('.claude/settings.json'));
  settings.permissions = { ...(settings.permissions ?? {}), defaultMode: 'plan' };
  await fs.writeFile(P('.claude/settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
  await fs.appendFile(P('.claude/skills/code-review/SKILL.md'), OWNER_SKILL_EDIT);
  ownerEditedReview = await read('.claude/skills/code-review/SKILL.md');
  // old managed rule material left over from an earlier release
  await fs.writeFile(P('.claude/skills/debugging-toolkit/SKILL.md'), OLD_MANAGED_SKILL);
  templateReview = await fs.readFile(path.join(ROOT, 'template_project/.claude/skills/code-review/SKILL.md'), 'utf8');
  templateDebug = await fs.readFile(path.join(ROOT, 'template_project/.claude/skills/debugging-toolkit/SKILL.md'), 'utf8');
  update = await run('5.0.0');
}, 120_000);
afterAll(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

const row = (rel) => update.rows.find((r) => r.targetPath === P(rel));

async function listBackups(dir) {
  const out = [];
  for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...await listBackups(full)); else out.push(full);
  }
  return out;
}

describe('V5-06 normal ukit update in a disposable consumer keeps owner customization', () => {
  it('[V5-06:363] normal update over a consumer seeded with a custom Skill and old managed rule material keeps the custom Skill byte-identical and refreshes the old managed material to the packaged source', async () => {
    expect(oldVersionHeadingBefore).toBe(true);
    expect(await read('.claude/skills/team-deploy/SKILL.md')).toBe(CUSTOM_SKILL);
    // old managed Skill body is replaced by the current canonical packaged bytes
    expect(await read('.claude/skills/debugging-toolkit/SKILL.md')).toBe(templateDebug);
    expect(await read('.claude/skills/debugging-toolkit/SKILL.md')).not.toContain('OLD managed debugging rules v4');
    // the old versioned managed CLAUDE.md section is refreshed in place, not duplicated
    const claude = await read('CLAUDE.md');
    expect(claude).not.toContain('## UKit v4.9.0 Shared Runtime');
    expect(claude.match(/^## UKit v\S+ Shared Runtime$/gm)).toEqual(['## UKit v5.0.0 Shared Runtime']);
  });

  it('[V5-06:367] no user override is silently replaced: owner CLAUDE.md section, custom Skill, local settings and permission mode survive, and the one edited managed Skill that is refreshed is reported and its owner bytes kept in a backup', async () => {
    const claude = await read('CLAUDE.md');
    expect(claude.split('## Team Rules').length - 1).toBe(1);
    expect(claude).toContain('- always run make lint before commit');
    expect(await read('.claude/skills/team-deploy/SKILL.md')).toBe(CUSTOM_SKILL);
    expect(await read('.claude/settings.local.json')).toBe(LOCAL_SETTINGS);
    expect(JSON.parse(await read('.claude/settings.json')).permissions.defaultMode).toBe('plan');
    // the edited managed Skill is refreshed — but visibly: reported as an update row …
    expect(await read('.claude/skills/code-review/SKILL.md')).toBe(templateReview);
    expect(row('.claude/skills/code-review/SKILL.md')?.action).toBe('update');
    // … and the owner's exact bytes are recoverable from the backup
    const backups = await listBackups(pc().backupRoot);
    const reviewBackups = backups.filter((f) => f.includes(path.join('.claude', 'skills', 'code-review', 'SKILL.md')));
    expect(reviewBackups.length).toBeGreaterThan(0);
    const contents = await Promise.all(reviewBackups.map((f) => fs.readFile(f, 'utf8')));
    expect(contents).toContain(ownerEditedReview);
  });

  it('[V5-06:164] project-local settings stay intact when managed catalogs update: settings.local.json is skipped byte-identical, custom runtime toggle kept while the managed version advances', async () => {
    expect(row('.claude/settings.local.json')?.action).toBe('skip');
    expect(await read('.claude/settings.local.json')).toBe(LOCAL_SETTINGS);
    const cfg = JSON.parse(await read('.ukit/storage/config.json'));
    expect(cfg.autonomy.level).toBe('free-run');
    expect(cfg.version).toBe('5.0.0');
    expect(JSON.parse(await read('.claude/settings.json')).permissions.defaultMode).toBe('plan');
  });

  it('[V5-06:059] legitimate custom settings and ownership protections stay effective along managed templates, project guidance and installed Skills: owner-owned seed files are skipped untouched and custom settings survive', async () => {
    // ownership protection: seed-once owner files are never rewritten by update
    expect(await read('docs/PROJECT.md')).toBe(PROJECT_DOC);
    expect(await read('PROJECT_IMPORTANT.md')).toBe(IMPORTANT_DOC);
    for (const rel of ['docs/PROJECT.md', 'PROJECT_IMPORTANT.md', '.claude/settings.local.json']) {
      expect(['skip', 'unchanged'], rel).toContain(row(rel)?.action);
      expect(update.writes.some((w) => w.targetPath === P(rel)), rel).toBe(false);
    }
    // custom settings: project-local settings, runtime toggle, owner permission mode
    expect(await read('.claude/settings.local.json')).toBe(LOCAL_SETTINGS);
    expect(JSON.parse(await read('.ukit/storage/config.json')).autonomy.level).toBe('free-run');
    expect(JSON.parse(await read('.claude/settings.json')).permissions.defaultMode).toBe('plan');
    // project guidance + installed Skills: owner section and custom Skill kept
    expect(await read('CLAUDE.md')).toContain('## Team Rules\n- always run make lint before commit');
    expect(await read('.claude/skills/team-deploy/SKILL.md')).toBe(CUSTOM_SKILL);
  });

  it('[V5-06:150] along canonical rule source and package generation, a stale previously-generated managed section is regenerated from the packaged template while owner sections and an owner-edited managed section are kept', async () => {
    const tpl = await fs.readFile(path.join(ROOT, 'template_project/AGENTS.md'), 'utf8');
    const coreRule = tpl.match(/## Core Rule\n[\s\S]*?\n(?=## )/)[0];
    const agents = await read('AGENTS.md');
    expect(agents).not.toContain('OLD generated core rule text');
    expect(agents).toContain(coreRule);
    expect(agents.match(/^## Core Rule$/gm)).toHaveLength(1);
    expect(agents).toContain('## Team Rules\n- always run make lint before commit');
    expect(row('AGENTS.md')?.action).toBe('update');
    // counterfactual: the owner-edited copy of the same managed section (no recorded hash) is kept
    const claude = await read('CLAUDE.md');
    expect(claude).toContain('- OWNER core addition: answer in short bullets');
    expect(claude.match(/^## Core Rule$/gm)).toHaveLength(1);
  });
});
