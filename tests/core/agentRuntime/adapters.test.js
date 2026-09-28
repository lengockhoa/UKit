import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import {
  adaptOutput,
  ingestResultEnvelope,
  probeSubagentCapabilities,
  SUBAGENT_CAPABILITIES,
  SUBAGENT_CAPABILITY_LANES,
  TOOL_PROFILES,
} from '../../../src/core/agentRuntime/adapters.js';
import { writeRunArtifact } from '../../../src/core/agentRuntime/artifacts.js';
import {
  validateSemanticEvent,
  MAX_SAFE_PAYLOAD_BYTES,
} from '../../../src/core/agentRuntime/contract.js';

const VITEST_SUCCESS = `
 RUN  v1.6.0 /repo

 ✓ tests/a.test.js (8)
 ✓ tests/b.test.js (4)

 Test Files  2 passed (2)
      Tests  12 passed (12)
   Duration  1.23s
`;

const VITEST_FAILURE = `
 RUN  v1.6.0 /repo

 ✓ tests/a.test.js (8)
 FAIL  tests/b.test.js > suite > does the thing
 FAIL  tests/c.test.js > other suite > also fails

 Test Files  2 failed | 1 passed (3)
      Tests  2 failed | 10 passed (12)
   Duration  2.34s
`;

const GARBAGE = 'this is not vitest output at all \x00\x01 random bytes';

const now = () => '2026-09-25T00:00:00.000Z';

function payloadBytes(payload) {
  return Buffer.byteLength(JSON.stringify(payload), 'utf8');
}

function expectValid(event) {
  const v = validateSemanticEvent(event);
  expect(v.ok).toBe(true);
  expect(payloadBytes(event.safePayload)).toBeLessThanOrEqual(
    MAX_SAFE_PAYLOAD_BYTES,
  );
}

function makeStoreSpy() {
  const calls = [];
  return {
    calls,
    async put(buf) {
      calls.push(buf);
      return `artifact://mem/${calls.length}`;
    },
  };
}

describe('TOOL_PROFILES', () => {
  it('frozen list contains generic and vitest', () => {
    expect(Object.isFrozen(TOOL_PROFILES)).toBe(true);
    expect(TOOL_PROFILES).toContain('generic');
    expect(TOOL_PROFILES).toContain('vitest');
  });
});

describe('adaptOutput vitest profile', () => {
  it('1. success output → parsed events, status passed, exact counts', async () => {
    const store = makeStoreSpy();
    const res = await adaptOutput({
      chunks: [VITEST_SUCCESS],
      toolProfile: 'vitest',
      operationId: 'op-1',
      now,
      artifactStore: store,
    });

    expect(res.parseStatus).toBe('parsed');
    expect(res.events.length).toBeGreaterThan(0);
    for (const e of res.events) {
      expectValid(e);
      expect(e.eventType).toBe('tool.output.summary');
    }
    const summary = res.events[res.events.length - 1];
    expect(summary.safePayload.status).toBe('passed');
    expect(summary.safePayload.testsPassed).toBe(12);
    expect(summary.safePayload.testsFailed).toBe(0);
    expect(summary.safePayload.filesPassed).toBe(2);
    expect(summary.safePayload.filesFailed).toBe(0);
    expect(summary.safePayload.durationMs).toBe(1230);
  });

  it('2. failure output → status failed, bounded failed names, artifact ref', async () => {
    const store = makeStoreSpy();
    const res = await adaptOutput({
      stream: Readable.from([VITEST_FAILURE]),
      toolProfile: 'vitest',
      operationId: 'op-2',
      now,
      artifactStore: store,
    });

    expect(res.parseStatus).toBe('parsed');
    const summary = res.events[res.events.length - 1];
    expectValid(summary);
    expect(summary.safePayload.status).toBe('failed');
    expect(summary.safePayload.testsFailed).toBe(2);
    expect(summary.safePayload.testsPassed).toBe(10);
    expect(summary.safePayload.failedNames.length).toBeLessThanOrEqual(20);
    expect(summary.safePayload.failedNames.join(' ')).toContain(
      'does the thing',
    );
    expect(res.artifactRefs.length).toBeGreaterThan(0);
    expect(summary.artifactRefs).toEqual(res.artifactRefs);
    expect(store.calls.length).toBe(1);
  });

  it('3. garbage under vitest profile → parse_fallback, indeterminate never passed', async () => {
    const res = await adaptOutput({
      chunks: [GARBAGE],
      toolProfile: 'vitest',
      operationId: 'op-3',
      now,
    });

    expect(res.parseStatus).toBe('parse_fallback');
    expect(res.events.length).toBeGreaterThan(0);
    for (const e of res.events) {
      expectValid(e);
      expect(e.safePayload.status).not.toBe('passed');
    }
    const summary = res.events[res.events.length - 1];
    expect(summary.safePayload.status).toBe('indeterminate');
    expect(summary.safePayload.parseFallback).toBe(true);
  });
});

describe('adaptOutput generic profile', () => {
  it('4. unknown tool output → exit code + byte count + bounded tail digest only', async () => {
    const out = 'line one\nline two\nall done\n';
    const res = await adaptOutput({
      chunks: [out],
      toolProfile: 'generic',
      operationId: 'op-4',
      now,
      exitCode: 0,
    });

    expect(res.parseStatus).toBe('generic');
    const summary = res.events[res.events.length - 1];
    expectValid(summary);
    expect(summary.safePayload.exitCode).toBe(0);
    expect(summary.safePayload.status).toBe('passed');
    expect(summary.safePayload.byteCount).toBe(Buffer.byteLength(out));
    expect(summary.safePayload.tailDigest).toContain('all done');
    expect(summary.safePayload.testsPassed).toBeUndefined();
    // digest must not contain the whole output
    expect(summary.safePayload.tailDigest).not.toContain('line one');
  });

  it('4b. non-zero exit → failed; missing exit → indeterminate', async () => {
    const res = await adaptOutput({
      chunks: ['boom\n'],
      toolProfile: 'generic',
      operationId: 'op-4b',
      now,
      exitCode: 2,
    });
    expect(res.events[res.events.length - 1].safePayload.status).toBe(
      'failed',
    );

    const res2 = await adaptOutput({
      chunks: ['no exit info\n'],
      toolProfile: 'generic',
      operationId: 'op-4c',
      now,
    });
    expect(
      res2.events[res2.events.length - 1].safePayload.status,
    ).toBe('indeterminate');
  });
});

describe('adaptOutput bounds', () => {
  it('5. oversize stream → payload ≤ MAX, raw only via artifactRefs', async () => {
    const big = Buffer.alloc(64 * 1024, 'x');
    const chunks = [big.subarray(0, 40 * 1024), big.subarray(0, 30 * 1024)];
    const store = makeStoreSpy();
    const res = await adaptOutput({
      stream: Readable.from(chunks),
      toolProfile: 'generic',
      operationId: 'op-5',
      now,
      artifactStore: store,
      exitCode: 0,
    });

    for (const e of res.events) {
      expectValid(e);
      // no raw tail blob
      expect(JSON.stringify(e.safePayload)).not.toContain('x'.repeat(2048));
    }
    expect(res.artifactRefs.length).toBeGreaterThan(0);
    // store received the full concatenated bytes
    const stored = Buffer.concat(
      store.calls.map((c) => (Buffer.isBuffer(c) ? c : Buffer.from(c))),
    );
    expect(stored.length).toBe(70 * 1024);
  });

  it('6. SECRET= line absent from every safePayload and digest', async () => {
    const secret = 'abc123sup3rs3cr3t';
    const out = `ok start\nSECRET=${secret}\nok end\n`;
    const res = await adaptOutput({
      chunks: [out],
      toolProfile: 'generic',
      operationId: 'op-6',
      now,
      exitCode: 0,
    });

    for (const e of res.events) {
      expectValid(e);
      expect(JSON.stringify(e.safePayload)).not.toContain(secret);
      expect(e.safePayload.tailDigest ?? '').not.toContain(secret);
    }
  });
});

// --- TASK-C89-003: ingestResultEnvelope (SPEC §5, §11) ----------------------
// Optional envelope ingestion on the owned runner — gated on
// `subagentOrchestrator.referenceHandoff.stage`. When enabled it returns the
// compact control result with evidence refs resolved+verified; a 'complete'
// envelope whose evidence is unreachable/corrupt downgrades to 'partial',
// never sails through as complete on false evidence.

describe('ingestResultEnvelope', () => {
  let dir;
  const caller = { runId: 'run-a', role: 'owner' };
  const enabledConfig = {
    subagentOrchestrator: { referenceHandoff: { stage: 'shadow' } },
  };

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ingest-'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('stage off → typed skip, no fs access, legacy surface unchanged', async () => {
    const res = await ingestResultEnvelope({
      config: { subagentOrchestrator: { referenceHandoff: { stage: 'off' } } },
      runRoot: dir,
      caller,
      envelope: { garbage: true },
    });
    expect(res).toEqual({ ok: false, code: 'reference_handoff_off' });
    expect(await fs.readdir(dir)).toEqual([]);
    // absent config resolves 'off' identically
    const resAbsent = await ingestResultEnvelope({ runRoot: dir, caller });
    expect(resAbsent).toEqual({ ok: false, code: 'reference_handoff_off' });
  });

  it('invalid contract / malformed envelope → typed reject, no spawn', async () => {
    const badContract = await ingestResultEnvelope({
      config: enabledConfig, runRoot: dir, caller,
      contract: { version: 1 },
      envelope: { version: 1, status: 'complete' },
    });
    expect(badContract.ok).toBe(false);
    expect(badContract.code).toBe('invalid_contract');
    expect(badContract.errors.length).toBeGreaterThan(0);

    const badEnvelope = await ingestResultEnvelope({
      config: enabledConfig, runRoot: dir, caller,
      contract: undefined, // no contract → contract check skipped
      envelope: { version: 1, status: 'done' },
    });
    expect(badEnvelope.ok).toBe(false);
    expect(badEnvelope.code).toBe('invalid_envelope');
  });

  it('complete envelope with resolvable evidence refs stays complete', async () => {
    const report = Buffer.from('evidence body');
    const ref = await writeRunArtifact(dir, 'op-1.report.md', report);
    const res = await ingestResultEnvelope({
      config: enabledConfig,
      runRoot: dir,
      caller,
      envelope: {
        version: 1,
        status: 'complete',
        summary: 'all done',
        claims: [],
        evidenceRefs: [{ ...ref, runId: 'run-a' }],
        artifactRefs: [],
        unresolved: [],
        provenance: { producer: 'child' },
      },
    });
    expect(res.ok).toBe(true);
    expect(res.status).toBe('complete');
    expect(res.summary).toBe('all done');
    expect(res.resolvedRefs).toHaveLength(1);
    expect(res.resolvedRefs[0].verified).toBe(true);
  });

  it('complete envelope with corrupt/missing/cross-run evidence → partial, never false complete', async () => {
    const ref = await writeRunArtifact(dir, 'op-2.report.md', Buffer.from('orig'));
    await fs.writeFile(ref.path, 'tampered'); // checksum no longer matches
    const foreign = await writeRunArtifact(dir, 'op-3.bin', Buffer.from('x'));

    for (const badRef of [
      { ...ref, runId: 'run-a' },                    // corrupt → checksum_mismatch
      { path: path.join(dir, 'gone.bin'), sha256: '0'.repeat(64), runId: 'run-a' }, // missing
      { ...foreign, runId: 'run-b' },                // cross-run
    ]) {
      const res = await ingestResultEnvelope({
        config: enabledConfig,
        runRoot: dir,
        caller,
        envelope: {
          version: 1,
          status: 'complete',
          summary: 'claims done',
          claims: [],
          evidenceRefs: [badRef],
          artifactRefs: [],
          unresolved: [],
          provenance: { producer: 'child' },
        },
      });
      expect(res.ok).toBe(true);
      expect(res.status).toBe('partial');
      expect(res.status).not.toBe('complete');
      expect(res.unresolvedRefs.length).toBeGreaterThan(0);
    }
  });

  it('claim-level evidenceRefs are resolved too — missing claim evidence downgrades complete→partial', async () => {
    const res = await ingestResultEnvelope({
      config: enabledConfig,
      runRoot: dir,
      caller,
      envelope: {
        version: 1,
        status: 'complete',
        summary: 'claims done',
        claims: [
          {
            statement: 'fix shipped',
            evidenceRefs: [{ path: path.join(dir, 'never-written.md'), sha256: '0'.repeat(64), runId: 'run-a' }],
          },
        ],
        evidenceRefs: [],
        artifactRefs: [],
        unresolved: [],
        provenance: { producer: 'child' },
      },
    });
    expect(res.ok).toBe(true);
    expect(res.status).toBe('partial');
    expect(res.unresolvedRefs.length).toBeGreaterThan(0);
  });

  it('envelope refs carrying an escape path are never read', async () => {
    const res = await ingestResultEnvelope({
      config: enabledConfig,
      runRoot: dir,
      caller,
      envelope: {
        version: 1,
        status: 'complete',
        summary: 's',
        claims: [],
        evidenceRefs: [{ path: '../escape.bin', sha256: '0'.repeat(64), runId: 'run-a' }],
        artifactRefs: [],
        unresolved: [],
        provenance: { producer: 'child' },
      },
    });
    expect(res.status).toBe('partial');
    expect(res.unresolvedRefs[0].reason).toBe('path_escape');
  });
});

// --- TASK-C89-004: host capability truth + safe lazy disclosure (SPEC §8 FR-06,
// §12) — probeSubagentCapabilities returns per-lane status cells; 'supported'
// exists only where UKit owns the mechanism (owned-runner completion journal)
// or where explicit live evidence is declared. Host-exposed subagent controls
// stay honest: no API → unsupported/unverified, never a faked 'supported'.
describe('probeSubagentCapabilities (TASK-C89-004, FR-06)', () => {
  const EVIDENCE = 'docs/pstack/c89/host-e2e.md';

  it('registry: 9 SPEC §12 capabilities, 4 lanes (3 engines + owned-vm)', () => {
    expect(Object.isFrozen(SUBAGENT_CAPABILITIES)).toBe(true);
    expect(Object.isFrozen(SUBAGENT_CAPABILITY_LANES)).toBe(true);
    expect(SUBAGENT_CAPABILITIES).toEqual([
      'spawn',
      'toolFiltering',
      'skillCatalog',
      'agentCatalog',
      'writeScope',
      'modelBind',
      'fork',
      'usageCache',
      'completionSignal',
    ]);
    expect([...SUBAGENT_CAPABILITY_LANES].sort()).toEqual(
      ['claude-code', 'codex', 'omp', 'owned-vm'].sort(),
    );
  });

  it('owned runner with declared evidence: only probed capabilities go supported, each with an evidence ref', () => {
    const res = probeSubagentCapabilities('owned-vm', {
      liveHostE2E: true,
      evidence: { spawn: EVIDENCE },
    });
    expect(res.host).toBe('owned-vm');
    expect(Object.keys(res.capabilities).sort()).toEqual(
      [...SUBAGENT_CAPABILITIES].sort(),
    );
    // Owned-runner surfaces: spawn promotable via live evidence; the durable
    // completion journal is supported by construction with a ref.
    expect(res.capabilities.spawn).toEqual({
      status: 'supported',
      reason: null,
      evidenceRef: EVIDENCE,
    });
    expect(res.capabilities.completionSignal.status).toBe('supported');
    expect(res.capabilities.completionSignal.evidenceRef).toBeTruthy();
    // Every supported cell carries a ref; every other cell names why not.
    for (const [cap, cell] of Object.entries(res.capabilities)) {
      if (cell.status === 'supported') {
        expect(typeof cell.evidenceRef, `${cap} evidenceRef`).toBe('string');
        expect(cell.evidenceRef.length).toBeGreaterThan(0);
      } else {
        expect(cell.reason, `${cap} reason`).toBeTruthy();
      }
    }
    // No host API exists on a plain child process: these stay unsupported
    // even when live evidence was declared — evidence never fabricates an API.
    for (const cap of ['toolFiltering', 'skillCatalog', 'agentCatalog', 'modelBind', 'fork']) {
      expect(res.capabilities[cap].status).toBe('unsupported');
    }
  });

  it('host without fork/tool-schema API and no evidence: unsupported/unverified, no policy applied, no savings claim', () => {
    for (const name of ['codex', 'omp', 'claude-code']) {
      const res = probeSubagentCapabilities(name);
      expect(res.host).toBe(name);
      // No live E2E declared → nothing reports supported except the owned
      // completion journal (UKit-owned, host-independent).
      const supported = Object.keys(res.capabilities).filter(
        (cap) => res.capabilities[cap].status === 'supported',
      );
      expect(supported).toEqual(['completionSignal']);
      expect(res.capabilities.completionSignal.evidenceRef).toBeTruthy();
      // No host fork surface anywhere (SPEC §12).
      expect(res.capabilities.fork.status).toBe('unsupported');
      // Spawn primitive exists but live E2E is unproven → unverified.
      expect(res.capabilities.spawn.status).toBe('unverified');
      // The result is a probe result only — no policy or savings fields.
      expect(res).not.toHaveProperty('policy');
      expect(res).not.toHaveProperty('savings');
    }
    // Codex never rises above advisory: host consumption is unprovable
    // without a codex CLI (C84 probe ceiling).
    const codex = probeSubagentCapabilities('codex', {
      liveHostE2E: true,
      evidence: {
        spawn: EVIDENCE,
        agentCatalog: EVIDENCE,
        toolFiltering: EVIDENCE,
      },
    });
    expect(codex.capabilities.agentCatalog.status).toBe('advisory');
    expect(codex.capabilities.toolFiltering.status).toBe('unsupported');
  });

  it('ambiguous host markers resolve null — conservative fallback, never a guessed lane', () => {
    const res = probeSubagentCapabilities(null, {
      env: { OMP_HOME: '/x', CODEX_SANDBOX: 'seatbelt' },
    });
    expect(res.host).toBeNull();
    for (const cell of Object.values(res.capabilities)) {
      expect(cell.status).not.toBe('supported');
    }
    // Unresolved ambient → unverified (not unsupported): nothing is probed,
    // but nothing is claimed either.
    expect(res.capabilities.spawn.status).toBe('unverified');
    expect(res.capabilities.spawn.reason).toBe('host_unresolved');
    expect(res.capabilities.completionSignal.status).toBe('unverified');
  });

  it('unknown explicit host: unsupported lane probe, unverified capability cells, host null', () => {
    const res = probeSubagentCapabilities('gemini-cli');
    expect(res.host).toBeNull();
    expect(res.capabilities.spawn.status).toBe('unsupported');
    expect(res.capabilities.spawn.reason).toBe('unknown_host');
    expect(res.capabilities.completionSignal.status).toBe('unverified');
    expect(
      Object.values(res.capabilities).every((c) => c.status !== 'supported'),
    ).toBe(true);
  });

  it('unsupported lane (win32/missing primitives): spawn unsupported with the lane reason', () => {
    const res = probeSubagentCapabilities('omp', { platform: 'win32' });
    expect(res.capabilities.spawn.status).toBe('unsupported');
    expect(res.capabilities.spawn.reason).toBe('process_group_kill_unavailable');
    expect(res.capabilities.completionSignal.status).toBe('unsupported');
  });

  it('lane support requires both live evidence AND an evidenceRef on the cell', () => {
    const noRef = probeSubagentCapabilities('omp', { liveHostE2E: true });
    expect(noRef.capabilities.spawn.status).toBe('unverified');
    const withRef = probeSubagentCapabilities('omp', {
      liveHostE2E: true,
      evidence: { spawn: 'tests/live/host-e2e.test.js' },
    });
    expect(withRef.capabilities.spawn.status).toBe('supported');
    expect(withRef.capabilities.spawn.evidenceRef).toBe(
      'tests/live/host-e2e.test.js',
    );
  });
});
