// b48 lane 5: one test selection through the installed batch runner of 5.2.83 and of this candidate.
// Timing claims come only from docs/release/evidence/v5-b48-l5-suite-ab.json: raw samples of interleaved runs, judged here against
// expectations that were committed before those runs. What the runner itself does is proven live in l5-batch-scope.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, readJson } from './l5-installed.js';
import { batchExtra } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { summarize } from './l5-suite-ab.mjs';

const DIR = path.join(REPO, 'docs/release/evidence');
const EXPECTED = readJson(path.join(DIR, 'v5-b48-l5-suite-ab-expected.json'));
const E = readJson(path.join(DIR, 'v5-b48-l5-suite-ab.json'));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const CONTROL = 'tests/core/l5Control.test.js';
const verdicts = (samples) => {
  const s = summarize(samples, 'published'); const { published: p, candidate: c, candidate4: c4 } = s.arms;
  const main = samples.filter((x) => !x.control);
  return {
    work: main.every((x) => x.executed === x.distinct * (x.arm === 'published' ? x.batches : 1)) && main.some((x) => x.batches > 1),
    outcome: s.sameOutcomes,
    time: c.wallMs < p.wallMs && c.fasterRounds > s.rounds / 2,
    memory: c.treePeakMb <= p.treePeakMb * 1.1,
    workers: c4.wallMs < c.wallMs && c4.treePeakMb > c.treePeakMb,
    control: s.control.length === 3 && s.control.every(([, v, code, ids]) => v === 'FAIL' && code === 1 && ids.length === 1 && ids[0].startsWith(`${CONTROL} > `)),
  };
};
const edit = (match, change) => E.samples.map((s) => (match(s) ? { ...s, ...change(s) } : s));
const other = { published: 'candidate', candidate: 'published', candidate4: 'candidate4' };

// The rule as it was measured (its hash is in the record). The shipped rule was rewritten later for `::` and `file:line` names; the numbers
// speak only for the measured command, `run ... -- <file names>`, so what has to hold is that both hand each batch the same arguments there.
const MEASURED_RULE = `function batchExtra(extra = []) {
  const first = extra.findIndex((a) => a.startsWith('-'));
  const paths = first < 0 ? extra : extra.slice(0, first);
  return [...paths.filter((p) => p.includes('::') || /:\\d+$/.test(p)), ...(first < 0 ? [] : extra.slice(first))];
}`;
function measuredRuleStillHolds() {
  expect(sha(MEASURED_RULE)).toBe(E.rule.sha256);
  const measured = new Function(`return ${MEASURED_RULE}`)(); // eslint-disable-line no-new-func
  const names = ['tests/a.test.js', 'tests/trace/b48/b.test.js', 'src/c.test.mjs'];
  for (const n of [0, 1, 2, 3]) { expect(batchExtra(names.slice(0, n))).toEqual(measured(names.slice(0, n))); expect(batchExtra(names.slice(0, n))).toEqual([]); }
}

describe('b48 l5: the recorded suite comparison', () => {
  it('V5-13:201 V5-13:214 V5-13:401 V5-15:201 V5-16:201 V5-16:401 V5-16:410 the expectations were committed before the first sample, and each one is judged by a rule that can fail', () => {
    expect(Date.parse(E.record.expectations.at)).toBeLessThan(Date.parse(E.record.firstSample));
    expect(E.samples[0].startedAt).toBe(E.record.firstSample);
    expect(EXPECTED.expectations.map((x) => x.id)).toEqual(Object.keys(E.verdicts));
    expect(verdicts(E.samples)).toEqual(E.verdicts);
    expect(E.verdicts).toMatchObject({ work: true, outcome: true, time: true, control: true });
    expect(EXPECTED.current).toMatch(/In 5\.2\.83 every batch repeated the whole selection/); expect(EXPECTED.expectations[0].text).toMatch(/published executes every selected case once per batch/);
    // the plan and the prediction decide nothing: without the executed cases read back from the batch reports no expectation about the work holds
    expect(verdicts(E.samples.map(({ executed, distinct, outcomes, ...s }) => ({ ...s, outcomes: s.round })))).toMatchObject({ work: false, outcome: false });
    const swapped = E.samples.map((s) => ({ ...s, arm: other[s.arm] }));
    expect(verdicts(swapped)).toMatchObject({ work: false, time: false });
    expect(verdicts(edit((s) => s.arm === 'candidate' && s.round === 0, () => ({ outcomes: 'x' }))).outcome).toBe(false);
    expect(verdicts(edit((s) => s.arm === 'candidate', (s) => ({ treePeakMb: s.treePeakMb * 3 }))).memory).toBe(false);
    expect(verdicts(edit((s) => s.control && s.arm === 'candidate', () => ({ verdict: 'PASS', exitCode: 0, failedIds: [] }))).control).toBe(false);
  });

  it('V5-13:028 V5-13:402 V5-15:224 V5-15:287 V5-16:303 same files, same cases, same results in every arm; only the repetition is gone', () => {
    const main = E.samples.filter((s) => !s.control);
    expect(main).toHaveLength(15); expect(new Set(main.map((s) => `${s.distinct} ${s.outcomes}`)).size).toBe(1);
    expect(main.map((s) => s.batches)).toEqual(main.map((s) => (s.workers === 1 ? 4 : 1))); // with four workers the selection fits one batch
    expect(E.workload.files).toHaveLength(24); expect(E.workload.files).toContain(CONTROL);
    const { distinct, batches } = main[0]; expect(E.summary.arms.published.executed).toEqual([distinct * batches]);
    expect(E.summary.arms.candidate.executed).toEqual([distinct]); expect(E.summary.arms.candidate4.executed).toEqual([distinct]);
    expect(main.every((s) => s.counts.skipped >= 1 && s.counts.failed === 0)).toBe(true); // the skipped case stays reported as skipped
  });

  it('V5-13:205 V5-13:345 V5-13:403 V5-13:456 V5-15:389 V5-16:412 elapsed time, processes, memory and package size of both arms under one setup', () => {
    expect(E.summary).toEqual(summarize(E.samples, 'published'));
    expect(E.workersSummary).toEqual(summarize(E.samples.filter((s) => s.arm !== 'published'), 'candidate'));
    expect(E.sameSources).toMatchObject({ tests: true, src: true, templateProject: true }); expect(E.host.node).toMatch(/^v\d/);
    // interleaved: every round holds each arm once and the order rotates
    const order = E.samples.map((s) => s.arm); for (let r = 0; r * 3 < order.length; r += 1) { expect(new Set(order.slice(r * 3, r * 3 + 3)).size).toBe(3); if (r) expect(order[r * 3]).not.toBe(order[r * 3 - 3]); }
    expect(E.samples.every((s) => Number.isFinite(s.load) && s.treePeakMb > 0)).toBe(true);
    for (const a of ['published', 'candidate', 'candidate4']) expect(E.processes[a]).toBeGreaterThan(0);
    expect(E.arms.published.tarball.bytes).toBeGreaterThan(0); expect(E.arms.candidate.tarball.bytes).toBeGreaterThan(0);
    expect(E.arms.published.installedAdapter).not.toBe(E.arms.candidate.installedAdapter); expect(E.arms.candidate4.installedAdapter).toBe(E.arms.candidate.installedAdapter);
    measuredRuleStillHolds();
    const doc = fs.readFileSync(path.join(REPO, 'docs/release/v5-speed.md'), 'utf8');
    for (const a of ['published', 'candidate', 'candidate4']) { const m = E.summary.arms[a]; expect(doc).toContain(`| ${a} | ${m.executed[0]} | ${m.wallMs} ms | ${m.treePeakMb} MB | ${E.processes[a]} |`); }
  });

  it('V5-13:155 V5-15:216 V5-16:216 V5-15:426 V5-13:418 V5-16:418 the choice follows the numbers, with its assumptions and what stays open', () => {
    const { published: p, candidate: c, candidate4: c4 } = E.summary.arms; const gain = 1 - c4.wallMs / c.wallMs;
    expect(c.executed[0]).toBeLessThan(p.executed[0]); expect(c.wallMs).toBeLessThan(p.wallMs);
    // the committed rule for the worker count: a gain under 20% would have kept one worker as the better choice; the measured gain is larger and costs memory
    expect(EXPECTED.expectations.find((x) => x.id === 'workers').text).toContain('under 20%'); expect(gain).toBeGreaterThan(0.2); expect(c4.treePeakMb).toBeGreaterThan(c.treePeakMb);
    const doc = fs.readFileSync(path.join(REPO, 'docs/release/v5-speed.md'), 'utf8').replace(/\s+/g, ' ');
    expect(doc).toContain(`four workers took ${Math.round(gain * 100)}% less time than one and ${Math.round((c4.treePeakMb / c.treePeakMb - 1) * 100)}% more memory`);
    for (const a of E.assumptions) expect(doc).toContain(a);
    expect(E.assumptions.join(' ')).toMatch(/warm compile cache; a cold start was not compared.*fits one batch has none/);
    const status = (item) => { const [w, id] = item.split(':'); return readJson(path.join(REPO, `docs/release/v5-trace/${w}.json`)).requirements.find((r) => r.id === id).status; };
    for (const l of E.links) { expect(status(l.item)).toBeTruthy(); expect(l.by.every((b) => verdicts(E.samples)[b])).toBe(true); }
    expect(E.open.map((o) => o.item)).toEqual(['V5-13:202', 'V5-16:405', 'V5-13:341']); for (const o of E.open) { expect(o.needs).toMatch(/suite/); expect(doc).toContain(o.needs); }
  });

  it('V5-15:021 V5-15:500 V5-15:083 V5-15:204 V5-16:107 a small change in the existing adapter came first; the wider comparison followed', () => {
    const { fix, expectations, diff, firstSample } = E.record;
    const at = [fix.at, expectations.at, firstSample].map(Date.parse); expect(at).toEqual([...at].sort((a, b) => a - b)); expect(expectations.parent).toBe(fix.commit); // the fix is the commit right before the expectations
    const code = diff.filter((d) => !d.file.startsWith('tests/') && !d.file.startsWith('docs/')); expect(code.map((d) => d.file.replace('template_project/', ''))).toContain('.claude/ukit/index/test-batches-adapters.mjs');
    expect(new Set(code.map((d) => path.basename(d.file)))).toEqual(new Set(['test-batches-adapters.mjs'])); // no new module and no native code
    for (const d of code) expect(d.add + d.del).toBeLessThan(40);
    expect(diff.map((d) => d.file)).toContain('tests/trace/b48/l5-batch-scope.test.js'); // the fix carried its own live check
    // the checkout is bound by content: the measured rule and the shipped one hand every batch the same arguments for this workload, and the baseline does not
    measuredRuleStillHolds(); expect(E.arms.published.installedAdapter).not.toBe(E.arms.candidate.installedAdapter);
    expect(EXPECTED.arms.candidate4).toContain('--workers 4'); // the broader option, measured on top of the fix and not in place of it
  });
});
