// @test-size medium
// b27 fix lane R2: the stored UVE evidence receipt carries the trusted job (runId), attempt, owner (project) and executed scope,
// is reused only for its own project, and follows failure injection, recovery and the accepted HEAD. Real CLI runs. Cases: 3
import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { repo, T } from './_uve-fixture.js';

const repos = [];
const mk = async (...a) => { const r = await repo(...a); repos.push(r); return r; };
afterAll(() => { for (const r of repos) r.cleanup(); });
const touch = async (p) => { p.write('src/v.js', 'export const v = 1; // touched\n'); await p.refresh('src/v.js'); };
const evidenceOf = (p, testFile) => p.evidence().find((e) => e.rec.testFile === testFile);

describe('b27 R2: UVE receipt provenance', () => {
  it('[V5-10:271 R2] the receipt names the job, attempt, owner and executed scope of the run; another project does not reuse it, the owning project does', async () => {
    const p = await mk();
    await touch(p);
    const run = await p.json(['run', '--changed']);
    expect(run.body.verdict).toBe('PASS');
    const { rec, file } = evidenceOf(p, 'tests/a.test.js');
    expect(rec.receipt).toMatchObject({ runId: run.body.runId, attempt: 1, exitCode: 0, resultCount: 1, partial: false });
    expect(rec.receipt.runId).toMatch(/\S/);
    expect(rec.receipt.projectId).toMatch(/^[0-9a-f]{24}$/);
    expect(rec.testFile).toBe('tests/a.test.js'); // executed scope: this file only
    expect(rec.result).toBe('pass');
    // Owner: the same bytes copied into a different project's store (same integrity key) are not trusted there.
    const q = await mk();
    await touch(q);
    const own = await q.json(['plan', '--changed'], { HOME: p.home, USERPROFILE: p.home });
    expect(own.body.plan.files['tests/a.test.js'].status).toBe('required'); // no evidence yet
    const dir = `${q.root}/.ukit/storage/uve/evidence`;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(file, `${dir}/${rec.key}.json`);
    const foreign = await q.json(['plan', '--changed'], { HOME: p.home, USERPROFILE: p.home });
    expect(foreign.body.plan.files['tests/a.test.js'].key).toBe(rec.key); // the copied record is looked up by this very key...
    expect(foreign.body.plan.files['tests/a.test.js'].status).toBe('required'); // ...and still refused: foreign owner
    const mine = await p.json(['plan', '--changed']);
    expect(mine.body.plan.files['tests/a.test.js'].status).toBe('cached'); // owner: reusable
    expect(mine.body.plan.files['tests/a.test.js'].reasons.join('\n')).toContain(`run ${run.body.runId}`);
  });

  it('[V5-10:272 R2] an injected failure leaves no receipt for that file while the passing file keeps a valid one; the recovery run writes a new receipt under a new job', async () => {
    const p = await mk();
    await touch(p);
    const first = await p.json(['run', '--changed']);
    p.write('src/w.js', 'export const w = 2;\n'); // mutation: b.test.js expects w to be 1
    await p.refresh('src/w.js');
    const bad = await p.json(['run', '--changed']);
    expect(bad.body.verdict).toBe('FAIL');
    expect(bad.body.runId).not.toBe(first.body.runId);
    expect(p.evidence().filter((e) => e.rec.testFile === 'tests/b.test.js' && e.rec.key === bad.body.plan.files['tests/b.test.js'].key)).toHaveLength(0);
    const afterBad = await p.json(['plan', '--changed']);
    expect(afterBad.body.plan.files['tests/a.test.js'].status).toBe('cached'); // the passing file keeps a valid receipt
    expect(afterBad.body.plan.files['tests/b.test.js'].status).toBe('required'); // the failed file has none
    p.write('tests/b.test.js', T('b', 'w', 2)); // recovery: expectation follows the new behaviour
    const fixed = await p.json(['run', '--changed']);
    expect(fixed.body.verdict).toBe('PASS');
    const recB = p.evidence().find((e) => e.rec.testFile === 'tests/b.test.js' && e.rec.key === fixed.body.plan.files['tests/b.test.js'].key);
    expect(recB.rec.receipt).toMatchObject({ runId: fixed.body.runId, attempt: 1, resultCount: 1 });
    expect(recB.rec.receipt.runId).not.toBe(bad.body.runId);
  });

  it('[V5-10:277 R2] the receipt binds the accepted HEAD and candidate of the plan, and its observed result count equals the executed scope', async () => {
    const p = await mk();
    await touch(p);
    const run = await p.json(['run', '--changed']);
    const head = p.git('rev-parse', 'HEAD').stdout.trim();
    expect(run.body.plan.head).toBe(head);
    const executed = Object.entries(run.body.plan.files).filter(([, v]) => v.status === 'executed').map(([f]) => f).sort();
    expect(executed.length).toBeGreaterThan(0);
    const recs = p.evidence().map((e) => e.rec);
    expect(recs.map((r) => r.testFile).sort()).toEqual(executed); // one receipt per executed file, none for others
    for (const r of recs) {
      expect(r.head).toBe(head);
      expect(r.candidate).toBe(run.body.plan.candidate);
      expect(r.receipt.resultCount).toBe(1); // each executed file contributed its observed results
    }
    expect(recs.reduce((n, r) => n + r.receipt.resultCount, 0)).toBe(run.body.counts.passed);
  });
});
