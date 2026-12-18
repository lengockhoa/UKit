import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { textSha, serializeRow, renderReport, main } from '../../scripts/release/trace-master.mjs';

const rowFile = () => ({
  row: 'V5-01', title: 't', idScheme: 'numbered (NNN)', sources: [], warnings: [], missingInput: null, refs: { r1: 'commit:abc1234' },
  requirements: [
    { id: '001', textSha: textSha('First requirement.'), status: 'done', evidence: ['r1'], gap: '' },
    { id: '002', textSha: textSha('Second requirement.'), status: 'partial', evidence: [], gap: 'live run missing' },
    { id: '003', textSha: textSha('Old wording.'), status: 'done', evidence: ['r1'], gap: '' },
  ],
});
const master = ['Header line', '========== BEGIN V5-01 | x ==========', '001. First requirement.', '002. Second requirement.', '003. New wording.', '========== END V5-01 =========='].join('\n');

describe('trace-master report', () => {
  it('copies the master verbatim and annotates by id + text-sha; reworded text is never given a status', () => {
    const { text, totals } = renderReport(master, [rowFile()], { commit: 'c0ffee1', now: 'T' });
    expect(totals).toEqual({ done: 1, partial: 1, open: 0, na: 0, unmatched: 1 });
    for (const l of master.split('\n')) expect(text).toContain(l);
    expect(text).toMatch(/001\. First requirement\.\n {5}↳ \[ĐÃ XONG\] Bằng chứng: commit:abc1234/);
    expect(text).toMatch(/002\. Second requirement\.\n {5}↳ \[MỘT PHẦN\]\n {7}Còn thiếu: live run missing/);
    expect(text).toMatch(/003\. New wording\.\n {5}↳ \[KHÔNG ĐỐI CHIẾU ĐƯỢC\]/);
    expect(text).toContain('commit c0ffee1');
  });

  it('CLI report writes the file and refuses without --master/--report', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-report-'));
    const trace = path.join(dir, 'trace'); fs.mkdirSync(trace);
    fs.writeFileSync(path.join(trace, 'V5-01.json'), serializeRow(rowFile()));
    fs.writeFileSync(path.join(dir, 'm.txt'), master);
    fs.writeFileSync(path.join(dir, 'notes.md'), 'GHI CHÚ\n');
    const out = path.join(dir, 'r.txt');
    expect(main(['report', '--out', trace, '--master', path.join(dir, 'm.txt'), '--report', out, '--extra', path.join(dir, 'notes.md')], dir)).toBe(0);
    expect(fs.readFileSync(out, 'utf8')).toContain('GHI CHÚ');
    expect(main(['report', '--out', trace], dir)).toBe(2);
  });
});
