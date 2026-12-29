// @test-size small
// @test-serial: measures wall-clock time.
// A long pasted clause must not freeze the publish-order check.
import { describe, expect, it } from 'vitest';
import { publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('long comma-free clause', () => {
  it.each(['release ', 'do not ', 'release must not '])('stays fast when "%s" repeats', (chunk) => {
    const started = performance.now();
    publicationScope(chunk.repeat(Math.ceil(240000 / chunk.length)));
    expect(performance.now() - started).toBeLessThan(2500);
  });
});
