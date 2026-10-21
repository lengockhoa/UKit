import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promptOriginFromBranch, runBeforeAgentStart } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const gate = 'UKit completion gate: missing verification-evidence. [task=task-fixture contract=READ_ONLY accepted-count=0 rejected=none]';
const continuation = { type: 'custom_message', customType: 'session-stop-continuation', attribution: 'agent', content: gate };
const user = (text) => ({ type: 'message', message: { role: 'user', content: [{ type: 'text', text }] } });
const context = (entries) => ({ sessionManager: { getBranch: () => entries } });

describe('OMP before-agent prompt provenance (host-entry replay, not a native probe)', () => {
  it('recognizes the nearest native agent-attributed continuation', () => {
    expect(promptOriginFromBranch(gate, context([user('Review partial evidence'), continuation]))).toBe('system');
  });
  it('never promotes a quoted gate in a newer real user message', () => {
    expect(promptOriginFromBranch(gate, context([continuation, user(gate)]))).toBe('user');
  });
  it('does not treat old, mismatched or model-authored text as native continuation', () => {
    expect(promptOriginFromBranch('New request', context([continuation]))).toBe('user');
    expect(promptOriginFromBranch(gate, context([{ ...continuation, attribution: 'user' }]))).toBe('user');
    expect(promptOriginFromBranch(gate, context([user('Review'), { type: 'message', message: { role: 'assistant', content: gate } }]))).toBe('user');
  });
  it('passes native provenance through the public before-agent hook payload', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-origin-'));
    const payloads = [];
    const pi = { exec: async (_command, args) => {
      const inputArg = args[1];
      payloads.push(JSON.parse(inputArg.startsWith('@') ? fs.readFileSync(inputArg.slice(1), 'utf8') : inputArg));
      return { code: 0, stdout: JSON.stringify({ results: [] }), stderr: '' };
    } };
    try {
      await runBeforeAgentStart(pi, { prompt: gate }, { projectRoot: root,
        context: { cwd: root, sessionManager: { getSessionId: () => 'origin-fixture', getBranch: () => [continuation] } } });
      expect(payloads.length).toBeGreaterThan(0);
      expect(payloads.every((payload) => payload.ukit_prompt_origin === 'system')).toBe(true);
      expect(payloads.every((payload) => payload.ukit_harness === 'omp')).toBe(true);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('degrades safely when branch metadata is unavailable or throws', () => {
    expect(promptOriginFromBranch(gate, {})).toBe('user');
    expect(promptOriginFromBranch(gate, { sessionManager: { getBranch() { throw new Error('unavailable'); } } })).toBe('user');
  });
});
