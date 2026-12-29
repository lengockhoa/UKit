// @test-size small
// @test-serial: measures wall-clock time.
// A long pasted clause must not freeze the publish-order check.
import { describe, expect, it } from 'vitest';
import { analyzeTaskIntent, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

describe('long comma-free clause', () => {
  it.each(['release ', 'do not ', 'release must not '])('stays fast when "%s" repeats', (chunk) => {
    const started = performance.now();
    publicationScope(chunk.repeat(Math.ceil(240000 / chunk.length)));
    expect(performance.now() - started).toBeLessThan(2500);
  });
});

describe('long run of one short unit', () => {
  it.each(['. ', ', ', '\t'])('stays fast when "%s" repeats', (unit) => {
    const started = performance.now();
    analyzeTaskIntent({ promptText: `publish ${unit.repeat(Math.ceil(200000 / unit.length))}` });
    expect(performance.now() - started).toBeLessThan(2500);
  });
});

describe('playbook choice on a long paste', () => {
  it.each(['\n', '\r\n', '7'])('stays fast when %j repeats', async (unit) => {
    const started = performance.now();
    await resolvePlaybookId({ promptText: `fix the crash ${unit.repeat(Math.ceil(200000 / unit.length))}` });
    expect(performance.now() - started).toBeLessThan(2500);
  });
});
