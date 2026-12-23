// V5-14 measured impact: the Vietnamese report is checked cell by cell against the saved interleaved records, and by the
// shipped owner-report check. Plan: 3 cases, records are read only.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const D = path.resolve('docs/release/evidence');
const json = (n) => JSON.parse(fs.readFileSync(path.join(D, n), 'utf8'));
const cmp = json('v5-b48-l7-four-cases-compare.json');
const replay = json('v5-b48-l7-scanfix-replay.json');
const live = json('v5-b48-l7-scanfix-live.json');
const text = fs.readFileSync(path.join(D, 'v5-b48-l7-impact.vi.md'), 'utf8');
const IDS = ['clear', 'default', 'tie', 'effect'];
const tables = text.split(/\n\n/).filter((b) => b.startsWith('|')).map((b) => b.split('\n').slice(2).map((l) => l.split('|').slice(1, -1).map((c) => c.trim())));
const arm = (id) => cmp.runs.filter((r) => r.arm === id);
const stat = (a) => { const s = [...a].sort((x, y) => x - y); return `${Math.round(s[s.length >> 1])} (${Math.round(s[0])}–${Math.round(s.at(-1))})`; };

describe('V5-14 measured impact', () => {
  it('V5-14:435 both packages did the same four-case work in alternating order and reached the same accepted result', () => {
    expect(cmp.runs.map((r) => r.arm)).toEqual(['baseline', 'candidate', 'candidate', 'baseline', 'baseline', 'candidate']);
    expect([...new Set(arm('baseline').map((r) => r.version))]).toEqual(['5.2.83']);
    expect(new Set(cmp.runs.map((r) => JSON.stringify([r.platform, r.node, r.standIns]))).size).toBe(1);
    // same edits, same test outcomes and the same publish refusals in all six runs, otherwise a time is not comparable
    const outcome = (r) => JSON.stringify(IDS.map((id) => { const c = r.cases[id]; return [c.runs, c.verified, c.finalSha, c.published, c.refused, c.ownerTurns]; }));
    expect(new Set(cmp.runs.map(outcome)).size).toBe(1);
    expect(cmp.runs[0].cases.effect).toMatchObject({ published: 1 });
    expect(cmp.runs[0].cases.effect.refused.length).toBeGreaterThan(3);
    for (const id of IDS) for (const a of ['baseline', 'candidate']) expect(cmp.time[a][id].n, `${a} ${id}`).toBe(3);
  });

  it('V5-14:407 every number in the report is the recorded one', () => {
    const [questions, times, scan] = tables;
    const [o, n] = [arm('baseline')[0].cases, arm('candidate')[0].cases];
    expect(questions.map((r) => [r[1], r[2]])).toEqual(IDS.map((id) => [String(o[id].questions), String(n[id].questions)]));
    expect(times.map((r) => [r[1], r[2]])).toEqual(IDS.map((id) => ['baseline', 'candidate'].map((a) => stat(arm(a).map((x) => x.cases[id].totalMs)))));
    const asked = (a, c) => { const q = [...new Set(replay.replay.rows[a].filter((x) => x.case === c).map((x) => x.questions))]; expect(q, `${a} ${c}`).toHaveLength(1); return String(q[0]); };
    expect(scan.map((r) => [r[1], r[2]])).toEqual(scan.map((r) => ['baseline', 'candidate'].map((a) => asked(a, r[0].replaceAll('`', '')))));
    expect(scan.map((r) => r[0].replaceAll('`', '')).sort()).toEqual(Object.keys(replay.expected).sort());
    for (const a of ['baseline', 'candidate']) {
      const line = live.live[a].map((x) => `${x.ownerReplies} lần trả lời, ${(x.turns.reduce((s, t) => s + t.durationMs, 0) / 1000).toFixed(1)} giây`).join('; ');
      expect(text).toContain(`- \`${live.arms[a].version}\`: ${line}.`);
    }
  });

  it('V5-14:407 the report is Vietnamese, states its real scope and claims no speed gain', () => {
    const literals = ['5.2.83', '5.2.84', replay.platform, replay.node, 'giả lập', 'Windows và Linux chưa có số đo'];
    expect(checkOwnerReport({ reply: text, requiredLiterals: literals })).toEqual({ ok: true, findings: [] });
    // the direction the data shows is said, not hidden
    expect(IDS.every((id) => cmp.time.candidate[id].medianMs > cmp.time.baseline[id].medianMs)).toBe(true);
    expect(text).toContain('Trung vị của bản ứng viên cao hơn ở cả bốn tình huống');
    expect(text).toContain('không nhận bất kỳ cải thiện tốc độ nào');
  });
});
