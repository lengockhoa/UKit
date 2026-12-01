import { describe, expect, it } from 'vitest';

import { decideTechIntel, looksLikeBundle } from '../../src/core/techIntel/decide.js';

const base = { question: 'q', target: 'dist', gap: 'what does export X return', config: {}, targetKind: 'directory', sourceAvailable: false };

describe('value gate', () => {
  it('disabled -> none', () => expect(decideTechIntel({ ...base, config: { enabled: false } }).action).toBe('none'));
  it('no target -> none', () => expect(decideTechIntel({ ...base, target: '' }).action).toBe('none'));
  it('no gap -> none', () => expect(decideTechIntel({ ...base, gap: '  ' }).action).toBe('none'));
  it('knowledge hit wins over everything', () => expect(decideTechIntel({ ...base, knowledgeHit: true, cacheHit: true }).action).toBe('use-knowledge'));
  it('source directory -> source-first', () => expect(decideTechIntel({ ...base, target: 'src/lib', sourceAvailable: undefined }).action).toBe('source-first'));
  it('force-static overrides source-first', () => expect(decideTechIntel({ ...base, target: 'src/lib', sourceAvailable: undefined, forceStatic: true }).action).toBe('analyze'));
  it('cache hit -> use-cache', () => expect(decideTechIntel({ ...base, cacheHit: true }).action).toBe('use-cache'));
  it('bundle dir analyzes with js-app', () => { const d = decideTechIntel(base); expect(d.action).toBe('analyze'); expect(d.op).toBe('js-app'); });
  it('file target picks artifact op', () => expect(decideTechIntel({ ...base, targetKind: 'file', target: 'a.bin' }).op).toBe('artifact'));
  it('low value + large target skips', () => expect(decideTechIntel({ ...base, gapKind: 'curiosity', targetBytes: 300 * 1024 * 1024 }).action).toBe('skip:low-value'));
  it('high value + large target still analyzes', () => expect(decideTechIntel({ ...base, gapKind: 'acceptance', targetBytes: 300 * 1024 * 1024 }).action).toBe('analyze'));
  it('decision carries a cost record and is deterministic', () => {
    const a = decideTechIntel(base); const b = decideTechIntel(base);
    expect(a).toEqual(b); expect(a.cost.baselineMb).toBe(280);
  });
  it.each(['dist/app.js', 'app.asar', 'x.min.js', 'node_modules/p/dist', 'a.js.map'])('bundle signal %s', (t) => expect(looksLikeBundle(t)).toBe(true));
  it.each(['src/index.js', 'lib'])('plain source %s', (t) => expect(looksLikeBundle(t)).toBe(false));
});
