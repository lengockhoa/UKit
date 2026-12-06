// Declarative list of managed skills UKit retired (merged/renamed/removed). Data only: deletion is still
// decided by pruneObsoleteManagedPaths' sha256 gate — this table only supplies the "replaced by" report.
import { readFileSync } from 'node:fs';

let table = null;

function loadTable() {
  if (table) return table;
  try {
    const parsed = JSON.parse(readFileSync(new URL('./data/skill-tombstones.json', import.meta.url), 'utf8'));
    table = parsed && parsed.schema === 1 && parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {};
  } catch {
    table = {};
  }
  return table;
}

// '.claude/skills/<name>/...' -> { name, replacement, retiredIn } | null (exact name match only).
export function retiredSkillForPath(relativePath) {
  const m = /^\.claude\/skills\/([^/]+)\//.exec(String(relativePath ?? '').replace(/\\/g, '/'));
  if (!m) return null;
  const skills = loadTable();
  if (!Object.hasOwn(skills, m[1])) return null;
  const e = skills[m[1]] ?? {};
  return { name: m[1], replacement: e.replacement ?? null, retiredIn: e.retiredIn ?? null };
}

// Resolve a retired skill name to its replacement (or the name itself when not retired / no replacement).
export function resolveRetiredSkillName(name) {
  const skills = loadTable();
  return Object.hasOwn(skills, name) && skills[name]?.replacement ? skills[name].replacement : name;
}
