// @test-size medium
// V5-04 worker context: each worker gets only its scoped source, repeated and parallel dispatches never re-send the whole
// master, and additional authorized source stays reachable through the resolver.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { getPrompt, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { detail } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.\nRotate the signing keys nightly.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, subagent_type: 'general', run_in_background: true, ...extra } } });
const ctxOf = (r) => r.verdict?.additionalContext || '';

describe('scoped worker source', () => {
  // V5-04 #305
  it('two parallel workers each receive only their own requirement and neither receives the whole master', async () => {
    const c = await setup();
    await send(c, MASTER);
    const a = ctxOf(await dispatch(c, 'wa', { task_id: 'T-1' }));
    const b = ctxOf(await dispatch(c, 'wb', { task_id: 'T-2' }));
    expect(a).toContain('CSV export');
    expect(a).not.toContain('audit log viewer');
    expect(a).not.toContain('Rotate the signing keys');
    expect(b).toContain('audit log viewer');
    expect(b).not.toContain('CSV export');
    expect(b).not.toContain('Rotate the signing keys');
    expect(a).not.toContain(MASTER);
    expect(b).not.toContain(MASTER);
  });

  // V5-04 #305
  it('a worker rebound to the same task later still gets one bounded excerpt, not an accumulating master copy', async () => {
    const c = await setup();
    await send(c, MASTER);
    const first = ctxOf(await dispatch(c, 'w1', { task_id: 'T-1' }));
    const second = ctxOf(await dispatch(c, 'w2', { task_id: 'T-1' }));
    expect(second).toBe(first);
    expect(second.length).toBeLessThan(MASTER.length + 400);
    expect(second.split('CSV export').length - 1).toBe(1);
  });

  // V5-04 #305
  it('an unbound worker receives no requirement excerpt at all', async () => {
    const c = await setup();
    await send(c, MASTER);
    const ctx = ctxOf(await dispatch(c, 'w0'));
    expect(ctx).not.toContain('CSV export');
    expect(ctx).not.toContain('audit log viewer');
  });

  // V5-04 #106
  it('additional authorized source is reachable on demand: the resolver returns the exact text of another requirement', async () => {
    const c = await setup();
    await send(c, MASTER);
    const ctx = ctxOf(await dispatch(c, 'w1', { task_id: 'T-1' }));
    expect(ctx).toContain('ukit mission detail <R-n|P-n>');
    const g = await loadGraph(c);
    const other = Object.values(g.state.reqs).find((r) => r.text.includes('signing keys'));
    const d = await detail(other.id, { projectRoot: c.projectRoot, missionId: c.missionId });
    const full = readPromptText(c.projectRoot, c.missionId, getPrompt(c.projectRoot, c.missionId, 'P-1')).text;
    expect(d.text).toBe(full.slice(d.span.start, d.span.end));
    expect(d.text).toContain('Rotate the signing keys nightly');
    expect(ctx).not.toContain(d.text);
  });

  // V5-04 #106
  it('the dispatch record binds the worker to its task and revision, so the context bound is attributable', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'w1', { task_id: 'T-2' });
    const ev = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'w1');
    expect(ev.data).toMatchObject({ taskId: 'T-2', taskRevision: 1 });
  });
});
