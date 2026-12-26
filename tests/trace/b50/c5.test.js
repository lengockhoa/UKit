// @test-size medium
// V5-09 / V5-10 rows whose earlier proof stopped short: who produces a resume, a close and an accepted publish, what a verification
// run really selected, and what is recorded for a job, a publish or a recovery that does not apply.
// Plan: 9 cases. Everything runs the shipped hook, CLI or release script in its own temp directory.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WORK, cleanRoots, cliAs, events, missionOf, mkRoot, receiptFor, writeJson } from '../b25/_e-helpers.js';
import { VERSION, cleanup, git, staged } from '../b48/l4-release-helpers.mjs';
import { REPO, installBase, project, removeTmp } from '../../mission/w94InstalledStopHarness.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus, resumeGoal } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { nextStep, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const planOf = (root) => readPlan(root, missionOf(root));
const hook = (root, sid, payload) => runHook({ projectRoot: root, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (root, sid, prompt) => hook(root, sid, { hook_event_name: 'UserPromptSubmit', prompt });
const planFile = (root, extra = {}) => writeJson(root, 'p.json', { objective: 'ship the export', milestones: [{ id: 'M1', title: 'impl' }], ...extra });

afterEach(() => { cleanRoots(); cleanup(); process.exitCode = 0; });

describe('who produces the durable effect', () => {
  it('V5-09:114 the owner prompt of the stopped session is the only producer of the resume, and every diagnostic names the prompt it comes from, also after a migration', async () => {
    const root = mkRoot(); const A = cliAs(root, 's1');
    await say(root, 's1', 'Add a CSV export to the reports page.');
    const id = missionOf(root);
    await A('plan', 'set', planFile(root));
    await hook(root, 's1', { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'w1', tool_input: { description: 'work', subagent_type: 'general', run_in_background: true } });
    await say(root, 's1', 'stop');
    const [stop] = events(root, 'goal.stop');
    const promptOf = (pid) => events(root, 'prompt').find((e) => e.ref.promptId === pid);
    const diagnostics = async () => [
      planOf(root).ownerStop.promptId,
      (await renderRestore({ projectRoot: root, missionId: id, sessionKey: 's1' })).text.match(/owner STOP in (P-\d+)/)[1],
      (await A('plan')).out.match(/next \(stopped\): owner STOP in (P-\d+)/)[1],
    ];
    expect(await diagnostics()).toEqual(['P-2', 'P-2', 'P-2']);
    expect(promptOf('P-2').sessionKey).toBe('s1');
    expect(stop.sessionKey).toBe('s1');
    // migration: the caches of an older version carry no usable state, so the answers can only come from the journal
    for (const [name, patch] of [['plan-fold.json', { v: 1, state: null }], ['goal-fold.json', { v: 1, sessions: {} }]]) {
      const f = path.join(missionDir(root, id), name); fs.writeFileSync(f, JSON.stringify({ ...json(f), ...patch }));
    }
    expect(await diagnostics()).toEqual(['P-2', 'P-2', 'P-2']);
    expect(goalStatus(root, id, 's1').stopped).toMatchObject({ ts: stop.ts });
    // neither an acknowledgement nor another session's call produces a resume
    await say(root, 's1', 'ok');
    await resumeGoal({ projectRoot: root, missionId: id, sessionKey: 's2' });
    expect(events(root, 'goal.resume')).toEqual([]);
    expect(await diagnostics()).toEqual(['P-2', 'P-2', 'P-2']);
    await say(root, 's1', 'Tiếp tục làm CSV export.');
    const resumes = events(root, 'goal.resume');
    expect(resumes).toHaveLength(1);
    expect(resumes[0]).toMatchObject({ sessionKey: 's1', data: { goalId: stop.data.goalId } });
    expect(resumes[0].seq).toBeGreaterThan(promptOf('P-4').seq);
    expect(promptOf('P-4').sessionKey).toBe('s1');
    expect(planOf(root).ownerStop).toBeNull();
    expect(goalStatus(root, id, 's1').stopped).toBeNull();
  });

  it('V5-09:134 the evaluator and the Playbook reply check never close the goal; only the close command of its own session writes that effect, once', async () => {
    const root = mkRoot(); const A = cliAs(root, 's1'); const B = cliAs(root, 's2');
    await A('capture', WORK);
    await A('dispatch', 'start', 'd0', 'implement the export feature'); await A('dispatch', 'end', 'd0', 'completed');
    const goalId = goalStatus(root, missionOf(root), 's1').goalId;
    const closes = () => events(root, 'goal.close');
    expect((await A('close-check', '--close')).code).toBe(1); // nothing is proved yet: the command is refused too
    expect(closes()).toEqual([]);
    expect((await A('verify', 'all', 'test', 'node -e "process.exit(0)"', '--run')).code).toBe(0);
    const verdict = await A('close-check', '--json');
    expect(JSON.parse(verdict.out)).toMatchObject({ verdict: 'closable', goalClosed: false });
    expect((await A('reply-check', '--playbook', 'small-feature', 'Changed src/export.js and src/import.js. Tests pass.')).out).toContain('small-feature');
    await B('close-check', '--close'); // another session has no goal of its own here: it can only record its own closure, not close this goal
    expect(closes().filter((e) => e.data.goalId || e.sessionKey === 's1')).toEqual([]);
    expect(goalStatus(root, missionOf(root), 's1').goalId).toBe(goalId);
    expect(JSON.parse((await A('close-check', '--close', '--json')).out)).toMatchObject({ verdict: 'closable', goalClosed: true });
    await A('close-check', '--close');
    expect(closes().filter((e) => e.data.goalId).map((e) => [e.sessionKey, e.data.goalId, e.data.reason])).toEqual([['s1', goalId, 'closure-verified']]);
    expect(goalStatus(root, missionOf(root), 's1')).toBeNull();
  });
});

describe('jobs, publishes and recovery', () => {
  it('V5-09:144 V5-09:284 a replacement is refused while the original runs, an unrelated success keeps its own origin, and the original result is the one used', async () => {
    const root = mkRoot(); const A = cliAs(root, 's1'); const B = cliAs(root, 's2');
    await A('capture', WORK); await A('plan', 'set', planFile(root)); await A('plan', 'candidate', 'c1', '1.0.0');
    const job = (id) => planOf(root).jobs.find((j) => j.jobId === id);
    await A('plan', 'job', 'start', 'suite-1', 'tests', '--host-id', 'host-1', '--owner', 'worker-a');
    const again = await A('plan', 'job', 'start', 'suite-2', 'tests', '--host-id', 'host-2', '--owner', 'worker-b');
    expect(again).toMatchObject({ code: 1, out: expect.stringContaining('already-running') });
    // unrelated work of another session finishes first
    expect((await B('plan', 'job', 'start', 'lint-9', 'lint', '--host-id', 'host-9', '--owner', 'worker-z')).code).toBe(0);
    expect((await B('plan', 'job', 'end', 'lint-9', 'success', 'eslint-run-9', '--owner', 'worker-z')).code).toBe(0);
    expect(job('lint-9')).toMatchObject({ status: 'success', ref: 'eslint-run-9', owner: 'worker-z', hostId: 'host-9' });
    expect(events(root, 'job.start').map((e) => [e.data.jobId, e.data.by?.session])).toEqual([['suite-1', 's1'], ['lint-9', 's2']]);
    expect(job('suite-1')).toMatchObject({ status: 'running', owner: 'worker-a' });
    expect(nextStep(planOf(root))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'suite-1', hostId: 'host-1' }] });
    await A('plan', 'job', 'end', 'suite-1', 'success', 'vitest-run-1', '--owner', 'worker-a');
    expect(job('suite-1')).toMatchObject({ status: 'success', ref: 'vitest-run-1', attempt: 1 });
    expect(nextStep(planOf(root))).toMatchObject({ kind: 'milestone', milestone: 'M1' });
    expect(events(root, 'job.end').map((e) => [e.data.jobId, e.data.ref])).toEqual([['lint-9', 'eslint-run-9'], ['suite-1', 'vitest-run-1']]);
  });

  it('V5-09:284 the success of a foreign worker delivered for a pending job is recorded as a mismatch, never as that job passing', async () => {
    const root = mkRoot(); const A = cliAs(root, 's1');
    await A('capture', WORK); await A('plan', 'set', planFile(root)); await A('plan', 'candidate', 'c1', '1.0.0');
    await A('plan', 'job', 'start', 'suite-1', 'tests', '--owner', 'worker-a');
    await A('plan', 'job', 'end', 'suite-1', 'success', 'eslint-run-9', '--owner', 'worker-z');
    expect(events(root, 'job.end')[0].data).toMatchObject({ outcome: 'failure', ref: 'eslint-run-9', ownerMismatch: { requested: 'worker-a', executed: 'worker-z' } });
    expect(nextStep(planOf(root)).kind).toBe('recover-job');
  });

  it('V5-09:187 after an uncertain publish the registry version, integrity and tag are read before any second publish, and a mismatch stops it', () => {
    const uncertain = (patch) => {
      const s = staged({ publish: 'refused' }); expect(s.run().status).toBe(1);
      const before = s.calls().length; s.set({ publish: 'ok', ...patch });
      const r = s.run(); const second = s.calls().slice(before);
      const at = second.findIndex((a) => a[0] === 'publish');
      const reads = (at < 0 ? second : second.slice(0, at)).filter((a) => a[0] === 'view').map((a) => a[2]);
      return { status: r.status, out: r.out, republished: at >= 0, reads };
    };
    const landed = { versions: [VERSION], tags: { next: VERSION }, served: 'sha512-LOCAL' };
    const absent = uncertain({});
    expect(absent).toMatchObject({ status: 0, republished: true });
    expect(absent.reads).toContain('version');
    const same = uncertain(landed);
    expect(same).toMatchObject({ status: 0, republished: false });
    expect(same.reads).toEqual(expect.arrayContaining(['version', 'dist.integrity', 'dist-tags']));
    const bytes = uncertain({ ...landed, served: 'sha512-OTHER' });
    expect(bytes).toMatchObject({ status: 1, republished: false });
    expect(bytes.out).toMatch(/integrity sha512-OTHER, this release intended sha512-LOCAL; not adopting it/);
    expect(uncertain({ ...landed, tags: { next: '9.0.0' } })).toMatchObject({ status: 1, republished: false });
  }, 90_000);

  it('V5-09:432 one intended publish is accepted by the guard exactly once; the repeats after the release record or a STOP are counted as refused', async () => {
    const root = mkRoot(); const A = cliAs(root, 's1');
    await A('capture', WORK); await A('plan', 'set', planFile(root, { releaseGates: ['release-verify'] })); await A('plan', 'candidate', 'c1', '1.0.0');
    const guard = () => A('guard', 'npm', 'publish', '--tag', 'latest');
    const counts = () => { const r = receiptFor(root, 's1', /^guard npm publish/).map((e) => e.data.status); return { accepted: r.filter((x) => x === 'ok').length, refused: r.filter((x) => x === 'refused').length }; };
    const intended = 1;
    await guard();
    expect(counts()).toEqual({ accepted: 0, refused: 1 });
    await A('plan', 'evidence', 'release-verify', 'yarn release:verify');
    expect((await guard()).code).toBe(0);
    expect((await A('plan', 'intent', 'pub-1', 'npm publish', '1.0.0')).code).toBe(0);
    expect((await A('plan', 'intent', 'pub-1', 'npm publish', '1.0.0')).out).toContain('unreconciled-intent');
    await A('plan', 'receipt', 'pub-1', 'success', 'npm+1.0.0');
    expect((await A('plan', 'intent', 'pub-1', 'npm publish', '1.0.0')).out).toContain('already-done');
    expect((await A('plan', 'intent', 'pub-2', 'npm publish', '1.0.0')).out).toContain('already-done'); // another id is not another publish
    expect((await guard()).out).toContain('published-unverified'); // the receipt alone closes the gate, before the release record
    await A('plan', 'release', '1.0.0', 'latest');
    expect((await guard()).out).toContain('published-unverified');
    await A('plan', 'release', '1.0.0', 'latest', '--verified-ref', 'npm view 1.0.0');
    expect((await guard()).out).toContain('already-published');
    await A('capture', 'stop');
    expect((await guard()).out).toContain('owner STOP is in effect');
    expect(counts()).toEqual({ accepted: intended, refused: 5 });
    expect(events(root, 'mutation.intent')).toHaveLength(intended);
    expect(events(root, 'mutation.receipt').map((e) => e.data.outcome)).toEqual(['success']);
  });

  it('V5-09:351 a failed job that recovery no longer applies to stays recorded with the candidate it was bound to, and the case is reassessed when that condition changes', async () => {
    const root = mkRoot(); const A = cliAs(root, 's1');
    await A('capture', WORK); await A('plan', 'set', planFile(root)); await A('plan', 'candidate', 'c1', '1.0.0');
    for (const id of ['t1', 't2', 't3']) { await A('plan', 'job', 'start', id, 'tests'); await A('plan', 'job', 'end', id, 'failure', 'same error'); }
    expect(nextStep(planOf(root))).toMatchObject({ kind: 'recover-job', strategy: 'escalate' }); // applicable on c1
    await A('plan', 'candidate', 'c2', '1.0.1');
    const st = planOf(root);
    expect(nextStep(st).kind).toBe('milestone'); // not applicable on c2 ...
    expect(st.jobs.map((j) => [j.jobId, j.status, j.candidate, j.stale])).toEqual(['t1', 't2', 't3'].map((id) => [id, 'failure', 'c1', true])); // ... and the record says why
    const scope = 'failures t1-t3 ran on candidate c1; current candidate is c2';
    expect((await A('plan', 'decision', 'recovery-n-a', 'no-progress recovery does not apply to tests', '--scope', scope)).code).toBe(0);
    expect(events(root, 'decision.record')[0].data).toMatchObject({ id: 'recovery-n-a', scope, candidate: 'c2' });
    expect((await A('plan')).out).toContain(`decision recovery-n-a: no-progress recovery does not apply to tests [scope: ${scope.slice(0, 60)}`);
    // the condition is real: a failure on the current candidate is recovered again, and a further candidate reopens the recorded case
    await A('plan', 'job', 'start', 't4', 'tests'); await A('plan', 'job', 'end', 't4', 'failure', 'new error');
    expect(nextStep(planOf(root))).toMatchObject({ kind: 'recover-job', job: { jobId: 't4' } });
    await A('plan', 'candidate', 'c3', '1.0.2');
    expect((await A('plan')).out).toContain('decision recovery-n-a (made on superseded candidate c2; reassess)');
  });
});

describe('what a verification run selected, and what the report says it covers', () => {
  let p; let saved;
  beforeAll(() => installBase()); afterAll(() => removeTmp());
  beforeEach(() => { saved = { ...process.env }; for (const k of ['VITEST', 'VITEST_POOL_ID', 'VITEST_WORKER_ID', 'VITEST_MODE', 'TEST', 'NODE_ENV']) delete process.env[k]; p = project(); });
  afterEach(() => { process.env = saved; });
  const suite = (file, filter) => `node ${JSON.stringify(path.join(REPO, 'node_modules/vitest/vitest.mjs')).replaceAll('\\\\', '/')} run --root ${JSON.stringify(REPO).replaceAll('\\\\', '/')} ${file} -t "${filter}"`;
  const verify = (cmd) => p.cli('verify', 'AC-1', 'test', cmd, '--run', '--session', 's1');
  const runs = () => p.kinds('verify.run').map((e) => e.data);
  const declared = (file, re) => [...fs.readFileSync(path.join(REPO, file), 'utf8').matchAll(/^\s+it\('((?:[^'\\]|\\.)*)'/gm)].filter((m) => re.test(m[1])).length;

  it('V5-09:309 V5-09:355 the resume, migration and no-progress suites count as verified only for the cases that really ran', () => {
    p.say('Fix the bug: the resume after a stop loses the plan in src/report.js. Reproduce it with a failing test first.');
    const cases = [['tests/mission/w86ResumeMigration.test.js', 'older fold snapshots|explicit work order resumes', /older fold snapshots|explicit work order resumes/],
      ['tests/mission/w86LateNoProgress.test.js', 'unchanged conditions never start|exhausted recovery yields', /unchanged conditions never start|exhausted recovery yields/]];
    for (const [file, filter, re] of cases) {
      const none = verify(suite(file, 'no such case'));
      expect(none.out).toContain('executed no test'); expect(none.code).toBe(1);
      const some = verify(suite(file, filter)); expect(some.out).toContain('verified'); expect(some.code).toBe(0);
      const [bad, good] = runs().slice(-2);
      expect(bad).toMatchObject({ status: 'failed', reason: 'no-test-executed', observed: { exitCode: 0, executedTests: 0 } });
      expect(declared(file, re)).toBe(2);
      expect(good).toMatchObject({ status: 'passed', observed: { exitCode: 0, executedTests: 2 } });
      expect(good.command).toContain(file); expect(good.command).toContain(filter);
    }
  }, 120_000);

  it('V5-09:494 V5-10:494 the final report must carry the candidate and the platform of the recorded run; leaving out or changing either is refused', () => {
    p = project({ codex: false }); // a git project, so the run is bound to a real commit
    p.say('Sửa lỗi src/report.js bị crash khi input rỗng.');
    expect(verify('node -e "process.exit(0)"').code).toBe(0);
    const [run] = runs(); const candidate = run.candidate.head; const platform = `${run.env.platform}-${run.env.arch}`;
    expect(candidate).toBe(git(p.root, 'rev-parse', 'HEAD')); expect(platform).toBe(`${process.platform}-${process.arch}`);
    const report = (cand, limit) => `## Đã làm\nĐã sửa lỗi crash khi input rỗng trong src/report.js.\n## Đã kiểm chứng\nBản được kiểm: ${cand}. Chỉ chạy trên ${limit}, trong một dự án tạm; chưa chạy trên máy khác.\n## Cần làm thêm\nKhông có.\n`;
    const check = (text) => { fs.writeFileSync(path.join(p.root, 'r.md'), text); return p.cli('reply-check', '--owner-report', '--literals', `${candidate},${platform}`, '--file', 'r.md', '--session', 's1'); };
    const ok = check(report(candidate, platform)); expect(ok.out).toContain('owner report consistent'); expect(ok.code).toBe(0);
    const noLimit = check(report(candidate, 'máy này')); expect(noLimit.code).toBe(1); expect(noLimit.out).toContain(`literal-altered: ${platform}`);
    const wrong = check(report('0000000000', platform)); expect(wrong.code).toBe(1); expect(wrong.out).toContain(`literal-altered: ${candidate}`);
  }, 60_000);
});
