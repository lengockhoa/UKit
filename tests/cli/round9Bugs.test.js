// round9Bugs.test.js — CLI commands must honour the injected homeDir instead
// of silently reading/writing the real os.homedir().
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runVm } from '../../src/cli/commands/vm.js';
import { runTelemetry } from '../../src/cli/commands/telemetry.js';
import { runDiff } from '../../src/cli/commands/diff.js';
import { runSelfImproveCommand } from '../../src/cli/commands/selfImprove.js';
import { runDoctor } from '../../src/cli/commands/doctor.js';
import { buildReviewVerdictBatch, parseVerdictAnswer } from '../../template_project/.claude/ukit/index/review-verdict.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let projectRoot;
let homeDir;
let logs;
let errs;
let prevExit;

function writeHomeConfig(config) {
  const dir = path.join(homeDir, '.ukit', 'storage');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r9-proj-'));
  homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r9-home-'));
  logs = [];
  errs = [];
  prevExit = process.exitCode;
  vi.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...a) => errs.push(a.join(' ')));
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = prevExit;
  fs.rmSync(projectRoot, { recursive: true, force: true });
  fs.rmSync(homeDir, { recursive: true, force: true });
});

describe('round 9: injected homeDir is honoured', () => {
  it('vm reads the stage from the injected home config', async () => {
    writeHomeConfig({ decisionRuntime: { vm: { stage: 'shadow' } } });
    await runVm({ projectRoot, argv: ['list'], homeDir });
    expect(errs.join('\n')).not.toMatch(/stage_off/);
    expect(process.exitCode).not.toBe(2);
  });

  it('vm refuses when the injected home config sets the stage off', async () => {
    writeHomeConfig({ decisionRuntime: { vm: { stage: 'off' } } });
    await runVm({ projectRoot, argv: ['list'], homeDir });
    expect(errs.join('\n')).toMatch(/stage_off/);
  });

  it('telemetry status reads the stage from the injected home config', async () => {
    writeHomeConfig({ observability: { stage: 'canary' } });
    await runTelemetry({ projectRoot, packageRoot, argv: ['status'], homeDir });
    expect(logs.join('\n')).toMatch(/stage[=: ]+canary/);
  });

  it('diff resolves user-layer paths under the injected home', async () => {
    await runDiff({ packageRoot, projectRoot, packageVersion: '0.0.0', argv: [], homeDir });
    const out = logs.join('\n');
    expect(out).toContain(homeDir);
    expect(out).not.toContain(path.join(os.homedir(), '.ukit'));
  });

  it('self-improve reads the user-layer config from the injected home', async () => {
    writeHomeConfig({ learning: { selfImprove: { enabled: false } } });
    await runSelfImproveCommand({ projectRoot, argv: [], homeDir });
    expect(logs.join('\n')).toMatch(/skipped \(disabled\)/);
  });
});

describe('round 9: doctor --gateway and review verdict', () => {
  it('doctor --gateway resolves the gateway from the injected home settings', async () => {
    vi.stubEnv('ANTHROPIC_BASE_URL', '');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', '');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    fs.mkdirSync(path.join(homeDir, '.claude'), { recursive: true });
    fs.writeFileSync(
      path.join(homeDir, '.claude', 'settings.json'),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ANTHROPIC_AUTH_TOKEN: 'fake-r9-token' } }),
    );
    try {
      await runDoctor({ packageRoot, projectRoot, argv: ['--gateway'], homeDir });
    } finally {
      vi.unstubAllEnvs();
      process.exitCode = prevExit;
    }
    expect(logs.join('\n')).toContain('baseUrl: http://127.0.0.1:9');
  });

  it('parseVerdictAnswer ignores bucket answers for finding ids that were never asked', () => {
    const findings = [{ id: 'F1', severity: 'high', location: 'a', claim: 'c' }];
    const { questions } = buildReviewVerdictBatch({ findings });
    expect(questions.some((q) => q.decisionKey.endsWith('#GHOST'))).toBe(false);
    const folded = parseVerdictAnswer({
      status: 'accepted',
      answers: [
        { decisionKey: 'review.finding-bucket.v1#GHOST', validationStatus: 'valid', value: 'Act on' },
      ],
    }, { findings });
    expect(folded.buckets.map((b) => b.findingId)).toEqual(['F1']);
  });
});
