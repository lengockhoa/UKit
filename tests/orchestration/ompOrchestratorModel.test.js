// OMP main orchestrator: a fresh session still on the `default` role model is moved to the
// `slow` role model via the host-native pi.setModel; resumed / explicit-model / unknown-state
// sessions are left alone. modelRoles in .omp/config.yml is never written.
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectOrchestratorModel, selectWorkerModel } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const CODE = { provider: 'unic', id: 'unic-code' };
const SMART = { provider: 'unic', id: 'unic-smart' };
const CONFIG = 'modelRoles:\n  smol: unic-lite\n  default: unic-code\n  slow: unic-smart\n\ntools:\n  approvalMode: yolo\n';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-orch-'));
  fs.mkdirSync(path.join(root, '.omp'), { recursive: true });
  fs.writeFileSync(path.join(root, '.omp', 'config.yml'), CONFIG);
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const ctx = (over = {}) => ({
  model: CODE,
  modelRegistry: { getAvailable: () => [CODE, SMART, { provider: 'unic', id: 'unic-lite' }] },
  sessionManager: { getEntries: () => [{ type: 'model_change' }], getSessionId: () => 'sess-main' },
  ...over,
});
const recorded = () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/session-main-model.json'), 'utf8'));

describe('selectOrchestratorModel', () => {
  it('fresh session on the default role → setModel(slow model), recorded', async () => {
    const pi = { setModel: vi.fn().mockResolvedValue(true) };
    expect(await selectOrchestratorModel(pi, { projectRoot: root, context: ctx() })).toEqual({ action: 'selected', model: 'unic-smart' });
    expect(pi.setModel).toHaveBeenCalledWith(SMART);
    expect(recorded()).toMatchObject({ harness: 'omp', model: 'unic-smart', role: 'slow', selected: true });
    expect(fs.readFileSync(path.join(root, '.omp', 'config.yml'), 'utf8')).toBe(CONFIG); // modelRoles untouched
  });

  it.each([
    ['resumed session', { sessionManager: { getEntries: () => [{ type: 'message' }] } }, 'resumed-session'],
    ['explicit model / user switched', { model: { provider: 'unic', id: 'unic-lite' } }, 'active-model-not-default-role'],
    ['resume state unknown', { sessionManager: {} }, 'resume-state-unknown'],
    ['no registry', { modelRegistry: undefined }, 'unsupported'],
  ])('%s → untouched', async (_name, over, reason) => {
    const pi = { setModel: vi.fn() };
    expect(await selectOrchestratorModel(pi, { projectRoot: root, context: ctx(over) })).toEqual({ action: 'skipped', reason });
    expect(pi.setModel).not.toHaveBeenCalled();
    expect(recorded()).toMatchObject({ selected: false, reason });
  });

  // Live OMP v18.10.4 evidence: the worker session (header.parentSession set, fresh, on unic-code)
  // ran this bridge's session_start and was promoted to unic-smart 4 ms after spawn, and its record
  // overwrote the main session's. A subagent session must neither switch model nor touch the record.
  it('subagent session (header.parentSession) → no promotion, main record untouched', async () => {
    const pi = { setModel: vi.fn() };
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    const mainRecord = { harness: 'omp', model: 'unic-smart', selected: true, role: 'slow', reason: 'fresh-session-default-role' };
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/session-main-model.json'), `${JSON.stringify(mainRecord)}\n`);
    const worker = ctx({ sessionManager: { getEntries: () => [{ type: 'model_change' }], getHeader: () => ({ type: 'session', parentSession: '/p/.omp-sessions/main.jsonl' }) } });
    expect(await selectOrchestratorModel(pi, { projectRoot: root, context: worker })).toEqual({ action: 'skipped', reason: 'subagent-session' });
    expect(pi.setModel).not.toHaveBeenCalled();
    expect(recorded()).toEqual(mainRecord);
  });

  it('a main session whose header has no parentSession is still promoted', async () => {
    const pi = { setModel: vi.fn().mockResolvedValue(true) };
    const main = ctx({ sessionManager: { getEntries: () => [], getHeader: () => ({ type: 'session' }) } });
    expect((await selectOrchestratorModel(pi, { projectRoot: root, context: main })).action).toBe('selected');
  });

  it('already on the orchestrator model → no call', async () => {
    const pi = { setModel: vi.fn() };
    fs.writeFileSync(path.join(root, '.omp', 'config.yml'), CONFIG.replace('default: unic-code', 'default: unic-smart'));
    const r = await selectOrchestratorModel(pi, { projectRoot: root, context: ctx({ model: SMART }) });
    expect(r.reason).toBe('already-orchestrator');
    expect(pi.setModel).not.toHaveBeenCalled();
  });

  it('host rejection (no API key) is reported, not thrown', async () => {
    const pi = { setModel: vi.fn().mockResolvedValue(false) };
    expect(await selectOrchestratorModel(pi, { projectRoot: root, context: ctx() })).toEqual({ action: 'skipped', reason: 'set-model-rejected' });
    expect(recorded().model).toBe('unic-code');
  });
});

// P1: omp resolves `model: "@default"` subagents as "inherit the parent's ACTIVE model", so after the
// session is moved to the slow role a Tier 2 worker would run on Tier 3. The before_subagent_spawn
// handler pins it back to modelRoles.default, only when UKit itself switched the session.
describe('selectWorkerModel (before_subagent_spawn)', () => {
  const LITE = { provider: 'unic', id: 'unic-lite' };
  const agentFile = (model) => `---\nname: feature-implementer\nmodel: "${model}"\nthinking-level: medium\n---\nbody\n`;
  const setup = ({ selected = true, model = '@default' } = {}) => {
    fs.mkdirSync(path.join(root, '.omp', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(root, '.omp', 'agents', 'feature-implementer.md'), agentFile(model));
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    // Owner-stamped: the pin only lives for the session UKit itself switched.
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/session-main-model.json'), JSON.stringify({ harness: 'omp', model: 'unic-smart', selected, session: 'sess-main' }));
  };
  const spawn = (over = {}) => ({ type: 'before_subagent_spawn', agent: 'feature-implementer', invocationKind: 'task', patterns: ['unic/unic-smart:minimal'], ...over });
  const c = (over = {}) => ctx({ model: SMART, ...over });

  it('@default worker inheriting the UKit-selected slow model is pinned to the default role model', () => {
    setup();
    expect(selectWorkerModel(spawn(), { projectRoot: root, context: c() })).toMatchObject({ model: 'unic/unic-code' });
    expect(fs.readFileSync(path.join(root, '.omp', 'config.yml'), 'utf8')).toBe(CONFIG); // modelRoles untouched
  });

  it.each([
    ['session not switched by UKit', { selected: false }, {}, {}],
    ['agent bound to another role', { model: '@slow' }, {}, {}],
    ['patterns already a different model (explicit caller/user model)', {}, { patterns: ['unic/unic-lite'] }, {}],
    ['multiple patterns', {}, { patterns: ['unic/unic-smart', 'unic/unic-lite'] }, {}],
    ['unsafe agent name', {}, { agent: '../x' }, {}],
    ['active model is already the default role model', {}, { patterns: ['unic/unic-code'] }, { model: CODE }],
    ['default role model not in the registry', {}, {}, { modelRegistry: { getAvailable: () => [SMART, LITE] } }],
  ])('%s → left to the host', (_n, setupOver, evOver, ctxOver) => {
    setup(setupOver);
    expect(selectWorkerModel(spawn(evOver), { projectRoot: root, context: c(ctxOver) })).toBeUndefined();
  });

  it('missing record / agent file never throws', () => {
    expect(selectWorkerModel(spawn(), { projectRoot: root, context: c() })).toBeUndefined();
  });
});
