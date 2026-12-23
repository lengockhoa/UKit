// @test-size medium
// Part 2 section 16, rollback: the committed record of two REAL installs (published predecessor and packed candidate) taking
// turns on one project, plus the shipped engine meeting state that another version left behind.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLI, failingFiles, makeRepo, NATIVE, REPO } from './l2-project.mjs';

const rec = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l2-rollback.json'), 'utf8'));

describe('UVE part 2: rollback', () => {
  it('UVE-P2:L442 going back to the published version and forward again keeps passing the healthy tree and failing the defect', () => {
    expect(rec.steps.map((s) => s.side)).toEqual(['previous', 'candidate', 'previous', 'candidate']);
    expect(rec.previous.version).not.toBe(rec.candidate.version); expect(rec.candidate.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const s of rec.steps) {
      expect(s.version).toBe(rec[s.side].version); expect(s.install.exit).toBe(0); expect(s.engineIsThisVersion).toBe(true);
      for (const k of ['green', 'again', 'back']) expect(s[k]).toMatchObject({ exit: 0, verdict: 'PASS', crashed: false });
      expect(s.red).toMatchObject({ exit: 1, verdict: 'FAIL', namesDefect: true, crashed: false });
    }
    const [first, second, third, fourth] = rec.steps;
    expect(first.engineSha256).toBe(third.engineSha256); expect(second.engineSha256).toBe(fourth.engineSha256); expect(first.engineSha256).not.toBe(second.engineSha256);
    for (const s of [second, third, fourth]) expect(s.stateFilesBefore).toBeGreaterThan(0); // each really met the other's state
  });
});

describe.skipIf(!NATIVE)('UVE part 2: state written by another version', () => {
  let p; let passed;
  // signed with the project's own key, as the other version would have signed it
  const SIGN = `import fs from 'node:fs'; const [engine, dir, change] = process.argv.slice(1); const { integrityOf } = await import(engine);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) { const { integrity, ...r } = JSON.parse(fs.readFileSync(dir + '/' + f, 'utf8')); const next = { ...r, ...JSON.parse(change) }; fs.writeFileSync(dir + '/' + f, JSON.stringify({ ...next, integrity: integrityOf(next) })); }`;
  const rewrite = async (change) => { const r = await p.node(['--input-type=module', '-e', SIGN, pathToFileURL(path.join(path.dirname(CLI), 'uve.mjs')).href, p.abs('.ukit/storage/uve/evidence'), JSON.stringify(change)]); expect(r.stderr).toBe(''); expect(r.status).toBe(0); };
  beforeAll(async () => { p = await makeRepo(); passed = (await p.cli(['run', '--changed'])).json; }, 200_000);
  afterAll(() => p?.cleanup());
  const statuses = async () => { const plan = (await p.cli(['plan', '--changed'])).json.plan; return Object.values(plan.files).filter((f) => f.status === 'cached').length; };

  it('UVE-P2:L442 results in another version\'s format are not reused, do not stop the run, and a defect is still found', async () => {
    expect(passed.verdict).toBe('PASS');
    p.git('commit', '-qam', 'x', '--allow-empty');
    await p.edit('src/domain/manday.js', p.read('src/domain/manday.js').replace('hours / HOURS_PER_DAY', '(hours / HOURS_PER_DAY)'));
    expect((await p.cli(['run', '--changed'])).json.verdict).toBe('PASS');
    const own = await statuses(); expect(own).toBeGreaterThan(0); // this version's own results are reusable
    await rewrite({}); expect(await statuses()).toBe(own); // rewriting alone changes nothing
    await rewrite({ schema: 99, fieldOfTheFuture: { a: 1 } }); expect(await statuses()).toBe(0);
    await p.edit('src/domain/manday.js', p.read('src/domain/manday.js').replace('(hours / HOURS_PER_DAY)', 'hours * HOURS_PER_DAY'));
    const red = await p.cli(['run', '--changed']); expect(red.status).toBe(1); expect(failingFiles(red.json)).toContain('tests/manday.test.js');
  }, 200_000);
});
