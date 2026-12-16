// W1: V5 end-to-end journey, Codex path (no hooks): `ukit mission` CLI only, over the real bin/ukit in a throwaway project.
// Split from v5Journey.test.js so each journey file stays inside the e2e time budget; same golden install and masters.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, TIMEOUT } from './_harness.js';

// One real `ukit install` per file; every case runs in a clone of it.
let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

const filler = (s) => `${s} `.repeat(600);
const EN = `Please add a CSV export button to the report page.\n${filler('Background notes about the legacy reporting system and its history.')}\nAlso add pagination to the audit table.`;
const VI = `Hãy thêm nút xuất CSV vào trang báo cáo.\n${filler('Ghi chú nền về hệ thống báo cáo cũ và lịch sử của nó.')}\nNgoài ra hãy thêm phân trang cho bảng kiểm toán.`;
const mission = (s, ...a) => ukit(s, ['mission', ...a]);

describe('V5 journey: Codex path (no hooks)', () => {
  it('capture --master + close-check with session codex', () => {
    const s = cloneSandbox(golden);
    fs.writeFileSync(path.join(s.project, 'master-en.md'), EN);
    fs.writeFileSync(path.join(s.project, 'master-vi.md'), VI);
    expect(mission(s, 'capture', '--master', 'master-en.md').out).toMatch(/prompt captured/);
    expect(mission(s, 'capture', '--master', 'master-vi.md').out).toMatch(/prompt captured/);
    const r = mission(s, 'close-check', '--json');
    expect(r.status).toBe(1);
    const rep = JSON.parse(r.stdout);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.requirements.total).toBeGreaterThanOrEqual(4);
    // Codex path verifies through the CLI verb, not the graph API.
    expect(mission(s, 'verify', 'all', 'test', 'true # vitest#e2e', '--run').out).toMatch(/verified AC-/);
    expect(JSON.parse(mission(s, 'close-check', '--json').stdout)).toMatchObject({ verdict: 'closable' });
  }, TIMEOUT * 4);
});
