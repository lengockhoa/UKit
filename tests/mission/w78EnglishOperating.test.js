// @test-size small
import { describe, expect, it } from 'vitest';
import { languageInstruction, resolveLanguagePolicy, detectLanguage } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

describe('internal work is operated in English while delivery follows the owner (V5-15)', () => {
  // V5-15 #16
  it('a Vietnamese prompt makes the injected instruction require an English working representation', () => {
    const vi = 'Hãy sửa lỗi đăng nhập và chạy lại toàn bộ kiểm thử cho tôi nhé, cảm ơn nhiều.';
    expect(detectLanguage(vi).lang).toBe('vi');
    const ins = languageInstruction({ lang: 'vi', cached: false, promptId: 'p1', delivery: 'vi' });
    expect(ins).toContain('read the original directly');
    expect(ins).toContain('do not translate or rewrite the ask first');
    expect(ins).toContain('think, plan, code and brief workers in English');
    const cachedIns = languageInstruction({ lang: 'vi', cached: true, promptId: 'p1', delivery: 'vi' });
    expect(cachedIns).toContain('think, plan, code and brief workers in English');
    expect(cachedIns).toContain('use it only next to the original, never instead of it');
  });

  // V5-15 #16
  it('an English prompt needs no translation instruction, so work is already English', () => {
    expect(detectLanguage('Fix the login bug and rerun the full test suite please.').lang).toBe('en');
    expect(languageInstruction({ lang: 'en', cached: false, promptId: 'p2', delivery: 'en' })).toBe('');
  });

  // V5-15 #16
  it('operating language stays English even when delivery is configured differently or config is invalid', () => {
    expect(resolveLanguagePolicy({ language: { delivery: 'vi' } })).toEqual({ operating: 'en', delivery: 'vi' });
    expect(resolveLanguagePolicy({ language: { operating: 'zz9', delivery: 'fr' } })).toEqual({ operating: 'en', delivery: 'fr' });
    expect(resolveLanguagePolicy(null).operating).toBe('en');
  });
});
