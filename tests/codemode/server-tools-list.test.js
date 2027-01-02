// MCP stdio server `ukit-codemode`: the advertised tools (tools/list) and the `api` tool document.
import { describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../../template_project/.claude/ukit/codemode/server.mjs';
import { harness } from './_server-harness.js';

describe('tools/list', () => {
  it('describes run for the model and marks it read-only', async () => {
    const run = (await harness().rpc('tools/list')).result.tools.find((t) => t.name === 'run');
    expect(run.annotations.readOnlyHint).toBe(true);
    expect(run.annotations.openWorldHint).toBe(false);
    for (const word of ['await tools.read({path})', 'tools.parallel', '>=3', 'ordinary']) expect(run.description).toContain(word);
    expect(run.inputSchema.required).toEqual(['program']);
    expect(Object.keys(run.inputSchema.properties)).toEqual(['program', 'description', 'expectedToolCalls']);
  });
  it('drops readOnlyHint only when writes are enabled', async () => {
    expect(TOOL_DEFS(true)[0].annotations.readOnlyHint).toBe(false);
    const { rpc } = harness({ extra: { policy: { readCodeModeConfig: () => ({ writes: true }) } } });
    expect((await rpc('tools/list')).result.tools[0].annotations.readOnlyHint).toBe(false);
  });
  it('api returns a short tool document', async () => {
    const text = (await harness().rpc('tools/call', { name: 'api', arguments: {} })).result.content[0].text;
    expect(text).toContain('tools.read(');
    expect(text).toContain('tools.parallel');
    expect(text).toContain('Promise.allSettled(tools.parallel(');
    expect(text).toContain('error.category');
    expect(text.length).toBeLessThan(2500);
  });
});
