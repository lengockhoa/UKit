import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { initSkillAudit, recordAuditEntry, statusSkillAudit } from '../../../src/skill/auditSkill.js';

const REPO_ROOT = path.resolve(process.cwd());
const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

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

describe('history durability (C92-H-04)', () => {
  const auditDirFor = (skillName) =>
    path.join(tmpDir, 'docs', 'skill-audits', skillName);
  const historyPathFor = (skillName) =>
    path.join(auditDirFor(skillName), 'history.json');

  function historyEntry(index) {
    return {
      date: `2026-09-${String(index + 1).padStart(2, '0')}`,
      phase: index % 2 === 0 ? 'RED' : 'GREEN',
      complianceRate: index * 5,
      rationalizationsFound:
        index === 3
          ? [{ text: 'it is just a helper', closed: false }]
          : [],
    };
  }

  function healthyHistory(count) {
    return Array.from({ length: count }, (_, i) => historyEntry(i));
  }

  async function writeHistory(skillName, content) {
    await fs.mkdir(auditDirFor(skillName), { recursive: true });
    await fs.writeFile(historyPathFor(skillName), content);
  }

  const entry = { phase: 'GREEN', complianceRate: 90, rationalizationsFound: [] };

  it('appends to a healthy 12-entry history, preserving order and open rationalizations', async () => {
    const original = healthyHistory(12);
    const serialized = `${JSON.stringify(original, null, 2)}\n`;
    await writeHistory('durable-skill', serialized);

    await recordAuditEntry({ rootDir: tmpDir, skillName: 'durable-skill', entry });

    const status = await statusSkillAudit({ rootDir: tmpDir, skillName: 'durable-skill' });
    expect(status.entryCount).toBe(13);
    expect(status.latest.phase).toBe('GREEN');
    // The open rationalization recorded back at index 3 must still be open —
    // the append must not touch prior rows.
    expect(status.openRationalizations).toEqual([{ text: 'it is just a helper', closed: false }]);

    const persisted = JSON.parse(await fs.readFile(historyPathFor('durable-skill'), 'utf8'));
    expect(persisted).toHaveLength(13);
    expect(persisted.slice(0, 12)).toEqual(original);
  });

  it('regression: a tail-truncated history fails loudly and is left byte-identical', async () => {
    // The auditor's fixture: 12 intact cycles, tail truncated mid-write — the
    // closing "]" never landed, so JSON.parse fails but every entry is whole.
    const serialized = JSON.stringify(healthyHistory(12), null, 2);
    const truncated = serialized.slice(0, serialized.lastIndexOf(']'));
    await writeHistory('corrupt-skill', truncated);

    await expect(
      recordAuditEntry({ rootDir: tmpDir, skillName: 'corrupt-skill', entry }),
    ).rejects.toMatchObject({ code: 'ERR_SKILL_AUDIT_HISTORY_MALFORMED' });

    // Zero bytes destroyed — the file (and its 12 recoverable cycles) is
    // exactly what it was before the failed record.
    const after = await fs.readFile(historyPathFor('corrupt-skill'), 'utf8');
    expect(after).toBe(truncated);
    const recoverable = JSON.parse(`${truncated}]`);
    expect(recoverable).toHaveLength(12);
  });

  it('an unreadable (EACCES) history is a typed error, never an empty-array overwrite', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) {
      return; // chmod 0 produces no EACCES for root / on Windows
    }
    const serialized = `${JSON.stringify(healthyHistory(2), null, 2)}\n`;
    await writeHistory('locked-skill', serialized);
    const historyPath = historyPathFor('locked-skill');
    await fs.chmod(historyPath, 0o000);
    try {
      await expect(
        recordAuditEntry({ rootDir: tmpDir, skillName: 'locked-skill', entry }),
      ).rejects.toMatchObject({ code: 'ERR_SKILL_AUDIT_HISTORY_UNREADABLE' });
      await expect(
        statusSkillAudit({ rootDir: tmpDir, skillName: 'locked-skill' }),
      ).rejects.toMatchObject({ code: 'ERR_SKILL_AUDIT_HISTORY_UNREADABLE' });
    } finally {
      await fs.chmod(historyPath, 0o644).catch(() => {});
    }
    expect(await fs.readFile(historyPath, 'utf8')).toBe(serialized);
  });

  it('a non-array root is reported malformed rather than replaced with [record]', async () => {
    const objectRoot = `${JSON.stringify({ entries: healthyHistory(2) }, null, 2)}\n`;
    await writeHistory('object-skill', objectRoot);

    await expect(
      recordAuditEntry({ rootDir: tmpDir, skillName: 'object-skill', entry }),
    ).rejects.toMatchObject({ code: 'ERR_SKILL_AUDIT_HISTORY_MALFORMED' });
    expect(await fs.readFile(historyPathFor('object-skill'), 'utf8')).toBe(objectRoot);
  });

  it('a first-ever record still works when no history.json exists', async () => {
    const record = await recordAuditEntry({ rootDir: tmpDir, skillName: 'fresh-skill', entry });
    expect(record.phase).toBe('GREEN');

    const persisted = JSON.parse(await fs.readFile(historyPathFor('fresh-skill'), 'utf8'));
    expect(persisted).toHaveLength(1);
    const status = await statusSkillAudit({ rootDir: tmpDir, skillName: 'fresh-skill' });
    expect(status.entryCount).toBe(1);
  });

  it('a writer killed mid-write leaves the previous history byte-identical (tmp+rename)', async () => {
    const serialized = `${JSON.stringify(healthyHistory(2), null, 2)}\n`;
    await writeHistory('atomic-skill', serialized);

    const child = `
import { recordAuditEntry } from '${SRC_ROOT.split(path.sep).join('/')}/src/skill/auditSkill.js';
await recordAuditEntry({
  rootDir: ${JSON.stringify(tmpDir)},
  skillName: 'atomic-skill',
  entry: { phase: 'GREEN' },
});
`;
    const result = await new Promise((resolve) => {
      const proc = spawn(process.execPath, ['--input-type=module', '-e', child], {
        env: { ...process.env, UKIT_TEST_CRASH_AT: 'pre-rename' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      proc.stderr.on('data', (d) => { stderr += d; });
      proc.on('close', (exitCode) => resolve({ exitCode, stderr }));
    });
    expect(result.exitCode).not.toBe(0);

    // Crash between tmp write and rename publishes nothing: the old file is
    // intact and no reader could ever have observed a torn history.json.
    expect(await fs.readFile(historyPathFor('atomic-skill'), 'utf8')).toBe(serialized);
    const leftovers = (await fs.readdir(auditDirFor('atomic-skill')))
      .filter((name) => name !== 'history.json');
    for (const leftover of leftovers) {
      expect(leftover).toMatch(/\.tmp-|\.exdev-/);
    }
  }, 30_000);
});
