// UVE:154 — sampled measurements (a sampling profile, sampled memory, earlier durations) only size and order the work; they never leave a test out.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INSTRUMENT, hashFile } from '../../../template_project/.claude/ukit/index/uve-coverage.mjs';
import { predictMemMb, slotsDir } from '../../../template_project/.claude/ukit/index/uve-slots.mjs';
import { A, O, openGate, passed, t } from './l1-kit.js';

const open = []; afterAll(() => { for (const p of open) fs.rmSync(p.root, { recursive: true, force: true }); });
const statuses = (plan) => Object.fromEntries(Object.entries(plan.files).map(([f, e]) => [f, e.status]));
let p; let plain;
beforeAll(async () => { p = await passed({ [A]: t("import { subject } from '../src/subject.js';", 'subject') }, openGate, open); await p.edit({ 'src/subject.js': 'export const subject = 2;\n' }); plain = await p.plan(); }, 120_000);

/** A map that contradicts the graph: the affected test is said to run only the other module, and the other test the changed one. */
function profile(instrument) {
  const entry = (test, src) => ({ testHash: hashFile(p.root, test), sources: { [src]: hashFile(p.root, src) } });
  p.write('.ukit/storage/uve/coverage.json', JSON.stringify({ version: 1, instrument, tests: { [A]: entry(A, 'src/aside.js'), [O]: entry(O, 'src/subject.js') } }));
}

describe('UVE:154 sampled measurements', () => {
  it('UVE:154 a profile taken by sampling is not used for the choice of tests at all, one that observed every call may only add tests', async () => {
    expect([plain.files[A].status, plain.files[O].status]).toEqual(['required', 'unaffected']);
    profile({ tool: 'cpu-profile-sampled', node: INSTRUMENT.node }); const sampled = await p.plan();
    expect(sampled.coverage).toMatchObject({ status: 'stale-instrument', recorded: { tool: 'cpu-profile-sampled' } }); expect(statuses(sampled)).toEqual(statuses(plain));
    profile(INSTRUMENT); const complete = await p.plan();
    expect(complete.coverage.status).toBe('applied'); expect([complete.files[A].status, complete.files[O].status]).toEqual(['required', 'required']);
    fs.rmSync(path.join(p.root, '.ukit/storage/uve/coverage.json'));
  }, 120_000);

  it('UVE:154 sampled memory and earlier durations change the estimate, not which tests run', async () => {
    const key = `${p.root}|vitest`; const env = { ...process.env, ...p.env }; const before = predictMemMb(key, { env });
    fs.mkdirSync(slotsDir(env), { recursive: true }); fs.writeFileSync(path.join(slotsDir(env), 'rss-history.json'), JSON.stringify({ [key]: [1] }));
    const file = path.join(p.storage, 'history.json'); const saved = fs.readFileSync(file, 'utf8'); const h = JSON.parse(saved);
    for (const f of [A, O]) h.files[f] = { ...h.files[f], ms: f === A ? 9e6 : 0, msRuns: f === A ? [9e6, 9e6, 9e6] : [0, 0, 0] };
    fs.writeFileSync(file, JSON.stringify(h)); expect(predictMemMb(key, { env })).not.toBe(before); expect(predictMemMb(key, { env })).toBe(2);
    const plan = await p.plan(); expect(statuses(plan)).toEqual(statuses(plain));
    const { body } = await p.json(['run', '--changed']); expect([body.verdict, body.selection.gateOpen]).toEqual(['PASS', true]); expect(body.batchDetail.reduce((n, b) => n + b.files, 0)).toBe(1); // the slow one still ran
    fs.writeFileSync(file, saved);
  }, 120_000);
});
