// V5-20 #040 #225 #456 #457 #495: the baseline-vs-candidate language intake bench compares like with like.
// Pure checks only (no npm, no network): the matched masters are an equivalent workload and the summary keeps
// every cell's per-run numbers comparable. The live run is scripts/bench/language-intake-ab.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { summarize } from '../../scripts/bench/language-intake-ab.mjs';
import { detectLanguage } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIX = path.join(ROOT, 'scripts', 'bench', 'fixtures', 'language-intake');
const read = (l) => fs.readFileSync(path.join(FIX, `master-${l}.md`), 'utf8');
const items = (t) => t.split('\n').filter((l) => /^\d{3}\. /.test(l)).map((l) => l.slice(0, 3));
const literals = (t) => [...t.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

describe('language intake A/B workload', () => {
  it('the English and Vietnamese masters carry the same numbered requirements, sections and literals', () => {
    const en = read('en'); const vi = read('vi');
    expect(items(en)).toEqual(items(vi));
    expect(items(en)).toHaveLength(24);
    expect(en.split('\n').filter((l) => l.startsWith('## ')).length).toBe(vi.split('\n').filter((l) => l.startsWith('## ')).length);
    expect(literals(en)).toEqual(literals(vi));
  });

  it('the masters are detected as the language they stand for (the candidate takes the en / vi paths)', () => {
    expect(detectLanguage(read('en')).lang).toBe('en');
    expect(detectLanguage(read('vi')).lang).toBe('vi');
  });

  it('summary groups runs per version/language and reports median, min and max of each measure', () => {
    const row = (version, lang, rep, ms, extra = {}) => ({
      version, lang, rep,
      ingress: { wallMs: ms, stepMs: ms - 10, injectedBytes: lang === 'vi' ? 800 : 600, asksNormalization: false },
      codex: { ms: ms + 50, bytes: 40, asksNormalization: false },
      restore: { ms: 100, bytes: 3000, ok: true },
      storageBytes: 50000, normalizationRecords: 0, ...extra,
    });
    const norm = (restoreBytes, duplicateReused = true) => ({ normalized: { reserveMs: 1, storeMs: 2, stored: true, restoreMs: 3, restoreBytes, records: 1, duplicateReused } });
    const { summary, runs } = summarize([
      row('4.0.1', 'en', 1, 1000), row('4.0.1', 'en', 2, 900), row('4.0.1', 'en', 3, 1200),
      row('5.2.57', 'vi', 1, 90, norm(3600)), row('5.2.57', 'vi', 2, 80, norm(3700, false)),
    ]);
    expect(runs).toBe(5);
    expect(Object.keys(summary).sort()).toEqual(['4.0.1/en', '5.2.57/vi']);
    expect(summary['4.0.1/en'].ingressWallMs).toEqual({ n: 3, median: 1000, min: 900, max: 1200 });
    expect(summary['4.0.1/en'].withNormalization).toBeUndefined();
    expect(summary['5.2.57/vi'].ingressWallMs).toEqual({ n: 2, median: 85, min: 80, max: 90 });
    expect(summary['5.2.57/vi'].withNormalization.restoreBytes).toEqual({ n: 2, median: 3650, min: 3600, max: 3700 });
    // one run that did not reuse the stored normalization is enough to fail the duplicate-work claim
    expect(summary['5.2.57/vi'].withNormalization.duplicateAlwaysReused).toBe(false);
  });
});
