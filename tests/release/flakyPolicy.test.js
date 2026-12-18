import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyFailure, runWithPolicy, readFlaky, flakyPath } from '../../scripts/release/flaky-policy.mjs';

const okReport = { testResults: [{ name: 'a.test.js', status: 'passed', assertionResults: [{ status: 'passed' }] }] };
const failReport = { testResults: [{ name: 'a.test.js', status: 'failed', assertionResults: [{ status: 'failed', fullName: 'x fails', failureMessages: ['boom'] }] }] };
const crashReport = { testResults: [{ name: 'a.test.js', status: 'failed', message: 'Worker exited unexpectedly', assertionResults: [] }] };

describe('classifyFailure', () => {
  it('passes on exit 0', () => expect(classifyFailure({ code: 0, report: okReport }).kind).toBe('pass'));
  it('spawn error is infra', () => expect(classifyFailure({ spawnError: new Error('ENOENT') }).kind).toBe('infra'));
  it('signal is infra', () => expect(classifyFailure({ signal: 'SIGKILL' }).kind).toBe('infra'));
  it('timeout is infra', () => expect(classifyFailure({ code: null, timedOut: true }).kind).toBe('infra'));
  it('missing report is infra', () => expect(classifyFailure({ code: 1, report: null }).kind).toBe('infra'));
  it('corrupt report is infra', () => expect(classifyFailure({ code: 1, report: '{not json' }).kind).toBe('infra'));
  it('worker crash is infra', () => expect(classifyFailure({ code: 1, report: crashReport }).kind).toBe('infra'));
  it('failed assertions are test failures', () => {
    const v = classifyFailure({ code: 1, report: JSON.stringify(failReport) });
    expect(v.kind).toBe('test');
    expect(v.failed[0].test).toBe('x fails');
  });
  it('non-zero exit without evidence is not infra', () => expect(classifyFailure({ code: 1, report: okReport }).kind).toBe('unknown'));
});

describe('runWithPolicy', () => {
  let cwd; const log = () => {};
  beforeEach(() => { cwd = mkdtempSync(path.join(os.tmpdir(), 'flaky-policy-')); });
  afterEach(() => { rmSync(cwd, { recursive: true, force: true }); });

  it('infra failure then pass: one re-run, recorded flaky, ok', async () => {
    let n = 0;
    const r = await runWithPolicy(async () => (++n === 1 ? { signal: 'SIGKILL' } : { code: 0, report: okReport }), { cwd, log });
    expect(n).toBe(2); expect(r.ok).toBe(true); expect(r.flaky).toBe(true);
    const f = readFlaky(cwd).entries;
    expect(f).toHaveLength(1); expect(f[0].outcome).toBe('pass-after-infra-rerun');
  });
  it('infra failure twice: only one re-run, fails', async () => {
    let n = 0;
    const r = await runWithPolicy(async () => { n++; return { spawnError: new Error('x') }; }, { cwd, log });
    expect(n).toBe(2); expect(r.ok).toBe(false);
  });
  it('test failure is never re-run', async () => {
    let n = 0;
    const r = await runWithPolicy(async () => { n++; return { code: 1, report: failReport }; }, { cwd, log });
    expect(n).toBe(1); expect(r.ok).toBe(false); expect(existsSync(flakyPath(cwd))).toBe(false);
  });
  it('clean first pass records nothing', async () => {
    const r = await runWithPolicy(async () => ({ code: 0, report: okReport }), { cwd, log });
    expect(r.ok).toBe(true); expect(r.flaky).toBe(false); expect(existsSync(flakyPath(cwd))).toBe(false);
  });
  it('flaky.json is valid JSON on disk', async () => {
    let n = 0;
    await runWithPolicy(async () => (++n === 1 ? { timedOut: true } : { code: 0 }), { cwd, log });
    expect(JSON.parse(readFileSync(flakyPath(cwd), 'utf8')).entries[0].reason).toBe('timeout');
  });
});
