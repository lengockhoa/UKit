// Part 2 section 2, steps 1-4 and 10: what the shipped plan says about the structure of a change, and tests a project
// declares mandatory. A real git project, the real CLI; expected values are the edits made here.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, required } from './l2-project.mjs';

describe('UVE part 2: structure of a change', () => {
  let p; let plan; let text; let quiet; let policy; let policyText;
  const at = (f) => plan.structure.files.find((x) => x.file === f);
  beforeAll(async () => {
    p = await makeRepo();
    await p.cli(['run', '--changed']); // a verified state, so an unrelated test can be proven unaffected
    await p.edit('src/domain/payroll.js', "import { manday } from './manday.js';\nimport { round2 } from '../shared/round.js';\nexport const pay = (hours, rate, bonus = 0) => round2(manday(hours) * rate + bonus);\nexport const yearly = (m) => m * 12;\n");
    await p.edit('src/domain/overtime.js', 'export const isOvertime = (hours) => hours > 9;\n'); // body only
    await p.edit('src/api/serialize.js', "export const toJson = (r) => JSON.stringify({ id: r.id, mandays: r.mandays });\n"); // edge removed
    await p.edit('src/ui/title.js', null);
    p.write('tools/report.py', 'from decimal import Decimal\n\ndef total(rows):\n    return sum(rows)\n');
    p.write('notes.md', '# notes\n');
    plan = (await p.cli(['plan', '--changed'])).json.plan;
    text = (await p.text(['plan', '--changed', '--explain'])).stdout;
    quiet = (await p.text(['plan', '--changed'])).stdout;
    for (const f of ['src/domain/payroll.js', 'src/domain/overtime.js', 'src/api/serialize.js']) await p.restore(f);
    await p.restore('src/ui/title.js');
    p.write('.ukit/storage/test-batches.json', JSON.stringify({ mandatory: ['tests/perm*.test.js', 'tests/**/sanitize.test.js', 'tests/smoke/**'] }));
    await p.edit('src/ui/colour.js', "export const colour = (n) => (n >= 1 ? 'green' : 'red');\n");
    p.git('clean', '-fdq', 'tools', 'notes.md');
    policy = (await p.cli(['plan', '--changed'])).json.plan;
    policyText = (await p.text(['plan', '--changed'])).stdout;
  }, 300_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L041 parses every changed source file against its base version and says which files it cannot parse', () => {
    expect(plan.structure.files.map((f) => f.file)).toEqual(plan.changed);
    expect(plan.structure.files.filter((f) => !f.parsed)).toEqual([{ file: 'notes.md', parsed: false, reason: 'not a source file this parser reads' }]);
    expect(at('tools/report.py').symbols.added).toEqual(['total']);
  });
  it('UVE-P2:L042 names the added, removed and changed symbols, and no untouched one', () => {
    expect(at('src/domain/payroll.js').symbols).toEqual({ added: ['yearly'], removed: [], changed: ['pay'] });
    expect(at('src/domain/overtime.js').symbols).toEqual({ added: [], removed: [], changed: ['isOvertime'] });
    expect(at('src/ui/title.js').symbols).toEqual({ added: [], removed: ['title'], changed: [] });
  });
  it('UVE-P2:L043 names the added and removed dependency edges', () => {
    expect(at('src/domain/payroll.js').edges).toEqual({ added: ['../shared/round.js'], removed: [], changed: [] });
    expect(at('src/api/serialize.js').edges).toEqual({ added: [], removed: ['./contract.js'], changed: [] });
    expect(at('tools/report.py').edges.added).toContain('decimal');
  });
  it('UVE-P2:L044 names a changed export contract, and a body edit is not one', () => {
    expect(at('src/domain/payroll.js').contracts).toEqual({ added: ['yearly'], removed: [], changed: ['pay'] });
    expect(at('src/domain/overtime.js').contracts).toEqual({ added: [], removed: [], changed: [] });
    expect(at('src/ui/title.js').contracts.removed).toEqual(['title']);
  });
  it('the reader gets it on request and not by default', () => {
    expect(text).toContain('src/domain/payroll.js: symbols +yearly ~pay; dependency edges +../shared/round.js; contracts +yearly ~pay');
    expect(text).toContain('notes.md: not parsed');
    expect(quiet).not.toContain('Structural changes');
  });
  it('UVE-P2:L050 adds the tests the project declares mandatory although the change cannot reach them', () => {
    // the test of the changed file and the two mandatory ones; deps.test.js reads package.json, whose change selects everything
    expect(required(policy)).toEqual(['tests/colour.test.js', 'tests/permission.test.js', 'tests/sanitize.test.js']);
    expect(policy.files['tests/deps.test.js'].status).toBe('unaffected');
    expect(policy.files['tests/permission.test.js'].reasons[0]).toBe('mandatory by project policy tests/perm*.test.js (was unaffected)');
    expect(policyText).toContain('Mandatory by project policy: 2 test(s) added');
    expect(policyText).toContain('mandatory pattern "tests/smoke/**" matches no test');
  });
});
