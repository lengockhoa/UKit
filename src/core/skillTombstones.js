// Declarative list of managed skills UKit retired (merged/renamed/removed). Data only: deletion is still
// decided by pruneObsoleteManagedPaths' sha256 gate — this table only supplies the "replaced by" report.
// The table (skill-tombstones.json) lives beside the router so router + install share one source of truth.
import { loadSkillTombstones } from '../../template_project/.claude/ukit/index/lib/skill-tombstones.mjs';

export { resolveRetiredSkillName } from '../../template_project/.claude/ukit/index/lib/skill-tombstones.mjs';

// '.claude/skills/<name>/...' -> { name, replacement, retiredIn } | null (exact name match only).
export function retiredSkillForPath(relativePath) {
  const m = /^\.claude\/skills\/([^/]+)\//.exec(String(relativePath ?? '').replace(/\\/g, '/'));
  if (!m) return null;
  const skills = loadSkillTombstones();
  if (!Object.hasOwn(skills, m[1])) return null;
  const e = skills[m[1]] ?? {};
  return { name: m[1], replacement: e.replacement ?? null, retiredIn: e.retiredIn ?? null };
}
