import fs from 'node:fs/promises';
import path from 'node:path';

const TEMPLATE_FILES = [
  'pressure-scenario-template.md',
  'rationalization-table-template.md',
  'trigger-accuracy-template.md',
];

// C91-022 (W3-skill): skillName becomes a path segment — reject traversal and
// separators before path.join so `../../x` can never escape docs/skill-audits.
function isValidSkillName(skillName) {
  return typeof skillName === 'string'
    && skillName.trim().length > 0
    && skillName !== '.'
    && !skillName.includes('..')
    && !skillName.includes('/')
    && !skillName.includes('\\');
}

export function getAuditDir(rootDir, skillName) {
  if (!isValidSkillName(skillName)) {
    throw new Error(`invalid skill name: ${JSON.stringify(skillName)} — expected a plain directory name without path separators or ".."`);
  }
  return path.join(rootDir, 'docs', 'skill-audits', skillName);
}

function getHistoryPath(rootDir, skillName) {
  return path.join(getAuditDir(rootDir, skillName), 'history.json');
}

export async function initSkillAudit({ rootDir = process.cwd(), skillName } = {}) {
  if (!skillName) {
    throw new Error('skillName is required. Usage: yarn skill:audit init <skill-name>');
  }

  const auditDir = getAuditDir(rootDir, skillName);
  await fs.mkdir(auditDir, { recursive: true });

  const templateSourceDir = path.join(rootDir, 'template_project/.claude/skills/skill-quality');
  const copied = [];
  const skipped = [];

  for (const fileName of TEMPLATE_FILES) {
    const destPath = path.join(auditDir, fileName);
    const alreadyExists = await fs.access(destPath).then(() => true).catch(() => false);
    if (alreadyExists) {
      skipped.push(fileName);
      continue;
    }
    const sourcePath = path.join(templateSourceDir, fileName);
    await fs.copyFile(sourcePath, destPath);
    copied.push(fileName);
  }

  return { auditDir, copied, skipped };
}

export async function recordAuditEntry({ rootDir = process.cwd(), skillName, entry } = {}) {
  if (!skillName) {
    throw new Error('skillName is required. Usage: yarn skill:audit record <skill-name>');
  }
  if (!entry || !entry.phase) {
    throw new Error('entry with a "phase" field (RED|GREEN|REFACTOR) is required');
  }

  const auditDir = getAuditDir(rootDir, skillName);
  await fs.mkdir(auditDir, { recursive: true });

  const historyPath = getHistoryPath(rootDir, skillName);
  const history = await readHistory(historyPath);

  const record = {
    date: entry.date ?? new Date().toISOString().slice(0, 10),
    phase: entry.phase,
    complianceRate: entry.complianceRate ?? null,
    rationalizationsFound: entry.rationalizationsFound ?? [],
  };

  history.push(record);
  await fs.writeFile(historyPath, `${JSON.stringify(history, null, 2)}\n`, 'utf8');

  return record;
}

export async function statusSkillAudit({ rootDir = process.cwd(), skillName } = {}) {
  if (!skillName) {
    throw new Error('skillName is required. Usage: yarn skill:audit status <skill-name>');
  }

  const historyPath = getHistoryPath(rootDir, skillName);
  const history = await readHistory(historyPath);
  const latest = history.length > 0 ? history[history.length - 1] : null;

  const openRationalizations = history
    .flatMap((record) => record.rationalizationsFound ?? [])
    // `typeof null === 'object'` — a null entry in a hand-edited history file
    // crashed status on `item.closed`. Optional chaining keeps nulls open.
    .filter((item) => item?.closed !== true);

  return { latest, openRationalizations, entryCount: history.length };
}

async function readHistory(historyPath) {
  const raw = await fs.readFile(historyPath, 'utf8').catch(() => null);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
