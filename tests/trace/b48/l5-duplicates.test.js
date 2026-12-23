// b48 lane 5, V5-13: duplicates among the shipped functions, grouped by what they answer when they are run.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { FAMILIES, inventory, REPO, shipped } from './l5-duplicates.js';

let found; const T = 'template_project/.claude/ukit';
beforeAll(async () => { found = await inventory(); }, 120_000);
const sizes = (family) => found[family].groups.map((g) => g.members.length);
const groupOf = (family, member) => found[family].groups.find((g) => g.members.includes(member))?.members ?? [];
const base = (m) => path.basename(m.split('#')[0]).replace(/\.m?js$/, '').replaceAll('-', '').toLowerCase();

describe('V5-13 duplicates by behaviour', () => {
  it('V5-13:047 real shipped functions are grouped as duplicates by what they answer, not by what they or their files are called', () => {
    // same answers on every input: one group, across files with unrelated names
    expect(sizes('existence')).toEqual([found.existence.implementations]); expect(sizes('record')).toEqual([found.record.implementations]); expect(sizes('liveness')).toEqual([found.liveness.implementations]);
    expect(found.record.implementations).toBeGreaterThan(40); expect(new Set(found.existence.groups[0].members.map(base)).size).toBeGreaterThan(5);
    // same behaviour under different function names
    expect(groupOf('masking', `${T}/runtime/sol-advisor.mjs#redactText`)).toEqual(['src/core/codexPlugin.js#redact', `${T}/runtime/shell-watch.mjs#redact`, `${T}/runtime/sol-advisor.mjs#redactText`]);
    // same function name, different behaviour: not duplicates
    expect(sizes('failure')).toEqual([1, 1, 1]);
    expect(groupOf('similarity', 'src/core/codeintel/analogy.js#jaccard')).toHaveLength(1); expect(groupOf('similarity', 'src/core/memory/memoryCheck.js#jaccard')).toHaveLength(4);
    expect(groupOf('masking', `${T}/runtime/mission/redact.mjs#redactText`)).toHaveLength(1);
    // two functions of one file with nearly one name do not answer the same
    expect(groupOf('masking', `${T}/runtime/sol-advisor.mjs#redact`)).toEqual([`${T}/runtime/sol-advisor.mjs#redact`]);
    // the inputs tell the groups apart: every family has an input with a different answer than another input
    for (const f of Object.values(found)) for (const g of f.groups) { expect(new Set(g.answers).size).toBeGreaterThan(1); expect(g.answers.every((a) => a.startsWith('throws'))).toBe(false); }
    // nothing named like a member is left out of the inventory
    const declared = shipped().flatMap((rel) => FAMILIES.liveness.names.concat(FAMILIES.failure.names).filter((n) => new RegExp(`^(?:export )?(?:async )?(?:function|const) ${n}\\b`, 'm').test(fs.readFileSync(path.join(REPO, rel), 'utf8'))).map((n) => `${rel}#${n}`));
    expect([...found.liveness.groups, ...found.failure.groups].flatMap((g) => g.members).sort()).toEqual(declared.sort());
  });

  it('a recorded pid of 0 or below is never taken for a running process by any shipped liveness check', () => {
    for (const g of found.liveness.groups) expect(g.answers).toEqual(['true', 'false', 'false', 'false', 'false', 'false', 'false']);
  });
});
