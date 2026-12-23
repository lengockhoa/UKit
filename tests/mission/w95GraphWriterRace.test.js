// @test-size small
// Writers steering one mission at the same moment: every requirement lands (release check of 5.2.84 lost one of four).
// Plan: 1 case, own project root, no real clock.
import { afterEach, expect, it } from 'vitest';
import { cleanRoots, loadGraph, setup } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

afterEach(cleanRoots);

it('a writer overtaken five times in a row still stores its requirement, without the forced write', async () => {
  const c = await setup();
  const texts = Array.from({ length: 6 }, (_, i) => `Add export format number ${i} to the reports page.`);
  const prompts = [];
  for (const text of texts) prompts.push((await recordPrompt({ ...c, text })).prompt);
  const [mine, ...others] = prompts;
  const out = await mutateGraph(c, async (g) => {
    const other = others.shift(); // after this writer has loaded, another one stores first
    if (other) await mutateGraph(c, (h) => h.applyPrompt(other));
    return g.applyPrompt(mine);
  });
  expect([out.ok, Boolean(out.persisted.forced), others.length]).toEqual([true, false, 0]);
  const kept = JSON.stringify((await loadGraph(c)).state.reqs);
  for (const text of texts) expect(kept).toContain(text.replace(/\.$/, ''));
});
