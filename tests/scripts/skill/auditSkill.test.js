import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { initSkillAudit, recordAuditEntry, statusSkillAudit } from '../../../src/skill/auditSkill.js';

const REPO_ROOT = path.resolve(process.cwd());

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skill-audit-'));
  const templateDestDir = path.join(tmpDir, 'template_project/.claude/skills/skill-quality');
  await fs.mkdir(templateDestDir, { recursive: true });
  const templateSourceDir = path.join(REPO_ROOT, 'template_project/.claude/skills/skill-quality');
  for (const fileName of [
    'pressure-scenario-template.md',
    'rationalization-table-template.md',
    'trigger-accuracy-template.md',
  ]) {
    await fs.copyFile(
      path.join(templateSourceDir, fileName),
      path.join(templateDestDir, fileName),
    );
  }
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('initSkillAudit', () => {
  it('creates the audit dir with the 3 companion templates copied in', async () => {
    const result = await initSkillAudit({ rootDir: tmpDir, skillName: 'demo-skill' });

    expect(result.copied.sort()).toEqual([
      'pressure-scenario-template.md',
      'rationalization-table-template.md',
      'trigger-accuracy-template.md',
    ]);
    expect(result.skipped).toEqual([]);

    const dirEntries = await fs.readdir(result.auditDir);
    expect(dirEntries.sort()).toEqual([
      'pressure-scenario-template.md',
      'rationalization-table-template.md',
      'trigger-accuracy-template.md',
    ]);
  });

  it('does not overwrite an existing audit history on re-init', async () => {
    await initSkillAudit({ rootDir: tmpDir, skillName: 'demo-skill' });
    await recordAuditEntry({
      rootDir: tmpDir,
      skillName: 'demo-skill',
      entry: { phase: 'RED', complianceRate: 0 },
    });

    const secondInit = await initSkillAudit({ rootDir: tmpDir, skillName: 'demo-skill' });
    expect(secondInit.copied).toEqual([]);
    expect(secondInit.skipped.sort()).toEqual([
      'pressure-scenario-template.md',
      'rationalization-table-template.md',
      'trigger-accuracy-template.md',
    ]);

    const status = await statusSkillAudit({ rootDir: tmpDir, skillName: 'demo-skill' });
    expect(status.entryCount).toBe(1);
    expect(status.latest.phase).toBe('RED');
  });
});
describe('skillName sanitization (C91-022)', () => {
  it.each([
    '../../escape',
    '..',
    '../x',
    'nested/skill',
    'back\\slash',
    '.',
    '   ',
  ])('rejects %s without writing outside the audits dir', async (skillName) => {
    await expect(
      initSkillAudit({ rootDir: tmpDir, skillName }),
    ).rejects.toThrow(/invalid skill name/i);

    // The audits dir was never created for a rejected name.
    await expect(
      fs.stat(path.join(tmpDir, 'docs', 'skill-audits')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    // And nothing escaped to tmpDir/docs itself.
    await expect(fs.stat(path.join(tmpDir, 'docs'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('recordAuditEntry rejects traversal before any write', async () => {
    await expect(
      recordAuditEntry({ rootDir: tmpDir, skillName: '../x', entry: { phase: 'RED' } }),
    ).rejects.toThrow(/invalid skill name/i);
    await expect(
      fs.stat(path.join(tmpDir, 'docs')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('initSkillAudit still accepts a normal kebab-case name', async () => {
    const result = await initSkillAudit({ rootDir: tmpDir, skillName: 'my-skill' });
    expect(result.auditDir).toBe(path.join(tmpDir, 'docs', 'skill-audits', 'my-skill'));
  });
});

describe('recordAuditEntry / statusSkillAudit round-trip', () => {
  it('appends entries and reports the latest plus open rationalizations', async () => {
    await recordAuditEntry({
      rootDir: tmpDir,
      skillName: 'demo-skill',
      entry: {
        phase: 'RED',
        complianceRate: 0,
        rationalizationsFound: [{ excuse: 'the deadline changes things', closed: false }],
      },
    });

    await recordAuditEntry({
      rootDir: tmpDir,
      skillName: 'demo-skill',
      entry: { phase: 'GREEN', complianceRate: 100, rationalizationsFound: [] },
    });

    const status = await statusSkillAudit({ rootDir: tmpDir, skillName: 'demo-skill' });

    expect(status.entryCount).toBe(2);
    expect(status.latest.phase).toBe('GREEN');
    expect(status.latest.complianceRate).toBe(100);
    expect(status.openRationalizations).toHaveLength(1);
    expect(status.openRationalizations[0].excuse).toBe('the deadline changes things');

    const historyPath = path.join(tmpDir, 'docs/skill-audits/demo-skill/history.json');
    const raw = await fs.readFile(historyPath, 'utf8');
    expect(JSON.parse(raw)).toHaveLength(2);
  });

  it('reports no entries for a skill that was never recorded', async () => {
    const status = await statusSkillAudit({ rootDir: tmpDir, skillName: 'never-recorded' });
    expect(status.entryCount).toBe(0);
    expect(status.latest).toBeNull();
    expect(status.openRationalizations).toEqual([]);
  });
});
