// V5-08 slice record: every statement in it is compared with git, with the shipped files or with the recorded journey.
// Light, no fixture.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './l4-decision-drive.mjs';
import { evaluateReviewPolicy } from '../../../template_project/.claude/ukit/index/review-policy.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const text = (f) => fs.readFileSync(path.join(REPO, f), 'utf8'); const json = (f) => JSON.parse(text(f)); const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1e8 }).trim();
const S = json('docs/release/evidence/v5-b48-l4-recovery-slice.json'); const J = json('docs/release/evidence/v5-b48-l4-recovery-journey.json'); const L = json('docs/release/v5-trace/V5-08.json'); const Z = J.scenarios; const D = Z.drives;
const PRODUCT = ['src', 'bin', 'template_project', 'native']; const changed = (c) => git('show', '--name-only', '--format=', c, '--', ...PRODUCT).split('\n').filter(Boolean).sort(); const added = (c, f) => Number(git('show', '--numstat', '--format=', c, '--', f).split('\t')[0]);
const DIR = 'tests/trace/b48/'; const all = fs.readdirSync(path.join(REPO, DIR)).filter((f) => /^(l4-(recovery|acceptance)|l5-recovery).*\.test\.js$/.test(f)).map((f) => text(DIR + f)).join('\n'); const hasCase = (id, from = all) => new RegExp(`\\bit\\('[^'\\n]*${id}\\b`).test(from);
const at = (arm, p) => { const v = p.split('.').reduce((o, k) => o?.[k], D[arm]); expect(v, `${arm} ${p}`).toBeDefined(); return typeof v === 'string' ? v : JSON.stringify(v); }; const report = S.reportVi.join('\n');
const line = (t) => { const l = report.split('\n').find((x) => x.includes(t)); expect(l, t).toBeTruthy(); return l; }; const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

/** The reassessment: the real diff is wider than the plan, the shipped review policy asks for a look, and the finding has its test. */
const reassess = (item) => {
  const r = S.reassessed.find((x) => x.item === item); const touched = new Set(r.commits.flatMap(changed)); expect(r.alsoNeeded.length).toBeGreaterThan(0); for (const f of r.alsoNeeded) { expect(touched.has(f), f).toBe(true); expect(r.planned).not.toContain(f); }
  const ask = (wider) => evaluateReviewPolicy({ signals: { 'wider-than-goal': wider }, doneCriteria: [{ id: item, verified: true }] }).action; expect([ask(true), ask(false)]).toEqual(['independent-review', 'finish']); expect(r.decision).toMatch(/^kept: /); expect(r.newAuthority).toMatch(/^none/); expect(hasCase(r.test), r.test).toBe(true); return r;
};
/** The smallest change: the listed product files are all the commit changed, with the listed number of new lines, and the contract cases exist. */
const smallest = (item, most) => {
  const s = S.scope.find((x) => x.item === item); let sum = 0; for (const c of s.commits) { expect(changed(c.commit)).toEqual(Object.keys(c.added).sort()); for (const [f, n] of Object.entries(c.added)) { expect(added(c.commit, f), f).toBe(n); sum += n; } }
  expect(sum).toBeGreaterThan(0); expect(sum).toBeLessThanOrEqual(most); for (const id of s.contract) expect(hasCase(id), id).toBe(true);
};
const established = (item) => {
  const list = S.established.filter((e) => e.item === item); expect(list).toHaveLength(3);
  for (const e of list) { expect(text(e.file), e.symbol).toMatch(new RegExp(`export (?:(?:async )?function|const) ${e.symbol}\\b`)); expect(text(e.caller), `${e.caller} uses ${e.symbol}`).toContain(e.uses ?? `${e.symbol}(`); expect(at('cand', e.observed)).toContain(e.value); if (e.beforeValue) expect(at('prev', e.observed)).toContain(e.beforeValue); else expect(at('prev', e.observed)).not.toContain(e.value); }
};

describe('V5-08 slice record', () => {
  it('V5-08:041 one task, one controller, its jobs: shipped function, real caller, effect seen before and after', () => { established('041'); });
  it('V5-08:141 a changed source or request reopens proof: shipped function, real caller, effect seen before and after', () => { established('141'); });
  it('V5-08:181 project and session borders: shipped function, real caller, effect seen before and after', () => { established('181'); });
  it('V5-08:221 closing, open effects and lost jobs: shipped function, real caller, effect seen before and after', () => { established('221'); });
  it('V5-08:051 the lease change reached the proof rules, was looked at again and kept for a found defect', () => { expect(reassess('051').finding).toContain('still counted after the owner had changed the task'); });
  it('V5-08:112 the closing rule reached the launch record, was looked at again and only refuses more', () => { const r = reassess('112'); expect(r.finding).toContain('another task'); expect(r.newAuthority).toContain('unchanged source'); });
  it('V5-08:173 the STOP rule reached the publish check, was looked at again and still needs words of the owner', () => { expect(reassess('173').finding).toContain('stopped in another session'); expect(D.cand.resume.named.exit).toBe(1); expect(D.cand.resume.after.exit).toBe(0); });
  it('V5-08:234 the recovery change reached the end of a turn, was looked at again and sets no gate', () => { expect(reassess('234').finding).toContain('unfinished plan at the end of a turn'); });
  it('V5-08:052 the lease and proof change is small and names its contract', () => { smallest('052', 60); });
  it('V5-08:113 the receipt change is small and names its contract', () => { smallest('113', 60); });
  it('V5-08:235 the change for an effect begun without a plan is small and names its contract', () => { smallest('235', 10); });
  it('V5-08:351 V5-08:374 the cases that do not apply are named with their condition and the rule that applies instead', () => {
    for (const item of ['351', '374']) { const own = S.inapplicable.filter((x) => x.item === item); expect(own).toHaveLength(2); for (const x of own) { expect(x.condition.length * x.instead.length, x.case).toBeGreaterThan(400); expect(hasCase(x.title, text(x.file)), x.title).toBe(true); } }
  });
  it('V5-08:071 V5-08:132 V5-08:193 V5-08:155 V5-08:216 nothing was added to keep recovery fast: no file, setting or dependency', () => {
    expect(S.added).toEqual({ primitives: [], caches: [], settings: [], dependencies: [] }); const end = S.checkout.afterJourney.at(-1); for (const c of [J.candidate.commit, end]) git('merge-base', '--is-ancestor', c, 'HEAD');
    expect(git('diff', '--name-only', '--diff-filter=A', S.checkout.startedFrom, end, '--', ...PRODUCT)).toBe(''); const deps = (r) => JSON.parse(git('show', `${r}:package.json`)).dependencies; expect(deps(end)).toEqual(deps(S.checkout.startedFrom));
  });
  it('V5-08:254 V5-08:429 the record, the ledger and the journey use the same master text, and the tested tree is part of this one', () => {
    expect(L.sources).toHaveLength(1); expect(S.master).toMatchObject({ ref: L.sources[0].ref, sha256: L.sources[0].sha256 }); expect([J.master].flat().map((x) => [x.ref, x.sha256])).toEqual([[S.master.ref, S.master.sha256]]); for (const id of ['254', '429']) expect(S.master.rows[id]).toBe(L.requirements.find((r) => r.id === id).textSha); expect(S.checkout.journeyCandidate).toBe(J.candidate.commit);
  });
  it('V5-08:483 each reported result has its one source file and the command a user really calls', () => {
    expect(S.sources).toHaveLength(4); for (const s of S.sources) { expect(D.callers.cand.sameAsPackage[s.file.replace('template_project/.claude/ukit/', '')], s.file).toBe(true); expect(s.command).toMatch(/^ukit mission /); const w = s.command.split(' ')[2]; expect(text('src/cli/commands/mission.js'), w).toMatch(new RegExp(`['"]${w}['"]`)); expect(git('ls-files', s.file)).toBe(s.file); }
  });
  it('V5-08:493 the other parts of the work each point to their case', () => { expect(Object.keys(S.remaining)).toHaveLength(4); for (const [k, id] of Object.entries(S.remaining)) expect(hasCase(id), k).toBe(true); });
  it('V5-08:487 V5-08:492 the Vietnamese report gives the lost session, the same task and the proof that is asked for again as they were recorded', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true }); const pushes = D.cand.recovery.pushes; expect(line('**Mất phiên giữa chừng**')).toContain(`${pushes.length} tag`); expect(new Set(pushes).size).toBe(pushes.length); expect(D.cand.recovery.bMission).toBe(D.cand.recovery.mission);
    const stale = D.cand.recovery.driftClosure; expect(line('**Bằng chứng**')).toContain(`${stale.stale.length} trong ${stale.requirements.total} yêu cầu`); expect(stale.audit.find((r) => r.id === 'R-2').outcome).toBe('satisfied');
    expect(report).toContain('Bản trên npm chưa có'); const left = report.slice(report.indexOf('## Cần làm thêm')); for (const w of ['omp', 'Windows', 'Linux', 'chưa phát hành']) expect(left).toContain(w);
  });
  it('V5-08:495 V5-08:426 the report gives the recorded recovery times and repeated work before and after, with workload, load and limits', () => {
    const s = Z.resume.samples; const own = (arm, mode, k) => s.filter((x) => x.arm === arm && x.mode === mode).map((x) => x[k]); for (const [name, m] of [['| Tiếp tục', 'resume'], ['| Làm lại từ đầu', 'cold']]) { const again = own('cand', m, 'checkRunsAgain'); expect(new Set([...again, ...own('prev', m, 'checkRunsAgain')]).size).toBe(1); expect(line(name)).toContain(`| ${med(own('prev', m, 'doneMs'))} ms | ${med(own('cand', m, 'doneMs'))} ms | ${again[0]} |`); }
    const t = line('**Thời gian khôi phục**'); expect(t).toContain(`${own('cand', 'resume', 'doneMs').length} lượt`); const loads = s.map((x) => x.load); expect(t).toContain(`tải máy ${Math.round(Math.min(...loads))}–${Math.round(Math.max(...loads))}`); expect(report).toContain('không kết luận bản nào nhanh hơn'); for (const m of ['resume', 'cold']) { const [p, c] = ['prev', 'cand'].map((x) => own(x, m, 'doneMs')); expect(Math.max(...p) < Math.min(...c) || Math.max(...c) < Math.min(...p), m).toBe(false); }
  });
});
