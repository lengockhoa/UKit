import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  runScriptChain,
  translateExecResult,
} from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const LAUNCH_STDERR = 'UKit WARNING: hook stale-spec-guard.mjs could not be launched (ENOENT) and was SKIPPED — fail-closed gate NOT enforced. Fix: install Git for Windows.\n';

describe('bridge translateExecResult: spawn-unavailable', () => {
  it('bridge: spawn-unavailable becomes a warning, never a block', () => {
    const verdict = translateExecResult('stale-spec-guard.mjs', {
      failureKind: 'spawn-unavailable',
      code: 0,
      stdout: '',
      stderr: LAUNCH_STDERR,
    });
    expect(verdict.block).toBe(false);
    expect(verdict.warning).toBe(LAUNCH_STDERR.trim());
    expect(verdict.stdout).toBe('');
  });

  it('bridge: empty stderr gets the fallback warning', () => {
    const verdict = translateExecResult('stale-spec-guard.mjs', {
      failureKind: 'spawn-unavailable',
      code: 0,
      stdout: '',
      stderr: '',
    });
    expect(verdict.block).toBe(false);
    expect(verdict.warning).toBe(
      'stale-spec-guard.mjs could not be launched and was skipped (spawn-unavailable) — install Git for Windows or set UKIT_BASH_BIN.',
    );
  });

  it('bridge: spawn-unavailable never forwards stdout', () => {
    const verdict = translateExecResult('stale-spec-guard.mjs', {
      failureKind: 'spawn-unavailable',
      code: 0,
      stdout: 'SECRET-CTX',
      stderr: LAUNCH_STDERR,
    });
    expect(verdict.stdout).toBe('');
  });

  it('bridge: failureKind error on a fail-closed gate still blocks', () => {
    const verdict = translateExecResult('protect-files.mjs', {
      failureKind: 'error',
      code: 1,
      stdout: '',
      stderr: 'spawn ENOENT',
    });
    expect(verdict.block).toBe(true);
  });
});

describe('bridge runScriptChain: spawn-unavailable', () => {
  let projectRoot;
  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bridge-spawn-unavail-'));
  });
  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  function makePi(results) {
    const warnings = [];
    const pi = {
      exec: async () => ({ code: 0, killed: false, stderr: '', stdout: JSON.stringify({ results }) }),
      logger: { warn: (msg) => warnings.push(msg) },
      sendMessage: () => {},
      on: () => {},
    };
    return { pi, warnings };
  }

  const unavailable = {
    scriptName: 'protect-files.mjs',
    code: 0,
    killed: false,
    failureKind: 'spawn-unavailable',
    stdout: '',
    stderr: 'UKit WARNING: hook protect-files.mjs could not be launched (ENOENT) and was SKIPPED.\n',
  };
  const okGate = { scriptName: 'stale-spec-guard.mjs', code: 0, killed: false, failureKind: 'ok', stdout: '', stderr: '' };
  const payload = { session_id: 'sess-x', tool_name: 'Edit', tool_input: { file_path: 'x.js' } };

  it('bridge chain: unavailable gate + ok gate passes with one logged warning', async () => {
    const { pi, warnings } = makePi([unavailable, okGate]);
    const result = await runScriptChain(pi, ['protect-files.mjs', 'stale-spec-guard.mjs'], payload, { projectRoot });
    expect(result.block).toBe(false);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('protect-files.mjs');
  });

  it('bridge chain: a later real exit-2 block still wins', async () => {
    const { pi } = makePi([
      unavailable,
      { scriptName: 'stale-spec-guard.mjs', code: 2, killed: false, failureKind: 'exit-code', stdout: '', stderr: 'real block' },
    ]);
    const result = await runScriptChain(pi, ['protect-files.mjs', 'stale-spec-guard.mjs'], payload, { projectRoot });
    expect(result.block).toBe(true);
    expect(result.reason).toBe('real block');
  });
});
