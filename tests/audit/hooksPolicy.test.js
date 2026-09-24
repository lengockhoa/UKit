// TASK-003 audit suite — hooks/policy/doctor/security lane.
// Spec cases 1–4 from docs/AI_HANDOFF/tasks/TASK-003.md §Test Cases plus one
// regression test per defect fixed during the audit (D1–D7, see Executor Report).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

import { compilePermissionPolicy } from '../../src/core/permissionPolicy.js';
import { scanText, loadSensitiveAllowlist } from '../../src/core/sensitiveValueScanner.js';
import { probeGateway, resolveGatewayApiKey } from '../../src/core/gatewayProbe.js';
import { inspectProjectImportant } from '../../src/core/projectImportant.js';
import { inspectUnattendedMode } from '../../src/core/unattendedDoctor.js';
import { inspectHookChainHealth } from '../../src/core/hookChainDoctor.js';
import { applyGatewayResilienceEnv } from '../../src/core/gatewayResilienceEnv.js';

const sha256 = (v) => createHash('sha256').update(v).digest('hex');
const MISSING_OMP = '/nonexistent/omp-binary-for-audit-tests';
const STRIPE = `sk_live_${'4eC39HiyLyjWijnajMigCwTS'}`;

let tmpDir;
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-hooks-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- spec cases
describe('spec case 1 — deny wins over allow (fail-closed)', () => {
  it('an entry in both deny and allow resolves to deny', () => {
    const policy = compilePermissionPolicy({
      permissionMode: 'interactive',
      host: 'omp',
      surfaces: { deny: ['rm -rf build*'], allow: ['rm -rf build*'] },
    });
    const rule = policy.rules.find((r) => r.entry === 'rm -rf build*');
    expect(rule.action).toBe('deny');
    expect(policy.deny).toContain('rm -rf build*');
    expect(policy.allow).not.toContain('rm -rf build*');
  });
});

describe('spec case 2 — secret flagged, value never leaks', () => {
  it('sk_live token is flagged; serialized findings carry no secret material', () => {
    const res = scanText(`export STRIPE_KEY=${STRIPE}`);
    expect(res.hasSecret).toBe(true);
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain(STRIPE);
    expect(serialized).not.toContain(STRIPE.slice(0, 10));
    expect(serialized).not.toContain(STRIPE.slice(-10));
    expect(serialized).not.toContain(sha256(STRIPE));
    expect(Object.keys(res).sort()).toEqual(['allowed', 'hasSecret', 'labels']);
  });
});

describe('spec case 3 — probe resolves within its timeout budget', () => {
  it('a fetch that only settles via the abort signal cannot hang the probe', async () => {
    const hanging = (url, { signal } = {}) => new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => {
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      });
    });
    const started = Date.now();
    const result = await probeGateway({
      baseUrl: 'http://10.255.255.1:1',
      fetchImpl: hanging,
      timeoutMs: 150,
      env: {},
    });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(result.verdict).toBe('fail');
    expect(result.streaming.ok).toBe(false);
    expect(result.nonStreaming.ok).toBe(false);
  });
});

describe('spec case 4 — malformed PROJECT_IMPORTANT.md degrades, never throws', () => {
  it('truncated UTF-8 → invalid-utf8 state with frozen warning', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
      Buffer.from([0x68, 0x69, 0xe2, 0x82]), // "hi" + truncated 3-byte seq
    );
    const res = await inspectProjectImportant({ projectRoot: tmpDir });
    expect(res.state).toBe('invalid-utf8');
    expect(typeof res.rendered).toBe('string');
    expect(res.body).toBeUndefined();
  });
});

// ------------------------------------------------------- audit regressions
describe('D1 — allowlist digest case mismatch', () => {
  it('uppercase SHA-256 digest in config still allowlists the exact value', () => {
    const config = { security: { allowlist: { values: [sha256(STRIPE).toUpperCase()] } } };
    const res = scanText(`key ${STRIPE}`, { allowlistHashes: loadSensitiveAllowlist(config) });
    expect(res.hasSecret).toBe(false);
    expect(res.allowed).toBe(true);
  });
});

describe('D2 — malformed surface lists fail closed', () => {
  it('non-array surfaces.deny/allow/ask throw UKIT_EPOLICY, never miscompile', () => {
    for (const key of ['deny', 'allow', 'ask', 'protect']) {
      expect(
        () => compilePermissionPolicy({
          permissionMode: 'unattended',
          host: 'omp',
          surfaces: { [key]: 'rm -rf /' },
        }),
        `surfaces.${key} as string`,
      ).toThrowError(/^UKIT_EPOLICY/);
      expect(
        () => compilePermissionPolicy({
          permissionMode: 'unattended',
          host: 'omp',
          surfaces: { [key]: 42 },
        }),
        `surfaces.${key} as number`,
      ).toThrowError(/^UKIT_EPOLICY/);
    }
  });
});

describe('D3 — probe contract: never propagates exceptions', () => {
  it('probeGateway with a non-string baseUrl returns a structured failure', async () => {
    const result = await probeGateway({ baseUrl: null, fetchImpl: vi.fn(), env: {} });
    expect(result.verdict).toBe('fail');
    expect(result.streaming.ok).toBe(false);
    expect(result.nonStreaming.ok).toBe(false);
    expect(result.streaming.error).toMatch(/baseUrl/);
  });

  it('resolveGatewayApiKey with homeDir null does not throw', () => {
    const res = resolveGatewayApiKey({ projectRoot: tmpDir, homeDir: null, env: {} });
    expect(res.value).toBeNull();
    expect(res.source).toBeNull();
  });
});

describe('D5 — unattendedDoctor counts ask as a promptable policy', () => {
  it('approval: ask fails the zero-prompt check under unattended', async () => {
    await fs.mkdir(path.join(tmpDir, '.omp'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      [
        'tools:',
        '  approvalMode: yolo',
        '  approval:',
        '    bash: allow',
        '    eval: deny',
        '    write: ask',
        'bash:',
        '  patterns: []',
        '',
      ].join('\n'),
    );
    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const promptCheck = report.checks.find((c) => c.label === 'zero `prompt` policies');
    expect(promptCheck.passed).toBe(false);
    expect(report.summary.promptPolicyCount).toBe(1);
  });
});

describe('D6 — applyGatewayResilienceEnv does not block the event loop', () => {
  it('settings probes run through async fs, not readFileSync', async () => {
    // Gateway signal lives ONLY in project settings (env carries no base URL).
    await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'settings.json'),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://gw.example.test' } }),
    );
    // Any synchronous settings read is a contract violation — make it fatal so
    // the sync path cannot silently pass this test.
    const realRead = fsSync.readFileSync;
    vi.spyOn(fsSync, 'readFileSync').mockImplementation((p, ...rest) => {
      if (String(p).endsWith('settings.json')) {
        throw new Error('sync readFileSync on settings.json is forbidden');
      }
      return realRead.call(fsSync, p, ...rest);
    });

    const report = await applyGatewayResilienceEnv({ projectRoot: tmpDir, env: {} });
    expect(report.customGateway).toBe(true);
    expect(report.applied).toContain('CLAUDE_STREAM_IDLE_TIMEOUT_MS');
    expect(report.changed).toBe(true);
  });
});

describe('D7 — hookChainDoctor never fatal on malformed input', () => {
  it('missing projectRoot resolves an info result instead of throwing', async () => {
    const res = await inspectHookChainHealth({});
    expect(res.passed).toBe(true);
    expect(res.severity).toBe('info');
  });
});
