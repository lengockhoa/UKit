import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { textSha, serializeRow } from '../../scripts/release/trace-master.mjs';

const SCRIPT = path.resolve('scripts/release/trace-report.mjs');

describe('trace-report', () => {
  it('copies the master verbatim and annotates by id + text-sha; reworded text is never given a status', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-report-'));
    const trace = path.join(dir, 'trace'); fs.mkdirSync(trace);
    const reqs = [
      { id: '001', textSha: textSha('First requirement.'), status: 'done', evidence: ['r1'], gap: '' },
      { id: '002', textSha: textSha('Second requirement.'), status: 'partial', evidence: [], gap: 'live run missing' },
      { id: '003', textSha: textSha('Old wording.'), status: 'done', evidence: ['r1'], gap: '' },
    ];
    fs.writeFileSync(path.join(trace, 'V5-01.json'), serializeRow({ row: 'V5-01', title: 't', idScheme: 'numbered (NNN)', sources: [], warnings: [], missingInput: null, refs: { r1: 'commit:abc1234' }, requirements: reqs }));
    const master = ['Header line', '========== BEGIN V5-01 | x ==========', '001. First requirement.', '002. Second requirement.', '003. New wording.', '========== END V5-01 =========='].join('\n');
    fs.writeFileSync(path.join(dir, 'm.txt'), master);
    const out = path.join(dir, 'r.txt');
    const res = JSON.parse(execFileSync('node', [SCRIPT, '--master', path.join(dir, 'm.txt'), '--out', out, '--trace', trace]).toString());
    expect(res).toMatchObject({ done: 1, partial: 1, open: 0, unmatched: 1 });
    const text = fs.readFileSync(out, 'utf8');
    for (const l of master.split('\n')) expect(text).toContain(l);
    expect(text).toMatch(/001\. First requirement\.\n {5}↳ \[ĐÃ XONG\] Bằng chứng: commit:abc1234/);
    expect(text).toMatch(/002\. Second requirement\.\n {5}↳ \[MỘT PHẦN\]\n {7}Còn thiếu: live run missing/);
    expect(text).toMatch(/003\. New wording\.\n {5}↳ \[KHÔNG ĐỐI CHIẾU ĐƯỢC\]/);
  });
});
