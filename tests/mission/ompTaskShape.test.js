// V5-04: explicit omp `task` payload parser; unknown shapes are recorded as unknown, never guessed.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { parseOmpTaskPayload } from '../../template_project/.claude/ukit/runtime/mission/omp-task-shape.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const fx = JSON.parse(fs.readFileSync(new URL('../fixtures/omp/task-payloads.json', import.meta.url), 'utf8'));

describe('parseOmpTaskPayload', () => {
  it('parses the batch shape with per-item agent, text and async background', () => {
    const r = parseOmpTaskPayload(fx.batch);
    expect(r.kind).toBe('batch');
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ known: true, agent: 'feature-implementer', background: true });
    expect(r.items[1].text).toContain('Review it');
  });
  it('parses string items of a batch', () => {
    const r = parseOmpTaskPayload(fx.batchStringItems);
    expect(r.kind).toBe('batch');
    expect(r.items.map((i) => i.text)).toEqual(['Do thing one', 'Do thing two']);
  });
  it('parses the single shape', () => {
    const r = parseOmpTaskPayload(fx.single);
    expect(r).toMatchObject({ kind: 'single' });
    expect(r.items[0]).toMatchObject({ known: true, agent: 'general', background: true });
  });
  it('flags unknown shapes instead of guessing', () => {
    for (const k of ['unknownObject', 'unknownEmptyTasks']) expect(parseOmpTaskPayload(fx[k])).toMatchObject({ kind: 'unknown', items: [{ known: false }] });
    expect(parseOmpTaskPayload(null).kind).toBe('unknown');
    expect(parseOmpTaskPayload('x').kind).toBe('unknown');
  });
  it('flags an unusable batch item as unknown but keeps its siblings', () => {
    const r = parseOmpTaskPayload(fx.batchBadItem);
    expect(r.items.map((i) => i.known)).toEqual([false, true]);
  });
});

describe('dispatchStep with omp payloads', () => {
  const pre = (c, id, tool_input) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, ukit_harness: 'omp', hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: id, tool_input } });
  it('records a batch as one dispatch per item with the item agent', async () => {
    const c = await setup();
    await pre(c, 'o1', fx.batch);
    const d = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');
    expect(d.map((e) => e.data.toolUseId)).toEqual(['o1:0', 'o1:1']);
    expect(d.map((e) => e.data.subagentType)).toEqual(['feature-implementer', 'code-reviewer']);
  });
  it('records an unknown shape as unknown-shape', async () => {
    const c = await setup();
    await pre(c, 'o2', fx.unknownObject);
    const d = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');
    expect(d).toHaveLength(1);
    expect(d[0].data.subagentType).toBe('unknown-shape');
  });
});
