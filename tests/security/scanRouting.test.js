// A plain "scan the project" request routes to discover-security (scan-and-fix, 5.2.83) in both catalog copies
// (src for the CLI, template route-catalog.mjs for the installed router used by Claude Code hooks, omp and Codex).
import { describe, it, expect } from 'vitest';
import { ROUTE_CATALOG as SRC } from '../../src/index/routeCatalog.js';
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
});
