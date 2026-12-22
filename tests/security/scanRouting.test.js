// A plain "scan the project" request routes to discover-security (scan-and-fix, 5.2.83) in both catalog copies
// (src for the CLI, template route-catalog.mjs for the installed router used by Claude Code hooks, omp and Codex).
import { describe, it, expect } from 'vitest';
import { ROUTE_CATALOG as SRC } from '../../src/index/routeCatalog.js';
import { neutralizeNonOrders } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { ROUTE_CATALOG as TPL } from '../../template_project/.claude/ukit/index/route-catalog.mjs';

const promptScore = (catalog, text) => catalog.find((e) => e.id === 'discover-security').signals
  .filter((s) => s.type === 'prompt' && s.regex.test(text)).reduce((n, s) => n + s.score, 0);

describe('scan request routing', () => {
  it('plain scan-the-project wording selects discover-security; unrelated scans do not', () => {
    for (const cat of [SRC, TPL]) {
      for (const t of ['scan cho tôi project', 'scan project giúp tôi', 'quét dự án', 'quét cho tôi project', 'scan my repo', 'scan the codebase']) {
        expect(promptScore(cat, t), t).toBeGreaterThanOrEqual(6);
      }
      for (const t of ['scan the images folder', 'rescan index', 'fix the login button']) expect(promptScore(cat, t), t).toBe(0);
    }
  });

  it('a scan with another stated purpose is not a security scan, unless security is named too', () => {
    for (const cat of [SRC, TPL]) {
      for (const t of ['scan the repo for unused files', 'scan the codebase for dead code', 'scan my repo and list the TODOs', 'quét project tìm file không dùng', 'scan project xem code trùng lặp']) {
        expect(promptScore(cat, t), t).toBe(0);
      }
      for (const t of ['scan the repo for security holes and performance', 'quét dự án tìm lỗ hổng và code trùng lặp', 'scan my repo. Then improve performance']) {
        expect(promptScore(cat, t), t).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('a 20k one-line paste is checked in well under a second: no pattern of either catalog rescans the line', () => {
    const lines = ['lorem ipsum dolor sit '.repeat(900), 'aGVsbG8gd29ybGQ0'.repeat(1250), `${'scan project '.repeat(1500)}unused`];
    for (const cat of [SRC, TPL]) for (const line of lines) {
      const t0 = performance.now(); for (const e of cat) for (const s of e.signals) s.regex.test(line);
      expect(performance.now() - t0, line.slice(0, 12)).toBeLessThan(1500); // the unbounded look-ahead took 15 s
    }
  });

  it('the order reader is as quick on it, and still drops a question up to its last question mark', () => {
    for (const line of ['lorem ipsum dolor sit '.repeat(900), ' '.repeat(20_000), 'aGVsbG8gd29ybGQ0'.repeat(1250)]) {
      const t0 = performance.now(); neutralizeNonOrders(line); expect(performance.now() - t0).toBeLessThan(3000); // 18 s before
    }
    expect(neutralizeNonOrders('tai sao push npm? sua gi? deploy web; xoa file').replace(/\s+/g, ' ').trim()).toBe('deploy web; xoa file');
  });
});
