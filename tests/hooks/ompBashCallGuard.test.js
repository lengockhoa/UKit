import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runToolCall } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { preflightOmpBashCall, validateOmpBashArgs } from '../../template_project/.claude/ukit/runtime/omp-bash-call-guard.mjs';

// omp 18.12.5 bash `execute`: `name` => service mode, which rejects `async` and `timeout`
// (readiness is ready.timeout). BAGuide field evidence: every failing call combined `name`
// with async/timeout; the same command without `name` succeeded. Block-only, no rewrite.

const FINITE = { command: 'yarn vitest run tests/x.test.js', timeout: 300 };
const SERVICE = { command: 'yarn dev', name: 'web', ready: { log: 'Local:', port: 5173, timeout: 30 } };

describe('omp bash call-shape guard (unit)', () => {
  it('allows a normal finite command with timeout/async and no name', () => {
    expect(preflightOmpBashCall(FINITE).action).toBe('allow');
    expect(preflightOmpBashCall({ command: 'sleep 1', async: true }).action).toBe('allow');
  });
  it('allows a genuine service using ready.timeout only', () => {
    expect(preflightOmpBashCall(SERVICE).action).toBe('allow');
  });
  it('blocks name + timeout / async the host rejects, and the guidance separates both intents', () => {
    const bad = { command: 'pytest', name: 'p502-regression-test-run', async: false, timeout: 300, ready: { log: 'pytest', port: 0, timeout: 30 } };
    const r = preflightOmpBashCall(bad);
    expect(r.action).toBe('block');
    expect(r.violations.map((v) => v.field)).toEqual(['timeout']);
    expect(preflightOmpBashCall({ ...SERVICE, async: true }).violations[0].code).toBe('service-with-async');
    expect(r.guidance).toContain('remove `name`');
    expect(r.guidance).toContain('ready: { log|port, timeout }');
  });
  it('a blank name is not service mode; non-objects pass; input is never mutated', () => {
    expect(validateOmpBashArgs({ command: 'ls', name: '  ', timeout: 5 }).valid).toBe(true);
    expect(validateOmpBashArgs(null).valid).toBe(true);
    const input = { command: 'x', name: 'n', timeout: 1 };
    const before = JSON.stringify(input);
    preflightOmpBashCall(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('omp bash call-shape guard at the public bridge boundary', () => {
  async function run(input) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bash-guard-'));
    let calls = 0;
    const pi = { exec: async () => { calls += 1; throw new Error('chain reached'); } };
    try {
      const result = await runToolCall(pi, { toolName: 'bash', input }, { projectRoot: root });
      return { result, calls };
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
  it('blocks name + timeout before the script chain, repeatably (stateless)', async () => {
    const input = { command: 'yarn test', name: 'tests', timeout: 120 };
    for (let i = 0; i < 3; i += 1) {
      const { result, calls } = await run(input);
      expect(result.block).toBe(true);
      expect(result.reason).toContain('UKit OMP bash preflight');
      expect(calls).toBe(0);
    }
  });
  it('lets a normal command and a genuine service reach the normal chain', async () => {
    expect((await run(FINITE)).calls).toBeGreaterThan(0);
    expect((await run(SERVICE)).calls).toBeGreaterThan(0);
  });
});
