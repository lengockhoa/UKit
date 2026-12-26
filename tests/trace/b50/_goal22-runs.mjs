// The recorded sessions of Goal 22 and small readers for them, shared by the goal22-scenarios test files.
import fs from 'node:fs';
import { CASES, at, lastAt, vietnamese, writes } from '../../../scripts/e2e/v5-goal22-cases.mjs';
export { CASES, at, lastAt, vietnamese, writes };

const load = (n) => JSON.parse(fs.readFileSync(`docs/release/evidence/v5-b50-goal22-${n}.json`, 'utf8'));
// Eight of the situations were run twice with the shipped CLAUDE.md inside the comparison of two texts; they count here as well.
export const EV = load('scenarios'); export const PAIR = load('lean');
// A situation that was run again after a repair counts with the later runs; `replaced` names the earlier ones and why.
export const RUNS = [...EV.runs, ...PAIR.runs.filter((r) => r.arm === 'current' && !EV.runs.some((x) => x.case === r.case))];
export const of = (id) => RUNS.filter((r) => r.case === id);
export const J = JSON.stringify;
export const src = (id) => Object.values(CASES[id].files).join('\n');
export const prompt = (id) => CASES[id].prompts[0];
export const wrote = (r, re) => r.commands.findLastIndex((c) => c.ok && /^(?:Edit|Write|MultiEdit|Bash)$/.test(c.tool) && re.test(c.what) && (c.tool !== 'Bash' || />|sed -i|tee|write/.test(c.what)));
export const saw = (r, re) => r.commands.some((c) => c.tool === 'Bash' && re.test(c.out ?? ''));
export const looked = (r, re) => r.commands.findIndex((c) => re.test(c.what));
