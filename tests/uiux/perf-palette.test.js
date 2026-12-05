import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, run, chromiumPath, serveFixtures } from './_uiux.js';

const chromium = chromiumPath();
let p; afterEach(() => p?.cleanup());

describe.skipIf(!chromium)('perf + palette evidence (real chromium)', () => {
  let srv;
  beforeAll(async () => { srv = await serveFixtures(); });
  afterAll(async () => { await srv.close(); });

  it('counts exactly document + 2 resources per viewport, no carry-over, palette facts', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const r = await run(p.root, ['verify', '--url', `${srv.url}/perf.html`, '--viewports', 'a:900x700,b:500x700', '--json']);
    const pv = r.json.evidence.perViewport;
    expect(pv).toHaveLength(2);
    for (const v of pv) {
      expect(v.perf.lab).toBe(true);
      expect(v.perf.requests).toBe(3);
      expect(v.perf.bytesByType.stylesheet).toBeGreaterThan(0);
      expect(v.perf.bytesByType.script).toBeGreaterThan(0);
      expect(v.perf.transferBytes).toBeGreaterThan(0);
      expect(v.perf.domContentLoadedMs).toBeGreaterThan(0);
      for (const name of v.perfUnmeasured.map((u) => u.name)) { expect(v.perf[name]).toBeNull(); }
      const btn = v.palette.focusIndicator.find((f) => f.selector === 'button#act');
      expect(btn).toBeTruthy(); expect(btn.changed).toBe(true); expect(btn.outline).toMatch(/3px solid rgb\(214, 0, 111\)/); expect(btn.contrast).toBeGreaterThan(1);
      expect(v.palette.highChroma).toBeGreaterThanOrEqual(1);
      expect(v.palette.textColors.length).toBeGreaterThan(0);
      expect(v.palette.lowContrastPairs).toBe(0);
    }
    expect(pv[0].perf.requests).toBe(pv[1].perf.requests);
    expect(pv[0].perf.transferBytes).toBe(pv[1].perf.transferBytes);
  }, 60000);

  it('inp lab proxy: numeric after a click step, null with no interaction', async () => {
    p = tmpProject({ 'package.json': '{}' });
    fs.writeFileSync(path.join(p.root, 'steps.json'), JSON.stringify([{ action: 'click', selector: '#go' }]));
    const a = await run(p.root, ['verify', '--url', `${srv.url}/slow.html`, '--viewports', 'desktop:1000x700', '--steps', 'steps.json', '--json']);
    const pa = a.json.evidence.perViewport[0].perf;
    expect(typeof pa.inpMs).toBe('number'); expect(pa.inpMs).toBeGreaterThan(0); expect(pa.inpNote).toMatch(/not field INP/);
    const b = await run(p.root, ['verify', '--url', `${srv.url}/slow.html`, '--viewports', 'desktop:1000x700', '--json']);
    expect(b.json.evidence.perViewport[0].perf.inpMs).toBeNull();
  }, 60000);
});

describe.skipIf(!chromium)('table-overflow rule (real chromium)', () => {
  const page = (w, ov = 'auto') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>t</title></head><body><main><div style="width:1000px;overflow-x:${ov}"><table style="width:${w}px"><thead><tr><th style="width:${w - 100}px">Name</th><th style="width:100px">Row actions column</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table></div></main></body></html>`;
  let srv;
  beforeAll(async () => { srv = await serveFixtures({ 'wide.html': page(1600), 'fit.html': page(900), 'clip.html': page(1600, 'hidden') }); });
  afterAll(async () => { await srv.close(); });
  it('flags a table wider than its scroll container at desktop width, not a fitting one', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const a = await run(p.root, ['verify', '--url', `${srv.url}/wide.html`, '--viewports', 'desktop:1440x900', '--json']);
    const f = a.json.evidence.findings.filter((x) => x.rule === 'table-overflow');
    expect(f).toHaveLength(1); expect(f[0].detail).toMatch(/1600px wide in a 1000px container at 1440px/); expect(f[0].detail).toContain('Row actions column'); expect(f[0].detail).toMatch(/until the user scrolls horizontally/);
    const c = await run(p.root, ['verify', '--url', `${srv.url}/clip.html`, '--viewports', 'desktop:1440x900', '--json']);
    expect(c.json.evidence.findings.filter((x) => x.rule === 'table-overflow')[0].detail).toMatch(/clipped and unreachable/);
    const b = await run(p.root, ['verify', '--url', `${srv.url}/fit.html`, '--viewports', 'desktop:1440x900', '--json']);
    expect(b.json.evidence.findings.filter((x) => x.rule === 'table-overflow')).toHaveLength(0);
  }, 60000);
});
