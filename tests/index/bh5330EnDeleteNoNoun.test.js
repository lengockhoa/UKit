// @test-size small
// "delete no files" / "remove no code" / "rename no files" are negations, not change orders; a real delete order stays one.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics, ordersAdditiveChange } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('"<verb> no <noun>" is not an order', () => {
  it.each(['Read src/a.js and delete no files', 'Remove no code, just review src/a.js', 'rename no files'])('%s', (prompt) => {
    expect(ordersAdditiveChange(prompt)).toBe(false);
  });

  it.each(['Read src/a.js and delete no files', 'Remove no code, just review src/a.js'])('%s is READ_ONLY', (prompt) => {
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('READ_ONLY');
  });

  it.each(['Read src/a.js and delete the old file', 'remove anything unused', 'Read src/a.js and remove no-op code', 'delete no-longer-used files'])('%s stays an order', (prompt) => {
    expect(ordersAdditiveChange(prompt)).toBe(true);
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).not.toBe('READ_ONLY');
  });
});
