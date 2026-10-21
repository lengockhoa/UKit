import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runToolCall } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// Public adapter replay only: no native dispatch or provider execution.
describe('OMP task preflight at the public bridge boundary', () => {
  it('blocks ordinary unsupported placeholders before the script chain without rewriting input', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dispatch-bridge-'));
    let calls = 0;
    const pi = { exec: async () => { calls += 1; throw new Error('must not dispatch'); } };
    const input = { tasks: [{ agent: 'code-reviewer', task: 'Review sanitized partial evidence', sourceSession: '', model: [] }] };
    const before = JSON.stringify(input);
    try {
      const result = await runToolCall(pi, { toolName: 'task', input }, { projectRoot: root });
      expect(result.block).toBe(true);
      expect(result.reason).toContain('sourceSession');
      expect(result.reason).toContain('model');
      expect(result.reason).toContain('Remove field');
      expect(result.reason).toContain('do not switch the agent');
      expect(result.invoked).toEqual([]);
      expect(calls).toBe(0);
      expect(JSON.stringify(input)).toBe(before);
      expect(fs.existsSync(path.join(root, '.ukit/storage/cache/omp-task-dispatch-guard.json'))).toBe(false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('loads task ownership from the session sidecar and preserves the retry budget across bridge calls', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dispatch-owner-'));
    const cache = path.join(root, '.ukit/storage/cache');
    const state = { sessionId: 'session-a', source: 'skill-router', taskInstanceId: 'task-a' };
    const input = { agent: 'code-reviewer', sourceSession: '', task: 'review' };
    const pi = { exec: async () => { throw new Error('invalid dispatch must not reach chain'); } };
    const invoke = () => runToolCall(pi, { toolName: 'task', sessionId: 'session-a', input }, { projectRoot: root });
    try {
      fs.mkdirSync(path.join(cache, 'route-state'), { recursive: true });
      fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
      fs.writeFileSync(path.join(cache, 'route-state/session-a.json'), JSON.stringify(state));
      fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify({ ...state, sessionId: 'foreign', taskInstanceId: 'foreign-task' }));
      expect((await invoke()).block).toBe(true);
      input.task = 'same dispatch, reworded task';
      expect((await invoke()).reason).toContain('STOP retrying');
      const store = JSON.parse(fs.readFileSync(path.join(cache, 'omp-task-dispatch-guard.json'), 'utf8'));
      expect(Object.values(store.entries).map((e) => e.count)).toEqual([2]);
      fs.writeFileSync(path.join(cache, 'route-state/session-a.json'), JSON.stringify({ ...state, taskInstanceId: 'task-b' }));
      expect((await invoke()).reason).not.toContain('STOP retrying');
      const updated = JSON.parse(fs.readFileSync(path.join(cache, 'omp-task-dispatch-guard.json'), 'utf8'));
      expect(Object.values(updated.entries).map((e) => e.count).sort()).toEqual([1, 2]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it.each([
    { tasks: [{ agent: 'code-reviewer', task: 'Review sanitized evidence' }] },
    { tasks: [{ agent: 'seance', sourceSession: 'fixture-session', model: [] }] },
  ])('passes corrected ordinary and native-owned seance calls to existing guards', async (input) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dispatch-bridge-'));
    let calls = 0;
    const pi = { exec: async (_command, args) => {
      calls += 1;
      const results = args.slice(2).map((script) => ({ scriptName: path.basename(script), code: 0, stdout: '', stderr: '', killed: false }));
      return { code: 0, stdout: JSON.stringify({ results }), stderr: '' };
    } };
    const before = JSON.stringify(input);
    try {
      const result = await runToolCall(pi, { toolName: 'task', input }, { projectRoot: root });
      expect(result.block).toBe(false);
      expect(calls).toBeGreaterThan(0);
      expect(JSON.stringify(input)).toBe(before);
      expect(fs.existsSync(path.join(root, '.ukit/storage/cache/omp-task-dispatch-guard.json'))).toBe(false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
