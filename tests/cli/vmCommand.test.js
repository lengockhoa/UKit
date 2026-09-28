// vmCommand.test.js — `ukit vm` surface (AGENT_VM_DRIVER_PLAN D-01/D-02/D-03,
// BL-031 live `run` entry): stage-gated list/show/status/shadow-run/evidence
// over the agent runtime plus the canary/default-gated live run lane.
// Exit codes: 0 success, 2 typed failure (incl. stage_off refuse), 1 usage.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import {
  appendEvidence,
  readEvidence,
  recordReplayComparison,
} from '../../src/core/agentRuntime/shadowRun.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');

const AGENT_RUNTIME_REL = path.join('.ukit', 'storage', 'agent-runtime');

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vm-cli-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vm-home-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

function env() {
  return { ...process.env, HOME: homeDir, USERPROFILE: homeDir };
}

async function runVm(args, opts = {}) {
  try {
    const res = await execFileAsync('node', [binPath, 'vm', ...args], {
      cwd: opts.cwd ?? tmpDir,
      env: env(),
    });
    return { code: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (error) {
    return {
      code: error.code ?? 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

// decisionRuntime.vm ships at 'shadow' in the default config; an explicit
// 'off' override is written to prove the G-D1 refuse path.
async function seedConfig(projectRoot, vmStage) {
  const dir = path.join(projectRoot, '.ukit', 'storage');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'config.json'),
    JSON.stringify({ decisionRuntime: { vm: { stage: vmStage } } }),
  );
}

describe('ukit vm stage gate (G-D1)', () => {
  it('refuses every subcommand with stage_off, exit 2, zero writes', async () => {
    await seedConfig(tmpDir, 'off');
    for (const args of [['list'], ['status'], ['show', 'bugfix-loop'], ['shadow-run', 'bugfix-loop'], ['evidence', 'vm'], ['run', 'bugfix-loop']]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await runVm(args);
      expect(res.code, args.join(' ')).toBe(2);
      expect(res.stderr).toContain('stage_off');
    }
    await expect(
      fs.stat(path.join(tmpDir, AGENT_RUNTIME_REL)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('ukit vm discovery commands', () => {
  it('list prints all four pinned reference plans', async () => {
    const res = await runVm(['list']);
    expect(res.code).toBe(0);
    for (const id of ['bugfix-loop', 'flag-promotion', 'handoff-review-batch', 'release-check']) {
      expect(res.stdout).toContain(id);
    }
    expect(res.stdout).toContain('planVersion=');
  });

  it('show prints the compiled node ledger', async () => {
    const res = await runVm(['show', 'bugfix-loop']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('reproduce: RUN');
    expect(res.stdout).toContain('done: COMPLETE');
  });

  it('show on an unknown plan is a typed failure (exit 2)', async () => {
    const res = await runVm(['show', 'does-not-exist']);
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('plan_not_found');
  });

  it('status prints stage, plans and evidence counts', async () => {
    const res = await runVm(['status']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('vm stage: shadow');
    expect(res.stdout).toContain('plans: 4');
    expect(res.stdout).toContain('evidence runs: 0');
  });
});

describe('ukit vm shadow-run (D-02)', () => {
  it('runs bugfix-loop to completed and leaves journals under shadow/<planId>', async () => {
    const res = await runVm(['shadow-run', 'bugfix-loop']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('shadow-run bugfix-loop: completed');
    expect(res.stdout).toContain('transitions 4');
    expect(res.stdout).toContain('irHash');

    const shadowDir = path.join(tmpDir, AGENT_RUNTIME_REL, 'shadow', 'bugfix-loop');
    await expect(fs.stat(path.join(shadowDir, 'events'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(shadowDir, 'continuations.jsonl'))).resolves.toBeTruthy();
  });

  it('appends evidence so `vm evidence vm` prints a promote verdict', async () => {
    const run = await runVm(['shadow-run', 'bugfix-loop']);
    expect(run.code).toBe(0);

    const res = await runVm(['evidence', 'vm']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('evidence vm: 1 run(s)');
    // G-D3: verdict printed verbatim — stage holds, never auto-written.
    expect(res.stdout).toContain('promote vm: stage=shadow promoted=false reason=evidence:runs:1<9');
  });

  it('evidence on an empty store still prints the verbatim verdict', async () => {
    const res = await runVm(['evidence', 'vm']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('evidence vm: 0 run(s)');
    expect(res.stdout).toContain('promote vm: stage=shadow promoted=false reason=evidence:runs:0<9');
  });
});

describe('ukit vm dispatch', () => {
  it('prints usage on no args / help flags', async () => {
    // W2-A04 (C91-026): bare `ukit vm` is a usage error, not a no-op success —
    // same convention as telemetry. Explicit help flags still exit 0.
    for (const [args, code] of [[[], 1], [['--help'], 0], [['help'], 0]]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await runVm(args);
      expect(res.code).toBe(code);
      expect(res.stdout).toContain('ukit vm');
      expect(res.stdout).toContain('shadow-run');
    }
  });

  it('rejects unknown subcommands and missing operands with exit 1', async () => {
    const unknown = await runVm(['bogus']);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain('Unknown vm subcommand');

    const missing = await runVm(['shadow-run']);
    expect(missing.code).toBe(1);
  });
});

describe('ukit vm run (BL-031 live lane)', () => {
  it('appears in usage and rejects a missing operand with exit 1', async () => {
    const help = await runVm([]);
    expect(help.stdout).toContain('run <planId>');

    const missing = await runVm(['run']);
    expect(missing.code).toBe(1);
  });

  it('refuses at shadow stage — live execution requires canary/default, zero live writes', async () => {
    const res = await runVm(['run', 'bugfix-loop']);
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('live_stage_required');
    await expect(
      fs.stat(path.join(tmpDir, AGENT_RUNTIME_REL)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('executes through the real VmEngine path at canary and appends one evidence row', async () => {
    await seedConfig(tmpDir, 'canary');
    const res = await runVm(['run', 'bugfix-loop']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('run bugfix-loop:');
    expect(res.stdout).toContain('planInstance');
    expect(res.stdout).toContain('irHash');

    const evidence = await readEvidence(tmpDir, { key: 'vm' });
    expect(evidence.ok).toBe(true);
    expect(evidence.runs.length).toBe(1);
    expect(evidence.runs[0].planId).toBe('bugfix-loop');
    expect(evidence.runs[0].lane).toBe('live');
    // journals land under the live dir, not the shadow stub dir
    await expect(
      fs.stat(path.join(tmpDir, AGENT_RUNTIME_REL, 'live', 'bugfix-loop')),
    ).resolves.toBeTruthy();
    await expect(
      fs.stat(path.join(tmpDir, AGENT_RUNTIME_REL, 'shadow')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('replays three archived-run proxies and records a promote/no-promote comparison verdict', async () => {
    // Three plan replays through the shadow lane stand in for the archived
    // handoff runs; doc-pipeline verdicts come from the archive records.
    const replays = [];
    for (const planId of ['bugfix-loop', 'release-check', 'handoff-review-batch']) {
      // eslint-disable-next-line no-await-in-loop
      const run = await runVm(['shadow-run', planId]);
      expect(run.code, planId).toBe(0);
      replays.push({
        planId,
        vmVerdict: run.stdout.includes(': completed') ? 'completed' : 'non-completed',
        // archived handoff verdicts mirror the VM outcome here — the
        // promote arm requires equal verdicts with no defect divergence
        docVerdict: run.stdout.includes(': completed') ? 'completed' : 'non-completed',
        // archives carry verdicts but thin cycle-time telemetry — honest null
        vmWallMs: null,
        docWallMs: null,
      });
    }
    const recorded = await recordReplayComparison(tmpDir, replays, { key: 'vm' });
    expect(recorded.ok).toBe(true);
    expect(recorded.record.rows.length).toBe(3);

    const res = await runVm(['evidence', 'vm']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('replay vm: verdict=');
    expect(res.stdout).toContain('reason=');
    // equal verdicts + no defect caught + thin cycle-time data → stay shadow
    expect(res.stdout).toContain('verdict=no-promote');
    expect(res.stdout).toContain('insufficient_data:cycle_time');
  });

  it('evidence verdict stays non-promoting on a forbidden run and prints the verbatim reason', async () => {
    const appended = await appendEvidence(tmpDir, {
      planId: 'bugfix-loop',
      status: 'failed',
      forbidden: true,
      wallMs: 10,
      at: new Date().toISOString(),
    }, { key: 'vm' });
    expect(appended.ok).toBe(true);

    const res = await runVm(['evidence', 'vm']);
    expect(res.code).toBe(0);
    // a forbidden run is an instant-rollback verdict — verbatim reason
    expect(res.stdout).toContain('reason=rollback:forbidden:1');
  });
});
