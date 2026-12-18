// @test-size medium
// Wave 9 (N=6): V5-16 managed Rust skill through the ordinary install/update pipeline into a disposable consumer,
// then the installed route-task CLI (the same entry Claude Code, Codex and omp call) on a real Cargo fixture.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const REL = '.claude/skills/rust/SKILL.md';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const USER_SKILL = '.claude/skills/team-rust-notes/SKILL.md';
const USER_SKILL_TEXT = '---\nname: team-rust-notes\ndescription: our own cargo deny policy\n---\n\nAlways run cargo deny before release.\n';
const EDIT = '\n## Team edit\n- local cargo note\n';

let tmp; let project; let home; let r1; let r2; let srcSkill; let meta1; let meta2;
let routeBefore; let routeNoSkill; let routeAfterRepair; let r3; let editedText; let backups;
const pc = () => ({
  projectRoot: project, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests/platform.full.yaml'),
  userManifestPath: path.join(REPO, 'manifests/platform.user.yaml'), packageRoot: REPO,
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const quiet = async (fn) => { const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; } };
const run = (v) => quiet(() => runInstallPipeline({ packageVersion: v, pathConfig: pc(), dryRun: false, homeDir: home }));
const route = (prompt) => {
  const r = spawnSync(process.execPath, [path.join(project, '.claude/ukit/index/route-task.mjs'), '--root', project, '--adapter', 'codex', prompt], { cwd: project, encoding: 'utf8', timeout: 30000 });
  const out = `${r.stdout}`;
  const line = (k) => (out.split('\n').find((l) => l.startsWith(`${k}:`)) ?? '').slice(k.length + 1).trim();
  return { skills: line('skills').split(', ').filter(Boolean), next: line('next') };
};
const write = async (rel, text) => { await fs.mkdir(path.dirname(path.join(project, rel)), { recursive: true }); await fs.writeFile(path.join(project, rel), text); };
const RUST_PROMPT = 'fix the cargo test failure in src/lib.rs';

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'w96-rust-'));
  project = path.join(tmp, 'project'); home = path.join(tmp, 'home');
  await fs.mkdir(project, { recursive: true }); await fs.mkdir(home, { recursive: true });
  srcSkill = await fs.readFile(path.join(REPO, 'template_project', REL));
  r1 = await run('0.1.0-test');
  meta1 = JSON.parse(await fs.readFile(pc().installMetaPath, 'utf8'));
  await write('Cargo.toml', '[package]\nname = "demo"\nversion = "0.1.0"\n');
  await write('src/lib.rs', 'pub fn add(a: i32, b: i32) -> i32 { a + b }\n');
  await write('web/app.js', 'export const label = "Save";\n');
  routeBefore = route(RUST_PROMPT);
  // failure injection: the installed skill goes missing, then the supported update repairs it
  await fs.rm(path.join(project, '.claude/skills/rust'), { recursive: true, force: true });
  routeNoSkill = route(RUST_PROMPT);
  r2 = await run('0.1.1-test');
  meta2 = JSON.parse(await fs.readFile(pc().installMetaPath, 'utf8'));
  routeAfterRepair = route(RUST_PROMPT);
  // user-managed guidance next to the managed one, plus an owner edit of the managed file, then another update
  await write(USER_SKILL, USER_SKILL_TEXT);
  await fs.appendFile(path.join(project, REL), EDIT);
  editedText = await fs.readFile(path.join(project, REL), 'utf8');
  r3 = await run('0.1.2-test');
  backups = (await fs.readdir(pc().backupRoot, { recursive: true })).filter((f) => f.startsWith(path.join('.claude', 'skills', 'rust', 'SKILL.md.')));
}, 60000);
afterAll(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('V5-16 managed Rust skill on the ordinary installed path', () => {
  // V5-16 #290
  it('the ordinary install ships the rust SKILL.md byte-identical to the package and records its hash in install metadata', async () => {
    expect(r1.summary.create).toBeGreaterThan(0);
    const entry = meta1.files.find((f) => f.p === REL);
    expect(entry?.h).toBe(sha(srcSkill));
    expect(r1.writes.some((w) => w.targetPath === path.join(project, REL))).toBe(true);
  });

  // V5-16 #92 #281
  it('the installed route-task on a Cargo project selects the installed rust skill with the crate scoped cargo command', () => {
    expect(routeBefore.skills[0]).toBe('rust');
    expect(routeBefore.next).toBe('cargo test -p demo');
  });

  // V5-16 #92
  it('the same installed route for an unrelated JavaScript prompt does not select the rust skill', () => {
    const other = route('rename the button label in web/app.js');
    expect(other.skills).not.toContain('rust');
    expect(other.next).not.toMatch(/cargo/);
  });

  // V5-16 #295
  it('with the installed skill removed the route no longer claims rust support or emits the cargo next step', () => {
    expect(routeNoSkill.skills).not.toContain('rust');
    expect(routeNoSkill.next).not.toMatch(/^cargo /);
  });

  // V5-16 #298 #295
  it('the supported update restores the missing managed skill and the installed route selects rust again', async () => {
    expect(r2.writes.some((w) => w.targetPath === path.join(project, REL))).toBe(true);
    expect(sha(await fs.readFile(path.join(project, REL)))).toBe(sha(srcSkill));
    expect(meta2.files.find((f) => f.p === REL)?.h).toBe(sha(srcSkill));
    expect(routeAfterRepair).toEqual(routeBefore);
  });

  // V5-16 #284
  it('a user-managed skill next to the managed rust skill survives the update byte for byte', async () => {
    expect(await fs.readFile(path.join(project, USER_SKILL), 'utf8')).toBe(USER_SKILL_TEXT);
    const meta3 = JSON.parse(await fs.readFile(pc().installMetaPath, 'utf8'));
    expect(meta3.files.some((f) => f.p === USER_SKILL)).toBe(false);
  });

  // V5-16 #284 #145
  it('an owner edit of the managed rust skill is kept as an exact backup before the update refreshes the managed copy', async () => {
    expect(backups.length).toBe(1);
    expect(await fs.readFile(path.join(pc().backupRoot, backups[0]), 'utf8')).toBe(editedText);
    expect(editedText).toContain('local cargo note');
    expect(sha(await fs.readFile(path.join(project, REL)))).toBe(sha(srcSkill));
    expect(r3.summary.update).toBeGreaterThan(0);
  });

  // V5-16 #85 #87
  it('the installed rust guidance routes inspection to grep and outline first and ties cargo, review and release to the UKit paths', async () => {
    const text = await fs.readFile(path.join(project, REL), 'utf8');
    expect(text).toMatch(/Start with grep \/ the UKit outline/);
    expect(text).toMatch(/fall back to grep\/outline when absent/);
    expect(text).toMatch(/verification-plan\.mjs.*deriveCargoCommands/);
    expect(text).toMatch(/Review Rust diffs for public API and semver/);
    expect(text).toMatch(/existing UKit release authority path/);
    expect(text).toMatch(/never a release receipt/);
  });

  // V5-16 #445
  it('the installed route and skill files are byte-identical to the edited package sources they come from', async () => {
    for (const rel of [REL, '.claude/ukit/index/route-task.mjs', '.claude/ukit/index/verification-plan.mjs']) {
      const src = await fs.readFile(path.join(REPO, 'template_project', rel));
      expect(sha(await fs.readFile(path.join(project, rel))), rel).toBe(sha(src));
    }
  });
});
