// V5-10 record of the slice: what changed at the closure owner, the measured comparison with 5.2.83 and the Vietnamese
// report, each checked against the tree and the installed records. Plan: 4 cases, no fixture; reads committed files only.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ev = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l7-verify-${n}.json`));
const s = ev('slice'); const base = ev('journey-baseline-5.2.83'); const cost = ev('cost');
const report = text('docs/release/evidence/v5-b48-l7-verify-report.vi.md');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const med = (a) => { const v = [...a].sort((x, y) => x - y); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const mission = path.posix.dirname(s.owner);

describe('V5-10 slice record', () => {
  it('V5-10:034 V5-10:052 the closure path was seen working in 5.2.83 first, and each change since then has its own contract and test', () => {
    expect(base.version).toBe(s.baselineRelease); expect(base.rows.closed).toMatchObject({ exit: 0, verdict: 'closable' }); expect(base.rows['open-first'].verdict).toBe('not-closable');
    const owner = text(s.owner);
    for (const c of s.changes) {
      const diff = git('show', '--format=', c.commit, '--', mission); // the piece is new in that commit and still used by the owner
      expect(diff.split('\n').some((l) => l.startsWith('+') && l.includes(c.adds)), c.adds).toBe(true); expect(owner).toContain(c.adds);
      expect(text(c.test), c.test).toMatch(/^\s*it\(/m); expect(c.contract.length).toBeGreaterThan(30);
      // nothing in that commit reaches the owner's dependencies: only the mission folder's own modules are imported
      expect(diff.split('\n').filter((l) => /^\+import .* from ['"](?!\.\/|node:)/.test(l))).toEqual([]);
    }
  });

  it('V5-10:071 V5-10:155 V5-10:216 the comparison is matched, interleaved and complete, and shows no repeated work a cache or a new primitive could remove', () => {
    expect(cost.versions).toEqual({ baseline: s.baselineRelease, candidate: s.candidateVersion });
    const [b, c] = ['baseline', 'candidate'].map((arm) => cost.rows.filter((r) => r.arm === arm));
    expect(b.map((r) => r.round)).toEqual(c.map((r) => r.round)); expect(b.length).toBeGreaterThanOrEqual(7);
    expect(new Set(cost.rows.filter((_, i) => i % 2 === 0).map((r) => r.arm)).size).toBe(2); // the arm that goes first alternates
    // the same work with the same decisions in every round: seven runs, and asking again adds none
    for (const r of cost.rows) { expect(r.verdicts).toEqual(b[0].verdicts); expect(r.runs).toBe(7); expect(r.repeat).toEqual({ runsBefore: 6, runsAfter: 6 }); }
    const steps = { closure: ['open-first', 'worker-claim', 'after-failed-check', 'partial', 'closed', 'closed-again', 'after-steer', 'after-edit', 'final'] };
    for (const [arm, rows] of [['baseline', b], ['candidate', c]]) expect(cost.summary.closure[arm].medianMs).toBeCloseTo(med(rows.map((r) => med(steps.closure.map((id) => r.ms[id])))), 0);
    for (const v of Object.values(cost.summary)) { const d = v.candidate.medianMs - v.baseline.medianMs; expect(d).toBeGreaterThanOrEqual(0); expect(d).toBeLessThanOrEqual(13); } // what the report states: never faster, 13 ms at most
    // a closure check costs about what a status command does: the evaluation itself is not where the time goes
    for (const rows of [b, c]) expect(med(rows.map((r) => r.ms.closed)) - med(rows.map((r) => r.ms['status-closed']))).toBeLessThan(250);
    expect(s.scope).toMatchObject({ newDependency: false, newConfiguration: false, newCache: false, newPrimitive: false });
  });

  it('V5-10:413 V5-10:436 the limits of platform, mode, configuration and policy are those of the recorded runs', () => {
    expect([base.platform, cost.platform]).toEqual(['darwin-arm64', 'darwin-arm64']); expect(s.coverage.platform).toBe('macOS arm64');
    expect(s.coverage.mode).toContain('replay'); expect(base.rows.review.effects).toEqual([]); expect(s.coverage.policy).toContain('not to publish');
    expect(s.open.every((x) => x.prerequisite.length > 20)).toBe(true); expect(s.open.map((x) => x.what).join()).toMatch(/Windows and Linux.*published version.*live agent/);
  });

  it('V5-10:259 V5-10:434 the Vietnamese report separates replay from live, quotes only recorded numbers and keeps what is missing', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true });
    const [, proof, open] = ['## Đã làm', '## Đã kiểm chứng', '## Cần làm thêm'].map((t, i, a) => report.slice(report.indexOf(t), i < 2 ? report.indexOf(a[i + 1]) : undefined));
    expect(proof).toContain('**Chạy mô phỏng trên gói đã cài**'); expect(proof).toContain('**Chạy thật**: chưa có'); expect(proof).toContain('macOS arm64');
    const rows = { 'Nhận yêu cầu dài': 'entry', 'Một lần xét đóng': 'closure', 'Một lần kiểm tra có chạy test': 'check', 'Kết luận việc nền bị mất': 'job', 'Khôi phục sau khi nén': 'restore' };
    const shown = proof.split('\n').filter((l) => / ms \|$/.test(l)).map((l) => l.split('|').map((x) => x.trim()).filter(Boolean)); expect(shown.map((r) => r[0])).toEqual(Object.keys(rows));
    for (const [name, b, c] of shown) { const v = cost.summary[rows[name]]; for (const [cell, x] of [[b, v.baseline], [c, v.candidate]]) expect(Math.abs(parseFloat(cell) - x.medianMs), name).toBeLessThanOrEqual(0.5); }
    expect(proof).toContain('Bản mới không nhanh hơn'); for (const k of ['closure', 'restore']) expect(cost.summary[k].candidate.medianMs - cost.summary[k].baseline.medianMs).toBeGreaterThanOrEqual(2); for (const w of ['Windows', 'Linux', 'npm', 'phiên thật']) expect(open).toContain(w);
  });
});
