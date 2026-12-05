import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATES = path.join(PACKAGE_ROOT, 'template_project');
const TDD_REL = '.claude/skills/test-driven-development';
const OLD_SKILL = 'OLD 3.9 test-driven-development SKILL body\n';
const NOTES = 'owner notes — keep me\n';

let tmpDir;
let pc;

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const exists = (p) => fs.access(p).then(() => true, () => false);

async function listFiles(dir, base = dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(full, base)));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

async function listBackups() {
  const root = path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups');
  if (!(await exists(root))) return [];
  const all = await listFiles(root);
  return all.map((p) => path.join(root, p));
}

// Old-install fixture: baseline install with TDD off (default), then plant the
// 3.9-era file-target state (SKILL.md + owner sibling + install.json record).
async function setupOldInstall({ ownerModifiedSkill = false } = {}) {
  const manifestText = await fs.readFile(path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'), 'utf8');
  const marker = /(- id: test-driven-development-skill[\s\S]*?enabledByDefault: )false/;
  expect(manifestText).toMatch(marker);
  const enabledManifest = path.join(tmpDir, 'manifest-tdd-enabled.yaml');
  await fs.writeFile(enabledManifest, manifestText.replace(marker, '$1true'), 'utf8');

  pc = {
    projectRoot: tmpDir,
    templatesRoot: TEMPLATES,
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
  };
  const homeDir = path.join(tmpDir, 'home');
  await runInstallPipeline({ packageVersion: '3.9.0-test', pathConfig: pc, dryRun: false, homeDir });

  const dir = path.join(tmpDir, TDD_REL);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), OLD_SKILL);
  await fs.writeFile(path.join(dir, 'my-notes.md'), NOTES);
  const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
  meta.files.push({ p: `${TDD_REL}/SKILL.md`, t: 'skill', h: sha(OLD_SKILL) });
  meta.managedHashes = { ...(meta.managedHashes ?? {}), [`${TDD_REL}/SKILL.md`]: sha(OLD_SKILL) };
  await fs.writeFile(pc.installMetaPath, JSON.stringify(meta, null, 2));
  if (ownerModifiedSkill) await fs.writeFile(path.join(dir, 'SKILL.md'), `${OLD_SKILL}# owner edit\n`);

  const update = () => runInstallPipeline({
    packageVersion: '3.10.0-test',
    pathConfig: { ...pc, manifestPath: enabledManifest },
    dryRun: false,
    homeDir,
  });
  return { dir, update };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-tdd-upgrade-'));
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('TDD skill file-target -> directory-target upgrade', { timeout: 120_000 }, () => {
  it('installs the full template set and prunes none of it', async () => {
    const { dir, update } = await setupOldInstall();
    await update();
    const expected = await listFiles(path.join(TEMPLATES, TDD_REL));
    expect(expected.length).toBeGreaterThan(1);
    for (const rel of expected) {
      const want = await fs.readFile(path.join(TEMPLATES, TDD_REL, rel));
      expect((await fs.readFile(path.join(dir, rel))).equals(want)).toBe(true);
    }
    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    const tracked = meta.files.map((f) => f.p);
    for (const rel of expected) expect(tracked).toContain(`${TDD_REL}/${rel}`);
  });

  it('keeps the owner-added sibling file byte-identical', async () => {
    const { dir, update } = await setupOldInstall();
    await update();
    expect(await fs.readFile(path.join(dir, 'my-notes.md'), 'utf8')).toBe(NOTES);
  });

  it('backs up an owner-modified old SKILL.md before overwriting it', async () => {
    const { dir, update } = await setupOldInstall({ ownerModifiedSkill: true });
    await update();
    const want = await fs.readFile(path.join(TEMPLATES, TDD_REL, 'SKILL.md'));
    expect((await fs.readFile(path.join(dir, 'SKILL.md'))).equals(want)).toBe(true);
    const backups = (await listBackups()).filter((p) => p.includes('test-driven-development') && p.endsWith('.bak'));
    const contents = await Promise.all(backups.map((p) => fs.readFile(p, 'utf8')));
    expect(contents).toContain(`${OLD_SKILL}# owner edit\n`);
    expect(await fs.readFile(path.join(dir, 'my-notes.md'), 'utf8')).toBe(NOTES);
  });

  it('is idempotent on a second update', async () => {
    const { dir, update } = await setupOldInstall();
    await update();
    const before = await listFiles(dir);
    const backupsBefore = (await listBackups()).length;
    const second = await update();
    expect(await listFiles(dir)).toEqual(before);
    expect(await fs.readFile(path.join(dir, 'my-notes.md'), 'utf8')).toBe(NOTES);
    expect((await listBackups()).length).toBe(backupsBefore);
    expect(second.summary.update ?? 0).toBe(0);
  });
});
