// Cap23 requirements 617 and 618: the added tool-schema and instruction overhead is measured in bytes and converted to a token
// ESTIMATE with a documented ratio (scripts/codemode/bench-real.mjs measureOverhead). Labelled an estimate, never a tokenizer count.
// Cases: 7
import './_env.js';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../../template_project/.claude/ukit/codemode/server.mjs';
import { BYTES_PER_TOKEN, ESTIMATE_LABEL, breakEven, measureOverhead, tokenEstimate } from '../../scripts/codemode/bench-real.mjs';

describe('tool-schema and instruction overhead (617, 618)', () => {
  it('token estimate is ceil(bytes / ratio) with the ratio documented and exported', () => {
    expect(BYTES_PER_TOKEN).toBe(4);
    expect(tokenEstimate(0)).toBe(0);
    expect(tokenEstimate(1)).toBe(1);
    expect(tokenEstimate(401)).toBe(101);
    expect(tokenEstimate(800, 3.5)).toBe(229);
  });

  it('the tools/list schema bytes equal the served TOOL_DEFS JSON (617)', async () => {
    const o = await measureOverhead();
    expect(o.toolsListSchema.readOnly.bytes).toBe(Buffer.byteLength(JSON.stringify({ tools: TOOL_DEFS(false) })));
    expect(o.toolsListSchema.withWrites.bytes).toBeGreaterThanOrEqual(o.toolsListSchema.readOnly.bytes);
    expect(o.toolsListSchema.readOnly.tokensEstimate).toBe(Math.ceil(o.toolsListSchema.readOnly.bytes / 4));
    expect(o.toolsListSchema.tools).toEqual(['run', 'api']);
  });

  it('the instruction overhead counts the conditional skill pointers and the on-demand reference (618)', async () => {
    const o = await measureOverhead();
    expect(o.instructionPointers.files.length).toBe(3);
    for (const f of o.instructionPointers.files) expect(f.bytes, f.file).toBeGreaterThan(0);
    expect(o.instructionPointers.bytes).toBe(o.instructionPointers.files.reduce((n, f) => n + f.bytes, 0));
    const ref = fs.readFileSync(path.resolve(o.onDemandReference.file), 'utf8');
    expect(o.onDemandReference.bytes).toBe(Buffer.byteLength(ref));
    expect(o.totalWhenEnabled.bytes).toBe(o.toolsListSchema.readOnly.bytes + o.instructionPointers.bytes);
  });

  it('root and template agent instructions add no Code Mode bytes (605-608)', async () => {
    expect((await measureOverhead()).rootInstructionMentions.count).toBe(0);
  });

  it('is labelled an estimate, not a tokenizer count or a live measurement', async () => {
    const o = await measureOverhead();
    expect(o.label).toBe(ESTIMATE_LABEL);
    expect(o.label).toMatch(/estimate/);
    expect(o.label).toMatch(/not a tokenizer count/);
    expect(o.toolsListSchema.note).toMatch(/zero when disabled/);
  });

  it('the schema costs a few hundred tokens, not thousands (guards against a bloated tool description)', async () => {
    expect((await measureOverhead()).toolsListSchema.readOnly.tokensEstimate).toBeLessThan(600);
  });

  it('break-even divides the schema tokens by the tokens a workload saves and is null when nothing is saved', async () => {
    const o = await measureOverhead();
    const rows = breakEven(o, [
      { id: 'big', traditional: { bytesToContext: 400_000 }, codeMode: { status: 'ok', bytesToContext: 200, programBytes: 800 } },
      { id: 'none', traditional: { bytesToContext: 100 }, codeMode: { status: 'ok', bytesToContext: 200, programBytes: 800 } },
      { id: 'skipped', traditional: { bytesToContext: 5 }, codeMode: { status: 'unavailable' } },
    ]);
    expect(rows.map((r) => r.id)).toEqual(['big', 'none']);
    expect(rows[0].tasksToRepaySchema).toBe(1);
    expect(rows[1].tasksToRepaySchema).toBeNull();
  });
});
