// @test-size small
// V5-19 #281: the timeline says why a goal waits, read from the journal the shipped delay runtime writes.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';
import { recordDelayEnd, recordDelayStart } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('V5-19 #281 why the task waits', () => {
  it('open waits show reason, age and note; an ended wait and another mission are not shown', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wait-'));
    dirs.push(projectRoot);
    const spans = path.join(projectRoot, '.ukit/storage/cache/hook-latency');
    fs.mkdirSync(spans, { recursive: true });
    fs.writeFileSync(path.join(spans, 's1.jsonl'), `${JSON.stringify({ v: 1, ts: 1000, hook: 'a.mjs', hookEvent: 'PreToolUse', elapsedMs: 5, outcome: 'ok', traceId: 't1', spanId: 'p1', missionId: 'M-1' })}\n`);

    for (const started of [
      await recordDelayStart({ projectRoot, missionId: 'M-1', id: 'q1', reason: 'quota', note: 'provider limit' }),
      await recordDelayStart({ projectRoot, missionId: 'M-1', id: 'a1', reason: 'approval', note: 'owner decision' }),
      await recordDelayStart({ projectRoot, missionId: 'M-2', id: 'other', reason: 'resource' }),
      await recordDelayEnd({ projectRoot, missionId: 'M-1', id: 'a1' }),
    ]) expect(started.ok).toBe(true);

    const waiting = buildTimeline({ projectRoot, now: Date.now() + 5 * 60_000 });
    expect(waiting.traces[0].waits).toEqual([{ id: 'q1', reason: 'quota', note: 'provider limit', waitingMin: 5 }]);
    expect(renderTimeline(waiting)).toContain('  waiting quota q1 for 5min — provider limit');

    await recordDelayEnd({ projectRoot, missionId: 'M-1', id: 'q1' });
    const resumed = buildTimeline({ projectRoot });
    expect(resumed.traces[0].waits).toEqual([]);
    expect(renderTimeline(resumed)).not.toContain('waiting quota');
  });
});
