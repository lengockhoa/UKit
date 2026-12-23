// @test-size medium
// b27 lane C: real test-batches runs on throwaway vitest fixture repos: PASS and FAIL verdicts with per-file results, evidence
// reuse and its integrity/schema recovery, and the evidence key binding. Cases: 4
import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { repo, T } from './_uve-fixture.js';

const repos = [];
const mk = async (...a) => { const r = await repo(...a); repos.push(r); return r; };
afterAll(() => { for (const r of repos) r.cleanup(); });
const touch = async (p) => { p.write('src/v.js', 'export const v = 1; // touched\n'); await p.refresh('src/v.js'); };
const evidenceOf = (p, testFile) => p.evidence().find((e) => e.rec.testFile === testFile);

describe('b27 lane C: UVE run verdicts and evidence', () => {
  it('[V5-10:271] [V5-10:272] a run of two passing files is PASS exit 0 with a result per file; an injected failing test makes it FAIL exit 1 naming the file', async () => {
    const p = await mk();
    const ok = await p.json(['run']);
    expect(ok.status).toBe(0);
    expect(ok.body).toMatchObject({ verdict: 'PASS', exitCode: 0, framework: 'vitest' });
    expect(ok.body.counts).toMatchObject({ passed: 2, failed: 0, error: 0 });
    expect(Object.keys(ok.body.fileResults).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    expect(ok.body.fileResults['tests/a.test.js']).toMatchObject({ count: 1, passed: 1, failed: 0, batchComplete: true });
    p.write('tests/b.test.js', T('b', 'w', 2)); // w is 1, so the injected expectation fails
    const bad = await p.json(['run']);
    expect(bad.status).toBe(1);
    expect(bad.body).toMatchObject({ verdict: 'FAIL', exitCode: 1 });
    expect(bad.body.counts).toMatchObject({ passed: 1, failed: 1 });
    expect(bad.body.fileResults['tests/b.test.js']).toMatchObject({ failed: 1, passed: 0 });
    expect(bad.body.fileResults['tests/a.test.js']).toMatchObject({ failed: 0, passed: 1 });
    expect(bad.body.failedIds.join('\n')).toContain('t b'.replace(' ', ''));
  });

  it('[UVE:447] valid evidence is reused; a record with a broken integrity or an old schema is treated as absent, the file re-runs, and the record is rewritten valid', async () => {
    const p = await mk();
    await touch(p);
    await p.json(['run', '--changed']);
    const reused = await p.json(['plan', '--changed']);
    expect(reused.body.plan.files['tests/a.test.js'].status).toBe('cached');
    const rec = evidenceOf(p, 'tests/a.test.js');
    const original = fs.readFileSync(rec.file, 'utf8');
    for (const damaged of [{ ...rec.rec, integrity: `hmac1:${'0'.repeat(64)}` }, { ...rec.rec, schema: 0 }]) {
      fs.writeFileSync(rec.file, JSON.stringify(damaged));
      const plan = await p.json(['plan', '--changed']);
      expect(plan.status).toBe(0);
      expect(plan.body.plan.files['tests/a.test.js'].status).toBe('required'); // not trusted, so it must run again
      expect(plan.body.plan.files['tests/a.test.js'].reasons.join('\n')).not.toContain('valid evidence');
    }
    const rerun = await p.json(['run', '--changed']);
    expect(rerun.body.verdict).toBe('PASS');
    expect(rerun.body.plan.files['tests/a.test.js'].status).toBe('executed');
    const healed = JSON.parse(fs.readFileSync(rec.file, 'utf8'));
    expect(healed.schema).toBe(1);
    expect(healed.integrity).toMatch(/^hmac1:[0-9a-f]{64}$/);
    expect(healed.integrity).not.toBe(`hmac1:${'0'.repeat(64)}`);
    expect(JSON.parse(original).key).toBe(healed.key); // same file state, same key
    expect((await p.json(['plan', '--changed'])).body.plan.files['tests/a.test.js'].status).toBe('cached');
  });

  it('[V5-10:277] the evidence key is bound to the file bytes and the environment: unchanged for an untouched file, different once the source or the runner config changes; the plan records the HEAD', async () => {
    const p = await mk();
    await touch(p);
    const first = await p.json(['run', '--changed']);
    const headNow = p.git('rev-parse', 'HEAD').stdout.trim();
    expect(first.body.plan.head).toBe(headNow);
    const keyA1 = evidenceOf(p, 'tests/a.test.js').rec.key;
    const keyB1 = evidenceOf(p, 'tests/b.test.js').rec.key;
    expect(keyA1).toBe(first.body.plan.files['tests/a.test.js'].key); // the stored record carries the planned key
    p.write('src/v.js', 'export const v = 1; // touched again\n');
    await p.refresh('src/v.js');
    const second = await p.json(['run', '--changed']);
    expect(second.body.plan.files['tests/a.test.js'].key).not.toBe(keyA1); // v.js bytes changed, a.test.js depends on it
    expect(second.body.plan.files['tests/b.test.js'].key).toBe(keyB1); // untouched dependency set: same key
    p.write('vitest.config.js', 'export default { test: { globals: false } };\n');
    await p.refresh('vitest.config.js');
    const third = await p.json(['plan', '--changed'], { UKIT_NATIVE: '0' });
    expect(third.body.plan.files['tests/b.test.js'].key).not.toBe(keyB1); // runner config is part of the environment fingerprint
  });

  it('[V5-10:320] the dirty source reaches only its dependent file: the other file is not marked as affected by that source, and without the native program both run', async () => {
    const p = await mk();
    await touch(p);
    const r = await p.json(['plan', '--changed'], { UKIT_NATIVE_BIN: resolveHostBinary() });
    const a = r.body.plan.files['tests/a.test.js'];
    const b = r.body.plan.files['tests/b.test.js'];
    expect(a.reasons.join('\n')).toContain('src/v.js'); // the dependent is linked to the changed source
    expect(b.jsHint).toBe('unaffected'); // the other file has no path to the changed source
    expect(b.reasons.join('\n')).toContain('no import path to changed file(s) src/v.js');
    const off = (await p.json(['plan', '--changed'], { UKIT_NATIVE: '0' })).body.plan.files; // never skipped without native proof
    expect(Object.values(off).map((f) => f.status)).toEqual(['required', 'required']);
  });
});
