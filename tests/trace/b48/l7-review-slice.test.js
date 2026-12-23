// V5-07 record of the slice: the review path and its owners, what changed since 5.2.83, the measured comparison and the
// Vietnamese report, each checked against the tree and the recorded runs. Plan: 8 cases, no fixture; reads committed files only.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ev = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l7-review-${n}.json`));
const s = ev('slice'); const base = ev('journey-baseline-5.2.83').rows; const rec = ev('live'); const live = rec.live; const cost = ev('cost');
const report = text('docs/release/evidence/v5-b48-l7-review-report.vi.md');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const med = (a) => { const v = [...a].sort((x, y) => x - y); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.(?:mjs|js)$/.test(e.name) ? [`${d}/${e.name}`] : []));
const [b, c] = ['baseline', 'candidate'].map((arm) => cost.rows.filter((r) => r.arm === arm));

describe('V5-07 slice record', () => {
  it('V5-07:024 V5-07:036 the master and the Playbook rules it relied on are the ones in the repository', () => {
    expect(JSON.parse(text(`docs/release/v5-trace/${s.master.row}.json`)).sources[0]).toMatchObject({ ref: s.master.source, sha256: s.master.sha256, requirements: s.master.requirements });
    for (const r of s.playbookObligations) expect(text(r.playbook).replace(/\s+/g, ' ')).toContain(r.rule);
    expect(text('tests/trace/b48/l7-installed-review-journey.test.js')).toContain('getPackedFiles({ dryRun: false'); expect(base.expected).toMatchObject({ firstFinal: 'CẦN SỬA', followUp: 'ĐẠT' });
  });

  it('V5-07:041 V5-07:046 V5-07:061 V5-07:081 V5-07:101 V5-07:121 V5-07:161 V5-07:181 V5-07:201 V5-07:221 every part of the review has one named owner in the code and was seen working in 5.2.83', () => {
    for (const [part, f] of Object.entries(s.functions)) expect(text(f.file), part).toMatch(new RegExp(`function ${f.symbol}\\(`));
    // activation, evidence, timing of the request, answer, finding, decision, availability, authority, advisor entry, cost
    expect(base.start).toMatchObject({ blocked: [], exit: 0 }); expect(base.packet).toMatchObject({ master: true, diff: true, evidence: true, untracked: true, sandbox: 'read-only' }); expect(base.ordinary).toEqual({ reviewerCalls: 0, state: false });
    expect(base.first.findings[0]).toMatchObject({ severity: 'critical', status: 'OPEN' }); expect([base.before.accept, base.after.accept]).toEqual([1, 0]); expect(base.follow.verdict).toBe('ĐẠT');
    expect(base.down.status).toBe('failed'); expect(base.approvedOnly.verdict).toBe('not-closable'); expect(base.advise).toMatchObject({ exit: 0, sameLedger: true }); expect(base.timing.rounds.length).toBeGreaterThan(3);
    // the release gate reads verification and an independent receipt, never this advisor
    const guard = text(s.releaseGate.file); expect(guard).not.toMatch(/sol-review|storage\/sol/i); expect(guard).toContain('review receipt not found'); expect(guard).toContain('verification evidence not found');
  });

  it('V5-07:045 V5-07:051 V5-07:052 V5-07:112 V5-07:113 V5-07:173 V5-07:234 V5-07:235 small changes since 5.2.83, the same callers, no second reviewer', () => {
    const files = Object.values(s.parts); const since = git('log', '--no-merges', '--format=%H', `v${s.baselineRelease}..HEAD`, '--', ...files).split('\n').reverse();
    // later changes of the review path belong to the V5-01 slice and are listed, with their tests, in its record
    const mine = [...new Set(s.changes.map((x) => x.commit))]; const v501 = JSON.parse(text('docs/release/evidence/v5-b48-l5-admission-slice.json')).changes.filter((x) => files.includes(x.file) && !mine.includes(x.commit)); for (const x of v501) expect(text(x.file)).toContain(x.adds);
    expect([...since].sort()).toEqual([...new Set([...mine, ...v501.map((x) => x.commit)])].sort());
    for (const x of s.changes) {
      const diff = git('show', '--format=', x.commit, '--', x.file).split('\n'); const added = diff.filter((l) => /^\+(?!\+)/.test(l));
      expect(added.length, x.commit).toBeLessThanOrEqual(20); expect(added.join('\n')).toContain(x.adds); expect(text(x.file)).toContain(x.adds); expect(added.join('\n')).not.toMatch(/\bfrom ['"](?!node:|\.\/)|spawn\(|process\.env/); expect(text(x.test)).toMatch(/^\s*it\(/m);
    }
    const importers = [...walk('src'), ...walk('bin'), ...walk('template_project/.claude')].filter((f) => f !== s.parts.runner && f !== s.parts.advisor && /(?:from|import\() ?['"][^'"]*sol-review\.mjs|'sol-review\.mjs'\)/.test(text(f))); expect(importers.sort()).toEqual(Object.keys(s.callers).sort());
    // the advisor, itself a part of the review, takes one thing from the runner: the read-only view of a session's state
    expect([...text(s.parts.advisor).matchAll(/const \{ ([^}]*) \} = await import\([^\n]*sol-review\.mjs/g)].map((m) => m[1])).toEqual(['readSolState']);
    // only the review runner and the single-question advisor start the reviewer process
    expect([...walk('src'), ...walk('template_project/.claude')].filter((f) => /function spawnCodex\(/.test(text(f))).sort()).toEqual([s.parts.advisor, s.parts.runner].sort()); expect(s.scope).toMatchObject({ newReviewer: false, newDependency: false, newConfiguration: false });
  });

  it('V5-07:053 V5-07:073 V5-07:099 V5-07:114 V5-07:134 V5-07:160 the runner alone keeps the review record; the gate goes through it and the advisor has its own file', async () => {
    const keepers = [...walk('src'), ...walk('bin'), ...walk('template_project/.claude')].filter((f) => /['"]storage['"], ['"]sol-review['"]/.test(text(f))); expect(keepers.sort()).toEqual([s.parts.advisor, s.parts.runner].sort());
    expect(text(s.parts.advisor)).toMatch(/'sol-review', 'advisor', 'v2'/); expect(text(s.parts.gate)).toMatch(/import\([^)]*sol-review\.mjs|from '[^']*sol-review\.mjs'/); expect(text(s.parts.gate)).not.toMatch(/writeFile|renameSync/);
    // observed: the separate advisor call left the record alone, a late verdict changed nothing, a finding kept its candidate
    expect(base.advise.sameLedger).toBe(true); expect(base.stale.recovery).toContain('changed nothing'); expect(live.ledger.plan.findings[0].raisedOn).toBeTruthy();
  });

  it('V5-07:035 V5-07:228 V5-07:393 the reviewer has no write access and nothing left the machine', () => {
    expect(base.packet).toMatchObject({ sandbox: 'read-only', ephemeral: true }); expect(live).toMatchObject({ untouched: true, tags: '', remote: '' }); expect(s.authority.externalEffects).toEqual([]);
    expect(text('scripts/e2e/v5-review-journey-installed.mjs')).toContain("throw new Error('live arm must not use the real HOME')");
  });

  it('V5-07:040 V5-07:094 V5-07:132 V5-07:155 V5-07:193 V5-07:216 V5-07:260 V5-07:389 V5-07:412 V5-07:425 V5-07:435 the comparison is matched and complete, and shows no repeated review a cache could remove', () => {
    expect(cost.versions).toEqual({ baseline: s.baselineRelease, candidate: s.candidateVersion }); expect(b.map((r) => r.round)).toEqual(c.map((r) => r.round)); expect(b.length).toBeGreaterThanOrEqual(7);
    expect(new Set(cost.rows.filter((_, i) => i % 2 === 0).map((r) => r.arm)).size).toBe(2); // the arm that goes first alternates
    for (const r of cost.rows) {
      expect(r.verdicts).toEqual(['ĐỒNG Ý', 'CẦN SỬA', 'ĐẠT', 'no-material-change', 'failed']); expect(r.closed).toBe('closable');
      expect(r.reviewerCalls).toEqual({ plan: 1, first: 1, follow: 1, repeat: 0 }); // the unchanged candidate is answered without the reviewer
      expect(r.load).toBeGreaterThan(0);
    }
    for (const [step, v] of Object.entries(cost.summary)) for (const [arm, rows] of [['baseline', b], ['candidate', c]]) expect(v[arm].medianMs, step).toBeCloseTo(med(rows.map((r) => r.ms[step])), 0);
    expect(cost.reviewer).toContain('excluded'); expect(s.scope).toMatchObject({ newCache: false, newPrimitive: false });
  });

  it('V5-07:222 review time and correction time are compared for the same requirements: same verdicts, same reviewer calls, no speed claimed', () => {
    const work = (r) => ({ calls: r.reviewerCalls, review: r.verdicts.slice(0, 4), closed: r.closed }); for (const [x, y] of b.map((r, i) => [r, c[i]])) expect(work(x)).toEqual(work(y));
    const time = (rows, step) => med(rows.map((r) => r.ms[step])); for (const step of ['first', 'follow']) { expect(cost.summary[step].baseline.medianMs).toBeCloseTo(time(b, step), 0); expect(cost.summary[step].candidate.medianMs).toBeCloseTo(time(c, step), 0); }
    const range = (arm, step) => [cost.summary[step][arm].minMs, cost.summary[step][arm].maxMs]; for (const step of ['first', 'follow']) { const [p, q] = [range('baseline', step), range('candidate', step)]; expect(p[0] < q[1] && q[0] < p[1], step).toBe(true); }
    expect(cost.workload).toMatch(/one finding, one correction, one follow-up/); expect(report).toContain('không kết luận bản nào nhanh hơn');
  });

  it('V5-07:328 V5-07:351 each inapplicable case holds under the condition written next to it', () => {
    const [fix, stale] = s.notApplicable; expect(fix.condition).toContain('the tests changed'); expect(live.ledger.plan.findings[0].verify).toContain('EFATAL_Q9'); expect(live.ledger.plan.findings).toHaveLength(1);
    expect(stale.condition).toContain('one plan and one final call'); expect(live.jobs.map((j) => [j.phase, j.status])).toEqual([['plan', 'done'], ['final', 'done']]); expect(base.stale.reason ?? base.stale.status).toMatch(/stale|rejected/);
    expect(s.open.every((x) => x.prerequisite.length > 20)).toBe(true);
  });

  it('V5-07:227 V5-07:259 V5-07:388 V5-07:411 V5-07:434 V5-07:495 the Vietnamese report separates live from replay, quotes only recorded numbers and does not credit the advisor with the fix', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true });
    const [done, proof, open] = ['## Đã làm', '## Đã kiểm chứng', '## Cần làm thêm'].map((t, i, a) => report.slice(report.indexOf(t), i < 2 ? report.indexOf(a[i + 1]) : undefined));
    const lines = proof.split('\n'); const at = (t) => lines.findIndex((l) => l.includes(t)); expect(at('**Chạy thật**')).toBeGreaterThan(0); expect(at('**Chạy mô phỏng trên gói đã cài**')).toBeGreaterThan(at('**Chạy thật**'));
    expect(proof).toContain(`${Math.round(live.wallMs / 1000)} giây, ${live.turns} lượt`); expect(proof).toContain(live.primaryModels[0]); expect(proof).toContain('do agent chính tự tìm ra, không phải Sol'); expect(done).toContain('hỏi riêng một câu');
    const rows = { 'Bật review': 'start', 'Góp ý kế hoạch': 'plan', 'Review lần đầu': 'first', 'Review lại sau khi sửa': 'follow', 'Gọi lại khi chưa đổi gì': 'repeat', 'Reviewer không dùng được': 'down' };
    const shown = lines.filter((l) => / ms \|$/.test(l)).map((l) => l.split('|').map((x) => x.trim()).filter(Boolean)); expect(shown.map((r) => r[0])).toEqual(Object.keys(rows));
    for (const [name, x, y] of shown) { const v = cost.summary[rows[name]]; for (const [cell, z] of [[x, v.baseline], [y, v.candidate]]) expect(Math.abs(parseFloat(cell) - z.medianMs), name).toBeLessThanOrEqual(0.5); }
    expect(proof).toContain('không tính thời gian Sol trả lời'); expect(proof).toContain('macOS arm64'); for (const w of ['Windows', 'Linux', 'phiên thật']) expect(open).toContain(w);
  });
});
