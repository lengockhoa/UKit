import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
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
});
