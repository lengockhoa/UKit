// Repo-only: the two ways to remove the handoff-queue.mjs / stop-coordinator.mjs duplicate that
// docs/release/evidence/v5-b48-l4-lean-contract.json compares, applied to a copy of the base tree.
import fs from 'node:fs';
import path from 'node:path';

export const RUNTIME = 'template_project/.claude/ukit/runtime';
const FN = /^(export )?(async )?function (\w+)\s*\(/gm;
/** Top-level functions of a module: name -> {start (with its comment), from, end, text, exported}. */
export function functionsOf(source) {
  const out = new Map();
  for (const m of source.matchAll(FN)) {
    const end = source.indexOf('\n}', m.index) + 2; let start = m.index;
    for (;;) { const prev = source.lastIndexOf('\n', start - 2) + 1; const l = source.slice(prev, start); if (start > 0 && /^(\/\/|\/\*\*| \*)/.test(l)) start = prev; else break; }
    out.set(m[3], { start, from: m.index, end, exported: Boolean(m[1]), text: source.slice(m.index, end) });
  }
  return out;
}
const bare = (s) => s.replace(/^export /, '').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');
/** Names of the functions both modules define with the same code. */
export function sharedFunctions(a, b) { const A = functionsOf(a); const B = functionsOf(b); return [...A.keys()].filter((k) => B.has(k) && bare(A.get(k).text) === bare(B.get(k).text)); }

export function applyVariant(tree, kind) {
  const q = path.join(tree, RUNTIME, 'handoff-queue.mjs'); const c = path.join(tree, RUNTIME, 'stop-coordinator.mjs'); const r = path.join(tree, RUNTIME, 'resumable-run.mjs');
  if (kind === 'delete') { fs.rmSync(q); return; }
  let Q = fs.readFileSync(q, 'utf8'); let C = fs.readFileSync(c, 'utf8'); const names = sharedFunctions(Q, C); const F = functionsOf(C); const wasExported = names.filter((n) => F.get(n).exported);
  for (const n of [...names].sort((x, y) => F.get(y).start - F.get(x).start)) { const { start, end } = F.get(n); C = `${C.slice(0, start)}${C.slice(end).replace(/^\n+/, '\n')}`; }
  // constants only the removed functions used
  for (const m of [...C.matchAll(/^(?:\/\/[^\n]*\n)*const ([A-Z][A-Z0-9_]+) = [^\n]*;[^\n]*\n/gm)]) if (new RegExp(`^const ${m[1]} =`, 'm').test(Q) && C.split(new RegExp(`\\b${m[1]}\\b`)).length === 2) C = C.replace(m[0], '');
  const used = names.filter((n) => new RegExp(`\\b${n}\\b`).test(C.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))); const consts = [...Q.matchAll(/^const ([A-Z][A-Z0-9_]+) =/gm)].map((m) => m[1]).filter((n) => new RegExp(`\\b${n}\\b`).test(C) && !new RegExp(`^const ${n} =`, 'm').test(C));
  for (const n of used) Q = Q.replace(new RegExp(`^(async )?function ${n}\\b`, 'm'), (s) => `export ${s}`); for (const n of consts) Q = Q.replace(new RegExp(`^const ${n} =`, 'm'), (s) => `export ${s}`);
  const anchor = "import { selectTaskScope } from './handoff-task-scope.mjs';\n"; if (!C.includes(anchor)) throw new Error('import anchor moved');
  C = C.replace(anchor, `${anchor}// One definition of the RUN-cursor, queued-blueprint and task-status readers.\nimport {\n${[...used, ...consts].map((n) => `  ${n},`).join('\n')}\n} from './handoff-queue.mjs';\n\nexport {\n${wasExported.map((n) => `  ${n},`).join('\n')}\n} from './handoff-queue.mjs';\n`);
  fs.writeFileSync(q, Q); fs.writeFileSync(c, C); const R = fs.readFileSync(r, 'utf8'); const R2 = R.replace("await import(new URL('./stop-coordinator.mjs', import.meta.url).href);\n    const qflags", "await import(new URL('./handoff-queue.mjs', import.meta.url).href);\n    const qflags"); if (R2 === R) throw new Error('queue-status import moved'); fs.writeFileSync(r, R2);
}
