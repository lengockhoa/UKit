// V5-11 wave-7 (agent 7): a second install over an existing one (what ukit update runs) records the new
// version and keeps owner settings, skills, memory and task state.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const REPO = path.resolve(import.meta.dirname, '..', '..');
let tmp; let project; let home; let meta;
const put = (rel, text) => { const a = path.join(project, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, text); };
const read = (rel) => fs.readFileSync(path.join(project, rel), 'utf8');
const cfg = () => ({
  projectRoot: project,
  templatesRoot: path.join(REPO, 'template_project'),
  manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(project, '.claude', 'ukit', '.ukit', 'install.json'),
  backupRoot: path.join(project, '.claude', 'ukit', '.ukit', 'backups'),
  packageRoot: path.join(tmp, 'no-package'),
});
const OWNER = {
  settings: '{"model":"opus","permissions":{"allow":["Bash(ls)"]},"customOwnerKey":42}\n',
  skill: '---\nname: my-skill\ndescription: owner skill\n---\nmine\n',
  memory: '# Memory\n- owner decision: keep X\n',
  task: '{"id":"T-1","state":"open"}\n',
  playbook: '# my playbook\n',
};

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w77upd-')));
  project = path.join(tmp, 'p'); home = path.join(tmp, 'home');
  fs.mkdirSync(project); fs.mkdirSync(home);
  meta = cfg().installMetaPath;
  const quiet = console.log; console.log = () => {};
  try {
    await runInstallPipeline({ packageVersion: '1.0.0-w77', pathConfig: cfg(), homeDir: home });
    put('.claude/settings.json', OWNER.settings);
    put('.claude/skills/my-skill/SKILL.md', OWNER.skill);
    put('docs/MEMORY.md', OWNER.memory);
    put('.ukit/storage/tasks/T-1.json', OWNER.task);
    put('.ukit/playbooks/mine.md', OWNER.playbook);
    await runInstallPipeline({ packageVersion: '2.0.0-w77', pathConfig: cfg(), homeDir: home });
  } finally { console.log = quiet; }
}, 120000);
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('V5-11 safe planned operations with user state preserved', () => {
  // V5-11 #488
  it('V5-11 #488 owner skills, memory, task state and playbooks survive a second install byte for byte', () => {
    expect(read('.claude/skills/my-skill/SKILL.md')).toBe(OWNER.skill);
    expect(read('docs/MEMORY.md')).toBe(OWNER.memory);
    expect(read('.ukit/storage/tasks/T-1.json')).toBe(OWNER.task);
    expect(read('.ukit/playbooks/mine.md')).toBe(OWNER.playbook);
  });

  // V5-11 #488
  it('V5-11 #488 owner settings keep their own values and keys after the update refresh', () => {
    const s = JSON.parse(read('.claude/settings.json'));
    expect(s.model).toBe('opus');
    expect(s.customOwnerKey).toBe(42);
    expect(s.permissions.allow).toContain('Bash(ls)');
  });

  // V5-11 #488
  it('V5-11 #488 the ledger records the new version and never claims owner files as managed', () => {
    const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
    expect(m.version).toBe('2.0.0-w77');
    const tracked = m.files.map((f) => f.p);
    for (const own of ['.claude/skills/my-skill/SKILL.md', 'docs/MEMORY.md', '.ukit/storage/tasks/T-1.json', '.ukit/playbooks/mine.md']) {
      expect(tracked).not.toContain(own);
    }
  });
});

// C4 (batch 19): agent presets use managed_template, so an owner-edited preset survives `ukit update`
// while an untouched (or legacy overwrite_with_backup-recorded) preset still receives template updates.
describe('agent presets survive ukit update (managed_template)', () => {
  const EDITED = ['.claude/agents/feature-implementer.md', '.omp/agents/feature-implementer.md'];
  const LEGACY = ['.claude/agents/bug-debugger.md', '.omp/agents/bug-debugger.md'];
  const UNTOUCHED = '.claude/agents/code-reviewer.md';
  let tmp2; let proj; let home2; let meta2; const template = {};
  const cfg2 = () => ({
    projectRoot: proj,
    templatesRoot: path.join(REPO, 'template_project'),
    manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(proj, '.claude', 'ukit', '.ukit', 'backups'),
    packageRoot: path.join(tmp2, 'no-package'),
  });
  const rd = (rel) => fs.readFileSync(path.join(proj, rel), 'utf8');
  const wr = (rel, text) => fs.writeFileSync(path.join(proj, rel), text);
  const sha = (t) => createHash('sha256').update(t).digest('hex');
  let logs;

  beforeAll(async () => {
    tmp2 = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c4-')));
    proj = path.join(tmp2, 'p'); home2 = path.join(tmp2, 'home');
    fs.mkdirSync(proj); fs.mkdirSync(home2);
    meta2 = cfg2().installMetaPath;
    const quiet = console.log; logs = []; console.log = (...a) => { logs.push(a.join(' ')); };
    try {
      await runInstallPipeline({ packageVersion: '1.0.0-c4', pathConfig: cfg2(), homeDir: home2 });
      for (const rel of [...EDITED, ...LEGACY, UNTOUCHED]) template[rel] = rd(rel);
      for (const rel of EDITED) {
        wr(rel, rd(rel).replace(/^model: .*$/m, 'model: opus  # owner choice') + '\n## Owner notes\nkeep this\n');
      }
      // Legacy install: old template content recorded by file hash only (no section baseline).
      const m = JSON.parse(fs.readFileSync(meta2, 'utf8'));
      for (const rel of LEGACY) {
        const old = `${template[rel]}\nold template line\n`;
        wr(rel, old);
        m.files.find((f) => f.p === rel).h = sha(old);
      }
      fs.writeFileSync(meta2, JSON.stringify(m));
      logs = [];
      await runInstallPipeline({ packageVersion: '2.0.0-c4', pathConfig: cfg2(), homeDir: home2 });
    } finally { console.log = quiet; }
  }, 120000);
  afterAll(() => fs.rmSync(tmp2, { recursive: true, force: true }));

  it('keeps an owner-edited frontmatter model and body section in both engines', () => {
    for (const rel of EDITED) {
      expect(rd(rel)).toContain('model: opus  # owner choice');
      expect(rd(rel)).toContain('## Owner notes\nkeep this');
    }
  });

  it('refreshes legacy-recorded unedited presets to the current template', () => {
    for (const rel of LEGACY) expect(rd(rel)).toBe(template[rel]);
  });

  it('leaves an untouched preset identical to the template', () => {
    expect(rd(UNTOUCHED)).toBe(template[UNTOUCHED]);
  });

  it('declares every agent preset managed_template in the manifest', () => {
    const yaml = fs.readFileSync(path.join(REPO, 'manifests', 'platform.full.yaml'), 'utf8');
    const blocks = yaml.split(/\n  - id: /).filter((b) => /sourceTemplate: \.(claude|omp)\/agents\//.test(b));
    expect(blocks.length).toBe(14);
    for (const b of blocks) expect(b).toMatch(/mergeStrategy: managed_template/);
  });
});
