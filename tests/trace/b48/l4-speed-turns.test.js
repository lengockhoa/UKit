// The same request, its repetition and a later go-on, given to the installed 5.2.83 and to the packed candidate; then the packing and installing of the result.
import { describe, expect, it } from 'vitest';
import { proofParity } from '../../../scripts/bench/speed-compare.mjs';
import { ARMS, CHG, D, G, K, L, LV, M, N, R, V, VER, X, at, git, num, range, suiteRuns, uniq } from './l4-speed-record.mjs';

const p = M.prev; const c = M.cand; const claim = (id) => CHG.speedClaims.find((x) => x.item === id);

describe('V5-12 owner turns, released version against candidate', () => {
  it('V5-12:161 one request, a go-on and its repetition: three requirements before, one now', () => {
    expect([p.projectVersion, c.projectVersion]).toEqual([VER.prev, VER.cand]); expect([p.afterRepeat.requirements, c.afterRepeat.requirements]).toEqual([3, 1]); expect([p.extraVerifications, c.extraVerifications]).toEqual([2, 0]); for (const a of [p, c]) expect(a.reconcile.map((r) => r.exit)).toEqual([0, 0]);
  });
  it('V5-12:170 every step went through the installed command or hook of its own version', () => {
    for (const a of [p, c]) { for (const r of [a.verify, a.status, a.recall, ...a.reconcile]) { expect(r.command).toMatch(/^ukit mission /); expect(r.exit).toBe(0); } for (const h of [a.capture, a.go, a.same, a.goAgain]) expect(h.every((x) => x.exit === 0)).toBe(true); } expect(c.version).toBe(R.candidate.version);
  });
  it('V5-12:174 the change is the reading of a prompt and the wait reasons; stop and closure rules are outside it', () => {
    const s = CHG.changes.find((x) => x.slice === 'owner-turns'); expect(s.scope).toMatch(/Owner STOP, corrections and closure rules are unchanged/); expect(s.requirements).toEqual(['V5-12:161', 'V5-12:170', 'V5-12:361']); expect(git('diff', '--stat', CHG.baseCommit, CHG.headCommit, '--', 'template_project/.claude/ukit/runtime/mission/closure.mjs', 'template_project/.claude/ukit/runtime/mission/stop.mjs').stdout).toBe('');
  });
  it('V5-12:361 the candidate needs fewer verifications for the same request and keeps a closed goal closed', () => {
    expect(c.extraVerifications).toBeLessThan(p.extraVerifications); expect(p.closeAfterAll.verdict).toBe('closable'); expect(c.closeAfterAll.verdict).toBe('closable'); expect([p.closeAfterGoOn.verdict, c.closeAfterGoOn.verdict]).toEqual(['not-closable', 'closable']);
  });
  it('V5-12:364 the same repeated request was given to both versions and the difference is in the record', () => {
    expect(p.afterFirst).toEqual(c.afterFirst); expect(p.closeAfterOneProof.requirements).toEqual({ total: 3, satisfied: 1 }); expect(c.closeAfterOneProof).toMatchObject({ verdict: 'closable', requirements: { total: 1, satisfied: 1 } }); expect([p.refusedRef.exit, c.refusedRef.exit]).toEqual([1, 1]);
  });
  it('V5-12:368 the counts were written down before the candidate ran, and they came out so', () => {
    const e = X.ownerTurns; expect(e['5.2.83']).toMatch(/^three requirements, so two verifications more/); expect(e.candidate).toMatch(/^one requirement, no extra verification, and a later 'go on' leaves it closed/); expect(e.writtenAfter).toMatch(/the candidate figures were set before the candidate ran/); expect([c.afterRepeat.requirements, c.extraVerifications, c.closeAfterGoOn.verdict]).toEqual([1, 0, 'closable']);
  });
  it('V5-12:372 the lower count belongs to one named requirement, and really new work still opens the goal', () => {
    const s = claim('V5-12:361'); expect(at(s.capture)).toBe(M); expect(s.limit).toMatch(/the owner messages are scripted/); expect(c.closeWithNewWork.verdict).toBe('not-closable'); expect(c.closeWithNewWork.unverified).toHaveLength(1); expect(c.closeWithNewWork.requirements.total).toBe(2);
  });
  it('V5-12:377 the proof behind the count is one recorded run with its command and its end', () => {
    for (const a of [p, c]) { const e = a.detail.evidence; expect(e.length).toBeGreaterThan(0); expect(e[0]).toMatchObject({ kind: 'test', status: 'passed' }); expect(e[0].runBound.exitCode).toBe(0); expect(a.verify.command).toContain(e[0].ref); }
  });
  it('V5-12:379 where behaviour had to stay the same it did: refused proof, reconcile, hand-over and stop', () => {
    expect(c.refusedRef.out).toBe(p.refusedRef.out); expect(c.reconcile.map((r) => r.out)).toEqual(p.reconcile.map((r) => r.out)); expect(c.stops.flat().map((x) => [x.exit, x.decision])).toEqual(p.stops.flat().map((x) => [x.exit, x.decision])); expect(c.closeEarly.verdict ?? c.closeEarly.exit).toEqual(p.closeEarly.verdict ?? p.closeEarly.exit);
  });
});

describe('V5-12 from the joined tree to the installed consumer', () => {
  const steps = ['pack', 'installPrevious', 'projectInstall', 'update', 'consumerCheck'];
  it('V5-12:201 joining, the check of the joined tree, packing, installing and the first use each ran and were timed', () => {
    expect(K.integration.landMs).toBeGreaterThan(0); expect(K.integration.revalidation).toMatchObject({ exit: 0, verdict: 'PASS' }); expect(D.length).toBeGreaterThanOrEqual(3); for (const d of D) for (const s of steps) { expect(d[s].exit, s).toBe(0); expect(d[s].ms).toBeGreaterThan(0); }
  });
  it('V5-12:202 the total holds the review, the joining, the second run and the consumer check', () => {
    const i = K.integration; expect(i.totalMs).toBeGreaterThanOrEqual(i.landMs + i.review.ms + i.revalidation.ms); expect(V.review.session.exit).toBe(0); expect(i.conflict.ms).toBeGreaterThan(0); for (const d of D) expect(steps.reduce((a, s) => a + d[s].ms, 0)).toBeGreaterThan(d.consumerCheck.ms);
  });
  it('V5-12:206 packing and installing the real package were timed in every round', () => {
    const ms = (s) => D.map((d) => d[s].ms); for (const s of ['pack', 'installPrevious', 'update']) { const [lo, hi] = range(ms(s)); expect(lo).toBeGreaterThan(0); expect(hi).toBeGreaterThanOrEqual(lo); } expect(claim('V5-12:401').limit).toMatch(/the registry step needs a published version/); for (const d of D) expect(num(d.load)).toBe(true);
  });
  it('V5-12:209 work that does not fit is refused, joined after it was redone, and a damaged program is replaced', () => {
    const x = K.integration.conflict; expect(x.conflicted).toBe(true); expect(x.resolved.status).toBe('landed'); expect(N.recovery.corrupt.call.describe.reason).toBe('checksum-mismatch'); expect(N.recovery.restored.call.describe.backend).toBe('native'); for (const r of [N.recovery.missing, N.recovery.corrupt, N.recovery.restored]) { expect(r.exit).toBe(0); expect(r.differFromGood).toEqual([]); }
  });
  it('V5-12:211 the owner key, switch, rule and skill went through packing, installing and updating', () => {
    for (const d of D) { expect(d.kept).toEqual({ ownerKey: 'mine', handoff: false, ownerRule: true, ownerSkill: true }); expect(d.installed.project).toBe(R.candidate.version); }
  });
  it('V5-12:216 no new module was taken in for these steps, and the change that was taken in has its counted comparison', () => {
    expect(git('diff', '--name-only', '--diff-filter=A', CHG.baseCommit, CHG.headCommit, '--', 'src', 'bin', 'native', 'template_project').stdout).toBe(''); const l = (a) => suiteRuns.filter((r) => r.a === a).map((r) => r.phases.processes.list); expect(Math.max(...l('cand'))).toBeLessThan(Math.min(...l('prev')));
  });
  it('V5-12:404 the delivery measurement holds the real package and a consumer that used it', () => {
    expect(R.candidate.integrity).toMatch(/^sha512-/); for (const d of D) { expect(d.installed.global).toBe(R.candidate.version); expect(d.installed.checkOut).toMatch(/\[ukit:route\]/); expect(d.pack.ms + d.update.ms).toBeGreaterThan(0); }
  });
  it('V5-12:407 scope, equal outcome and the numbers are reported together', () => {
    for (const n of LV) { const rows = ARMS.flatMap((a) => G.levels[n][a]); expect(uniq(rows.map((r) => `${r.files}|${r.cases}|${r.casesSha}|${r.verdict}`))).toHaveLength(1); expect(rows.every((r) => num(r.ms) && r.load.length === 2)).toBe(true); } expect(claim('V5-12:301').limit).toBe(`${suiteRuns[0].files} test files with ${suiteRuns[0].cases} cases, not the whole suite`);
  });
  it('V5-12:411 live host sessions, live commands and the scripted owner messages are marked as such', () => {
    expect(V.review.session.mode).toBe('live-host'); expect(uniq(suiteRuns.map((r) => r.mode))).toEqual(['live-cli']); expect(claim('V5-12:361').limit).toMatch(/scripted/); expect(claim('V5-12:401').limit).toMatch(/^a local install of the packed file/);
  });
  it('V5-12:416 the joined work stayed inside its files, the owner tree was not touched, and nothing was published', () => {
    const i = K.integration; expect(i.userHeadSame).toBe(true); for (const s of i.steps) expect(s.dirtyAfter).toBe(s.changed); expect(claim('V5-12:401').limit).toMatch(/registry step needs a published version/); expect(JSON.stringify(D)).not.toMatch(/npm publish/);
  });
});
