// G22 short-prompt lane: the laptop flow sends many short one-task Vietnamese prompts. Each is read directly (no
// normalize round-trip) and told to finish this turn; a long master keeps the one-shot normalization.
// Category: unit (6 cases, temp mission root per case via _wp3-helpers).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { isShortPrompt, languageInstruction } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(cleanRoots);
const run = (c, prompt) => captureStep({ projectRoot: c.projectRoot, config: {}, payload: { session_id: c.sessionKey, prompt } });

describe('short Vietnamese prompts (G22)', () => {
  it.each([
    ['sửa lỗi nút lưu không chạy giúp anh', true],
    ['khách nhắn thêm: đổi màu nút xuất sang xanh', true],
    ['a\nb\nc\nd', false], // four non-empty lines = a multi-part master
    ['x'.repeat(501), false],
  ])('isShortPrompt(%j) = %s', (text, expected) => expect(isShortPrompt(text)).toBe(expected));

  it('a short one-task prompt skips normalization, asks to finish this turn and to fill implied details', async () => {
    const c = await setup();
    const out = await run(c, 'sửa lỗi nút lưu không chạy giúp anh');
    expect(out).not.toContain('normalize');
    expect(out).toMatch(/read the original directly .*complete it this turn/);
    expect(out).toContain('pick the sensible default, state it in one line and finish the task');
  });

  it('the instruction stays the long-master wording when short is not set', () => {
    const ins = languageInstruction({ lang: 'vi', cached: false, promptId: 'P-1' });
    expect(ins).toContain('read the original directly');
    expect(ins).not.toContain('normalize');
  });
});
