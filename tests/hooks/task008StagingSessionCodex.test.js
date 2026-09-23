// TASK-008 (SPEC §S8): OMP-6 staging deadline, F-8 omp SessionStart session_id,
// CX-10 codex requiredBeforeCompletion renders only existing scripts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STORE = '../../template_project/.claude/ukit/runtime/hook-payload-store.mjs';
const BRIDGE = '../../template_project/.omp/hooks/pre/ukit-bridge.js';

describe('TASK-008 OMP-6: async payload staging under a real deadline', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-s8-store-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('createPayloadReferenceAsync stages over-cap payloads to file mode', async () => {
    const { createPayloadReferenceAsync } = await import(STORE);
    expect(typeof createPayloadReferenceAsync).toBe('function');
    const text = 'z'.repeat(65 * 1024);
    const ref = await createPayloadReferenceAsync(text, { dir });
    expect(ref.mode).toBe('file');
    expect(ref.arg).toBe(`@${ref.path}`);
    expect(fs.statSync(ref.path).size).toBe(ref.bytes);
    ref.cleanup();
  });

  it('createPayloadReferenceAsync falls back to inline when the deadline expires', async () => {
    const { createPayloadReferenceAsync } = await import(STORE);
    const text = 'z'.repeat(65 * 1024);
    // deadlineMs: 1 with a slow-fs stub is the deterministic path; deadlineMs: 0
    // must also fail-open immediately.
    const ref = await createPayloadReferenceAsync(text, { dir, deadlineMs: 0 });
    expect(ref.mode).toBe('inline');
    expect(ref.arg).toBe(text);
  });

  it('createPayloadReferenceAsync keeps small payloads inline', async () => {
    const { createPayloadReferenceAsync } = await import(STORE);
    const text = JSON.stringify({ hook_event_name: 'SessionStart' });
    const ref = await createPayloadReferenceAsync(text, { dir });
    expect(ref.mode).toBe('inline');
    expect(ref.cleanup()).toBeUndefined();
  });

  it('createPayloadReferenceAsync fails open to inline when staging fs rejects (ENOTDIR)', async () => {
    const { createPayloadReferenceAsync } = await import(STORE);
    const text = 'z'.repeat(65 * 1024);
    // Regression (Rev008): a staging dir under a regular file makes fsp.mkdir
    // reject ENOTDIR before the deadline — the race must resolve to inline, not
    // propagate the rejection through runScriptChain and skip the whole chain.
    const blocker = path.join(dir, 'not-a-dir');
    fs.writeFileSync(blocker, 'x');
    const ref = await createPayloadReferenceAsync(text, {
      dir: path.join(blocker, 'payloads'),
      deadlineMs: 5000,
    });
    expect(ref.mode).toBe('inline');
    expect(ref.arg).toBe(text);
  });

  it('createPayloadReferenceAsync resolves inline when the deadline wins the real race', async () => {
    const { createPayloadReferenceAsync } = await import(STORE);
    const text = 'z'.repeat(65 * 1024);
    // deadlineMs:0 short-circuits before the race; this exercises the actual
    // Promise.race path by stalling the first fs op past a real deadline.
    const mkdirSpy = vi.spyOn(fs.promises, 'mkdir').mockImplementation(() => new Promise(() => {}));
    try {
      const ref = await createPayloadReferenceAsync(text, { dir, deadlineMs: 5 });
      expect(ref.mode).toBe('inline');
      expect(ref.arg).toBe(text);
    } finally {
      mkdirSpy.mockRestore();
    }
  });
});

describe('TASK-008 F-8: omp SessionStart payload carries session_id', () => {
  it('runSessionStart falls back to transcriptPath when event/context lack a session id', async () => {
    const bridge = await import(BRIDGE);
    const calls = [];
    const pi = {
      exec: async (_cmd, args) => {
        calls.push(args);
        return { code: 0, stdout: '', stderr: '' };
      },
    };
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-s8-proj-'));
    try {
      // No runner on disk — exec is stubbed, so the payload is what we assert on.
      await bridge.runSessionStart(
        pi,
        { transcript_path: '/tmp/sess-abc.jsonl' },
        { projectRoot, context: {} },
      );
      expect(calls.length).toBeGreaterThan(0);
      const payloadArg = calls[0][1];
      const payload = payloadArg.startsWith('@')
        ? JSON.parse(fs.readFileSync(payloadArg.slice(1), 'utf8'))
        : JSON.parse(payloadArg);
      expect(payload.session_id).toBe('/tmp/sess-abc.jsonl');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('runBeforeAgentStart resolves the same transcript-path session key when the event lacks an id', async () => {
    const bridge = await import(BRIDGE);
    const calls = [];
    const pi = {
      exec: async (_cmd, args) => {
        calls.push(args);
        return { code: 0, stdout: '', stderr: '' };
      },
    };
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-s8-proj-'));
    try {
      // Rev008: the pressure writer keys records by payload.session_id on
      // prompt events — the SessionStart reset must target the SAME key, so the
      // transcript-path fallback lives in runtimeMetadata, not per-caller.
      await bridge.runBeforeAgentStart(
        pi,
        { prompt: 'hello', transcript_path: '/tmp/sess-abc.jsonl' },
        { projectRoot, context: {} },
      );
      expect(calls.length).toBeGreaterThan(0);
      const payloadArg = calls[0][1];
      const payload = payloadArg.startsWith('@')
        ? JSON.parse(fs.readFileSync(payloadArg.slice(1), 'utf8'))
        : JSON.parse(payloadArg);
      expect(payload.session_id).toBe('/tmp/sess-abc.jsonl');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});

describe('TASK-008 CX-10: codex requiredBeforeCompletion renders only existing scripts', () => {
  it('buildTemplateVariables emits verification commands for scripts present in package.json', async () => {
    const { buildTemplateVariables } = await import('../../src/render/buildVariables.js');
    const vars = buildTemplateVariables({
      projectContext: {
        project: { root: '/p', name: 'p' },
        runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22' },
        scripts: { test: 'vitest run' },
      },
      stackContext: { detectedPacks: [], flags: {} },
      packageVersion: '0.0.0',
      providerContext: {},
      runtimeConfig: {},
    });
    const rendered = vars?.verification?.requiredBeforeCompletion;
    const list = JSON.parse(rendered);
    expect(list).toContain('yarn test');
    expect(list).not.toContain('yarn lint');
    expect(list).not.toContain('yarn typecheck');
  });

  it('codex settings template uses the rendered variable, not hardcoded lint/typecheck', () => {
    const template = fs.readFileSync(
      path.join(__dirname, '../../template_project/.codex/settings.json'),
      'utf8',
    );
    expect(template).toContain('{{verification.requiredBeforeCompletion}}');
    expect(template).not.toContain('"{{runtime.packageManager}} lint"');
    expect(template).not.toContain('"{{runtime.packageManager}} typecheck"');
  });
});

describe('TASK-002 OMP-4: async payload-store twins keep the omp host loop sync-free', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp4-store-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function seedSweepFixture(root) {
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    for (let i = 0; i < 5; i += 1) {
      const file = path.join(root, `stale-${i}.json`);
      fs.writeFileSync(file, '{}');
      fs.utimesSync(file, old, old);
    }
    fs.writeFileSync(path.join(root, 'fresh.json'), '{}');
    fs.writeFileSync(path.join(root, 'keep.txt'), 'x');
  }

  it('case 6: probePayloadIntegrityAsync mirrors the sync verdicts on identical references', async () => {
    const {
      createPayloadReference,
      probePayloadIntegrity,
      probePayloadIntegrityAsync,
    } = await import(STORE);
    expect(typeof probePayloadIntegrityAsync).toBe('function');
    const reference = createPayloadReference('z'.repeat(65 * 1024), { dir });
    expect(await probePayloadIntegrityAsync(reference)).toBe(probePayloadIntegrity(reference));
    fs.truncateSync(reference.path, 10);
    expect(await probePayloadIntegrityAsync(reference)).toBe(probePayloadIntegrity(reference));
    fs.rmSync(reference.path, { force: true });
    expect(await probePayloadIntegrityAsync(reference)).toBe(probePayloadIntegrity(reference));
    const inline = { mode: 'inline', path: null };
    expect(await probePayloadIntegrityAsync(inline)).toBe(probePayloadIntegrity(inline));
    // The async probe must not reintroduce a synchronous fs call on the host loop.
    expect(probePayloadIntegrityAsync.toString()).not.toContain('Sync');
  });

  it('case 6: sweepStalePayloadsAsync and maybeSweepStalePayloadsAsync mirror the sync twins', async () => {
    const {
      sweepStalePayloads,
      sweepStalePayloadsAsync,
      maybeSweepStalePayloads,
      maybeSweepStalePayloadsAsync,
    } = await import(STORE);
    expect(typeof sweepStalePayloadsAsync).toBe('function');
    expect(typeof maybeSweepStalePayloadsAsync).toBe('function');

    const dirSync = path.join(dir, 'sync');
    const dirAsync = path.join(dir, 'async');
    fs.mkdirSync(dirSync);
    fs.mkdirSync(dirAsync);
    seedSweepFixture(dirSync);
    seedSweepFixture(dirAsync);

    const syncReport = sweepStalePayloads(dirSync);
    const asyncReport = await sweepStalePayloadsAsync(dirAsync);
    expect(asyncReport).toEqual(syncReport);
    expect(fs.readdirSync(dirAsync).sort()).toEqual(fs.readdirSync(dirSync).sort());
    expect(asyncReport.removed).toBe(5);

    // Identical sampled gate: same probability + same random -> same report shape.
    const skipSync = maybeSweepStalePayloads(dirSync, { probability: 0.5, random: () => 0.99 });
    const skipAsync = await maybeSweepStalePayloadsAsync(dirAsync, { probability: 0.5, random: () => 0.99 });
    expect(skipAsync).toEqual(skipSync);
    const runSync = maybeSweepStalePayloads(dirSync, { probability: 0.5, random: () => 0 });
    const runAsync = await maybeSweepStalePayloadsAsync(dirAsync, { probability: 0.5, random: () => 0 });
    expect(runAsync).toEqual(runSync);

    // The async sweeps must not reintroduce synchronous fs calls on the host loop.
    expect(sweepStalePayloadsAsync.toString()).not.toContain('Sync');
    expect(maybeSweepStalePayloadsAsync.toString()).not.toContain('Sync');
  });

  it('case 8: cleanupAsync removes the staged file via async fs and the async path has no *Sync call', async () => {
    const { createPayloadReferenceAsync } = await import(STORE);
    const reference = await createPayloadReferenceAsync('z'.repeat(65 * 1024), { dir });
    expect(reference.mode).toBe('file');
    expect(typeof reference.cleanupAsync).toBe('function');
    await reference.cleanupAsync();
    expect(fs.existsSync(reference.path)).toBe(false);
    // De-sync contract: nothing on the async reference path may call a *Sync fs
    // API — a stalled mount would freeze the omp host loop exactly like the
    // sweep/probe paths did (the socket-closed bug class).
    expect(createPayloadReferenceAsync.toString()).not.toContain('Sync');
    expect(reference.cleanupAsync.toString()).not.toContain('Sync');
  });
});
