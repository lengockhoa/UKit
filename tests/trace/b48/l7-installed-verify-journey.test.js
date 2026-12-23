// @test-size large
// V5-10 one long owner task from the first prompt to closure: this tree is packed, installed into an isolated prefix/HOME and
// driven through the hook commands of the installed settings and its `ukit mission` CLI. The agent and Codex are played by the
// script (controlled replay); the checks, the job process, the git tree and the stored records are real.
// The baseline is the same drive of the published 5.2.83 (scripts/e2e/v5-verify-journey-installed.mjs --spec @ngockhoale/ukit@5.2.83).
// Plan: 14 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installSpec } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { driveVerifyJourney, EXPECTED, MASTER, STEER } from '../../../scripts/e2e/v5-verify-journey-installed.mjs';

const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-verify-journey-baseline-5.2.83.json'), 'utf8'));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const CHECKS = ['open-first', 'worker-claim', 'after-failed-check', 'partial', 'closed', 'closed-again', 'after-steer', 'after-edit', 'final'];
let work; let inst; let at; let ms;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-vj-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  inst = installSpec({ spec: path.join(work, meta.filename), work });
  ({ rows: at, ms } = await driveVerifyJourney(inst));
}, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const open = (id) => at[id].open.map((x) => x[0]);

describe('installed verification journey', () => {
  it('V5-10:440 the closure decision comes from the installed copy of this candidate, not from the checkout', () => {
    expect(inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    expect(inst.version).toBe(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version);
    const rel = '.claude/ukit/runtime/mission/closure.mjs';
    expect(sha(path.join(inst.project, rel))).toBe(sha(path.join(PACKAGE_ROOT, 'template_project', rel)));
    expect(sha(path.join(inst.root, 'src/cli/commands/mission.js'))).toBe(sha(path.join(PACKAGE_ROOT, 'src/cli/commands/mission.js')));
  });

  it('V5-10:438 every outcome written down before the first step is the outcome observed', () => {
    expect(at.expected).toEqual(EXPECTED);
    expect({ openFirst: at['open-first'].verdict, failedCheckExit: at['failed-check'].exit, partial: at.partial.verdict, closed: at.closed.verdict, afterSteer: at['after-steer'].verdict, afterEdit: at['after-edit'].verdict, final: at.final.verdict }).toEqual(EXPECTED);
    // what already worked keeps working: the requirements accepted first are still satisfied at the end
    expect(at.final.open).toEqual([]);
    expect(at.steer.requirements.slice(0, at.entry.requirements.length).map((r) => r.text)).toEqual(at.entry.requirements.map((r) => r.text));
  });

  it('V5-10:241 every recorded requirement is a literal part of the owner text and each open one is named by the installed check', () => {
    expect(at.entry.requirements.every((r) => r.inMaster && r.prompt === 'P-1')).toBe(true);
    for (const part of ['quoted comma defect', 'empty line', 'function name split', 'LIMIT_B7Q', 'Do not publish']) expect(at.entry.requirements.filter((r) => r.text.includes(part))).toHaveLength(1);
    // all but the pure prohibition need a proof of their own
    expect(open('open-first')).toEqual(at.entry.requirements.map((r) => r.id).filter((id) => id !== at.ids.publish));
    const appendix = JSON.parse(at['recall-appendix'].out);
    expect(MASTER.slice(appendix.span.start, appendix.span.end)).toContain('LIMIT_B7Q with the value 4096');
  });

  it('V5-10:423 a worker that says "every test passes" proves nothing; the failing check it names is run and refused', () => {
    expect(at.worker.context).toContain('T-1 r1 applicable requirement excerpts');
    expect(open('worker-claim')).toEqual(open('open-first'));
    expect(at['failed-check']).toMatchObject({ exit: 1, actual: 1, out: expect.stringContaining('no evidence recorded') });
    expect(at['no-such-check']).toMatchObject({ exit: 1, out: expect.stringContaining('no evidence recorded') });
    expect(open('after-failed-check')).toEqual(open('open-first'));
    expect(at['stop-open'].blocked.join()).toContain('verification-evidence');
  });

  it('V5-10:082 a job whose end was never reported is settled by asking the operating system for its own process', () => {
    expect(at['job-running'].out).toMatch(/job j1 running pid=\d+ liveness=alive/);
    expect(at['job-after-loss'].out).toMatch(/job j1 running pid=\d+ liveness=dead -> settled failed/);
    expect(at['job-status-after-loss'].out).toMatch(/job j1 failed pid=\d+ liveness=ended/);
    const pid = (id) => /pid=(\d+)/.exec(at[id].out)[1];
    expect(new Set(['job-running', 'job-after-loss', 'job-status-after-loss'].map(pid)).size).toBe(1);
  });

  it('V5-10:230 after an interruption the next session gets the same task, what is still open and how to read the rest', () => {
    expect(at.resume).toMatchObject({ sameMission: true, missions: 1 });
    expect(at.resume.context).toContain('open job j1');
    expect(at.resume.context).toMatch(/ACTIVE REQUIREMENTS \(\d+, showing \d+; the full text: ukit mission raw P-1\)/); // a shortened list says so
    expect(at.resume.context).toContain('ukit mission recall');
    expect(JSON.parse(at['recall-appendix'].out).text).toContain('LIMIT_B7Q'); // the requirement below the cut is still there
    // the open verdict names the exact prerequisite, one line per requirement
    expect(at.partial.open.every(([, why]) => why === 'no verified AC evidence')).toBe(true);
    expect(open('partial')).toContain(at.ids.appendix);
  });

  it('V5-10:224 checks, an independent look and the continuation of one task end in one closure', () => {
    expect(['check-quoted', 'check-empty', 'check-name'].map((id) => at[id].exit)).toEqual([0, 0, 0]);
    expect(open('partial')).toEqual(open('open-first').filter((id) => ![at.ids.quoted, at.ids.empty, at.ids.name].includes(id)));
    expect(at['check-rest']).toMatchObject({ exit: 0, actual: 0, runs: 1 });
    expect(at.review).toEqual({ exit: 0, original: true, diff: true, effects: [] });
    expect(at.closed).toMatchObject({ exit: 0, open: [] });
    expect(at['stop-closed'].blocked).toEqual([]);
    expect(at['status-closed'].out).toContain('mission complete: yes');
  });

  it('V5-10:236 the evidence behind the closure names the run, the session and the candidate that produced it', () => {
    const { ac, status, evidence } = at.candidate.proof; const last = evidence.at(-1);
    expect(status).toBe('verified');
    expect(last).toMatchObject({ kind: 'test', ref: 'npm test', reqId: at.ids.appendix, status: 'passed', runBound: { exitCode: 0, via: 'run' }, producer: { engine: 'claude-code' } });
    const run = at.candidate.runs.find((r) => r.expected.some((e) => e.ac === ac) && r.observed.sha256 === last.runBound.sha256);
    expect(run).toMatchObject({ status: 'passed', candidate: last.candidate, producer: { session: last.producer.session }, sessionKey: 'owner-1' });
    // the advisor and the worker added no evidence of their own
    expect(new Set(at.candidate.runs.map((r) => r.producer.session)).size).toBe(1);
  });

  it('V5-10:299 a failed and a passed run each keep their candidate, platform, input and end', () => {
    const [failed, missing, ...passed] = at.candidate.runs;
    for (const r of at.candidate.runs) {
      expect(r).toMatchObject({ env: { platform: process.platform, arch: process.arch }, candidate: { head: expect.stringMatching(/^[0-9a-f]{40}$/) }, observed: { timedOut: false } });
      expect(r.observed.durationMs).toBeGreaterThan(0);
    }
    expect([failed.status, failed.observed.exitCode, failed.command]).toEqual(['failed', 1, 'npm test']);
    expect([missing.status, missing.command]).toEqual(['failed', 'npm run missing-check']);
    expect(passed.map((r) => [r.status, r.observed.exitCode])).toEqual(passed.map(() => ['passed', 0]));
    expect(failed.candidate.dirtySha).not.toBe(passed[0].candidate.dirtySha); // same command, other source
  });

  it('V5-10:280 one command proves many requirements with one run, and asking again runs nothing', () => {
    // intended: failing, missing, three single checks, one for the rest, one after the change
    expect(at.candidate.runs).toHaveLength(7);
    expect(at.repeat).toEqual({ runsBefore: 6, runsAfter: 6 });
    expect(at['closed-again'].out).toBe(at.closed.out);
    expect(at.candidate.runs[5].expected.map((e) => e.ac)).toHaveLength(open('open-first').length);
  });

  it('V5-10:233 a changed condition reopens only what it adds; a changed source makes every older proof stale', () => {
    const added = at.steer.requirements.filter((r) => r.prompt === 'P-2');
    expect(added.map((r) => STEER.includes(r.text))).toEqual([true]);
    expect(open('after-steer')).toEqual([added[0].id]);
    expect(at['after-edit'].actual).toBe(0); // the code is right, but nobody has shown it on this source
    expect(at['after-edit'].open.filter(([, why]) => why === 'stale evidence (candidate-changed)').map(([id]) => id)).toEqual(open('open-first'));
    expect(at['final-check']).toMatchObject({ exit: 0, actual: 0 });
    expect(at.final).toMatchObject({ exit: 0, verdict: 'closable' });
  });

  it('V5-10:439 the finished task closes nothing in another project of the same installation', () => {
    expect(at.other).toEqual({ exit: 1, verdict: 'not-closable', missions: 1, shared: false });
  });

  it('V5-10:457 the published 5.2.83 did the same work with the same decisions; only the worker excerpt is new', () => {
    expect(base.version).toBe('5.2.83');
    for (const id of CHECKS) expect([id, base.rows[id].verdict, base.rows[id].open]).toEqual([id, at[id].verdict, at[id].open]);
    expect(base.rows.candidate.runs.map((r) => [r.command, r.status])).toEqual(at.candidate.runs.map((r) => [r.command, r.status]));
    expect([base.rows.candidate.src, base.rows.entry.sha]).toEqual([at.candidate.src, at.entry.sha]);
    expect(base.rows.worker.context).toBe('');
  });

  it('V5-10:456 the time of each closure check, the text it adds and the repeated runs are measured on both versions', () => {
    for (const m of [ms, base.ms]) for (const id of CHECKS) expect(m[id]).toBeGreaterThan(0);
    // One line is new since 5.2.83: the restriction the count leaves out ("Do not publish") is now named instead of missing.
    const limit = /\n\[UKit\] {3}restriction, no proof of its own: R-5 \(P-1\); its text: ukit mission detail R-5$/;
    const text = (rows) => CHECKS.reduce((n, id) => n + rows[id].out.replace(limit, '').length, 0);
    expect(at.closed.out).toMatch(limit);
    expect(text(at)).toBeLessThanOrEqual(text(base.rows));
    expect(at.closed.out.length).toBeLessThan(200);
    expect(at.repeat).toEqual(base.rows.repeat);
  });
});
