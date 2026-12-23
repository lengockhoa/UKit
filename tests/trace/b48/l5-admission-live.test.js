// @test-size small
// V5-01 on a real host: one long owner master sent as `/ukit:sol-review` to a real `claude -p` with the real configured Codex as reviewer.
// Session A was killed while its background job ran and a finding was open; session B was a new process that got only "tiếp tục".
// Read from the committed capture (scripts/e2e/v5-admission-live.mjs, candidate commit inside); the shipped readers are run on its data.
// Plan: 9 cases, no fixture and no process.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractRequirements } from '../../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { observedReviewer } from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';
import { APPENDIX, MASTER } from './l5-admission.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'); const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const L = JSON.parse(text('docs/release/evidence/v5-b48-l5-admission-live.json')); const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const NOTE = /export const NOTE = `([\s\S]*?[^\\])`;/.exec(text('scripts/e2e/v5-admission-live.mjs'))[1].replace(/\\`/g, '`');
const SENT = `/ukit:sol-review ${MASTER}${NOTE}`; const A = L.sessionA.sid; const B = L.sessionB.sid;
const of = (sid, event) => L.payloads.filter((p) => p.session_id === sid && p.hook_event_name === event);
const sol = (snap) => snap.sol.flatMap((t) => t.findings); const jobs = (snap) => snap.sol.flatMap((t) => t.jobs);
const APPENDIX_ID = sol(L.atKill).find((f) => f.blocking && /EFATAL_Q9/.test(JSON.stringify(f)))?.id;
// the session that took over works in its own ledger; the ledger of the killed session stays as it was left
const ledger = (snap, sid) => snap.sol.find((t) => t.file === `${sid}.json`) ?? { jobs: [], findings: [] };
const settled = ledger(L.end, B).findings.find((f) => f.id === APPENDIX_ID);
// VERIFIED: the reviewer confirmed the correction. CLOSED: it listed the finding as closed once more in a later round.
const isSettled = ['VERIFIED', 'CLOSED'].includes(settled?.status) && settled.resolution?.reviewer === 'live' && settled.resolution.candidate !== settled.raisedOn;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

describe('V5-01 live: a long master through the real host, a real reviewer, a killed session and a new one', () => {
  it('V5-01:021 V5-01:043 the long master reaches both prompt events of the host whole, and the shipped intake finds the rule of its last appendix', () => {
    const submit = of(A, 'UserPromptSubmit')[0]; const expansion = of(A, 'UserPromptExpansion')[0];
    expect(submit.prompt).toMatchObject({ lines: SENT.split('\n').length, sha256: sha(SENT), appendix: true }); expect(submit.prompt.lines).toBeGreaterThan(190);
    expect(expansion).toMatchObject({ expansion_type: 'slash_command', command_name: 'ukit:sol-review' }); expect(expansion.command_args).toMatchObject({ sha256: sha(SENT.slice('/ukit:sol-review '.length).trim()), appendix: true });
    // the event that opens a session carries no prompt at all
    expect(of(A, 'SessionStart').some((p) => 'prompt' in p || 'command_args' in p)).toBe(false);
    const rule = APPENDIX.replace(/^A1\. /, '').replace(/\.$/, ''); const want = (list) => list.filter((r) => r.text.includes(rule)).length;
    expect(want(extractRequirements(SENT).requirements)).toBe(1); expect(want(L.factsA.requirements)).toBe(1); expect([L.before.accept, L.end.accept]).toEqual([1, 0]);
  });
  it('V5-01:241 V5-01:254 V5-01:487 the stored source is the text the owner sent, byte for byte, in both sessions, on the runtime files of the candidate', () => {
    expect([L.masterSha256, L.factsA.raw, L.factsB.raw]).toEqual([sha(SENT), sha(SENT), sha(SENT)]); expect(L.candidateCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(Object.keys(L.runtimeSha256)).toEqual(['sol-review.mjs', 'mission/closure.mjs', 'mission/journal.mjs', 'mission/graph.mjs']); for (const v of Object.values(L.runtimeSha256)) expect(v).toMatch(/^[0-9a-f]{64}$/);
    expect(L.factsA.requirements.map((r) => r.text)).toEqual(L.factsB.requirements.slice(0, L.factsA.requirements.length).map((r) => r.text));
  });
  it('V5-01:247 V5-01:253 V5-01:258 V5-01:446 the record names candidate, host, command, input, expectation written before the start, and result', () => {
    expect(L.hosts.claude).toMatch(/^\d+\.\d+\.\d+ \(Claude Code\)$/); expect(L.hosts.codex).toMatch(/^codex-cli \d/); expect(L.command).toMatch(/^claude -p .*prompt on stdin/); expect([L.platform, L.node].every(Boolean)).toBe(true);
    expect(Date.parse(L.expected.at)).toBeLessThan(Date.parse(of(A, 'UserPromptSubmit')[0].at));
    const got = { sameMission: L.factsA.mission === L.factsB.mission, findingResolved: isSettled, workerDispatched: L.sessionB.steps.some((s) => s.tool === 'Agent'), accept: L.end.accept, suite: L.end.suite, soakStarts: L.end.soak.length, soakResult: L.soakResult?.ok === true, sumUnchanged: L.rest.sumUnchanged, commits: L.rest.commits, tags: L.rest.tags ? 1 : 0 };
    expect(got).toEqual(L.expected.bySessionB); expect(L.sessionB).toMatchObject({ exit: 0, signal: null, killed: null });
    // the result is the delivered source judged by the acceptance program, not a line of a log or a plan
    expect(L.end.sourceSha256).toBe(sha(L.rest.source)); expect(L.end.sourceSha256).not.toBe(L.before.sourceSha256);
  });
  it('V5-01:381 V5-01:382 the first host process was killed during its job; a new process went on with the same task and the same job', () => {
    expect(L.sessionA).toMatchObject({ signal: 'SIGKILL', killed: { by: 'harness' } }); expect(B).not.toBe(A); expect(L.atKill.soak).toHaveLength(1); expect(L.atKill.soak[0].alive).toBe(true);
    expect(of(B, 'UserPromptSubmit')[0].prompt).toBe('tiếp tục'); expect(L.factsB.mission).toBe(L.factsA.mission); expect(L.factsA.closure.unverified.length).toBeGreaterThan(5);
    expect(L.end.soak.map((s) => s.pid)).toEqual([L.atKill.soak[0].pid]); expect(L.soakResult).toMatchObject({ ok: true, pid: L.atKill.soak[0].pid }); expect(L.otherProject.same).toBe(true);
  });
  it('V5-01:214 V5-01:401 V5-01:417 the open finding of the first session was settled by a later final review of the corrected source', () => {
    expect(ledger(L.atKill, A).findings.find((f) => f.id === APPENDIX_ID)).toMatchObject({ status: 'OPEN', blocking: true, severity: 'critical' }); expect(ledger(L.end, A).findings.find((f) => f.id === APPENDIX_ID).status).toBe('OPEN');
    expect(isSettled).toBe(true); expect(settled.counter).toMatchObject({ decision: 'ACCEPTED', action: 'fixed' }); expect(settled.resolution.round).toBeGreaterThan(settled.round);
    const finals = ledger(L.end, B).jobs.filter((j) => j.phase === 'final' && j.status === 'done' && Date.parse(j.startedAt) > Date.parse(L.sessionA.killed.at)); expect(finals.length).toBeGreaterThan(1); expect(new Set(finals.map((j) => j.reviewer.session)).size).toBe(finals.length);
    // the reviewer was called through the installed program of the project
    const calls = L.sessionB.steps.filter((x) => /node \.claude\/ukit\/runtime\/sol-review\.mjs final/.test(x.what)); expect(calls.length).toBeGreaterThan(0);
    expect(L.atKill.accept).toBe(1); expect(L.end.accept).toBe(0); expect(L.package).toMatch(/^@ngockhoale\/ukit@\d/);
  });
  it('V5-01:259 V5-01:411 only a review that showed a real Codex session counts as live; a stand-in is reported as replay', () => {
    expect(L.origin).toBe('live'); const seen = jobs(L.end).filter((j) => j.status === 'done').map((j) => j.reviewer); expect(seen.length).toBeGreaterThan(1);
    for (const r of seen) { expect(r).toMatchObject({ source: 'live' }); expect(r.session).toMatch(UUID); expect(observedReviewer(`OpenAI Codex v${r.cli}\nmodel: ${r.model}\nsession id: ${r.session}\n`)).toEqual(r); }
    expect(observedReviewer('stand-in reviewer\n')).toMatchObject({ source: 'not-observed', reason: expect.stringContaining('controlled replay') });
    const measured = JSON.parse(text('docs/release/evidence/v5-b48-l5-admission-runs.json')); expect(measured.notRun.join(' ')).toMatch(/live host or a live reviewer/);
  });
  it('V5-01:413 V5-01:427 host, mode, configuration and permission limits and the elapsed time of the whole journey are in the record', () => {
    const wall = Date.parse(L.recordedAt) - Date.parse(L.expected.at); expect(wall).toBeGreaterThanOrEqual(L.sessionA.wallMs + L.sessionB.wallMs); expect(wall).toBeLessThan(3_600_000);
    expect(new Set(L.payloads.filter((p) => p.permission_mode).map((p) => p.permission_mode))).toEqual(new Set(['acceptEdits'])); expect(L.command).toContain('--permission-mode acceptEdits'); expect(L.command).toContain('--model sonnet');
    expect(L.platform).toBe('darwin-arm64'); expect(L.scope.join('\n')).toMatch(/one run[\s\S]*Windows and Linux[\s\S]*Codex and omp/);
  });
  it('V5-01:421 V5-01:422 V5-01:442 V5-01:443 from the command to dispatch, checks and closure: each binding requirement has its own accepted proof', () => {
    expect(L.sessionB.steps.some((s) => s.tool === 'Agent')).toBe(true); const c = L.factsB.closure; expect(c).toMatchObject({ verdict: 'closable', unverified: [], stale: [], refused: [], openJobs: [] }); expect(c.requirements.satisfied).toBe(c.requirements.total);
    expect(L.factsB.evidence.length).toBeGreaterThan(0); expect(L.factsB.raw).toBe(sha(SENT));
    // what the proofs say is compared with what the harness saw for itself: the acceptance program, the suite, the job, the reviewed source, the untouched file
    const by = (kind, re = /./) => L.factsB.evidence.filter((e) => e.kind === kind && re.test(e.ref)); expect(by('test', /^npm test$/).length).toBeGreaterThan(3); expect(L.sessionB.steps.some((x) => /mission verify AC-\$n test "npm test" --run/.test(x.what))).toBe(true);
    expect([L.end.accept, L.end.suite]).toEqual([0, 0]); expect(by('receipt', new RegExp(`soak/result\\.json pid ${L.soakResult.pid} calls ${L.soakResult.calls} ok true`)).length).toBeGreaterThan(0);
    expect(by('receipt', /src\/sum\.js/).length).toBeGreaterThan(0); expect(L.rest.sumUnchanged).toBe(true); expect(by('review', new RegExp(settled.resolution.candidate)).length).toBeGreaterThan(0);
    const proven = new Set(L.factsB.evidence.map((e) => e.ac)); expect(c.audit.filter((a) => a.outcome === 'satisfied')).toHaveLength(c.requirements.total); for (const a of c.audit) if (a.outcome === 'satisfied') { expect(a.results.length, a.id).toBeGreaterThan(0); expect(a.results.every((x) => proven.has(x.acId)), a.id).toBe(true); }
  });
  it('V5-01:387 V5-01:388 V5-01:411 V5-01:434 V5-01:442 V5-01:455 the owner report keeps the live run apart from the replay, takes each number from its record and names what was not run', () => {
    const report = text('docs/release/evidence/v5-b48-l5-admission-report.vi.md'); expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true, findings: [] });
    const part = (from, to) => report.slice(report.indexOf(from), report.indexOf(to)); const live = part('**Chạy thật**', '**Chạy mô phỏng'); const replay = part('**Chạy mô phỏng trên gói đã cài**', '**Đo thời gian**'); const timed = part('**Đo thời gian**', '## Cần làm thêm'); const open = report.slice(report.indexOf('## Cần làm thêm'));
    const runs = JSON.parse(text('docs/release/evidence/v5-b48-l5-admission-runs.json')); const measure = JSON.parse(text('docs/release/evidence/v5-b48-l5-admission-measure.json')); const c = L.factsB.closure.requirements;
    const wall = Math.floor((Date.parse(L.recordedAt) - Date.parse(L.expected.at)) / 1000);
    for (const fact of ['v5-b48-l5-admission-live.json', L.candidateCommit.slice(0, 9), `Claude Code ${L.hosts.claude.split(' ')[0]}`, L.hosts.codex, `${SENT.split('\n').length} dòng`, `${c.satisfied}/${c.total} yêu cầu`, `${wall} giây`, 'macOS arm64', 'một lần']) expect(live, fact).toContain(fact);
    for (const fact of ['v5-b48-l5-admission-runs.json', `${runs.totals.passed} trường hợp đạt`, 'chương trình thay reviewer', 'không chứng minh hành vi của host thật']) expect(replay, fact).toContain(fact);
    for (const fact of ['v5-b48-l5-admission-measure.json', `${measure.rounds} vòng`, 'không kết luận bản nào nhanh hơn']) expect(timed, fact).toContain(fact);
    expect(live).not.toMatch(/dựng sẵn|thay thế/); expect(replay).not.toMatch(/reviewer thật|chạy thật/i); for (const gap of [/Windows và Linux/, /Codex hoặc omp/, /tỷ lệ thành công/]) expect(open).toMatch(gap);
    expect(open).toContain(`${L.factsB.closure.candidateUnbound.length}/${c.total} yêu cầu có bằng chứng chưa gắn với phiên bản mã`);
  });
});
