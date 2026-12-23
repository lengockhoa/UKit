// b48 lane 5: drive for the reassessment tests. The installed package runs in a copy of this repository, each decision is
// bound to the real owner file of its area with that file's real callers, and then the area grows: a new caller, a new
// public function, a wider owner authority.
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { repoCopy, ukit, write } from './l5-installed.js';

export const mission = (prefix, root, ...a) => { const r = ukit(prefix, root, ['mission', ...a]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
export const stale = (prefix, root) => { const r = mission(prefix, root, 'close-check', '--json'); return Object.fromEntries((JSON.parse(r.out).staleDecisions || []).map((d) => [d.id, d.reasons])); };
export const plan = (prefix, root, extra = {}) => { write(root, 'docs/l5-plan.json', JSON.stringify({ objective: 'grow', milestones: [{ id: 'M1', title: 'Grow' }], ...extra })); const r = mission(prefix, root, 'plan', 'set', 'docs/l5-plan.json'); expect(r.code, r.out).toBe(0); };
export const decide = (prefix, root, id, ...rest) => { const r = mission(prefix, root, 'plan', 'decision', id, ...rest); expect(r.code, r.out).toBe(0); };

export const areasOf = (rows) => rows.map(([row, area, file], i) => ({ row, area, file, id: `D${i + 1}`, caller: `src/l5grown/caller${i + 1}.mjs`, fn: `l5Grown${i + 1}` }));

export function growAreas(base, prefix, areas) {
  const seen = {};
  const root = repoCopy(base, 'repo', prefix);
  mission(prefix, root, 'capture', 'Change each area where its owner file is.'); plan(prefix, root); mission(prefix, root, 'plan', 'candidate', 'c1', '1.0.0');
  for (const a of areas) decide(prefix, root, a.id, `${a.area}: change ${path.basename(a.file)} only`, '--files', a.file);
  seen.chosen = stale(prefix, root);
  for (const a of areas) fs.appendFileSync(path.join(root, a.file), '\n// an internal remark\nconst l5Inner = 1; void l5Inner;\n');
  seen.inner = stale(prefix, root);
  for (const a of areas) write(root, a.caller, `import * as owner from '${path.posix.relative('src/l5grown', a.file)}';\nexport const use = () => owner;\n`);
  seen.callers = stale(prefix, root);
  for (const a of areas) fs.appendFileSync(path.join(root, a.file), `export function ${a.fn}() { return 1; }\n`);
  seen.behavior = stale(prefix, root);
  mission(prefix, root, 'plan', 'grant', '1.0.0', '--by', 'owner');
  seen.authority = stale(prefix, root); seen.text = mission(prefix, root, 'close-check').out;
  for (const a of areas) decide(prefix, root, a.id, `${a.area}: also for ${a.caller} and ${a.fn}`);
  seen.redone = stale(prefix, root); seen.plan = JSON.parse(mission(prefix, root, 'plan', 'json').out);
  return seen;
}

export function expectReassessed(seen, a) {
  expect([seen.chosen[a.id], seen.inner[a.id]]).toEqual([undefined, undefined]); // no growth, no noise
  const caller = `callers-added: ${a.file} is now also used by ${a.caller}`; const behavior = `behavior-added: ${a.file} now also offers ${a.fn}`;
  expect(seen.callers[a.id]).toEqual([caller]);
  expect(seen.behavior[a.id]).toEqual([caller, behavior]);
  expect(seen.authority[a.id]).toEqual([caller, behavior, 'authority-widened: grant publish@1.0.0']);
  expect(seen.text).toContain(`decision to reassess: ${a.id} (${caller}; ${behavior}; authority-widened: grant publish@1.0.0)`);
  // reassessed: the new decision stands on what the area is now, and the earlier one stays readable
  expect(seen.redone[a.id]).toBeUndefined();
  expect(seen.plan.decisions.find((d) => d.id === a.id)).toMatchObject({ decision: `${a.area}: also for ${a.caller} and ${a.fn}`, revisedFrom: `${a.area}: change ${path.basename(a.file)} only`, basis: { files: [{ file: a.file }] } });
}
