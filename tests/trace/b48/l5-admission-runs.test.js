// V5-01: the recorded run of the admission tests, looked at case by case before a workstream is called verified.
// Plan: 3 cases, no fixture; reads the committed record and the test files it names.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DIR, SCOPE } from './l5-admission-runs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const r = JSON.parse(text('docs/release/evidence/v5-b48-l5-admission-runs.json')); const row = JSON.parse(text('docs/release/v5-trace/V5-01.json'));
/** The cases a file declares today, read from its source: the run has to hold each of them. */
const declared = (f) => [...text(`${DIR}/${f}`).matchAll(/^\s*it(\.\w+)?\((['"`])((?:\\.|(?!\2).)*)\2/gm)].map((m) => ({ skipped: Boolean(m[1]), title: m[3].replace(/\\(.)/g, '$1') }));
const checked = (area) => {
  const files = SCOPE[area]; expect(r.scope[area]).toEqual(files); const seen = [];
  for (const f of files) {
    const want = declared(f); const got = r.cases.filter((c) => c.file === f); expect(want.length, f).toBeGreaterThan(0); expect(want.some((w) => w.skipped), f).toBe(false);
    expect(got.map((c) => c.title).sort(), f).toEqual(want.map((w) => w.title).sort()); expect(got.map((c) => c.status), f).toEqual(got.map(() => 'passed')); seen.push(...got);
  }
  return seen;
};
const ids = (cases) => [...new Set(cases.flatMap((c) => c.title.match(/V5-01:\d{3}/g) ?? []))].map((x) => x.slice(6));

describe('V5-01 recorded run of the admission tests', () => {
  it('the record is one complete run: its totals are the sum of its cases and nothing was skipped', () => {
    expect(r.exit).toBe(0); expect(r.commit).toMatch(/^[0-9a-f]{40}$/); expect(r.command).toMatch(/^npx vitest run /);
    expect(r.totals).toEqual({ files: new Set(Object.values(SCOPE).flat()).size, cases: r.cases.length, passed: r.cases.length, failed: 0, skipped: 0 });
  });
  it('V5-01:378 the owner steering cases really selected are all the cases of its files, each passed, and the result names what it does not cover', () => {
    const cases = checked('owner steering'); const titles = cases.map((c) => c.title).join('\n');
    for (const part of [/steering replaces exactly the rule it names/, /after steering the closure is refused/, /STOP outlives the session/, /older state replaces only the rule/]) expect(titles).toMatch(part);
    expect(r.notRun.join('\n')).toMatch(/full test suite[\s\S]*Windows and Linux[\s\S]*live host or a live reviewer/);
  });
  it('V5-01:493 the proof of the four remaining workstreams is in this record, case by case, and each row it proves exists in the ledger', () => {
    for (const area of ['owner steering', 'resume and durable recovery', 'sol and verification packets', 'end-to-end closure']) {
      const cases = checked(area); expect(cases.length, area).toBeGreaterThan(3);
      const have = ids(cases); for (const id of have) expect(row.requirements.some((q) => q.id === id), id).toBe(true);
      if (area !== 'resume and durable recovery') expect(have.length, area).toBeGreaterThan(3);
    }
  });
});
