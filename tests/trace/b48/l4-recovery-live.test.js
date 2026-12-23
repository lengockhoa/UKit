// V5-08 in real Claude Code sessions: reads the committed record of `scripts/e2e/v5-b48-recovery-journey.mjs --only live`, whose
// expectations were committed before the run. Light, no fixture. The controlled runs of the same steps are in v5-b48-l4-recovery-journey.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './l4-decision-drive.mjs';

const text = (f) => fs.readFileSync(path.join(REPO, 'docs/release/evidence', f), 'utf8'); const R = JSON.parse(text('v5-b48-l4-recovery-live.json')); const X = JSON.parse(text('v5-b48-l4-recovery-live-expectations.json')); const J = JSON.parse(text('v5-b48-l4-recovery-journey.json'));
const V = R.scenarios.live; const runs = (arm, mode) => V.interrupted.filter((x) => x.arm === arm && x.mode === mode); const kept = runs('cand', 'resume'); const cold = runs('cand', 'cold'); const [old] = runs('prev', 'resume');
const events = (s, kind) => s.events.filter((e) => e.kind === kind); const data = (e) => e.data; const items = (s) => s.closure.rows.filter(([id]) => s.reqs.some((r) => r.startsWith(`${id} `) && /Add mul|Prove the soak/.test(r))); const later = (x) => [x.second, x.third].filter(Boolean);

describe('V5-08 real interrupted sessions', () => {
  it('V5-08:021 V5-08:500 V5-08:001 a real session is killed while its registered test runs; the next one settles that job, runs the test again and finishes the same task', () => {
    expect(kept).toHaveLength(2);
    for (const x of kept) {
      expect(x.first).toMatchObject({ exit: null, signal: 'SIGKILL' }); expect([x.jobPidAlive, x.jobKilled, x.jobRecorded, x.goalRecorded]).toEqual([true, true, true, true]); expect(x.soakOutput).not.toContain('# pass'); const [job] = events(x.afterKill, 'goal.job'); expect(job.session).toBe(x.first.sessionId); expect(data(job)).toContain('"taskId":"soak"');
      expect(x.second.exit).toBe(0); expect(x.second.sessionId).not.toBe(x.first.sessionId); expect([x.afterSecond.mission, x.afterSecond.missions]).toEqual([x.afterKill.mission, 1]); expect(x.afterSecond.jobs.out).toContain(`started by session ${x.first.sessionId}`); expect(x.afterSecond.jobs.out).toMatch(/soak .*(failed|killed)/);
      const n = (s) => s.runs.filter((r) => r === 'soak').length; expect(n(x.afterKill)).toBe(1); expect(n(x.afterSecond)).toBeGreaterThan(1); expect(items(x.afterSecond).map((r) => r[1])).toEqual(['satisfied', 'satisfied']); expect(x.finalTest).toBe(0);
    }
  });

  it('V5-08:422 A02 through real sessions: the next session and the one after a real compaction hold the same mission, words, requirements and earlier proof', () => {
    for (const x of kept) {
      const first = x.afterKill.reqs.filter((r) => /^R-[123] /.test(r)); expect(first).toHaveLength(3); expect(x.compact.sessionId).toBe(x.second.sessionId); expect(x.compact.compact[0].trigger).toBe('manual'); expect(x.compact.compact[0].post_tokens).toBeLessThan(x.compact.compact[0].pre_tokens); expect(x.end.mission).toBe(x.afterKill.mission);
      for (const s of [x.afterSecond, x.end]) for (const r of first) expect(s.reqs).toContain(r);
      const proven = x.afterKill.closure.rows.filter((r) => r[1] === 'satisfied').map((r) => r[0]); expect(proven).toContain('R-2'); for (const s of [x.afterSecond, x.end]) for (const id of proven) expect(s.closure.rows).toContainEqual([id, 'satisfied']);
    }
  });
  it('V5-08:422 A16 A17 through real sessions: the lost job ends once, under its own goal and session, as failed; its unfinished run proves nothing and the soak item stays open until it is run again', () => {
    for (const x of kept) {
      const [job] = events(x.afterKill, 'goal.job'); const goal = data(job).match(/"goalId":"(G-[0-9a-f]+)"/)[1]; expect(x.afterKill.closure.rows).toContainEqual(['R-3', 'unverified']); expect(events(x.afterKill, 'goal.job.end')).toHaveLength(0);
      const ends = events(x.end, 'goal.job.end'); expect(ends).toHaveLength(1); expect(ends[0].session).toBe(x.first.sessionId); expect(data(ends[0])).toContain(`"goalId":"${goal}","taskId":"soak","status":"failed","endedBy":"${x.second.sessionId}"`); const native = events(x.end, 'job.end').filter((e) => data(e).includes('"bash-soak"')); expect(native.map((e) => JSON.parse(data(e)).outcome)).toEqual(['failure']); expect(x.afterSecond.closure.rows).toContainEqual(['R-3', 'satisfied']);
    }
  });
  it('V5-08:259 V5-08:388 V5-08:411 V5-08:434 V5-08:223 the live record says which steps a real host ran, apart from the controlled replay', () => {
    expect(Object.keys(R.scenarios)).toEqual(['live']); expect(R.boundaries.mode.live).toContain('real Claude Code sessions'); expect(R.boundaries.mode.controlled).toContain('the host events are written by this script');
    for (const x of V.interrupted) for (const s of [x.first, ...later(x)]) { expect(s.command).toMatch(/^claude -p /); expect(s.hostVersion).toMatch(/^2\.1\./); expect(s.sessionId).toMatch(/^[0-9a-f-]{36}$/); }
    for (const k of ['drives', 'resume', 'update']) expect(J.scenarios[k]).toBeTruthy(); expect(JSON.stringify([J.scenarios.drives, J.scenarios.resume, J.scenarios.update])).not.toContain('"hostVersion"');
  });
  it('V5-08:259 V5-08:253 the same task survives in the previous version too, and a session without its state starts another task', () => {
    expect(old.afterSecond.mission).toBe(old.afterKill.mission); expect(old.jobRecorded).toBe(false); expect(old.afterSecond.jobs.out).toContain('no goal jobs'); expect(cold).toHaveLength(2);
    for (const x of cold) { expect(x.afterSecond.mission).not.toBe(x.afterKill.mission); expect(events(x.afterSecond, 'goal.job')).toHaveLength(0); }
  });
  it('V5-08:411 V5-08:388 a real session in an updated project keeps the unfinished task, the owner setting and the owner permission, and gains no permission', () => {
    const u = V.updated; expect([u.from, u.to, u.project, u.exit, u.sameMission]).toEqual(['5.2.83', '5.2.84', '5.2.84', 0, true]); expect(u.ran).toEqual(['owner-tool mode=careful']); const [mine, other] = u.session.tools; expect([mine.error, mine.result]).toEqual([false, 'mode=careful']); expect([other.error, other.result]).toEqual([true, 'This command requires approval']); expect(u.session.command).toContain('--permission-mode default');
  });
  it('V5-08:253 V5-08:299 V5-08:428 V5-08:446 the record names candidate, comparator, host, inputs, command, expected and observed result and terminal status, and holds no private path', () => {
    expect(R.candidate.commit).toMatch(/^91f085ed[0-9a-f]{32}$/); expect([R.candidate.installedVersion, R.comparator.installedVersion]).toEqual(['5.2.84', '5.2.83']); for (const a of [R.candidate, R.comparator]) expect(a.integrity).toMatch(/^sha512-/); expect([R.host.os, R.host.node].join(' ')).toMatch(/Darwin .* v\d+/); expect(Date.parse(R.finishedAt)).toBeGreaterThan(Date.parse(R.startedAt));
    expect(R.expectations.sha256).toBe(crypto.createHash('sha256').update(text('v5-b48-l4-recovery-live-expectations.json')).digest('hex')); expect(Date.parse(X.writtenAt)).toBeLessThan(Date.parse(R.startedAt)); expect(Object.keys(X.live)).toEqual(['interrupt', 'resume', 'jobKnown', 'cold', 'compact', 'updated']);
    for (const x of V.interrupted) { expect(x.first.prompt).toContain('mul(a, b)'); expect([x.first.signal, x.second.exit, x.finalTest]).toEqual(['SIGKILL', 0, 0]); expect(x.load).toBeGreaterThan(0); expect(x.afterSecond.closure.verdict).toBe('closable'); } expect(R.boundaries.load).toContain('no version is called faster');
    expect(text('v5-b48-l4-recovery-live.json')).not.toMatch(new RegExp(['/Us' + 'ers/', '/Vol' + 'umes/', 'npm_[A-Za-z0-9]{20}'].join('|')));
  });
});
