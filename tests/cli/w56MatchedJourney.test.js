// V5-20 wave 5: matched English and Vietnamese masters through the installed CLI entry (Codex / hookless path, same runtime
// as the Claude Code and omp hooks): capture -> normalize reserve/store -> restore -> owner report check.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';
import { detectLanguage } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

const roots = [];
let lines;
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w56-journey-')); roots.push(d); return d; };
const runIn = (root) => async (...argv) => { lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };
beforeEach(() => { lines = []; process.exitCode = 0; });
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); process.exitCode = 0; });

const VI = [
  '## 01. Phạm vi',
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất, trừ khi chủ dự án yêu cầu khác.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án.',
].join('\n');
const EN = [
  '## 01. Scope',
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
  '003. If the file is too large then split it per month before export, unless the owner asks otherwise.',
  '004. Report the final result in Vietnamese with clear sections for the owner.',
].join('\n');
const normDir = (root) => {
  const base = path.join(root, '.ukit', 'storage');
  const hits = [];
  const walk = (d) => { for (const n of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const p = path.join(d, n.name); if (n.isDirectory()) { if (n.name === 'normalized') hits.push(p); else walk(p); } } };
  walk(base);
  return hits;
};
const records = (root) => normDir(root).flatMap((d) => fs.readdirSync(d).filter((f) => /^[a-f0-9]{64}\.json$/.test(f)));

describe('matched masters through the installed CLI', () => {
  // V5-20 #21 #262 #222 #500
  it('english master: direct path, zero normalization calls, nothing stored', async () => {
    const root = mk(); const run = runIn(root);
    fs.writeFileSync(path.join(root, 'master.md'), EN);
    const cap = await run('capture', '--master', 'master.md');
    expect(cap.out).toContain('prompt captured');
    expect(cap.out).not.toContain('normalize --prompt');
    const rs = await run('restore');
    expect(rs.out).toMatch(/LANGUAGE: operating en \/ delivery vi \(bound\); normalization calls 0; P-1 en direct/);
    expect(records(root)).toEqual([]);
  });
  // V5-20 #81 #287 #422 #427 #432
  it('vietnamese master: one reserved normalization, reused on every later request and after restore', async () => {
    const root = mk(); const run = runIn(root);
    fs.writeFileSync(path.join(root, 'master.md'), VI);
    fs.writeFileSync(path.join(root, 'english.md'), EN);
    const cap = await run('capture', '--master', 'master.md');
    expect(cap.out).toContain('read the original directly');
    expect(cap.out).not.toContain('ukit mission normalize');
    expect((await run('normalize', '--prompt', 'P-1', '--reserve')).out).toContain('reserved normalization of P-1');
    expect((await run('normalize', '--prompt', 'P-1', '--reserve')).out).toContain('being produced by another worker');
    const store = await run('normalize', '--prompt', 'P-1', '--file', 'english.md');
    expect(store.out).toContain('English representation stored for P-1');
    expect(store.out).toContain('mapping 5/5 source block(s) mapped, 0 literal(s) missing');
    expect((await run('normalize', '--prompt', 'P-1', '--reserve')).out).toContain('already stored; reuse it (no new translation)');
    const again = await run('normalize', '--prompt', 'P-1', '--file', 'english.md');
    expect(again).toEqual({ out: '[UKit] mission: normalization for P-1 already stored (budget 1); reuse it.', code: 1 });
    expect(records(root)).toHaveLength(1);
    const rs = await run('restore');
    expect(rs.out).toMatch(/normalization calls 1; P-1 vi normalized \(1 call, normalized\/[a-f0-9]{64}\.json\)/);
    expect(records(root)).toHaveLength(1);
  });
  // V5-20 #362 #311
  it('the cli reports a fidelity gap of a weak representation instead of silently accepting it', async () => {
    const root = mk(); const run = runIn(root);
    fs.writeFileSync(path.join(root, 'master.md'), VI);
    const weak = EN.split('\n').slice(0, 3).join('\n').replace('`src/reports/export.js`', 'the export file').replace('Do not rename', 'Rename');
    fs.writeFileSync(path.join(root, 'english.md'), weak);
    await run('capture', '--master', 'master.md');
    const r = await run('normalize', '--prompt', 'P-1', '--file', 'english.md');
    expect(r.out).toMatch(/mapping 3\/5 source block\(s\) mapped, \d+ literal\(s\) missing, 1 force marker\(s\) lost\./);
    expect(r.out).toMatch(/source lines \d+-\d+ \(001\): missing `src\/reports\/export\.js`/);
    expect(r.out).toMatch(/\(002\): force lost: negation/);
    expect(r.out).toMatch(/\(003\): not mapped/);
    expect(r.out).toMatch(/\(004\): not mapped/);
  });
  // V5-20 #122 #16 #126
  it('generated operational instructions are english while the owner report target stays vietnamese', async () => {
    const root = mk(); const run = runIn(root);
    fs.writeFileSync(path.join(root, 'master.md'), VI);
    const cap = await run('capture', '--master', 'master.md');
    const instr = cap.out.split('\n').filter((l) => l.startsWith('Owner prompt'));
    expect(instr).toHaveLength(1);
    expect(detectLanguage(instr[0].replace(/Đã làm \/ Đã kiểm chứng \/ Cần làm thêm|"Còn dở"|Cần làm thêm/g, '')).lang).toBe('en');
    expect(instr[0]).toContain('Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Cần làm thêm');
    const cc = await run('close-check');
    expect(detectLanguage(cc.out).lang).toBe('en');
  });
  // V5-20 #402 #427 #267
  it('both intakes close on the same verdict for the same vietnamese owner report', async () => {
    const verdict = [];
    for (const master of [EN, VI]) {
      const root = mk(); const run = runIn(root);
      fs.writeFileSync(path.join(root, 'master.md'), master);
      await run('capture', '--master', 'master.md');
      const cc = await run('close-check');
      const m = cc.out.match(/\((\d+)\/(\d+) requirement/);
      fs.writeFileSync(path.join(root, 'reply.md'), `Đã làm: thêm nút xuất CSV.\nĐã kiểm chứng: ${m[1]}/${m[2]} yêu cầu có bằng chứng.\nCần làm thêm: các yêu cầu còn lại chờ bằng chứng kiểm thử.`);
      const r = await run('reply-check', '--owner-report', '--file', 'reply.md');
      verdict.push([m[2], r.code, r.out]);
    }
    expect(verdict[0]).toEqual(verdict[1]);
    expect(verdict[0][1]).toBe(0);
  });
});
