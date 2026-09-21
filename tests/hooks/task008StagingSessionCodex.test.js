// TASK-008 (SPEC §S8): OMP-6 staging deadline, F-8 omp SessionStart session_id,
// CX-10 codex requiredBeforeCompletion renders only existing scripts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STORE = '../../templates/.claude/ukit/runtime/hook-payload-store.mjs';
const BRIDGE = '../../templates/.omp/hooks/pre/ukit-bridge.js';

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
      path.join(__dirname, '../../templates/.codex/settings.json'),
      'utf8',
    );
    expect(template).toContain('{{verification.requiredBeforeCompletion}}');
    expect(template).not.toContain('"{{runtime.packageManager}} lint"');
    expect(template).not.toContain('"{{runtime.packageManager}} typecheck"');
  });
});
