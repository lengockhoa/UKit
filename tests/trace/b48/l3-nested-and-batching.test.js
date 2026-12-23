// @test-size small
// Nested workers count against the same limit; measured batch times decide whether a worker process is reused.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { benchReuseDecision, isolationPolicy } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

afterEach(cleanRoots);
const read = (f) => JSON.parse(fs.readFileSync(`docs/release/evidence/${f}.json`, 'utf8'));

describe('nested launches and batch reuse', () => {
  it('V5-04:046 a worker started inside a worker takes a place of the same task, live and at the limit', async () => {
    const live = read('v5-b48-l3-dispatch').runs.run2; const list = Array.isArray(live.phases) ? live.phases : Object.values(live.phases);
    const seen = list.concat(live.sessions || []).find((s) => s.label === 'R4 nested worker');
    expect(seen.mode).toBe('live');
    const field = (e, k) => (typeof e.data === 'string' ? e.data : JSON.stringify(e.data)).match(new RegExp(`"${k}":"([^"]+)"`))?.[1]; // the record clips long event data
    const events = seen.events.filter((e) => /^dispatch/.test(e.kind)).map((e) => ({ kind: e.kind, ts: e.ts, data: { parentAgent: field(e, 'parentAgent'), goalId: field(e, 'goalId'), toolUseId: field(e, 'toolUseId') } }));
    const [outer, inner] = events.filter((e) => e.kind === 'dispatch');
    expect(inner.data.parentAgent).toBeTruthy(); expect(outer.data.parentAgent).toBeFalsy();
    expect(inner.data.goalId).toMatch(/^G-/); expect(inner.data.goalId).toBe(outer.data.goalId);
    const end = (d) => events.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === d.data.toolUseId);
    expect(inner.ts).toBeGreaterThan(outer.ts); expect(end(inner).ts).toBeLessThanOrEqual(end(outer).ts); // both held a place at once

    const root = mkRoot(); const config = { orchestration: { maxConcurrentSubagents: 3, criticalFreeMb: 0 } };
    const start = (n, by) => dispatchStep({ projectRoot: root, config, payload: { session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: `t${n}`, ...(by ? { agent_id: by, agent_type: 'general-purpose' } : {}), tool_input: { description: `w${n}`, subagent_type: 'general-purpose', prompt: `Write src/f${n}.js only.` } } });
    expect((await start(1)).overCap).toBeFalsy();
    expect((await start(2, 'a1')).overCap).toBeFalsy(); // child of 1
    expect((await start(3, 'a2')).overCap).toBeFalsy(); // child of the child
    expect((await start(4, 'a2')).overCap).toBe(true); // no private limit for a nested caller
    expect((await start(5)).overCap).toBe(true); // and nested workers use up the primary's places
    await dispatchStep({ projectRoot: root, config, payload: { session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 't3', agent_id: 'a2', tool_input: { description: 'w3', prompt: 'x' }, tool_response: { status: 'completed' } } });
    expect((await start(6)).overCap).toBeFalsy();
  });

  it('V5-04:193 measured batch and reuse times of real test files decide, and speed alone does not switch reuse on', () => {
    const bench = read('uve-isolation-bench'); const m = bench.modes;
    const batchMs = [m.oneProcessPerBatch.ms, m.oneProcessPerBatchReversed.ms, bench.batchSizing.largeBatchMsSecond, bench.batchSizing.invalidation.rerunLargeBatchMs];
    const reuseMs = [m.persistentReuse.ms, m.persistentReuseReversed.ms];
    const got = benchReuseDecision({ batchMs, reuseMs, orderDiffs: bench.orderDependence });
    expect(got).toMatchObject({ persistentReuse: bench.decision.persistentReuse, bestBatchMs: bench.decision.bestBatchMs, bestReuseMs: bench.decision.bestReuseMs, speedupVsBatch: bench.decision.speedupVsBatch });
    // one process per batch is what the measurement keeps as the default over one process per file
    expect(m.oneProcessPerBatch.ms).toBeLessThan(m.freshProcessPerFile.ms * 0.6); expect(m.oneProcessPerBatch.tests).toBe(m.freshProcessPerFile.tests);
    // the extra setting stays off by default although this sample was faster: the adapter does not promise isolation
    expect(isolationPolicy('vitest', { evidence: bench })).toMatchObject({ mode: 'fresh-process-batch', reasons: [expect.stringMatching(/reuseSafe=false/)] });
    // a small gain or a changed outcome turns the decision
    expect(benchReuseDecision({ batchMs, reuseMs: [9000], orderDiffs: bench.orderDependence }).persistentReuse).toBe(false);
    expect(benchReuseDecision({ batchMs, reuseMs, orderDiffs: { reuseVsFresh: ['x'] } }).persistentReuse).toBe(false);
    expect(benchReuseDecision({ batchMs: [], reuseMs })).toMatchObject({ persistentReuse: false, reason: expect.stringMatching(/unverified/) });
  });
});
