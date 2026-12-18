// Retired-skill alias resolution for the router and route memory. Single source of truth:
// ./skill-tombstones.json (also read by src/core/skillTombstones.js for the install-time prune report).
import { readFileSync } from 'node:fs';

let table = null;

export function loadSkillTombstones() {
  if (table) return table;
  try {
    const parsed = JSON.parse(readFileSync(new URL('./skill-tombstones.json', import.meta.url), 'utf8'));
    table = parsed && parsed.schema === 1 && parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {};
  } catch {
    table = {};
  }
  return table;
}

// Retired skill name -> replacement; anything else (non-string, live, no replacement) is returned unchanged.
export function resolveRetiredSkillName(name) {
  if (typeof name !== 'string') return name;
  const skills = loadSkillTombstones();
  return Object.hasOwn(skills, name) && skills[name]?.replacement ? skills[name].replacement : name;
}

// Map retired ids in a persisted activeSkills list ({id,...} objects or bare ids), de-duplicating by id.
export function normalizeSkillList(list) {
  if (!Array.isArray(list)) return list;
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const id = item && typeof item === 'object' ? item.id : item;
    const next = resolveRetiredSkillName(id);
    if (typeof next === 'string') {
      if (seen.has(next)) continue;
      seen.add(next);
    }
    out.push(item && typeof item === 'object' ? (next === id ? item : { ...item, id: next }) : next);
  }
  return out;
}
