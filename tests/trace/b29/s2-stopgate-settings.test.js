// @test-size small
// b29 lane S (V5-09:059, V5-09:120, V5-09:150): the owner's handoff.fullstack.* settings in the real
// .ukit/storage/config.json stay effective along the REAL Stop-hook handoff-cursor evaluator
// (stop-coordinator.mjs evaluateHandoffCursor) and the ledger's shared input currency
// (stopCoordinationInput). stopGateEnabled=false releases a nonterminal cursor stop; a custom
// maxAttemptsPerFailure moves the completion-gate failure release; ownership gates every verdict.
// Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot } from '../b25/_e-helpers.js';
import { evaluateHandoffCursor, stopCoordinationInput } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { bindHandoffRun, resolveCursorApplicability } from '../../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';
import { clearConfig, setConfig } from './_s-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const withRun = ({ runId = 's29-run', cursor = 'c1', phase = 'in-progress', index = null } = {}) => {
  const root = mkRoot();
  fs.mkdirSync(path.join(root, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md'),
    `Command: handoff-fullstack\nGoal: g\nBase: main\nPhase: ${phase}\nCursor: ${cursor}\nNext: step\nRunId: ${runId}\n`);
  if (index !== null) fs.writeFileSync(path.join(root, 'docs', 'AI_HANDOFF', 'INDEX.md'), index);
  return root;
};
const bind = (root, sid, runId = 's29-run', gen = 'g1') => {
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${sid}.json`),
    JSON.stringify({ sessionId: sid, taskInstanceId: `task-${sid}`, routeGeneration: gen, handoffRunId: runId }));
  return bindHandoffRun({ projectRoot: root, sessionId: sid, taskInstanceId: `task-${sid}`, routeGeneration: gen, runId });
};
const OPEN_INDEX = '## Tasks\n| TASK-001 | a | - | S | ready | - | - | tasks/001.md |\n';

describe('b29 lane S: the Stop-hook handoff gate honors the project config.json settings', () => {
  it('[V5-09:150] handoff.fullstack.stopGateEnabled=false releases the nonterminal-cursor stop along the real reentry path; restore blocks again; ownership still gates the verdict', async () => {
    const root = withRun();
    const sid = 's29-reentry';
    await bind(root, sid);
    const ownership = await resolveCursorApplicability({ projectRoot: root, sessionId: sid });
    expect(ownership).toMatchObject({ status: 'OWNED' });
    // default (no stored setting): the nonterminal cursor blocks the stop
    const blocked = await evaluateHandoffCursor({ projectRoot: root, runRoot: root, ownership });
    expect(blocked.kind).toBe('block');
    // the owner's custom setting turns the gate off: the same stop is released
    setConfig(root, { handoff: { fullstack: { stopGateEnabled: false } } });
    const released = await evaluateHandoffCursor({ projectRoot: root, runRoot: root, ownership });
    expect(released.kind).toBe('none');
    // restore (config deleted): the gate blocks again
    clearConfig(root);
    expect((await evaluateHandoffCursor({ projectRoot: root, runRoot: root, ownership })).kind).toBe('block');
    // ownership protection on the same path with the setting present: a NOT_OWNED session is never bounced
    setConfig(root, { handoff: { fullstack: { stopGateEnabled: true } } });
    const foreign = await evaluateHandoffCursor({ projectRoot: root, runRoot: root, ownership: { status: 'NOT_OWNED' } });
    expect(foreign.kind).toBe('none');
    const unknown = await evaluateHandoffCursor({ projectRoot: root, runRoot: root, ownership: { status: 'UNKNOWN' } });
    expect(unknown.kind).toBe('advisory');
    expect(unknown.systemMessage).toContain('ownership UNKNOWN');
  });

  it('[V5-09:120] a custom handoff.fullstack.maxAttemptsPerFailure moves the completion-gate failure release along the durable STOP state; the default releases at 2', async () => {
    // default first: two consecutive failing stops on the same open task release (documented default 2)
    const rootA = withRun({ index: OPEN_INDEX });
    await bind(rootA, 's29-max-def');
    const ownA = await resolveCursorApplicability({ projectRoot: rootA, sessionId: 's29-max-def' });
    const first = await evaluateHandoffCursor({ projectRoot: rootA, runRoot: rootA, ownership: ownA, completionKind: 'block' });
    expect(first.kind).toBe('block');
    const second = await evaluateHandoffCursor({ projectRoot: rootA, runRoot: rootA, ownership: ownA, completionKind: 'block' });
    expect(second.kind).toBe('advisory');
    expect(second.systemMessage).toContain('maxAttemptsPerFailure 2');
    // the owner's custom budget: four failing stops keep blocking, the fifth releases
    const rootB = withRun({ index: OPEN_INDEX });
    setConfig(rootB, { handoff: { fullstack: { maxAttemptsPerFailure: 4 } } });
    await bind(rootB, 's29-max-custom');
    const ownB = await resolveCursorApplicability({ projectRoot: rootB, sessionId: 's29-max-custom' });
    for (let i = 1; i <= 3; i++) {
      const r = await evaluateHandoffCursor({ projectRoot: rootB, runRoot: rootB, ownership: ownB, completionKind: 'block' });
      expect(r.kind).toBe('block');
    }
    const fifth = await evaluateHandoffCursor({ projectRoot: rootB, runRoot: rootB, ownership: ownB, completionKind: 'block' });
    expect(fifth.kind).toBe('advisory');
    expect(fifth.systemMessage).toContain('maxAttemptsPerFailure 4');
  });

  it('[V5-09:059] the config.json toggle is effective along the owner control path and the ledger shared input currency: stopCoordinationInput covers config.json and its digest moves with the setting', async () => {
    const root = withRun();
    setConfig(root, { handoff: { fullstack: { stopGateEnabled: false } } });
    const a = await stopCoordinationInput({ projectRoot: root, payload: { session_id: 's29-input' } });
    expect(typeof a.currency).toBe('string');
    expect(a.currency).toMatch(/^[0-9a-f]{64}$/);
    // the input currency digest (which covers .ukit/storage/config.json) moves when the stored setting changes
    setConfig(root, { handoff: { fullstack: { stopGateEnabled: true, maxStalledBlocks: 3 } } });
    const b = await stopCoordinationInput({ projectRoot: root, payload: { session_id: 's29-input' } });
    expect(b.currency).not.toBe(a.currency);
    // unchanged bytes are reused: the same config again digests identically (no false currency change)
    const c = await stopCoordinationInput({ projectRoot: root, payload: { session_id: 's29-input' } });
    expect(c.currency).toBe(b.currency);
    // and the changed setting is effective on the same evaluator: the gate now blocks the nonterminal cursor
    await bind(root, 's29-input');
    const own = await resolveCursorApplicability({ projectRoot: root, sessionId: 's29-input' });
    expect((await evaluateHandoffCursor({ projectRoot: root, runRoot: root, ownership: own })).kind).toBe('block');
  });
});
