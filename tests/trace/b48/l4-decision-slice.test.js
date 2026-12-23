// V5-03 slice record: every statement in it is compared with git, with the shipped files or with the recorded journey.
// Cases: 18, light, no fixture.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { transformSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { REPO } from './l4-decision-drive.mjs';
import { evaluateReviewPolicy } from '../../../template_project/.claude/ukit/index/review-policy.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const text = (f) => fs.readFileSync(path.join(REPO, f), 'utf8'); const json = (f) => JSON.parse(text(f)); const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1e8 }).trim();
const S = json('docs/release/evidence/v5-b48-l4-decision-slice.json'); const J = json('docs/release/evidence/v5-b48-l4-decision-journey.json'); const L = json('docs/release/v5-trace/V5-03.json');
const at = (p, from = J.scenarios) => p.split('.').reduce((o, k) => o?.[k], from); const arms = J.scenarios.installed; const report = S.reportVi.join('\n');
const PRODUCT = ['src', 'bin', 'template_project', 'native']; const changed = (c) => git('show', '--name-only', '--format=', c, '--', ...PRODUCT).split('\n').filter(Boolean).sort();
const added = (c, f) => Number(git('show', '--numstat', '--format=', c, '--', f).split('\t')[0]); const code = (rev, f) => transformSync(git('show', `${rev}:${f}`), { loader: 'js', minifyWhitespace: true, legalComments: 'none' }).code;
const all = fs.readdirSync(path.join(REPO, 'tests/trace/b48')).filter((f) => /^l4-(decision|stop)-.*\.test\.js$/.test(f)).map((f) => text(`tests/trace/b48/${f}`)).join('\n'); const hasCase = (id) => new RegExp(`\\bit\\('[^']*${id}\\b`).test(all);
const scoped = (item) => S.scope.find((x) => x.item === item); const part = (title) => { const i = report.indexOf(title); expect(i, title).toBeGreaterThan(-1); const e = report.indexOf('\n## ', i + 1); return report.slice(i, e < 0 ? undefined : e); };
const line = (t) => { const l = report.split('\n').find((x) => x.includes(t)); expect(l, t).toBeTruthy(); return l; };

/** The reassessment: the real diff is wider than the plan, the shipped review policy asks for a look, and the finding has its fix. */
const reassess = (item) => {
  const r = S.reassessed.find((x) => x.item === item); const touched = new Set(r.commits.flatMap(changed)); const wider = r.alsoNeeded.filter((f) => touched.has(f) && !r.planned.includes(f)); expect(wider).toEqual(r.alsoNeeded);
  expect(evaluateReviewPolicy({ signals: { 'wider-than-goal': wider.length > 0 }, doneCriteria: [{ id: item, verified: true }] })).toMatchObject({ action: 'independent-review', signalsHit: ['wider-than-goal'] });
  expect(evaluateReviewPolicy({ signals: { 'wider-than-goal': false }, doneCriteria: [{ id: item, verified: true }] }).action).toBe('finish'); expect(r.decision).toMatch(/^kept: /); expect(r.newAuthority).toMatch(/^none/); expect(hasCase(r.test), r.test).toBe(true); return r;
};
/** The smallest change: only the listed files changed, by the listed number of lines, and the contract cases exist. */
const smallest = (item, most) => {
  const s = scoped(item); let sum = 0; for (const c of s.commits) { const own = changed(c.commit); for (const [f, n] of Object.entries(c.added)) { expect(own, f).toContain(f); expect(added(c.commit, f), f).toBe(n); sum += n; } }
  expect(sum).toBeLessThanOrEqual(most); for (const id of s.contract) expect(hasCase(id), id).toBe(true); return s;
};
const established = (item) => {
  const list = S.established.filter((e) => e.item === item); expect(list).toHaveLength(3);
  for (const e of list) {
    expect(text(e.file), e.symbol).toMatch(new RegExp(`export (?:async )?function ${e.symbol}\\b`)); expect(text(e.caller), `${e.caller} uses ${e.symbol}`).toContain(e.uses ?? `${e.symbol}(`);
    if (e.observed) { expect(at(e.observed, arms), e.observed).toEqual(e.value); expect(at(e.before, arms), e.before).toEqual(e.beforeValue); } else expect(text(e.test)).toMatch(/\bit\('/);
  }
};
const master = (id) => {
  expect(L.sources).toHaveLength(1); expect(S.master).toMatchObject({ ref: L.sources[0].ref, sha256: L.sources[0].sha256 }); const m = [J.master].flat(); expect(m.map((x) => [x.ref, x.sha256])).toEqual([[S.master.ref, S.master.sha256]]);
  expect(S.master.rows[id]).toBe(L.requirements.find((r) => r.id === id).textSha); expect(S.checkout.journeyCandidate).toBe(J.candidate.commit); git('merge-base', '--is-ancestor', J.candidate.commit, 'HEAD');
};

describe('V5-03 slice record', () => {
  it('V5-03:035 who may write what is written down, and each lasting effect has one controller in the shipped code', () => {
    expect(S.authority.externalEffects).toEqual([]); for (const w of ['push', 'tag', 'publish']) expect(S.authority.mayNot).toContain(w); expect(S.authority.controllers).toHaveLength(4);
    for (const c of S.authority.controllers) expect(text(c.file), c.symbol).toMatch(new RegExp(`export (?:async )?function ${c.symbol}\\b`));
    const files = git('log', '--name-only', '--format=', `${S.checkout.startedFrom}..${J.candidate.commit}`).split('\n').filter(Boolean); expect(files.length).toBeGreaterThan(10); expect(files.filter((f) => !S.authority.mayWrite.some((d) => f.startsWith(d)))).toEqual([]);
  });
  it('V5-03:041 the decision seam: shipped function, real caller, effect seen in the installed version and in the one before', () => { established('041'); });
  it('V5-03:181 stop, publish and file guard: shipped function, real caller, effect seen before and after', () => { established('181'); });
  it('V5-03:051 the seam change reached the prompt hook, was looked at again and kept for a found defect', () => { expect(reassess('051').finding).toContain('repeated request dropped the applied answer'); expect([arms.prev.settle.repeat.accept, arms.cand.settle.repeat.playbookId]).toEqual([null, 'bug-fix']); });
  it('V5-03:112 the routing change reached the scheduler, was looked at again and still refuses a second writer', () => { expect(reassess('112').finding).toContain('the real writer was refused'); expect(arms.cand.lanes.sameFile.denied).toBe(true); });
  it('V5-03:173 the verification change reached the accept step, was looked at again and left the publish checks alone', () => {
    const r = reassess('173'); expect(arms.cand.longTask.route2.reason).toContain('verificationDepth='); expect(arms.prev.longTask.route2.escalatedLane).toBeNull(); for (const c of r.commits) expect(changed(c).some((f) => f.endsWith('mission/plan.mjs'))).toBe(false); expect(arms.cand.authority.noGrant.exit).toBe(1);
  });
  it('V5-03:052 the seam change is three files; the other files of those commits changed in comments only', () => {
    smallest('052', 90); const real = new Set(S.scope.flatMap((s) => s.commits.flatMap((c) => Object.keys(c.added)))); const other = changed(S.commentsOnly.commit).filter((f) => !real.has(f)); expect(other).toEqual([...S.commentsOnly.files].sort());
    for (const f of other) expect(code(S.commentsOnly.commit, f) === code(`${S.commentsOnly.commit}^`, f), f).toBe(true); expect(code(S.commentsOnly.commit, [...real].find((f) => f.endsWith('schedule.mjs'))) === code(`${S.commentsOnly.commit}^`, [...real].find((f) => f.endsWith('schedule.mjs')))).toBe(false);
  });
  it('V5-03:113 the routing change is three files, and the lanes it did not concern kept their model', () => { smallest('113', 60); expect([arms.cand.lanes.read.tier, arms.cand.lanes.code.tier]).toEqual([arms.prev.lanes.read.tier, arms.prev.lanes.code.tier]); });
  it('V5-03:235 the measurement adds no product line: harness and tests only', () => { expect(smallest('235', 0).commits).toEqual([]); for (const c of ['707c2819', '925ce1b1', '5960d87a', 'e544d8e6']) expect(git('show', '--name-only', '--format=', c, '--', ...PRODUCT), c).toBe(''); });
  it('V5-03:054 another session can go on: commit, next step, commands and record are all there', () => {
    git('merge-base', '--is-ancestor', S.resume.commit, 'HEAD'); expect(S.resume.nextAction.length).toBeGreaterThan(20); expect(json(S.resume.record).candidate.commit).toBe(S.resume.commit); const named = S.resume.commands.join(' ').split(' ').filter((w) => /^(?:scripts|tests)\//.test(w)); expect(named).toHaveLength(3); for (const f of named) expect(text(f).length, f).toBeGreaterThan(500);
  });
  it('V5-03:071 the permission check costs the same with and without a decision, so no cache, setting or layer was added for it', () => {
    expect(S.added).toEqual({ primitives: [], caches: [], settings: [], dependencies: [] }); const t = J.scenarios.timing.samples; const p = (m) => t.filter((s) => s.arm === 'cand' && s.mode === m).map((s) => s.permission); expect(Math.min(...p('cached'))).toBeLessThan(Math.max(...p('off'))); expect(Math.min(...p('off'))).toBeLessThan(Math.max(...p('cached')));
    const files = git('diff', '--name-only', '--diff-filter=A', S.checkout.startedFrom, J.candidate.commit, '--', ...PRODUCT); expect(files).toBe(''); const deps = (r) => JSON.parse(git('show', `${r}:package.json`)).dependencies; expect(deps(J.candidate.commit)).toEqual(deps(S.checkout.startedFrom));
  });
  it('V5-03:188 V5-03:189 the unchanged stop hook keeps its earlier tests, and the changed part names its requirements and its limits', () => {
    const r = S.reuse[0]; expect(git('diff', '--name-only', r.unchangedFrom, r.unchangedTo, '--', r.file)).toBe(''); for (const f of r.tests) expect(text(f), f).toContain('owner-stop-gate'); const c = S.changeRequirements; for (const id of c.ids) expect(text(c.file)).toMatch(new RegExp(`\\bit\\('[^']*${id}\\b`));
    expect(git('show', '--name-only', '--format=', c.commit)).toContain(c.file); expect(changed(c.commit)).toEqual(Object.keys(scoped('181').commits[0].added).sort()); smallest('181', 20); expect(c.outOfScope).toContain('the publish checks');
  });
  it('V5-03:222 no outside effect and no unrelated rewrite: each product file of these commits is named with its reason', () => {
    const named = new Set([...S.commentsOnly.files, ...S.scope.flatMap((s) => s.commits.flatMap((c) => Object.keys(c.added)))]); expect(S.commentsOnly.reason).toContain('size limit'); for (const c of ['7c8743f1', '6623f861', 'ea5487fd']) expect(changed(c).filter((f) => !named.has(f)), c).toEqual([]); expect(S.authority.externalEffects).toEqual([]);
  });
  it('V5-03:254 V5-03:277 V5-03:300 V5-03:429 the record, the ledger and the journey use the same master text, and the tested tree is part of this one', () => { for (const id of ['254', '277', '300', '429']) master(id); });
  it('V5-03:327 V5-03:482 A06, A07, A08, A11, A13 and A25 each point to their case; A13 has source, revision, caller and proof, A25 says what is open', () => {
    expect(S.acceptance.map((a) => a.id)).toEqual(['A06', 'A07', 'A08', 'A11', 'A13', 'A25']); for (const a of S.acceptance) { expect(text(a.file), a.id).toMatch(new RegExp(`\\bit\\('[^']*${a.title}\\b`)); expect(a.state === 'observed' || a.open.length > 60, a.id).toBe(true); }
    const { source, symbol, revision, caller, proof } = S.a13; expect(git('show', `${revision}:${source}`)).toContain(`export function ${symbol}`); expect(git('show', `${revision}:${caller}`)).toContain(symbol); for (const [k, v] of Object.entries(proof)) expect(arms.cand.authority[k].exit, k).toBe(v);
    const long = J.scenarios.live.long; expect(long.close.verdict).toBe('not-closable'); expect(long.calls.every((c) => c.status === 'timeout')).toBe(true); expect(J.scenarios.live.gateway.close.verdict).toBe('closable');
  });
  it('V5-03:329 V5-03:493 each run keeps its command, its producer and its exact status, and the other parts of the work point to their case', () => {
    for (const r of S.runs) { expect(at(r.at), r.area).toEqual(r.status); expect(r.command.length * r.owner.length, r.area).toBeGreaterThan(0); } expect(arms.cand.authority.noGrant.command).toBe(S.runs[3].command); expect(J.scenarios.live.long.sessions[0].command.startsWith(S.runs[4].command)).toBe(true); expect(J.scenarios.live.gateway.calls.at(-1).observedModel).toBe('gpt-6-luna');
    expect(Object.keys(S.remaining)).toHaveLength(6); for (const [k, id] of Object.entries(S.remaining)) expect(hasCase(id), k).toBe(true);
  });
  it('V5-03:427 V5-03:487 V5-03:488 V5-03:489 the Vietnamese report gives the real number of prompts, the changed step, its source and the supported action', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true }); const v = J.scenarios.live; const prompts = v.long.sessions.length + v.three.sessions.length; expect(prompts).toBe(3); expect(line('**Chạy thật**')).toContain(`gửi ${prompts} yêu cầu`); expect(v.long.finalTest).toBe(0);
    const g = line('**Dịch vụ quyết định thật**'); expect(g).toContain(v.gateway.calls.at(-1).observedModel); expect(g).toContain(`sau ${v.gateway.route2.fixLoop} lần`); expect(g).toContain(`nhánh ${v.gateway.route2.escalatedLane}`); expect(v.gateway.after.lane).toBe(v.gateway.route2.escalatedLane); expect(v.gateway.run4).toBe(0);
    const src = line('**Nguồn của lựa chọn**'); expect(src).toContain('từ model'); expect(src).toContain('đã lưu'); expect(src).toContain('quy tắc'); expect([arms.cand.settle.first.accept.eligibility.source, arms.cand.settle.tie.accept.reason, arms.cand.fallback.down.accept.applied]).toEqual(['model', 'saved-preference', false]);
  });
  it('V5-03:490 V5-03:491 V5-03:492 V5-03:495 the report quotes calls, plan, lanes and before/after times exactly as recorded, with workload and limits', () => {
    const open = (a) => Object.values(arms[a].intake.prompts).filter((p) => p.playbookReason === 'ambiguous-route').length; const r = line('**Chạy mô phỏng trên gói đã cài**'); expect(r).toContain(`giảm từ ${open('prev')} xuống ${open('cand')}`); expect(r).toContain(`giảm từ ${arms.prev.lanes.report.denied.total} xuống ${arms.cand.lanes.report.denied.total}`);
    expect(r).toContain('gửi lại thì không gọi'); expect(arms.cand.settle.repeat.calls).toBe(0); expect(Math.max(...Object.values(arms.cand.intake.prompts).map((p) => p.calls))).toBe(1); expect(line('**Chạy thật**')).toContain(`${J.scenarios.live.three.schedule.admitted} agent phụ`);
    const t = J.scenarios.timing.samples; const med = (a, m) => { const v = t.filter((s) => s.arm === a && s.mode === m).map((s) => s.prompt).sort((x, y) => x - y); expect(v).toHaveLength(5); return v[2]; };
    for (const [name, m] of [['Không hỏi dịch vụ', 'off'], ['Dùng câu trả lời đã lưu', 'cached'], ['| Hỏi dịch vụ', 'inline']]) expect(line(name)).toMatch(new RegExp(`\\| ${med('prev', m)} ms \\| ${med('cand', m)} ms \\|$`));
    const loads = t.map((s) => s.load); expect(line('**Thời gian**')).toContain(`tải máy ${Math.round(Math.min(...loads))}–${Math.round(Math.max(...loads))}`); expect(report).toContain('không kết luận bản nào nhanh hơn'); expect(report).toContain('Bản trên npm chưa có');
    const left = part('## Cần làm thêm'); for (const w of ['omp', 'Windows', 'Linux', 'chưa phát hành', 'chưa có bằng chứng']) expect(left).toContain(w);
  });
});
