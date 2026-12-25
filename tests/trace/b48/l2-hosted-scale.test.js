// The shipped commands on hosted Linux runners with 4 cores and nothing else to do (CI run 51343498030, records unchanged):
// a large project run in full, and one above the largest listed size. Every claim is recomputed from the raw rows.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const file = (p) => fs.readFileSync(new URL(`../../../docs/release/${p}`, import.meta.url), 'utf8');
const doc = JSON.parse(file('evidence/v5-b48-l2-scale-hosted.json')); const local = JSON.parse(file('evidence/v5-b48-l2-scale.json')).current;
const text = file('uve-scale.md').split('\n## ').find((s) => s.startsWith('Large projects on hosted runners'));
const size = (n) => { const s = doc.jobs.flatMap((j) => j.sizes).filter((x) => x.cases >= n && x.cases < n * 1.2); expect(s, String(n)).toHaveLength(1); return s[0]; };
const seconds = (r) => (r.wallMs + (r.indexUpdate?.wallMs ?? 0)) / 1000;
const shown = (r) => (seconds(r) < 100 ? seconds(r).toFixed(1) : `${(seconds(r) / 60).toFixed(1)} min`);

describe('large projects on hosted runners', () => {
  it('the records are whole: one commit, no failed command, and every file is required, cached or unaffected', () => {
    expect(new Set(doc.jobs.map((j) => j.commit)).size).toBe(1); expect(doc.jobs[0].commit).toMatch(/^[0-9a-f]{40}$/);
    for (const j of doc.jobs) for (const s of j.sizes) for (const [k, r] of Object.entries(s.scenarios)) {
      const at = `${s.cases} ${k}`; expect(r, at).toMatchObject({ exitCode: 0, verdict: /Run$|Unchanged$/.test(k) ? 'PASS' : 'PLANNED' });
      expect(r.required + r.cached + r.unaffected, at).toBe(s.testFiles + (k === 'discoveryPlan' ? 1 : 0)); expect(Math.min(r.wallMs, r.cpuS, r.peakRssMb), at).toBeGreaterThan(0);
    }
  });

  it('UVE:387 a stress case above the largest listed size was measured: 165,766 cases are indexed, planned for eight kinds of change, and updated after one', () => {
    const s = size(150_000); expect(s.cases).toBeGreaterThan(Math.max(...local.sizes.map((x) => x.cases))); expect(s.testFiles).toBe(7505); expect(s.indexFull.exitCode).toBe(0);
    const plans = Object.entries(s.scenarios); expect(plans).toHaveLength(8); expect(plans.every(([k]) => k.endsWith('Plan'))).toBe(true);
    for (const [k, r] of plans) { expect(r.wallMs, k).toBeLessThan(10_000); expect(r.peakRssMb, k).toBeLessThan(1024); if (r.indexUpdate && k !== 'discoveryPlan') expect(r.indexUpdate.wallMs, k).toBeLessThan(3000); }
    // Without an earlier run nothing may be left out. The page says that this size was not run.
    expect(plans.every(([, r]) => r.cached + r.unaffected === 0)).toBe(true); expect(s.scenarios.coldRun).toBeUndefined();
    expect(text).toMatch(/165,766 cases[^|]*planned only/);
  });

  it('UVE-P2:L209 a change inside a module was run with 25,000, 50,000 and 100,000 cases and answered within three minutes, with every other test accounted for', () => {
    for (const n of [25_000, 50_000, 100_000]) {
      const s = size(n); const r = s.scenarios.moduleRun; expect(r.verdict).toBe('PASS'); expect(seconds(r), String(n)).toBeLessThan(180);
      expect(r.required, String(n)).toBeGreaterThan(0); expect(r.required).toBeLessThan(s.testFiles / 20); expect(r.required + r.cached).toBeGreaterThan(s.scenarios.isolatedRun.required * 10);
      expect(s.scenarios.warmUnchanged).toMatchObject({ required: 0, verdict: 'PASS' });
    }
    for (const s of local.sizes.filter((x) => x.scenarios.moduleRun)) expect(seconds(s.scenarios.moduleRun)).toBeLessThan(180);
  });

  it('UVE-P2:L211 a change of the shared core is verified within ten minutes up to 27,641 cases; at 55,266 four cores have more work than ten minutes hold', () => {
    const inTime = [...local.sizes, size(25_000)].filter((s) => s.scenarios.sharedRun); expect(inTime).toHaveLength(4);
    for (const s of inTime) { const r = s.scenarios.sharedRun; expect(r.verdict).toBe('PASS'); expect(r.required, String(s.cases)).toBeGreaterThan(s.testFiles * 0.85); expect(seconds(r), String(s.cases)).toBeLessThan(600); }
    const big = size(50_000).scenarios.sharedRun; const { cores } = doc.jobs.find((j) => j.sizes.includes(size(50_000))); expect(big.verdict).toBe('PASS'); expect(cores).toBe(4);
    expect(seconds(big)).toBeGreaterThan(600); expect(big.cpuS / cores).toBeGreaterThan(600); // not feasible on this hardware, however the files are spread
  });

  it('UVE-P2:L205 the speed targets are shown as targets beside what was measured, met or not, and the page promises none', () => {
    const page = file('uve-scale.md').split('\n## ').find((s) => s.startsWith('Speed targets')); expect(page).toContain('engineering targets, not guarantees');
    const rows = page.split('\n').filter((l) => /^\| (?!Target|-)/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim())); expect(rows).toHaveLength(5);
    expect(rows.map((r) => r[2])).toEqual(['yes', 'yes', 'yes, up to 27,641 cases', 'no', 'no']);
    const range = (list, k) => { const t = list.filter((s) => s.scenarios[k]).map((s) => s.scenarios[k]).sort((a, b) => seconds(a) - seconds(b)); return [shown(t[0]), shown(t.at(-1))]; };
    const hosted = [25_000, 50_000, 100_000].map(size); const has = (row, parts) => { for (const p of parts) expect(rows[row][1]).toContain(p); };
    has(0, range(local.sizes, 'isolatedRun')); has(1, [...range(local.sizes, 'moduleRun'), ...range(hosted, 'moduleRun')]); has(2, [...range(local.sizes, 'sharedRun'), shown(hosted[0].scenarios.sharedRun)]);
    has(3, [shown(hosted[1].scenarios.sharedRun), (hosted[1].scenarios.sharedRun.cpuS / 60).toFixed(1)]); const check = JSON.parse(file('evidence/v5287-final-check.json')); const warm = JSON.parse(file('evidence/v5-b48-l7-corpus-warm.json')).runs.find((r) => r.name === 'warm');
    const took = (Date.parse(check.finishedAt) - Date.parse(check.startedAt)) / 60_000; expect(took).toBeGreaterThan(10); has(4, [`${took.toFixed(1)} min for ${check.version}`, `${(warm.wallMs / 60_000).toFixed(1)} min`]);
    // the table of the hosted runs shows the same raw rows
    const cells = text.split('\n').filter((l) => /^\| \d/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim())); expect(cells).toHaveLength(3);
    hosted.forEach((s, i) => expect(cells[i]).toEqual([s.cases.toLocaleString('en-US'), ...['coldRun', 'warmUnchanged', 'isolatedRun', 'moduleRun', 'sharedRun'].map((k) => (s.scenarios[k] ? shown(s.scenarios[k]) : 'planned only'))]));
  });
});
