// Part 2 section 19: the report a user gets from the shipped `run --changed`. Every line is produced by the CLI on a real
// project; the cases then break the fact behind a line and require the line to change.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo } from './l2-project.mjs';

const line = (text, label) => { const m = new RegExp(`^${label}: (.*)$`, 'm').exec(text ?? ''); return m ? m[1] : null; };

describe('UVE part 2: verification report', () => {
  let p; let first; let json; let failed; let planOnly; let wrong; let stale; let explained;
  const dep = (v) => p.write('node_modules/left-lib/package.json', JSON.stringify({ name: 'left-lib', version: v }));
  const run = async (args = ['run', '--changed']) => { const r = await p.cli(args); return { json: r.json, text: r.json?.uvePlanText ?? '' }; };
  // a real `npm pack` of the project, offline
  const pack = () => `.ukit/${JSON.parse(execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', p.abs('.ukit')], { cwd: p.root, env: p.env, encoding: 'utf8', shell: process.platform === 'win32' }))[0].filename}`;

  beforeAll(async () => {
    p = await makeRepo();
    dep('1.2.3');
    planOnly = await run(['plan', '--changed']);
    first = await run();
    await p.edit('src/ui/title.js', 'export const title = (s) => String(s).toUpperCase();\n');
    json = (await p.cli(['plan', '--changed'])).json;
    const candidate = json.plan.candidate;
    p.write('.ukit/review.json', JSON.stringify({ candidate, verdict: 'APPROVED', reviewer: 'code-reviewer' }));
    p.write('.ukit/old-review.json', JSON.stringify({ candidate: 'uve-other', verdict: 'APPROVED', reviewer: 'code-reviewer' }));
    const tgz = pack();
    const t0 = Date.now();
    explained = await run(['run', '--changed', '--review', '.ukit/review.json', '--artifact', tgz]);
    explained.wallMs = Date.now() - t0;
    await p.edit('src/ui/title.js', 'export const title = (s) => String(s).toLowerCase();\n');
    dep('1.2.4');
    failed = await run(['run', '--changed', '--review', '.ukit/old-review.json', '--artifact', tgz]);
    wrong = failed.text; stale = failed.text;
  }, 300_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L406 names the candidate, and another tree gets another name', () => {
    expect(line(first.text, 'Verification candidate')).toMatch(/\S+/);
    expect(line(first.text, 'Verification candidate')).not.toBe(line(explained.text, 'Verification candidate'));
    // the same file edited twice: only its content tells the two apart, and the same content keeps its name
    expect(line(failed.text, 'Verification candidate')).not.toBe(line(explained.text, 'Verification candidate'));
    expect(line(explained.text, 'Verification candidate').split(' ')[0]).toBe(json.plan.candidate);
  });
  it.each([
    ['total', 'Discovered tests', (r) => r.json.plan.universe],
    ['fresh', 'Required fresh execution', (r) => r.json.plan.counts.required + r.json.plan.counts.executed],
    ['reused', 'Valid reusable evidence', (r) => r.json.plan.counts.cached],
    ['unaffected', 'Proven unaffected', (r) => r.json.plan.counts.unaffected],
  ])('%s reports "%s" equal to the plan it was computed from', (_id, label, want) => {
    expect(Number(/[\d,]+/.exec(line(explained.text, label))[0].replace(/,/g, ''))).toBe(want(explained));
  });
  it('UVE-P2:L411 reports no unknown file because every file it cannot judge is counted as required', () => {
    expect(line(first.text, 'Unknown')).toBe('0 (unprovable files are counted as required)');
    expect(first.json.plan.authority).toBe('conservative-fallback'); // nothing could be proven on the first run
    expect(line(first.text, 'Required fresh execution')).toBe(String(first.json.plan.universe));
  });
  it('UVE-P2:L412 counts the failed test, and zero when none failed', () => {
    expect(line(explained.text, 'Failed')).toBe('0');
    expect(line(failed.text, 'Failed')).toBe('1');
    expect(line(planOnly.text, 'Failed')).toBe('not run');
  });
  it('UVE-P2:L413 verifies the source snapshot only after a run', () => {
    expect(line(explained.text, 'Source snapshot')).toMatch(/^VERIFIED/);
    expect(line(planOnly.text, 'Source snapshot')).toMatch(/^not checked/);
  });
  it('UVE-P2:L414 checks installed packages against the manifest', () => {
    expect(line(explained.text, 'Dependency integrity')).toMatch(/^VERIFIED/);
    expect(line(wrong, 'Dependency integrity')).toBe('MISMATCH (left-lib is 1.2.4, manifest pins 1.2.3)');
  });
  it('UVE-P2:L415 says VERIFIED only when every skip has proof', () => {
    expect(line(explained.text, 'Selection evidence')).toMatch(/^VERIFIED/);
    expect(line(first.text, 'Selection evidence')).toMatch(/^CONSERVATIVE/);
  });
  it('UVE-P2:L416 reports the real verdict of the mandatory execution', () => {
    expect(line(explained.text, 'Mandatory execution')).toBe(`PASS (${explained.json.plan.universe} file(s) executed)`);
    expect(line(failed.text, 'Mandatory execution')).toMatch(/^FAIL/);
    expect(line(planOnly.text, 'Mandatory execution')).toMatch(/^not run/);
  });
  it('UVE-P2:L417 accepts a review of this candidate and refuses one of another candidate', () => {
    expect(line(explained.text, 'Independent review')).toBe('PASS (APPROVED by code-reviewer)');
    expect(line(stale, 'Independent review')).toMatch(/^STALE/);
    expect(line(first.text, 'Independent review')).toMatch(/^not recorded/);
  });
  it('UVE-P2:L418 compares the packed files with the tested tree and reports a mismatch', () => {
    expect(line(explained.text, 'Release artifact')).toEqual(expect.stringMatching(/^VERIFIED \(\d{2} packed file\(s\) equal this tree\)$/));
    expect(line(wrong, 'Release artifact')).toMatch(/^MISMATCH \(1 of \d{2} packed file\(s\) differ from this tree: src\/ui\/title\.js\)$/);
    expect(line(first.text, 'Release artifact')).toMatch(/^not checked/);
  });
  it('UVE-P2:L419 prints the measured elapsed time', () => {
    const s = Number(/^([\d.]+) s/.exec(line(explained.text, 'Elapsed'))[1]);
    expect(s).toBeGreaterThan(0);
    expect(s * 1000).toBeLessThanOrEqual(explained.wallMs + 60); // never more than the clock outside the process
    expect(s * 1000).toBeGreaterThan(explained.wallMs / 2);
  });
  it('UVE-P2:L420 takes the baseline from the last measured full run', () => {
    const rec = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/uve/full-run-baseline.json'), 'utf8'));
    expect(line(first.text, 'Previous baseline')).toBe('not measured');
    expect(line(explained.text, 'Previous baseline')).toMatch(new RegExp(`^[\\d.]+ s \\(full run of ${rec.files} file\\(s\\), \\d{4}-\\d\\d-\\d\\d\\)$`));
  });
  it('UVE-P2:L425 prints no saving when nothing was skipped or nothing was measured', () => {
    for (const r of [planOnly, first, explained, failed]) expect(line(r.text, 'Savings')).toBe('not measured');
  });
  it('UVE-P2:L424 keeps per-file detail out of the default report and prints it on request', async () => {
    expect(explained.text).not.toContain('tests/');
    expect(explained.text.split('\n').length).toBeLessThan(25);
    expect((await run(['plan', '--changed', '--explain'])).text).toMatch(/^ {2}(required|cached) tests\/title\.test\.js: /m);
  });
});
