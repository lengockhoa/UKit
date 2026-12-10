import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { confirmMutation, intendMutation, recordRelease, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

// A completion report whose source side is fully verified but whose required consumer is not must stay open.
afterEach(cleanRoots);
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const check = (c) => closureCheck({ ...P(c), sessionKey: c.sessionKey });

describe('report audit with a verified source and an unverified required consumer', () => {
  // V5-11 #425
  it('stays not closable naming only the consumer gap until consumer proof is recorded', async () => {
    const c = await setup();
    const text = 'publish to npm and run a consumer update test';
    const r = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#source' }); // source side verified
    await persistGraph(g, c);
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'npm publish ok' });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' }); // registry verified

    const open = await check(c);
    expect(open.verdict).not.toBe('closable');
    expect(open.release).toMatchObject({ code: 'release-consumer-proof-missing', missing: ['consumer'] });
    expect(open.items).toHaveLength(1); // only the consumer gap; the verified source/registry side is not re-flagged
    expect(open.items[0]).toMatch(/registry proof recorded but no consumer install\/update proof/);
    expect(open.items[0]).not.toMatch(/release-registry-proof-missing/);

    await recordRelease({ ...P(c), version: '1.0.0', consumerRef: 'consumer-update.log' });
    const closed = await check(c);
    expect(closed.release).toBeUndefined();
    expect(closed.verdict).toBe('closable');
  });
});
