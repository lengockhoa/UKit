// codeProposals.test.js — self-improve code lane (SELF_IMPROVE_CODE_LANE plan).
// Covers: whitelist fix-class mapping, denylist skip, ≤3/per-pass cap,
// signature dedupe against existing task/archive files, dry-run writes
// nothing, and the whole lane emitting zero files when
// learning.selfImprove.codeProposals is off.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  mapPatternToFixTarget,
  proposeCodeFixTasks,
} from '../../src/learning/codeProposals.js';
import { runSelfImprove } from '../../src/learning/selfImprove.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-codeproposals-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-codeproposals-home-'));
});

afterEach(async () => {
  // maxRetries absorbs transient ENOTEMPTY when late writes land between rm's
  // unlink and rmdir passes under parallel load.
  await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await fs.rm(homeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const TASKS_DIR = path.join('docs', 'AI_HANDOFF', 'tasks');
const ARCHIVE_DIR = path.join('docs', 'AI_HANDOFF', 'archive');
const ARTIFACT = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');

async function seedPatterns(patterns) {
  const file = path.join(tmpDir, ARTIFACT);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ generatedAt: 'x', patterns }));
}

async function listAutoFiles() {
  try {
    return (await fs.readdir(path.join(tmpDir, TASKS_DIR)))
      .filter((n) => n.startsWith('AUTO-'));
  } catch {
    return [];
  }
}

const timeoutPattern = (over = {}) => ({
  signature: 'hook pre-command',
  count: 5,
  sessions: 3,
  commands: ['node .claude/hooks/pre-command.mjs timed out after 2000ms'],
  files: ['.claude/hooks/pre-command.mjs'],
  ...over,
});

describe('mapPatternToFixTarget — no classification from words alone', () => {
  // Real shapes mined from this repo's ledgers (commands trimmed, trigger words kept).
  const realShapes = [
    ['python3 -', ["python3 -I - <<'E'\nimport re\np='CHANGELOG.md';s=open(p).read()\n# entries stay unchanged\nE"]],
    ['python3 -i', ["python3 -I - <<'PY'\n# change the worklog; Protected6/inventory unchanged\nPY"]],
    ['cd <arg>', ["cd /repo; python3 - <<'EOF'\nprint('Stop chain slot 12s / host timeout 22s; vitest testTimeout 15s')\nEOF"]],
    ['node -e', ['node -e "import(\'./x.mjs\')" && yarn vitest run tests/scripts/verifyReleaseTimeout.test.js']],
    ['node <arg>', ['node -e \'for(const k of ["VITEST","UKIT_VERIFY_STEP_TIMEOUT_MS"])delete process.env[k]\'']],
  ];
  it.each(realShapes)('does not classify %s (word appears only in text)', (signature, commands) => {
    expect(mapPatternToFixTarget({
      signature, count: 5, sessions: 3, commands, files: [], exitCodes: [1],
    })).toBeNull();
  });

  it('classifies timeout-hang from ledger exit evidence (124 = timeout(1))', () => {
    expect(mapPatternToFixTarget({
      signature: 'yarn test', count: 5, sessions: 3, commands: ['yarn test'], files: [], exitCodes: [1, 124],
    })?.id).toBe('timeout-hang');
  });

  it('classifies timeout-hang from a host timed-out marker on the pattern', () => {
    expect(mapPatternToFixTarget({
      signature: 'yarn test', count: 5, sessions: 3, commands: ['yarn test'], files: [], exitCodes: [143], timedOut: true,
    })?.id).toBe('timeout-hang');
  });

  it('does not classify bare 137/143 exits without a timed-out marker (137 is also OOM-kill)', () => {
    for (const code of [137, 143]) {
      expect(mapPatternToFixTarget({
        signature: 'yarn test', count: 5, sessions: 3, commands: ['yarn test'], files: [], exitCodes: [code],
      })).toBeNull();
    }
  });

  it('old patterns without timedOut/exitCodes keep working', () => {
    expect(mapPatternToFixTarget({
      signature: 'yarn test', count: 5, sessions: 3, commands: ['yarn test'], files: [],
    })).toBeNull();
  });

  it('ignores class phrases that only appear inside heredoc bodies', () => {
    expect(mapPatternToFixTarget({
      signature: 'python3 -', count: 5, sessions: 3, files: [],
      commands: ["python3 - <<'E'\nprint('empty-output stale-doc missing-fallback decision')\nE"],
    })).toBeNull();
  });
});

describe('mapPatternToFixTarget (whitelist)', () => {
  it('maps timeout/hang evidence to the timeout-hang fix class', () => {
    expect(mapPatternToFixTarget(timeoutPattern())?.id).toBe('timeout-hang');
    expect(mapPatternToFixTarget({
      signature: 'cmd hangs', count: 3, sessions: 2,
      commands: ['cmd hangs'], files: [],
    })?.id).toBe('timeout-hang');
  });

  it('maps missing-fallback on decision calls', () => {
    expect(mapPatternToFixTarget({
      signature: 'decisionRuntime call', count: 3, sessions: 2,
      commands: ['node dec.mjs missing-fallback'], files: [],
    })?.id).toBe('missing-fallback');
  });

  it('maps empty-output and stale-doc signatures', () => {
    expect(mapPatternToFixTarget({
      signature: 'hook post', count: 3, sessions: 2,
      commands: ['hook empty-output'], files: [],
    })?.id).toBe('empty-output');
    expect(mapPatternToFixTarget({
      signature: 'docs lint', count: 3, sessions: 2,
      commands: ['docs lint'], files: ['docs/API.md stale-doc'],
    })?.id).toBe('stale-doc');
  });

  it('returns null for unknown failure shapes', () => {
    expect(mapPatternToFixTarget({
      signature: 'yarn test', count: 9, sessions: 4,
      commands: ['yarn test'], files: ['src/foo.js'],
    })).toBeNull();
  });
});

// runSelfImprove's diagnostics step re-mines the artifact, so a real pass needs
// real ledger receipts, not a seeded failure-patterns.json.
async function seedLedgers() {
  const dir = path.join(tmpDir, '.ukit', 'storage', 'cache', 'exec-ledger');
  await fs.mkdir(dir, { recursive: true });
  const receipt = { command: 'hook pre-command timed out after 2000ms', kind: 'verify', success: false, file: '.claude/hooks/pre-command.mjs' };
  await fs.writeFile(path.join(dir, 'l1.json'), JSON.stringify({ sessionId: 's1', receipts: [receipt, receipt] }));
  await fs.writeFile(path.join(dir, 'l2.json'), JSON.stringify({ sessionId: 's2', receipts: [receipt] }));
}
describe('proposeCodeFixTasks', () => {
  it('writes an AUTO task file for an eligible whitelisted pattern', async () => {
    await seedPatterns([timeoutPattern()]);
    const res = await proposeCodeFixTasks(tmpDir, { dryRun: false, now: 1_000_000 });
    expect(res.created).toBe(1);
    const files = await listAutoFiles();
    expect(files).toEqual(['AUTO-001.md']);
    const text = await fs.readFile(path.join(tmpDir, TASKS_DIR, 'AUTO-001.md'), 'utf8');
    expect(text).toContain('signature: `hook pre-command`');
    expect(text).toContain('Status: `ready`');
    expect(text).toContain('SELF_IMPROVE_CODE_LANE.md');
    expect(text).toContain('auto-proposal: do-not-approve-without-human-review');
    expect(res.results[0]).toMatchObject({ status: 'proposed', written: true, fixClass: 'timeout-hang' });
  });

  it('skips patterns whose targets hit the denylist', async () => {
    await seedPatterns([timeoutPattern({ files: ['src/core/agentRuntime/hooks/x.js'] })]);
    const res = await proposeCodeFixTasks(tmpDir, { dryRun: false });
    expect(res.created).toBe(0);
    expect(res.results[0]).toMatchObject({ status: 'skipped', reason: 'denied-target' });
    expect(await listAutoFiles()).toEqual([]);
  });

  it('caps AUTO task emission at 3 per pass', async () => {
    const mk = (i) => timeoutPattern({
      signature: `timeout sig${i}`,
      commands: [`cmd${i} timeout`],
      exitCodes: [124], // bare word `timeout` no longer classifies; ledger exit 124 does
      files: [`src/hook${i}.js`],
    });
    await seedPatterns([mk(1), mk(2), mk(3), mk(4), mk(5)]);
    const res = await proposeCodeFixTasks(tmpDir, { dryRun: false });
    expect(res.created).toBe(3);
    expect((await listAutoFiles()).length).toBe(3);
    expect(res.results.filter((r) => r.status === 'skipped' && r.reason === 'cap').length).toBe(2);
  });

  it('dedupes signatures already present in tasks/ or archive/', async () => {
    const archiveDir = path.join(tmpDir, ARCHIVE_DIR);
    await fs.mkdir(archiveDir, { recursive: true });
    await fs.writeFile(
      path.join(archiveDir, 'TASK-099-done.md'),
      '# done\nsignature: `hook pre-command`\n',
    );
    await seedPatterns([timeoutPattern()]);
    const res = await proposeCodeFixTasks(tmpDir, { dryRun: false });
    expect(res.results[0].status).toBe('duplicate');
    expect(await listAutoFiles()).toEqual([]);
  });

  it('continues AUTO sequence after existing files', async () => {
    const tasksDir = path.join(tmpDir, TASKS_DIR);
    await fs.mkdir(tasksDir, { recursive: true });
    await fs.writeFile(path.join(tasksDir, 'AUTO-007.md'), '# old\nsignature: other\n');
    await seedPatterns([timeoutPattern()]);
    const res = await proposeCodeFixTasks(tmpDir, { dryRun: false });
    expect(res.results[0].taskFile).toBe(path.join(TASKS_DIR, 'AUTO-008.md'));
  });

  it('dry-run proposes but writes nothing outside (or inside) tasks/', async () => {
    await seedPatterns([timeoutPattern()]);
    const res = await proposeCodeFixTasks(tmpDir, { dryRun: true });
    expect(res.created).toBe(1);
    expect(res.results[0].written).toBe(false);
    expect(await listAutoFiles()).toEqual([]);
    // zero writes anywhere: docs/ tree must not exist at all
    await expect(fs.stat(path.join(tmpDir, 'docs'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('skips ineligible patterns (count/sessions below thresholds)', async () => {
    await seedPatterns([timeoutPattern({ count: 2, sessions: 1 })]);
    const res = await proposeCodeFixTasks(tmpDir, { dryRun: false });
    expect(res.created).toBe(0);
    expect(res.results[0].reason).toBe('ineligible');
  });

  // W3-F4: syntactic variants of a denied target must not slip past the
  // denylist — the patterns still land on protected lanes.
  it('rejects denylist targets hidden behind ./, .. and case variants', async () => {
    const variants = [
      ['./src/decision/engine.js'],
      ['src/../src/decision/engine.js'],
      ['.claude/../src/core/agentRuntime/x.js'],
      ['src\\decision\\engine.js'],
    ];
    // Case-folded filesystems make SRC/DECISION/... the same denied file.
    if (process.platform === 'win32' || process.platform === 'darwin') {
      variants.push(['SRC/DECISION/ENGINE.JS']);
    }
    for (const files of variants) {
      await seedPatterns([timeoutPattern({ files })]);
      const res = await proposeCodeFixTasks(tmpDir, { dryRun: true });
      expect(res.results[0]).toMatchObject({ status: 'skipped', reason: 'denied-target' });
    }
  });

  // W3-F1: SIGNATURE_FIELD_RE excluded ','/'}' and never consumed the emitted
  // backtick wrapper, so signatures with commas were truncated during the scan
  // and never matched the full signature → duplicate AUTO files forever.
  it('dedupes signatures containing commas via the emitted field', async () => {
    const signature = 'hook pre-command, retry loop';
    await seedPatterns([timeoutPattern({ signature })]);
    const first = await proposeCodeFixTasks(tmpDir, { dryRun: false });
    expect(first.results[0].status).toBe('proposed');

    await seedPatterns([timeoutPattern({ signature })]);
    const second = await proposeCodeFixTasks(tmpDir, { dryRun: false });
    expect(second.results[0].status).toBe('duplicate');
    expect(second.created).toBe(0);
    expect(await listAutoFiles()).toEqual(['AUTO-001.md']);
  });
});

describe('runSelfImprove codeProposals step', () => {
  // `decisionRuntime.vm.stage:'off'` is pinned by default — the shipped
  // zero-config default is 'shadow', which would run the real agent-VM shadow
  // driver per plan on every runSelfImprove pass (~seconds) and leave
  // agent-runtime/shadow dirs racing the teardown rm.
  async function writeConfig(value) {
    const dir = path.join(tmpDir, '.ukit', 'storage');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify({
      decisionRuntime: { vm: { stage: 'off' } },
      ...value,
    }));
  }
  it('writes AUTO tasks on a real pass when enabled (default)', async () => {
    await writeConfig({});
    await seedLedgers();
    const res = await runSelfImprove(tmpDir, {
      force: true, homeDir, codeProposalsOpts: { dryRun: false },
    });
    expect(res.status).toBe('ran');
    const step = res.steps.find((s) => s.name === 'codeProposals');
    expect(step).toMatchObject({ status: 'ok', created: 1 });
    expect(await listAutoFiles()).toEqual(['AUTO-001.md']);
  });

  it('emits zero files when learning.selfImprove.codeProposals is false', async () => {
    await writeConfig({ learning: { selfImprove: { enabled: true, codeProposals: false } } });
    await seedLedgers();
    const res = await runSelfImprove(tmpDir, {
      force: true, homeDir, codeProposalsOpts: { dryRun: false },
    });
    expect(res.status).toBe('ran');
    const step = res.steps.find((s) => s.name === 'codeProposals');
    expect(step).toMatchObject({ status: 'skipped', reason: 'disabled' });
    expect(await listAutoFiles()).toEqual([]);
  });
});

describe('learning.selfImprove.codeProposalsCommit (hard-false)', () => {
  it('is never honored as true, even when configured', () => {
    const config = buildDefaultRuntimeConfig({
      learning: { selfImprove: { codeProposalsCommit: true } },
    });
    expect(config.learning.selfImprove.codeProposalsCommit).toBe(false);
    expect(config.learning.selfImprove.codeProposals).toBe(true);
  });
});
