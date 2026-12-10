import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as guard from '../../template_project/.claude/ukit/runtime/omp-task-dispatch-guard.mjs';

// OMP task dispatch preflight (block-only). OMP 18.12.5's embedded validator rejects
// `sourceSession`/`model` on ordinary agents (even when empty) and batch-root
// `sourceSession`/`model`; the native validator handles seance rules, so this guard
// does not duplicate them. The host PreToolUse return can block but cannot rewrite the
// native input, so an invalid ordinary dispatch is BLOCKED with exact remove-field
// guidance, and the persisted count only bounds how many identical invalid blocks one
// task instance (from readRouteState) may produce.

const PROMPT = 'Find the auth middleware and summarize it';
const SESSION = 'parent-session-0123456789-secret';
const TASK_INSTANCE = 'task-instance-A';

let projectRoot;

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-dispatch-guard-'));
  fs.mkdirSync(path.join(projectRoot, '.ukit', 'storage'), { recursive: true });
});

afterEach(() => {
  fs.rmSync(projectRoot, { recursive: true, force: true });
});

function ordinary(overrides = {}) {
  return {
    agent: 'explore',
    task: PROMPT,
    name: 'scout',
    read: false,
    status: 'queued',
    tools: ['read', 'grep'],
    isolation: 'none',
    ...overrides,
  };
}

function seance(overrides = {}) {
  return {
    agent: 'seance',
    task: 'Continue the earlier analysis',
    name: 'resume',
    sourceSession: 'parent-session-01',
    ...overrides,
  };
}

function call(args, { sessionId = SESSION, taskInstanceId = TASK_INSTANCE, mod = guard } = {}) {
  return mod.preflightOmpTaskDispatch({ projectRoot, sessionId, taskInstanceId, args });
}

function stateDir() {
  return path.join(projectRoot, '.ukit', 'storage', 'cache');
}

function readCacheText() {
  const dir = stateDir();
  if (!fs.existsSync(dir)) return '';
  return fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
}

describe('fingerprint serialization boundaries', () => {
  it('includes the native isolated argument', () => {
    expect(guard.ompTaskDispatchFingerprint(ordinary({ isolated: true })))
      .not.toBe(guard.ompTaskDispatchFingerprint(ordinary({ isolated: false })));
  });
  it('cannot collide through array separators embedded in strings', () => {
    expect(guard.ompTaskDispatchFingerprint(ordinary({ model: ['a,s:b', 'c'] })))
      .not.toBe(guard.ompTaskDispatchFingerprint(ordinary({ model: ['a', 'b,s:c'] })));
  });
});

describe('OMP validator rules (pure)', () => {
  it('accepts a valid ordinary agent with no sourceSession or model', () => {
    expect(guard.validateOmpTaskArgs(ordinary())).toEqual({ valid: true, violations: [] });
  });

  it.each(['', [], null])('flags a present ordinary-agent sourceSession even when it is %j', (value) => {
    const result = guard.validateOmpTaskArgs(ordinary({ sourceSession: value }));
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual([
      { code: 'ordinary-field-present', path: 'task.sourceSession', field: 'sourceSession' },
    ]);
  });

  it.each(['', [], null])('flags a present ordinary-agent model even when it is %j', (value) => {
    const result = guard.validateOmpTaskArgs(ordinary({ model: value }));
    expect(result.valid).toBe(false);
    expect(result.violations[0].field).toBe('model');
  });

  it('flags batch root sourceSession and model in batch shape', () => {
    const result = guard.validateOmpTaskArgs({ tasks: [ordinary()], sourceSession: 'x', model: 'm' });
    expect(result.valid).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual([
      'batch-root-field-present',
      'batch-root-field-present',
    ]);
  });

  it('reports the exact batch item index of an ordinary violation', () => {
    const result = guard.validateOmpTaskArgs({ tasks: [ordinary(), ordinary({ model: null })] });
    expect(result.violations).toEqual([
      { code: 'ordinary-field-present', path: 'tasks[1].model', field: 'model' },
    ]);
  });

  it('does not validate seance tasks: the native validator handles seance rules', () => {
    expect(guard.validateOmpTaskArgs(seance())).toEqual({ valid: true, violations: [] });
    expect(guard.validateOmpTaskArgs(seance({ sourceSession: '' })).valid).toBe(true);
    expect(guard.validateOmpTaskArgs(seance({ tools: ['read'] })).valid).toBe(true);
    expect(guard.validateOmpTaskArgs(seance({ model: 'm' })).valid).toBe(true);
  });

  it('trims the agent name like the host does: a padded seance agent is still seance', () => {
    const padded = seance({ agent: '  seance  ' });
    expect(guard.validateOmpTaskArgs(padded).valid).toBe(true);
    expect(guard.ompTaskDispatchFingerprint(padded))
      .toBe(guard.ompTaskDispatchFingerprint(seance()));
  });

  it('a padded ordinary agent is still ordinary and still flagged', () => {
    const result = guard.validateOmpTaskArgs(ordinary({ agent: ' explore ', sourceSession: '' }));
    expect(result.valid).toBe(false);
    expect(result.violations[0].code).toBe('ordinary-field-present');
  });
});

describe('fingerprint normalization (stable, content-exact)', () => {
  it('isolates the actual offending field value, not just its presence', () => {
    const empty = guard.ompTaskDispatchFingerprint(ordinary({ sourceSession: '' }));
    const valued = guard.ompTaskDispatchFingerprint(ordinary({ sourceSession: 'x' }));
    const other = guard.ompTaskDispatchFingerprint(ordinary({ sourceSession: 'y' }));
    expect(empty).not.toBe(valued);
    expect(valued).not.toBe(other);
  });

  it('does not collide same-length arrays with different values', () => {
    const a = guard.ompTaskDispatchFingerprint(ordinary({ sourceSession: ['a', 'b'] }));
    const b = guard.ompTaskDispatchFingerprint(ordinary({ sourceSession: ['a', 'c'] }));
    expect(a).not.toBe(b);
    expect(guard.ompTaskDispatchFingerprint(ordinary({ tools: ['read', 'grep'] })))
      .not.toBe(guard.ompTaskDispatchFingerprint(ordinary({ tools: ['read', 'glob'] })));
  });

  it('is key-order stable for object values', () => {
    const a = guard.ompTaskDispatchFingerprint(ordinary({ sourceSession: { b: 2, a: 1 } }));
    const b = guard.ompTaskDispatchFingerprint(ordinary({ sourceSession: { a: 1, b: 2 } }));
    expect(a).toBe(b);
    expect(guard.ompTaskDispatchFingerprint(ordinary({ isolation: { mode: 'worktree', depth: 1 } })))
      .toBe(guard.ompTaskDispatchFingerprint(ordinary({ isolation: { depth: 1, mode: 'worktree' } })));
  });

  it('serializes nested arrays and objects recursively', () => {
    const a = guard.ompTaskDispatchFingerprint(ordinary({ model: { list: ['x'], opts: { k: 'v' } } }));
    const b = guard.ompTaskDispatchFingerprint(ordinary({ model: { opts: { k: 'v' }, list: ['x'] } }));
    const c = guard.ompTaskDispatchFingerprint(ordinary({ model: { list: ['y'], opts: { k: 'v' } } }));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('OMP dispatch preflight (public replay, block-only)', () => {
  it('allows a valid ordinary task and returns the same args object without touching disk', async () => {
    const args = ordinary();
    const r = await call(args);
    expect(r.action).toBe('allow');
    expect(r.args).toBe(args);
    expect(fs.existsSync(stateDir())).toBe(false);
  });

  it('allows a valid seance task unchanged, keeping agent seance, without touching disk', async () => {
    const args = seance({ model: 'some-model' });
    const r = await call(args);
    expect(r.action).toBe('allow');
    expect(r.args).toBe(args);
    expect(r.args.agent).toBe('seance');
    expect(fs.existsSync(stateDir())).toBe(false);
  });

  it('allows a corrected dispatch (offending fields removed) unchanged, without consuming budget', async () => {
    const bad = ordinary({ sourceSession: '' });
    const first = await call(bad);
    expect(first.action).toBe('block');
    const corrected = ordinary();
    const r = await call(corrected);
    expect(r.action).toBe('allow');
    expect(r.args).toBe(corrected);
  });

  it('blocks an invalid ordinary dispatch with exact remove-field guidance and never rewrites args', async () => {
    const bad = ordinary({ sourceSession: '' });
    const snapshot = JSON.stringify(bad);
    const r = await call(bad);
    expect(r.action).toBe('block');
    expect(r.args).toBe(bad);
    expect(JSON.stringify(bad)).toBe(snapshot);
    expect(r.removeFields).toEqual(['task.sourceSession']);
    expect(r.guidance).toContain('sourceSession');
    expect(r.guidance).toContain('Remove field');
  });

  it('tells the model both fields are optional, so a blocked dispatch is fixed by omitting them (live omp 18.20.0 run)', async () => {
    // A live omp run sent tasks[0] with sourceSession:"" and model:"", was blocked 3x and then claimed the task schema
    // requires them. omp's own schema marks both `sourceSession?` / `model?`.
    const r = await call({ tasks: [ordinary({ sourceSession: '', model: '' })] });
    expect(r.action).toBe('block');
    expect(r.guidance).toMatch(/optional in the omp task schema: delete the keys entirely/);
    const root = await call({ tasks: [ordinary()], sourceSession: 'parent' });
    expect(root.guidance).not.toMatch(/optional in the omp task schema/);
  });

  it('blocks a batch with exact per-index remove-field guidance', async () => {
    const r = await call({ tasks: [ordinary(), ordinary({ model: null })], sourceSession: 'parent' });
    expect(r.action).toBe('block');
    expect(r.removeFields).toEqual(['sourceSession', 'tasks[1].model']);
  });

  it('lets seance tasks through untouched (native validator owns seance rules), without touching disk', async () => {
    const args = seance({ sourceSession: '' });
    const r = await call(args);
    expect(r.action).toBe('allow');
    expect(r.args).toBe(args);
    expect(args.agent).toBe('seance');
    expect(args.sourceSession).toBe('');
    expect(fs.existsSync(stateDir())).toBe(false);
  });

  it('lets a padded seance task through unchanged, like the trimmed one', async () => {
    const args = seance({ agent: '  seance  ' });
    const r = await call(args);
    expect(r.action).toBe('allow');
    expect(r.args).toBe(args);
    expect(args.agent).toBe('  seance  ');
    expect(fs.existsSync(stateDir())).toBe(false);
  });

  it('keeps blocking identical invalid dispatches for one task instance, with a bounded persisted count', async () => {
    const bad = ordinary({ sourceSession: '' });
    const seen = [];
    for (let i = 0; i < 5; i += 1) {
      const r = await call(bad);
      seen.push([r.attempts, r.exhausted]);
    }
    expect(guard.OMP_DISPATCH_MAX_RETRIES).toBe(2);
    // STOP guidance starts once the count REACHES two identical blocks.
    expect(seen).toEqual([[1, false], [2, true], [3, true], [4, true], [5, true]]);
  });

  it('does not reset the count when the prompt, name, read or status is reworded', async () => {
    const bad = ordinary({ sourceSession: '' });
    await call(bad);
    await call(bad);
    const reworded = ordinary({
      sourceSession: '',
      task: 'A completely different wording of the same work',
      name: 'renamed',
      read: true,
      status: 'running',
    });
    const r = await call(reworded);
    expect(r.attempts).toBe(3);
    expect(r.exhausted).toBe(true);
  });

  it('gives an independent same-shape task its own budget (not borrowed from another task instance)', async () => {
    const bad = ordinary({ sourceSession: '' });
    await call(bad);
    await call(bad);
    await call(bad);
    const other = await call(bad, { taskInstanceId: 'task-instance-B' });
    expect(other.action).toBe('block');
    expect(other.attempts).toBe(1);
    expect(other.exhausted).toBe(false);
  });

  it('keeps the count across a reload (compact or resume) via the persisted state', async () => {
    const bad = ordinary({ sourceSession: '' });
    await call(bad);
    await call(bad);
    const reloaded = await import(`${pathToFileURL(path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/runtime/omp-task-dispatch-guard.mjs')).href}?reload=${Date.now()}`);
    const r = await call(bad, { mod: reloaded });
    expect(r.attempts).toBe(3);
    expect(r.exhausted).toBe(true);
  });

  it('does not collide two distinct full session ids that share an 80-char prefix', async () => {
    const prefix = 'p'.repeat(80);
    const bad = ordinary({ sourceSession: '' });
    await call(bad, { sessionId: `${prefix}-one` });
    await call(bad, { sessionId: `${prefix}-one` });
    await call(bad, { sessionId: `${prefix}-one` });
    const other = await call(bad, { sessionId: `${prefix}-two` });
    expect(other.attempts).toBe(1);
    expect(other.exhausted).toBe(false);
  });

  it('isolates a branch whose relevant field differs (agent, tools, isolation, field value)', async () => {
    const bad = ordinary({ sourceSession: '' });
    await call(bad);
    await call(bad);
    await call(bad);
    const otherAgent = await call(ordinary({ agent: 'reviewer', sourceSession: '' }));
    const otherTools = await call(ordinary({ sourceSession: '', tools: ['read'] }));
    const otherIsolation = await call(ordinary({ sourceSession: '', isolation: 'worktree' }));
    const otherValue = await call(ordinary({ sourceSession: 'x' }));
    for (const r of [otherAgent, otherTools, otherIsolation, otherValue]) {
      expect(r.attempts).toBe(1);
      expect(r.exhausted).toBe(false);
    }
  });

  it('persists only hashed keys and counters, never prompt text, agent names or raw session/task ids', async () => {
    await call(ordinary({ sourceSession: '' }));
    const text = readCacheText();
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain(PROMPT);
    expect(text).not.toContain(SESSION);
    expect(text).not.toContain(TASK_INSTANCE);
    expect(text).not.toContain('explore');
  });

  it('blocks when the session id or task instance id is missing, without consuming any count', async () => {
    const bad = ordinary({ sourceSession: '' });
    const inputs = [
      { projectRoot, sessionId: '', taskInstanceId: TASK_INSTANCE, args: bad },
      { projectRoot, sessionId: SESSION, taskInstanceId: '', args: bad },
      { projectRoot, sessionId: SESSION, args: bad },
      { projectRoot, taskInstanceId: TASK_INSTANCE, args: bad },
    ];
    for (const input of inputs) {
      const r = await guard.preflightOmpTaskDispatch(input);
      expect(r.action).toBe('block');
      expect(r.reason).toBe('unscoped');
      expect(r.attempts).toBeUndefined();
    }
    // ...and no count was borrowed for the unscoped blocks above.
    expect((await call(bad)).attempts).toBe(1);
    expect(fs.existsSync(stateDir())).toBe(true);
  });

  it('fails closed on a live foreign lock holder: blocks the invalid known schema instead of allowing it', async () => {
    const bad = ordinary({ sourceSession: '' });
    const stateFile = path.join(stateDir(), 'omp-task-dispatch-guard.json');
    fs.mkdirSync(stateDir(), { recursive: true });
    const foreign = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
    const lockPath = `${stateFile}.lock`;
    fs.mkdirSync(lockPath);
    fs.writeFileSync(path.join(lockPath, 'owner'), JSON.stringify({ pid: foreign.pid, token: 'foreign-live', ts: Date.now() }));
    try {
      const r = await call(bad);
      expect(r.action).toBe('block');
      expect(r.reason).toBe('lock-unavailable');
      expect(r.attempts).toBeUndefined();
    } finally {
      foreign.kill();
      fs.rmSync(lockPath, { recursive: true, force: true });
    }
  });

  it('blocks invalid input on an internal error rather than allowing it', async () => {
    const bad = ordinary({ sourceSession: '' });
    // A file where the cache directory belongs fails on every supported OS;
    // chmod-based denial is ineffective on Windows and under elevated runners.
    fs.writeFileSync(stateDir(), 'not a directory');
    const r = await call(bad);
    expect(r.action).toBe('block');
    expect(['lock-unavailable', 'internal-error']).toContain(r.reason);
  });

  it('does not evict the active retry budget when the bounded cache is full', async () => {
    const bad = ordinary({ sourceSession: '' });
    await call(bad);
    const file = path.join(stateDir(), 'omp-task-dispatch-guard.json');
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    const own = Object.values(state.entries)[0];
    own.last = Date.now() - 1000;
    for (let i = 0; i < 199; i += 1) state.entries[`fixture-${i}`] = { count: 1, last: Date.now() };
    fs.writeFileSync(file, JSON.stringify(state));
    expect((await call(bad)).attempts).toBe(2);
    expect(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).entries)).toHaveLength(200);
    await call(bad, { taskInstanceId: 'new-task-at-capacity' });
    expect(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).entries)).toHaveLength(200);
  });

  it('recovers from a corrupt state file by starting a fresh bounded count', async () => {
    fs.mkdirSync(stateDir(), { recursive: true });
    fs.writeFileSync(path.join(stateDir(), 'omp-task-dispatch-guard.json'), '{not json');
    const r = await call(ordinary({ sourceSession: '' }));
    expect(r.action).toBe('block');
    expect(r.attempts).toBe(1);
  });
});
