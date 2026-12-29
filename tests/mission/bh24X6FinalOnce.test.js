// bh24 x6-text C2: the final-report duties are short (about 380 characters instead of about 1,000) and given in full once
// per context epoch of a hook session; later prompts of that epoch keep the language and the section names only.
// The CLI capture (Codex has no hooks, so no epoch reset) and a new epoch always get the full duties.
// Category: unit (5 cases, temp mission root per case via _wp3-helpers).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { FINAL, FINAL_AGAIN } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { resetEpoch } from '../../template_project/.claude/ukit/runtime/epoch-once.mjs';

afterEach(cleanRoots);
const PREFIX = 'Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Cần làm thêm';
let k = 0;
const hook = (c, sid = c.sessionKey) => captureStep({ projectRoot: c.projectRoot, config: {}, payload: { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: `Add a CSV export to screen ${(k += 1)}.` } });
const cli = (c) => captureStep({ projectRoot: c.projectRoot, config: {}, payload: { session_id: c.sessionKey, ukit_harness: 'codex', prompt: `Add a CSV export to screen ${(k += 1)}.` } });

describe('C2 final-report duties', () => {
  it('stay short and keep every duty', () => {
    expect(FINAL.length).toBeLessThanOrEqual(400);
    expect(FINAL.startsWith(PREFIX)).toBe(true);
    for (const duty of ['"Còn dở"', 'owner-only inputs, decisions, irreversible steps', 'Do every safe step yourself', 'ask no one to run or paste',
      'edit nothing', 'one plain question', 'your pick', 'no ids', 'pick the sensible default, state it in one line and finish the task']) expect(FINAL).toContain(duty);
    expect(FINAL_AGAIN.startsWith(PREFIX)).toBe(true);
    expect(FINAL_AGAIN.length).toBeLessThan(150);
  });

  it('the second prompt of a hook session gets the short form', async () => {
    const c = await setup('fo-a');
    expect(await hook(c)).toContain(FINAL);
    const second = await hook(c);
    expect(second).toContain(FINAL_AGAIN);
    expect(second).not.toContain('pick the sensible default');
  });

  it('a new context epoch and another session get the full duties again', async () => {
    const c = await setup('fo-b');
    await hook(c);
    expect(await hook(c, 'fo-other')).toContain(FINAL);
    expect(await hook(c)).toContain(FINAL_AGAIN);
    resetEpoch(c.projectRoot, 'fo-b');
    expect(await hook(c)).toContain(FINAL);
  });

  it('the CLI capture always gets the full duties', async () => {
    const c = await setup('fo-c');
    await hook(c);
    expect(await cli(c)).toContain(FINAL);
    expect(await cli(c)).toContain(FINAL);
  });

  it('an English delivery gets neither form', async () => {
    const c = await setup('fo-d');
    const out = await captureStep({ projectRoot: c.projectRoot, config: { language: { delivery: 'en', operating: 'en' } }, payload: { hook_event_name: 'UserPromptSubmit', session_id: 'fo-d', prompt: 'Add a CSV export.' } });
    expect(out).not.toContain('Final report to owner');
  });
});
