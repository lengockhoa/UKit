// The final report of Capability 21: sections A to R, verified sentences kept apart from estimates, numbers from evidence.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LETTERS, check, load, readValue, render, rowsOf, verdict } from '../../scripts/release/uve-final-report.mjs';
import { NATIVE_TARGETS } from '../../src/native/prebuilds.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const state = () => structuredClone(load(ROOT));
const section = (text, id) => text.split(/\n(?=## )/).find((s) => s.startsWith(`## ${id}. `));
const claimOf = (s, id) => s.record.sections.find((x) => x.id === id).claims[0];
const rowOf = (s, id) => s.ledger['UVE-P2'].rows.get(id);
const settleAll = (s) => { for (const l of Object.values(s.ledger)) for (const r of l.rows.values()) if (r.status !== 'na') r.status = 'done'; return s; };

describe('final report of the verification engine', () => {
  const text = render(ROOT);

  it('is the report its record renders to, with every figure, file and quotation found', () => {
    expect(check(ROOT)).toEqual([]);
  });

  it('is written in Vietnamese with the sections A to R in the required order, none empty', () => {
    expect(text.match(/^## [A-R]\. /gm).map((h) => h[3])).toEqual(LETTERS);
    for (const id of LETTERS) expect(section(text, id).split('\n').slice(1).join('').trim(), id).toMatch(/[ăâđêôơưạảấầẩậắằặẹẻẽếềểễệỉịọỏốồổỗộớờởợụủứừửữựỳỵỷỹ]/i);
  });

  it('separates verified results from estimates, limits and future work: an unproven sentence leaves its section', () => {
    const s = state();
    const claim = claimOf(s, 'B');
    expect(section(render(ROOT, s), 'B')).toContain(claim.vi);
    rowOf(s, 'L046').status = 'partial';
    const open = render(ROOT, s);
    expect(section(open, 'B')).not.toContain(claim.vi);
    expect(section(open, 'O')).toContain(`Chưa kết luận được câu "${claim.vi}" vì còn điều kiện mở: L046.`);
    const bare = state();
    for (const { row } of rowsOf(bare.ledger, claimOf(bare, 'B').rows)) row.evidence = [];
    expect(section(render(ROOT, bare), 'B')).not.toContain(claim.vi);
    for (const n of s.record.sections.flatMap((x) => x.notes ?? [])) expect(['limit', 'estimate', 'future']).toContain(n.kind);
    expect(section(text, 'O')).toMatch(/- Giới hạn: mục tiêu kiểm tra UKit trong 10 phút chưa đạt/);
  });

  it('reads each number from its evidence file and refuses a missing one or a quotation the source does not carry', () => {
    const cold = { record: 'docs/release/evidence/v5-b48-l2-measurement-table.json', at: '/rows/[item=UVE-P2:L549]/value/wallMs', div: 60000 };
    expect(section(text, 'J')).toContain(`${String(Number(readValue(ROOT, cold).toFixed(1))).replace('.', ',')} phút`);
    expect(() => readValue(ROOT, { ...cold, at: '/rows/[item=UVE-P2:L547]/value/wallMs' })).toThrow('no number at');
    const s = state();
    s.record.sections.find((x) => x.id === 'O').notes[0].quote = 'đạt trong 9 phút';
    expect(check(ROOT, s).join('\n')).toContain('does not say "đạt trong 9 phút"');
  });

  it('lists every native target and calls one verified only when the platform record says so', () => {
    const { platforms } = JSON.parse(readFileSync(path.join(ROOT, load(ROOT).record.platforms), 'utf8'));
    const lines = section(text, 'F').split('\n');
    for (const { key } of NATIVE_TARGETS) expect(lines.find((l) => l.startsWith(`| ${key} |`)), key).toContain(platforms[key]?.status === 'verified' ? 'đã chạy thật' : 'chưa kiểm chứng');
  });

  it('gives PASS only when no condition is open and this very version is confirmed on npm', () => {
    const all = settleAll(state());
    const now = verdict(ROOT, all);
    expect(now.open).toEqual([]);
    expect(now.pass).toBe(now.published);
    rowOf(all, 'L573').status = 'partial';
    expect(verdict(ROOT, all)).toMatchObject({ pass: false, open: ['UVE-P2:L573'] });
    expect(section(render(ROOT, all), 'R')).toContain('CHƯA PASS');
    rowOf(all, 'L573').status = 'done';
    rowOf(all, 'L651').status = 'partial';
    expect(verdict(ROOT, all).open).toEqual([]);
    all.record.delivery = 'docs/release/evidence/v5-b48-l2-measurement-table.json';
    expect(verdict(ROOT, all)).toMatchObject({ pass: false, published: false });
  });
});
