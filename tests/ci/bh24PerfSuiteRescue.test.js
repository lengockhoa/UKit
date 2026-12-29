// A part of the whole-suite run that GitHub finds no machine for is started again alone. Simulated: no git, gh or network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { follow, partNames, pickPart, readParts, starved, summarize, workflowText } from '../../.github/ci/full-suite/suite.mjs';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

const names = ['linux1', 'mac1', 'mac2'];
const job = (name, status, conclusion = status === 'completed' ? 'success' : null) => ({ name, status, conclusion, steps: conclusion === 'cancelled' ? [] : [{}] });
// runs: run id -> (minute) -> {status, jobs}
const sim = async (runs, more = {}) => {
  let minute = 0; const calls = { rescue: [], cancel: [], rerun: [] };
  const result = await follow({
    names, id: 1, log: () => {}, now: () => minute * 60_000,
    pause: async () => { minute += 1; if (minute > 60) throw new Error('never ended'); },
    view: async (id) => runs[id](minute),
    startRescue: async (parts) => { calls.rescue.push({ minute, parts }); return 2; },
    cancel: async (id) => { calls.cancel.push(id); },
    rerun: async (id) => { calls.rerun.push(id); },
    ...more,
  });
  return { calls, done: result.map((r) => [...r.done].sort()), minute };
};
const lostMac = () => ({ status: 'in_progress', jobs: [job('linux1', 'completed'), job('mac1', 'completed'), job('mac2', 'queued')] });

describe('a part without a machine', () => {
  it('is one that still waits while the run has other parts on machines', () => {
    expect(starved(lostMac().jobs)).toEqual(['mac2']);
    expect(starved(names.map((n) => job(n, 'queued')))).toEqual([]);
    expect(starved(names.map((n) => job(n, 'in_progress')))).toEqual([]);
  });

  it('starts alone on a second run after the limit, once, and the first run is then cancelled', async () => {
    const out = await sim({ 1: lostMac, 2: (m) => ({ status: m < 9 ? 'in_progress' : 'completed', jobs: [job('mac2', m < 9 ? 'in_progress' : 'completed')] }) });
    expect(out.calls.rescue).toEqual([{ minute: 4, parts: ['mac2'] }]);
    expect(out.calls.cancel).toEqual([1]);
    expect(out.done).toEqual([['linux1', 'mac1'], ['mac2']]);
  });

  it('is not started again before the limit, and a late machine for the first run ends the second one', async () => {
    const early = await sim({ 1: (m) => (m < 3 ? lostMac() : { status: 'completed', jobs: names.map((n) => job(n, 'completed')) }) });
    expect(early.calls).toEqual({ rescue: [], cancel: [], rerun: [] });
    const late = await sim({ 1: (m) => (m < 6 ? lostMac() : { status: 'completed', jobs: names.map((n) => job(n, 'completed')) }), 2: () => ({ status: 'queued', jobs: [job('mac2', 'queued')] }) });
    expect(late.calls).toMatchObject({ cancel: [2], rerun: [] });
    expect(late.done).toEqual([names, []]);
  });

  it('asks the first run again when neither run got a machine, and gives up after three times', async () => {
    const gone = { status: 'completed', jobs: [job('linux1', 'completed'), job('mac1', 'completed'), job('mac2', 'completed', 'cancelled')] };
    const out = await sim({ 1: (m) => (m < 16 ? lostMac() : gone), 2: (m) => (m < 16 ? { status: 'queued', jobs: [job('mac2', 'queued')] } : { status: 'completed', jobs: [job('mac2', 'completed', 'cancelled')] }) });
    expect(out.calls.rerun).toEqual([1, 1, 1]);
    expect(out.done.flat()).not.toContain('mac2');
  });

  it('keeps waiting for the first run when the second cannot be started', async () => {
    const out = await sim({ 1: (m) => (m < 8 ? lostMac() : { status: 'completed', jobs: names.map((n) => job(n, 'completed')) }) }, { startRescue: async () => { throw new Error('refused'); } });
    expect(out.done).toEqual([names]);
    expect(out.minute).toBe(8);
  });
});

describe('results of two runs', () => {
  const report = (status) => ({ testResults: [{ name: 'a.test.js', status, assertionResults: [{ status, fullName: 'works' }] }] });
  const result = (status, exit = status === 'passed' ? 0 : 1) => ({ part: 'mac2', inventory: ['a.test.js'], files: ['a.test.js'], report: report(status), exit });

  it('counts a part once and never lets a pass hide a failure', () => {
    expect(pickPart(result('passed'), [result('failed')]).exit).toBe(1);
    expect(pickPart(result('failed'), [result('passed')]).exit).toBe(1);
    expect(pickPart({ part: 'mac2', report: null }, [result('passed')], true).report).toBeTruthy();
    expect(summarize(['mac2'], [pickPart(result('passed'), [result('passed')])])).toMatchObject({ verdict: 'PASS', passed: 1 });
  });

  it('reads each part from the run that finished it, and a part no run finished is missing', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-suite-'));
    roots.push(out);
    const write = (dir, part, value) => {
      fs.mkdirSync(path.join(out, dir, part), { recursive: true });
      fs.writeFileSync(path.join(out, dir, part, 'plan.json'), JSON.stringify({ part, inventory: ['a.test.js'], files: ['a.test.js'] }));
      if (value) { fs.writeFileSync(path.join(out, dir, part, 'report.json'), JSON.stringify(report(value))); fs.writeFileSync(path.join(out, dir, part, 'exit.json'), '0'); }
    };
    write('', 'mac2'); // cancelled on the way: a plan and no report
    write('rescue', 'mac2', 'passed');
    fs.writeFileSync(path.join(out, 'runs.json'), JSON.stringify([{ dir: '', done: [] }, { dir: 'rescue', done: ['mac2'] }].map((r, i) => (i ? r : { ...r, never: ['mac2'] }))));
    const [mac2, mac3] = readParts(out, ['mac2', 'mac3']);
    expect(mac2.report.testResults).toHaveLength(1);
    expect(summarize(['mac2', 'mac3'], [mac2, mac3])).toMatchObject({ verdict: 'INCOMPLETE', problems: ['mac3: no result'] });
  });

  it('asks the second run for the lost part with the same split of files', () => {
    const template = fs.readFileSync(new URL('../../.github/ci/full-suite/workflow.yml', import.meta.url), 'utf8');
    const text = workflowText(template, 14, 4, ['mac2']);
    expect(text).toContain('part: [mac2]');
    expect(text).toContain('exec ${{ matrix.part }} 14 4 ');
    expect(partNames(14, 4)).toContain('mac2');
  });
});

// The second run may only stand in for a part that provably never had a machine in the first one.
describe('a part that had a machine in the first run', () => {
  const inventory = ['a.test.js'];
  const passing = { testResults: [{ name: 'a.test.js', status: 'passed', assertionResults: [{ status: 'passed', fullName: 'works' }] }] };
  const write = (out, dir, { report, exit }) => {
    const at = path.join(out, dir, 'mac2');
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'plan.json'), JSON.stringify({ part: 'mac2', inventory, files: inventory }));
    if (report) fs.writeFileSync(path.join(at, 'report.json'), JSON.stringify(report));
    fs.writeFileSync(path.join(at, 'exit.json'), JSON.stringify(exit));
  };
  const others = (status) => [job('linux1', 'completed'), job('mac1', 'completed'), status];
  const failedJob = others(job('mac2', 'completed', 'failure'));
  const over = (status, jobs) => ({ status, jobs });
  const passedSecond = (from) => (m) => over(m < from ? 'in_progress' : 'completed', [job('mac2', m < from ? 'in_progress' : 'completed')]);

  // what `run` does with the result of `follow`: runs.json, the downloaded folders, then the verdict
  const verdict = async (runs, { first = null, never } = {}) => {
    let minute = 0; let cancelled = false;
    const result = await follow({
      names, id: 1, log: () => {}, now: () => minute * 60_000,
      pause: async () => { minute += 1; if (minute > 60) throw new Error('never ended'); },
      view: async (id) => runs[id](minute, cancelled),
      startRescue: async () => 2, cancel: async (id) => { if (id === 1) cancelled = true; }, rerun: async () => {},
    });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-suite-'));
    roots.push(out);
    if (first) write(out, '', first);
    write(out, 'rescue', { report: passing, exit: 0 });
    fs.writeFileSync(path.join(out, 'runs.json'), JSON.stringify(result.map((r, i) => ({ dir: i ? 'rescue' : '', id: r.id, done: [...r.done], never: never ?? r.never ?? [] }))));
    return { never: result[0].never, ...summarize(['mac2'], readParts(out, ['mac2'])) };
  };

  it('stays INCOMPLETE when it crashed after the second run had passed it', async () => {
    const late = (m) => (m < 7 ? over('in_progress', others(job('mac2', m < 5 ? 'queued' : 'in_progress'))) : over('completed', failedJob));
    expect(await verdict({ 1: late, 2: passedSecond(5) }, { first: { exit: 1 } })).toMatchObject({ verdict: 'INCOMPLETE', never: [] });
  });

  it('stays INCOMPLETE when it crashed before the second run passed it', async () => {
    const early = (m) => over(m < 9 ? 'in_progress' : 'completed', m < 5 ? others(job('mac2', 'queued')) : failedJob);
    expect(await verdict({ 1: early, 2: passedSecond(8) }, { first: { exit: 1 } })).toMatchObject({ verdict: 'INCOMPLETE', never: [] });
  });

  it('stays INCOMPLETE when its results could not be downloaded', async () => {
    const late = (m) => (m < 8 ? over('in_progress', others(job('mac2', m < 5 ? 'queued' : 'in_progress'))) : over('completed', others(job('mac2', 'completed'))));
    expect(await verdict({ 1: late, 2: passedSecond(5) })).toMatchObject({ verdict: 'INCOMPLETE', never: [] });
  });

  it('stays INCOMPLETE when the machine arrived just before the cancel', async () => {
    const raced = (m, cancelled) => (cancelled ? over('completed', others({ name: 'mac2', status: 'completed', conclusion: 'cancelled', steps: [{}] })) : lostMac());
    expect(await verdict({ 1: raced, 2: passedSecond(5) })).toMatchObject({ verdict: 'INCOMPLETE', never: [] });
  });

  it('is replaced by the second run only when it never had one', async () => {
    const never = (m, cancelled) => (cancelled ? over('completed', others(job('mac2', 'completed', 'cancelled'))) : lostMac());
    expect(await verdict({ 1: never, 2: passedSecond(5) })).toMatchObject({ verdict: 'PASS', never: ['mac2'] });
  });
});
