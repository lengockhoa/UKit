import { describe, expect, it } from 'vitest';

import { createGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

const list = (tag, count) => Array.from({ length: count }, (_, i) => `${i + 1}. Add the settings field ${tag}x${i} to the report screen`).join('\n');

describe('a long prompt against thousands of recorded requirements', () => {
  // The whole prompt used to be tokenised again for every recorded requirement (tens of seconds here).
  it('is classified in time, and sending it again adds nothing', { timeout: 8000 }, () => {
    const graph = createGraph();
    for (let i = 0; i < 4000; i += 1) {
      graph.addRequirement({ promptId: 'P-0', text: `Add column number ${i} to the invoice table` });
    }
    const first = graph.applyPrompt({ promptId: 'P-1', origin: 'user', text: list(1, 400) });
    expect(first.reqIds).toHaveLength(400);
    const again = graph.applyPrompt({ promptId: 'P-2', origin: 'user', text: list(1, 400) });
    expect(again.deduped).toBe(true);
  });
});
