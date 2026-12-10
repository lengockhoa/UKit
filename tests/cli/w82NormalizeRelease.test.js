// V5-20 wave 8: hookless (Codex) CLI path for a failed agent-side translation: release the own reservation, refuse a foreign one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

const roots = [];
let lines;
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w82-rel-')); roots.push(d); return d; };
const runIn = (root) => async (...argv) => { lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };
beforeEach(() => { lines = []; process.exitCode = 0; });
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); process.exitCode = 0; });

const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất dữ liệu cho khách hàng.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án của chúng tôi.',
].join('\n');
const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
  '003. If the file is too large then split it per month before exporting data for the customer.',
  '004. Report the final result in Vietnamese with clear sections for our project owner.',
].join('\n');
const find = (root, re) => { const out = []; const walk = (d) => { for (const n of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (re.test(n.name)) out.push(p); } }; walk(path.join(root, '.ukit')); return out; };
async function prepared() {
  const root = mk(); const run = runIn(root);
  fs.writeFileSync(path.join(root, 'master.md'), VI);
  fs.writeFileSync(path.join(root, 'english.md'), EN);
  await run('capture', '--master', 'master.md');
  return { root, run };
}

describe('ukit mission normalize --release', () => {
  // V5-20 #170 #179
  it('the reserve message names the exact release command for a failed translation', async () => {
    const { run } = await prepared();
    const r = await run('normalize', '--prompt', 'P-1', '--reserve');
    expect(r.out).toContain('(if the translation fails: `ukit mission normalize --prompt P-1 --release`)');
    expect(r.code).toBe(0);
  });

  // V5-20 #163 #376
  it('the owning session releases its reservation and another session is reserved immediately', async () => {
    const { root, run } = await prepared();
    await run('normalize', '--prompt', 'P-1', '--reserve');
    expect((await run('normalize', '--prompt', 'P-1', '--reserve', '--session', 'omp')).out).toContain('being produced by another worker');
    const rel = await run('normalize', '--prompt', 'P-1', '--release');
    expect(rel).toEqual({ out: '[UKit] mission: reservation of P-1 released; the next `ukit mission normalize --prompt P-1 --reserve` may translate it.', code: 0 });
    expect(find(root, /\.intent\.json$/)).toEqual([]);
    expect((await run('normalize', '--prompt', 'P-1', '--reserve', '--session', 'omp')).out).toContain('reserved normalization of P-1');
  });

  // V5-20 #168 #380
  it('a foreign session cannot release the reservation and the exact holder is reported with exit 1', async () => {
    const { root, run } = await prepared();
    await run('normalize', '--prompt', 'P-1', '--reserve');
    const r = await run('normalize', '--prompt', 'P-1', '--release', '--session', 'omp');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^\[UKit\] mission: normalize release refused: reservation of P-1 is held by codex-\d+\.$/);
    expect(find(root, /\.intent\.json$/)).toHaveLength(1);
  });

  // V5-20 #169 #399
  it('release with nothing reserved reports it and a stored result keeps serving with its producer', async () => {
    const { root, run } = await prepared();
    expect(await run('normalize', '--prompt', 'P-1', '--release')).toEqual({ out: '[UKit] mission: no reservation held for P-1.', code: 0 });
    await run('normalize', '--prompt', 'P-1', '--reserve');
    expect((await run('normalize', '--prompt', 'P-1', '--file', 'english.md')).out).toContain('English representation stored for P-1');
    expect(find(root, /\.intent\.json$/)).toEqual([]);
    const recFile = find(root, /^[a-f0-9]{64}\.json$/);
    expect(recFile).toHaveLength(1);
    const rec = JSON.parse(fs.readFileSync(recFile[0], 'utf8'));
    expect(rec.producer).toMatch(/^codex-\d+$/);
    expect(rec.english).toBe(EN);
    expect((await run('normalize', '--prompt', 'P-1', '--release')).out).toBe('[UKit] mission: no reservation held for P-1.');
    expect(JSON.parse(fs.readFileSync(recFile[0], 'utf8')).english).toBe(EN);
  });

  // V5-20 #165 #195
  it('another session reads the stored representation through the same cli without a new translation', async () => {
    const { root, run } = await prepared();
    await run('normalize', '--prompt', 'P-1', '--file', 'english.md');
    expect((await run('normalize', '--prompt', 'P-1', '--reserve', '--session', 'omp')).out).toContain('already stored; reuse it (no new translation)');
    const read = await run('normalize', '--prompt', 'P-1', '--session', 'omp');
    expect(JSON.parse(read.out).english).toBe(EN);
    expect(find(root, /^[a-f0-9]{64}\.json$/)).toHaveLength(1);
  });
});
