import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { check, load, openRows, render, REPORT } from '../../scripts/release/final-report.mjs';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const state = load(ROOT);
const report = readFileSync(path.join(ROOT, REPORT), 'utf8');
const part = (from, to) => report.slice(report.indexOf(from), report.indexOf(to, report.indexOf(from)));
const done = part('## Đã làm', '## Đã kiểm chứng');
const proof = part('## Đã kiểm chứng', '## Cần làm thêm');
const left = report.slice(report.indexOf('## Cần làm thêm'));

/** What the owner reads about one group: outcome, figures with their condition, limits. */
const summary = (ws) => ({
  outcome: state.record.claims.filter((c) => c.ws === ws && !openRows(state.ledger, c).length && done.includes(`- ${c.vi}`)).length,
  figures: proof.split('\n').filter((l) => l.startsWith('| V5-') && l.split('|')[1].includes(`V5-${ws}`)),
  conditions: proof.split('\n').some((l) => l.startsWith('- V5-') && l.split(':')[0].includes(`V5-${ws}`)),
  limit: proof.split('\n').filter((l) => l.startsWith(`- V5-${ws} `)).length,
});

describe('what the final report tells the owner about each group', () => {
  it('is in Vietnamese and is the text the record and the ledger give now', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toEqual({ ok: true, findings: [] });
    expect(render(ROOT, state)).toBe(report);
  });

  for (const [ws, what] of [['13', 'before and after of the clean-up'], ['16', 'Rust behaviour, parity and benchmark'], ['17', 'memory behaviour and measurements'], ['18', 'the measured path, scoped edits and limits'], ['19', 'diagnosis gains and what was not measured'], ['11', 'speed and platform coverage of updates']]) {
    it(`V5-${ws}: ${what}`, () => {
      const s = summary(ws);
      expect(s.outcome).toBeGreaterThan(ws === '11' ? 0 : 3);
      expect(s.figures.length).toBeGreaterThan(0);
      for (const f of s.figures) { const [, , , before, after] = f.split('|'); expect(before).toMatch(/: [\d,]+ /); expect(after).toMatch(/: [\d,]+ /); }
      expect(s).toMatchObject({ conditions: true, limit: 1 });
    });
  }

  it('V5-14 V5-15: outcome, figures, delivery status, open conditions and the choice left to the owner', () => {
    for (const ws of ['14', '15']) { const s = summary(ws); expect(s.outcome).toBeGreaterThan(5); expect(s.figures.length).toBeGreaterThan(0); }
    expect(proof).toMatch(/^Trạng thái phát hành: bản \d+\.\d+\.\d+/m);
    const open = Object.values(state.ledger).flatMap((w) => Object.values(w.rows)).filter((r) => r.status !== 'done' && r.status !== 'na').length;
    expect(left).toContain(open ? `- Còn ${open} điều kiện chưa đủ bằng chứng.` : '- Mọi điều kiện của 20 nhóm đã đóng.');
    for (const c of state.record.choices) expect(left).toContain(`- Chờ chủ dự án chọn: ${c}`);
  });

  it('a limit without its record is refused', () => {
    const broken = structuredClone(state);
    broken.record.limits[0].record = 'docs/release/evidence/none.json';
    expect(check(ROOT, broken)).toContain(`V5-${broken.record.limits[0].ws}: missing docs/release/evidence/none.json`);
  });
});
