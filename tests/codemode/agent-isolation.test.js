// Two agents (agentId) in one session share neither the repair budget nor denial caches nor an agent-scoped owner STOP (310). ~4 cases.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, call, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const fail = (category) => ({ status: 'error', error: { category, message: 'boom' }, logs: [], stats: {}, engine: 'double' });
function deps(p, repairs, exec = async () => fail('model-output')) {
  return {
    engine: { id: 'double', available: async () => ({ ok: true }), execute: vi.fn(exec) },
    policy: { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto', writes: false }) },
    telemetry: { emitCodeMode: async () => {} }, scheduler: null, journalApi: null, env: p.env, repairs,
  };
}
const req = (p, agentId) => ({ program: 'return await tools.read({path:"a.txt"})', projectRoot: p.root, sessionId: 'shared-session', parentTaskId: 'task-1', ...(agentId ? { agentId } : {}) });

describe('repair budget per agent', () => {
  it('agent B still gets its single repair after agent A used its own (same session and parent task)', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const repairs = new Map();
    const a1 = await executeProgram(req(p, 'agent-a'), deps(p, repairs));
    const a2 = await executeProgram(req(p, 'agent-a'), deps(p, repairs));
    const b1 = await executeProgram(req(p, 'agent-b'), deps(p, repairs));
    const b2 = await executeProgram(req(p, 'agent-b'), deps(p, repairs));
    expect([a1.repairAllowed, a2.repairAllowed]).toEqual([true, false]);
    expect([b1.repairAllowed, b2.repairAllowed]).toEqual([true, false]);
    expect(a1.agentId).toBe('agent-a');
    expect(b1.agentId).toBe('agent-b');
  });
  it('a success by agent A does not refill agent B\'s spent budget', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const repairs = new Map();
    await executeProgram(req(p, 'agent-b'), deps(p, repairs));
    expect((await executeProgram(req(p, 'agent-b'), deps(p, repairs))).repairAllowed).toBe(false);
    const ok = await executeProgram(req(p, 'agent-a'), deps(p, repairs, async () => ({ status: 'ok', value: 1, valueText: '1', logs: [], stats: {}, engine: 'double' })));
    expect(ok.status).toBe('ok');
    expect((await executeProgram(req(p, 'agent-b'), deps(p, repairs))).repairAllowed).toBe(false);
  });
});

describe('denials and STOP per agent', () => {
  const one = async (b, tool, args) => (await b.dispatch([call(tool, args)]))[0];
  it('a denial of agent A is not remembered for agent B in the same session', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const mkB = (agentId, sensitive) => createBroker({ projectRoot: p.root, session: { sessionId: 'shared-session', agentId }, env: p.env, authorization: { sensitive } });
    const a = mkB('agent-a', async () => ({ code: 2, stdout: '', stderr: 'BLOCKED' }));
    const b = mkB('agent-b', async () => ({ code: 0, stdout: '', stderr: '' }));
    expect((await one(a, 'read', { path: 'a.txt' })).error.category).toBe('permission-denied');
    expect((await one(a, 'read', { path: 'a.txt' })).error.message).toMatch(/denied/); // A stays denied (finality)
    expect((await one(b, 'read', { path: 'a.txt' })).ok).toBe(true);
    expect(a.denials().length).toBeGreaterThan(0);
    expect(b.denials()).toHaveLength(0);
  });
  it('an owner STOP scoped to agent A stops A only', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const ownerStop = async (_root, ids) => ids.includes('agent-a') && !ids.includes('agent-b');
    const guards = { fileGuard: () => null, sensitive: async () => null, ownerStop };
    const mkB = (agentId) => createBroker({ projectRoot: p.root, session: { sessionId: 'shared-session', agentId }, env: p.env, authorization: guards });
    const a = mkB('agent-a'); const b = mkB('agent-b');
    expect((await one(a, 'read', { path: 'a.txt' })).ok).toBe(false);
    expect(a.stopped()).toBe(true);
    expect((await one(b, 'read', { path: 'a.txt' })).ok).toBe(true);
    expect(b.stopped()).toBe(false);
  });
});
