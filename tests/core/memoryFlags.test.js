import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {
  resolveMemoryStage,
  isMemoryPlaneLive,
  appendRolloutReceipt,
  MEMORY_PLANES,
} from '../../src/core/memory/memoryFlags.js';
import { withFileLock } from '../../src/core/fileOps.js';
import {
  buildDefaultRuntimeConfig,
  validateRuntimeConfig,
} from '../../src/core/runtimeConfig.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { queryRecords } from '../../src/core/memory/storeV2.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { guardWritePayload } from '../../src/core/memory/writeGuard.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memflags-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeConfig(patch) {
  const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(patch, null, 2));
}

describe('resolveMemoryStage', () => {
  it('resolves every plane to default under the shipped defaults', () => {
    const config = buildDefaultRuntimeConfig();
    for (const plane of MEMORY_PLANES) {
      // 3.3.0 zero-config: all planes incl. decision ship 'default'.
      expect(resolveMemoryStage(config, plane)).toBe('default');
    }
  });

  it('malformed stage resolves to off and the validator reports an error', () => {
    const config = buildDefaultRuntimeConfig({
      memoryV2: { writer: { stage: 'turbo' } },
    });
    expect(resolveMemoryStage(config, 'writer')).toBe('off');
    const { valid, errors } = validateRuntimeConfig(config);
    expect(valid).toBe(false);
    expect(errors.some((e) => e.includes('memoryV2.writer.stage'))).toBe(true);
  });

  it('killSwitch forces every plane to off even at stage default', () => {
    const config = buildDefaultRuntimeConfig({
      memoryV2: { killSwitch: true },
    });
    for (const plane of MEMORY_PLANES) {
      expect(resolveMemoryStage(config, plane)).toBe('off');
    }
  });

  it('canary resolves off for unlisted projects and canary for listed ones', () => {
    const config = buildDefaultRuntimeConfig({
      memoryV2: {
        eligibility: { stage: 'canary' },
        canaryProjects: ['p1'],
      },
    });
    expect(resolveMemoryStage(config, 'eligibility', { projectId: 'p2' })).toBe('off');
    expect(resolveMemoryStage(config, 'eligibility', { projectId: 'p1' })).toBe('canary');
    expect(resolveMemoryStage(config, 'eligibility')).toBe('off');
  });

  it('canary with an empty canaryProjects list is off for every project', () => {
    const config = buildDefaultRuntimeConfig({
      memoryV2: { index: { stage: 'canary' }, canaryProjects: [] },
    });
    expect(resolveMemoryStage(config, 'index', { projectId: 'p1' })).toBe('off');
  });

  it('missing config resolves off — flags only reduce capability', () => {
    expect(resolveMemoryStage(null, 'writer')).toBe('off');
    expect(resolveMemoryStage({}, 'writer')).toBe('off');
    expect(resolveMemoryStage({ memoryV2: 'nope' }, 'writer')).toBe('off');
  });
});

describe('isMemoryPlaneLive', () => {
  it('canary and default are live; off and shadow are not', () => {
    expect(isMemoryPlaneLive('default')).toBe(true);
    expect(isMemoryPlaneLive('canary')).toBe(true);
    expect(isMemoryPlaneLive('off')).toBe(false);
    expect(isMemoryPlaneLive('shadow')).toBe(false);
    expect(isMemoryPlaneLive('bogus')).toBe(false);
  });
});

describe('appendRolloutReceipt', () => {
  it('appends a content-free receipt line', async () => {
    await appendRolloutReceipt(tmpDir, {
      plane: 'writer',
      stage: 'shadow',
      outcome: 'ok',
      code: 'add',
      latencyBand: 'p50',
      text: 'SECRET BODY THAT MUST NEVER BE PERSISTED',
    });
    const file = path.join(tmpDir, '.ukit', 'storage', 'memory', 'rollout-receipts.jsonl');
    const lines = (await fs.readFile(file, 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(1);
    const receipt = JSON.parse(lines[0]);
    expect(receipt.plane).toBe('writer');
    expect(receipt.stage).toBe('shadow');
    expect(receipt.outcome).toBe('ok');
    expect(receipt.code).toBe('add');
    expect(receipt.latencyBand).toBe('p50');
    expect(typeof receipt.ts).toBe('number');
    expect(lines[0]).not.toContain('SECRET BODY');
    expect(Object.keys(receipt).sort()).toEqual(['code', 'latencyBand', 'outcome', 'plane', 'stage', 'ts']);
  });

  it('swallows write failures instead of breaking the operation', async () => {
    // root is a file, not a dir → mkdir/append must fail and be swallowed.
    const fileRoot = path.join(tmpDir, 'not-a-dir');
    await fs.writeFile(fileRoot, 'x');
    await expect(appendRolloutReceipt(fileRoot, {
      plane: 'writer', stage: 'shadow', outcome: 'ok', code: 'add', latencyBand: 'p50',
    })).resolves.toBeUndefined();
  });

  it('rotates a >64KB receipt file down to the last 200 lines', async () => {
    const dir = path.join(tmpDir, '.ukit', 'storage', 'memory');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'rollout-receipts.jsonl');
    const fat = `${JSON.stringify({ pad: 'x'.repeat(300) })}\n`;
    await fs.writeFile(file, fat.repeat(300)); // ~90KB
    await appendRolloutReceipt(tmpDir, {
      plane: 'index', stage: 'shadow', outcome: 'ok', code: 'search', latencyBand: 'p95',
    });
    const lines = (await fs.readFile(file, 'utf8')).trim().split('\n');
    expect(lines.length).toBeLessThanOrEqual(200);
    const last = JSON.parse(lines[lines.length - 1]);
    expect(last.plane).toBe('index');
    expect(last.latencyBand).toBe('p95');
  });

  it('keeps every receipt under 20 concurrent appends on an oversized file', async () => {
    const dir = path.join(tmpDir, '.ukit', 'storage', 'memory');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'rollout-receipts.jsonl');
    // ~8MB seed: every writer rotates, and the readFile→writeFile window is
    // wide enough that a staggered append landing mid-rotation used to be
    // wiped by the truncating rewrite (C79-13).
    const fat = `${JSON.stringify({ pad: 'x'.repeat(4000) })}\n`;
    await fs.writeFile(file, fat.repeat(2000));

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const N = 20;
    await Promise.all(Array.from({ length: N }, async (_, i) => {
      await sleep(i * 5); // stagger appends across the rotation window
      await appendRolloutReceipt(tmpDir, {
        plane: 'writer', stage: 'shadow', outcome: 'ok', code: `receipt-${i}`, latencyBand: 'p50',
      });
    }));

    const lines = (await fs.readFile(file, 'utf8')).split('\n').filter(Boolean);
    const parsed = lines.map((line) => JSON.parse(line)); // no torn lines
    const receipts = parsed.filter((entry) => typeof entry.code === 'string' && entry.code.startsWith('receipt-'));
    expect(new Set(receipts.map((entry) => entry.code)).size).toBe(N);
    expect(lines.length).toBeLessThanOrEqual(200 + N);
  });

  it('resolves cleanly when the receipt lock is held beyond the wait budget', async () => {
    const dir = path.join(tmpDir, '.ukit', 'storage', 'memory');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'rollout-receipts.jsonl');
    // A live in-process holder outlasts the 5s acquisition budget → the
    // mutation is dropped (journaled), never run unlocked — and the caller
    // still resolves.
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const holder = withFileLock(file, () => sleep(6500));
    await sleep(300); // let the holder stamp its lock
    await expect(appendRolloutReceipt(tmpDir, {
      plane: 'writer', stage: 'shadow', outcome: 'ok', code: 'dropme', latencyBand: 'p50',
    })).resolves.toBeUndefined();
    await holder;
    const journalLines = (await fs.readFile(`${file}.lock-drops.jsonl`, 'utf8'))
      .split('\n').filter(Boolean).map((line) => JSON.parse(line));
    expect(journalLines.some((entry) => entry.reason === 'lock-wait-expired')).toBe(true);
    const lines = (await fs.readFile(file, 'utf8').catch(() => '')).split('\n').filter(Boolean);
    expect(lines.every((line) => !line.includes('dropme'))).toBe(true);
  }, 20000);

  it('appends without rotating when the file sits exactly at the 64KB cap', async () => {
    const dir = path.join(tmpDir, '.ukit', 'storage', 'memory');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'rollout-receipts.jsonl');
    const padLine = (n) => `${JSON.stringify({ pad: 'x'.repeat(n) })}\n`; // n+11 bytes
    let content = '';
    while (content.length < 64 * 1024 - 1200) content += padLine(1000);
    const rem = 64 * 1024 - content.length;
    content += padLine(rem - 11);
    await fs.writeFile(file, content);
    expect((await fs.stat(file)).size).toBe(64 * 1024);

    await appendRolloutReceipt(tmpDir, {
      plane: 'index', stage: 'shadow', outcome: 'ok', code: 'boundary', latencyBand: 'p99',
    });
    const lines = (await fs.readFile(file, 'utf8')).split('\n').filter(Boolean);
    const parsed = lines.map((line) => JSON.parse(line));
    expect(parsed[parsed.length - 1].code).toBe('boundary');
    expect(lines.length).toBeLessThanOrEqual(200 + 1);
  });
});

describe('writer stage through mutateMemory', () => {
  const addEnvelope = {
    op: 'add',
    payload: {
      type: 'derived_fact',
      scope: 'repo',
      text: 'rollout flag probe record',
      provenance: 'test',
      createdBy: 'test',
    },
  };

  it('writer stage off returns disabled and mutates nothing', async () => {
    await writeConfig({ memoryV2: { writer: { stage: 'off' } } });
    const res = await mutateMemory({ kind: 'project', projectRoot: tmpDir }, addEnvelope);
    expect(res.status).toBe('disabled');
    expect(res.reason).toBe('rollout-stage');
    const records = await queryRecords(tmpDir, {});
    expect(records).toHaveLength(0);
  });

  it('killSwitch disables the writer even at stage default', async () => {
    await writeConfig({ memoryV2: { killSwitch: true } });
    const res = await mutateMemory({ kind: 'project', projectRoot: tmpDir }, addEnvelope);
    expect(res.status).toBe('disabled');
    const records = await queryRecords(tmpDir, {});
    expect(records).toHaveLength(0);
  });

  it('shadow writer keeps the legacy result byte-identical and emits a receipt', async () => {
    // Baseline write at stage default.
    const baseline = await mutateMemory({ kind: 'project', projectRoot: tmpDir }, addEnvelope);
    expect(baseline.status).toBe('ok');
    const baselineDoc = await fs.readFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8',
    );

    // Fresh project at shadow — same write must produce the same record shape.
    const shadowDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memflags-shadow-'));
    try {
      const shadowConfig = path.join(shadowDir, '.ukit', 'storage', 'config.json');
      await fs.mkdir(path.dirname(shadowConfig), { recursive: true });
      await fs.writeFile(shadowConfig, JSON.stringify({ memoryV2: { writer: { stage: 'shadow' } } }));
      const res = await mutateMemory({ kind: 'project', projectRoot: shadowDir }, addEnvelope);
      expect(res.status).toBe('ok');
      expect(res.record.text).toBe(baseline.record.text);
      expect(res.record.type).toBe(baseline.record.type);
      const shadowDoc = await fs.readFile(
        path.join(shadowDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8',
      );
      // Same logical content modulo generated id/timestamps.
      expect(JSON.parse(shadowDoc).records[0].text).toBe(JSON.parse(baselineDoc).records[0].text);

      const receiptFile = path.join(shadowDir, '.ukit', 'storage', 'memory', 'rollout-receipts.jsonl');
      const receipt = JSON.parse((await fs.readFile(receiptFile, 'utf8')).trim().split('\n').at(-1));
      expect(receipt.plane).toBe('writer');
      expect(receipt.stage).toBe('shadow');
      expect(receipt.outcome).toBe('ok');
      expect(['p50', 'p95', 'p99', 'over']).toContain(receipt.latencyBand);
    } finally {
      await fs.rm(shadowDir, { recursive: true, force: true });
    }
  });

  it('writer canary admits the opted-in projectId and denies others', async () => {
    // Opted-in project: registry-bound id listed in canaryProjects → live.
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memflags-home-'));
    try {
      const identity = await resolveProjectIdentity(tmpDir, { homeDir });
      expect(identity.projectId).toMatch(/^prj_/);
      await writeConfig({
        memoryV2: { writer: { stage: 'canary' }, canaryProjects: [identity.projectId] },
      });
      const admitted = await mutateMemory(
        { kind: 'project', projectRoot: tmpDir, homeDir }, addEnvelope,
      );
      expect(admitted.status).toBe('ok');

      // Unlisted project: no registry binding → projectId null → 'off'.
      const otherDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memflags-other-'));
      try {
        await fs.mkdir(path.join(otherDir, '.ukit', 'storage'), { recursive: true });
        await fs.writeFile(
          path.join(otherDir, '.ukit', 'storage', 'config.json'),
          JSON.stringify({
            memoryV2: { writer: { stage: 'canary' }, canaryProjects: [identity.projectId] },
          }),
        );
        const denied = await mutateMemory(
          { kind: 'project', projectRoot: otherDir, homeDir }, addEnvelope,
        );
        expect(denied.status).toBe('disabled');
        expect(denied.reason).toBe('rollout-stage');
      } finally {
        await fs.rm(otherDir, { recursive: true, force: true });
      }

      // Guard-level parity (defense-in-depth): same verdicts at the gate.
      const config = {
        memoryV2: { writer: { stage: 'canary' }, canaryProjects: [identity.projectId] },
      };
      expect(guardWritePayload({ text: 'benign' }, { config, projectId: identity.projectId }))
        .toEqual({ ok: true });
      expect(guardWritePayload({ text: 'benign' }, { config, projectId: 'prj_0000000000000000' }))
        .toEqual({ ok: false, reason: 'writer-disabled' });
      expect(guardWritePayload({ text: 'benign' }, { config }))
        .toEqual({ ok: false, reason: 'writer-disabled' });
    } finally {
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });
});
