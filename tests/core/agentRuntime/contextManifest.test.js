import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { buildSubagentContext } from '../../../src/core/agentRuntime/context.js';
import {
  persistContextManifestRef,
  readJournal,
  resolveRunArtifact,
} from '../../../src/core/agentRuntime/eventStore.js';
import { probeSubagentCapabilities } from '../../../src/core/agentRuntime/adapters.js';

const NOW = 1_700_000_000_000;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const contract = (over = {}) => ({
  version: 1,
  id: 'contract-1',
  objective: 'fix the cache invalidation race',
  scope: { include: ['src/cache/**'], exclude: ['src/billing/**'] },
  constraints: ['never log raw user tokens'],
  expectedOutput: 'patch plus vitest output',
  role: 'reasoner',
  ...over,
});

const candidate = (over = {}) => ({
  ref: `cand-${Math.random().toString(36).slice(2, 8)}`,
  content: 'candidate evidence text',
  provenance: 'test-fixture',
  ...over,
});

const activeRecord = (over = {}) => ({
  scope: 'repo',
  status: 'active',
  project_id: 'p1',
  trust_tier: 'verified',
  provenance: 'manual',
  ...over,
});

const refs = (res, included) =>
  res.manifest.items.filter((i) => i.included === included).map((i) => i.ref);
const item = (res, ref) => res.manifest.items.find((i) => i.ref === ref);

describe('buildSubagentContext', () => {
  it('curated mode keeps required constraints + rejected-hypothesis evidence with reasons and refs', async () => {
    const res = await buildSubagentContext({
      taskContract: contract(),
      role: 'reasoner',
      mode: 'curated',
      runId: 'run-1',
      now: NOW,
      candidates: [
        candidate({
          ref: 'transcript:hyp-1',
          content: 'rejected hypothesis: TTL flush happens on read',
          kind: 'finding',
          provenance: 'parent-transcript',
        }),
        candidate({
          ref: 'mem:m-1',
          content: 'cache module invalidates on write',
          memoryRecord: activeRecord(),
        }),
      ],
      policyContext: { projectId: 'p1' },
    });
    expect(res.ok).toBe(true);
    expect(res.mode).toBe('curated');
    expect(res.manifest.version).toBe(1);
    expect(res.manifest.runId).toBe('run-1');

    // Required contract-derived items are always present.
    for (const ref of [
      'contract:objective',
      'contract:constraint:0',
      'contract:expected-output',
      'contract:scope-exclude:0',
    ]) {
      const it = item(res, ref);
      expect(it, ref).toBeDefined();
      expect(it.included).toBe(true);
      expect(it.reason).toBe('required_contract');
      expect(it.provenance).toBe('task-contract');
      expect(it.tokenEstimate).toBeGreaterThan(0);
    }

    // Rejected hypothesis + memory evidence are included, every item traced.
    expect(item(res, 'transcript:hyp-1').included).toBe(true);
    expect(item(res, 'mem:m-1').included).toBe(true);
    for (const it of res.manifest.items) {
      expect(typeof it.reason).toBe('string');
      expect(typeof it.provenance).toBe('string');
      expect(Number.isInteger(it.tokenEstimate)).toBe(true);
    }
    expect(res.contextRefs).toEqual(refs(res, true));
  });

  it('edge: ambiguous relevance preserved, stale/changed original marked invalid — never silent', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ctx-'));
    try {
      // On-disk original changed after the ref was captured → checksum drift.
      await fs.writeFile(path.join(dir, 'note.txt'), 'new bytes on disk');
      const staleRef = {
        path: 'note.txt',
        sha256: sha256('the bytes captured at parent time'),
        bytes: undefined,
        runId: 'run-1',
      };
      const res = await buildSubagentContext({
        taskContract: contract(),
        role: 'reasoner',
        mode: 'curated',
        runId: 'run-1',
        now: NOW,
        candidates: [
          // No relevance flag at all → unknown relevance must be preserved.
          candidate({ ref: 'probe:ambiguous', content: 'possibly related trace line' }),
          // Original retrievable but checksum-changed → mark invalid, not silent.
          candidate({ ref: 'art:stale', content: 'captured bytes', artifactRef: staleRef }),
          // Time-stale evidence → marked, not presented as current.
          candidate({ ref: 'ev:old', content: 'old observation', observedAt: NOW - 20 * 60_000 }),
        ],
        resolveOriginal: (ref) =>
          resolveRunArtifact(ref, { runRoot: dir, caller: { runId: 'run-1', role: 'owner' } }),
      });
      expect(res.ok).toBe(true);
      expect(item(res, 'probe:ambiguous').included).toBe(true);

      const stale = item(res, 'art:stale');
      expect(stale.included).toBe(false);
      expect(stale.reason).toBe('stale_original');
      expect(res.manifest.excludedCandidates).toContain('art:stale');

      const timedOut = item(res, 'ev:old');
      expect(timedOut.included).toBe(false);
      expect(timedOut.reason).toBe('stale');
      // Every excluded candidate is still named — omission is never silent.
      expect(res.manifest.excludedCandidates).toEqual(refs(res, false));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('security: secret ref outside child visibility is denied, never retrieved or injected', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ctx-'));
    try {
      const secretText = 'AWS_SECRET_ACCESS_KEY=AKIA-secret-marker';
      await fs.writeFile(path.join(dir, 'vault.txt'), secretText);
      const resolver = vi.fn((ref) =>
        resolveRunArtifact(ref, { runRoot: dir, caller: { runId: 'run-1', role: 'reviewer' } }));

      const res = await buildSubagentContext({
        taskContract: contract({ role: 'reviewer' }),
        role: 'reviewer',
        mode: 'isolated',
        runId: 'run-1',
        now: NOW,
        candidates: [
          candidate({
            ref: 'vault:secret',
            content: secretText,
            sensitivity: 'sensitive',
            artifactRef: { path: 'vault.txt', sha256: sha256(secretText), runId: 'run-1' },
          }),
          candidate({
            ref: 'mem:secret-note',
            content: 'credential note',
            memoryRecord: activeRecord({ trust_tier: 'candidate' }),
          }),
          candidate({ ref: 'ev:ok', content: 'public failing-test output', kind: 'evidence' }),
        ],
        policyContext: { projectId: 'p1' },
        resolveOriginal: resolver,
      });
      expect(res.ok).toBe(true);

      const secret = item(res, 'vault:secret');
      expect(secret.included).toBe(false);
      expect(secret.reason).toBe('redacted');
      // The resolver was never asked to read the secret bytes.
      expect(resolver).not.toHaveBeenCalled();

      const denied = item(res, 'mem:secret-note');
      expect(denied.included).toBe(false);
      expect(denied.reason).toBe('non-authority-trust-tier');

      // Secret content can never ride the manifest out.
      expect(JSON.stringify(res.manifest)).not.toContain('secret-marker');
      expect(JSON.stringify(res.manifest)).not.toContain('AKIA');
      expect(item(res, 'ev:ok').included).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('regression: fork unsupported → fork_unavailable curated fallback, no fake cache reuse', async () => {
    const hostCapabilities = probeSubagentCapabilities('claude-code');
    expect(hostCapabilities.capabilities.fork.status).toBe('unsupported');

    const res = await buildSubagentContext({
      taskContract: contract(), // contract.contextMode never claims 'fork'
      role: 'reasoner',
      mode: 'fork',
      runId: 'run-1',
      now: NOW,
      hostCapabilities,
      candidates: [
        candidate({ ref: 'parent:full-original', content: 'the full relevant original text' }),
      ],
    });
    expect(res.ok).toBe(true);
    // Honest label: not 'fork' — no host state inheritance exists.
    expect(res.mode).toBe('fork_unavailable');
    expect(res.manifest.mode).toBe('fork_unavailable');
    expect(res.manifest.requestedMode).toBe('fork');
    // Curated fallback preserves FULL originals — never a summary stub.
    expect(item(res, 'parent:full-original').included).toBe(true);
    expect(JSON.stringify(res.manifest)).not.toContain('"fork" as supported');
  });

  it('isolated reviewer: spec/diff/tests/evidence in, implementer narrative out', async () => {
    const res = await buildSubagentContext({
      taskContract: contract({ role: 'reviewer', contextMode: 'isolated' }),
      role: 'reviewer',
      mode: 'isolated',
      runId: 'run-1',
      now: NOW,
      candidates: [
        candidate({ ref: 'spec:acceptance', content: 'acceptance criteria list', kind: 'spec' }),
        candidate({ ref: 'diff:worktree', content: 'diff --stat output', kind: 'diff' }),
        candidate({ ref: 'tests:output', content: 'vitest: 2 failed', kind: 'evidence' }),
        candidate({
          ref: 'impl:narrative',
          content: 'I fixed it by rewriting the whole module',
          kind: 'narrative',
        }),
        candidate({
          ref: 'note:impl-only',
          content: 'private scratch note',
          kind: 'evidence',
          audience: ['reasoner'],
        }),
      ],
    });
    expect(res.ok).toBe(true);
    expect(res.mode).toBe('isolated');
    for (const ref of ['spec:acceptance', 'diff:worktree', 'tests:output']) {
      expect(item(res, ref).included, ref).toBe(true);
    }
    expect(item(res, 'impl:narrative').included).toBe(false);
    expect(item(res, 'impl:narrative').reason).toBe('isolated_excludes_narrative');
    expect(item(res, 'note:impl-only').included).toBe(false);
    expect(item(res, 'note:impl-only').reason).toBe('audience_mismatch');
  });

  it('required constraints are never dropped by size pressure — over-budget optional items are', async () => {
    const res = await buildSubagentContext({
      taskContract: contract(),
      role: 'reasoner',
      mode: 'curated',
      runId: 'run-1',
      now: NOW,
      budgetTokens: 8, // deliberately tiny
      candidates: [
        candidate({ ref: 'big:optional', content: 'x'.repeat(400) }),
      ],
    });
    expect(res.ok).toBe(true);
    const constraint = item(res, 'contract:constraint:0');
    expect(constraint.included).toBe(true);
    expect(res.manifest.overBudget).toBe(true);
    const optional = item(res, 'big:optional');
    expect(optional.included).toBe(false);
    expect(optional.reason).toBe('over_budget');
  });

  it('exact duplicate collapse preserves lineage via sourceRefs', async () => {
    const res = await buildSubagentContext({
      taskContract: contract(),
      role: 'reasoner',
      mode: 'curated',
      runId: 'run-1',
      now: NOW,
      candidates: [
        candidate({ ref: 'dup:a', content: 'identical retrieved fact' }),
        candidate({ ref: 'dup:b', content: 'identical retrieved fact' }),
      ],
    });
    expect(res.ok).toBe(true);
    const kept = item(res, 'dup:a');
    const dropped = item(res, 'dup:b');
    expect(kept.included).toBe(true);
    expect(dropped.included).toBe(false);
    expect(dropped.reason).toBe('duplicate');
    expect(kept.sourceRefs).toContain('dup:b');
  });

  it('malformed input rejects typed, never throws', async () => {
    const noContract = await buildSubagentContext({ mode: 'curated', candidates: [] });
    expect(noContract.ok).toBe(false);
    expect(noContract.code).toBe('malformed_input');

    const badContract = await buildSubagentContext({
      taskContract: { version: 1, id: 'x' },
      mode: 'curated',
      candidates: [],
    });
    expect(badContract.ok).toBe(false);
    expect(badContract.code).toBe('invalid_contract');
    expect(Array.isArray(badContract.errors)).toBe(true);

    const badMode = await buildSubagentContext({
      taskContract: contract(),
      mode: 'teleport',
      candidates: [],
    });
    expect(badMode.ok).toBe(false);
    expect(badMode.code).toBe('malformed_input');
  });
});

describe('persistContextManifestRef', () => {
  let dir;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ctx-journal-'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const manifest = () => ({
    version: 1,
    runId: 'run-1',
    mode: 'curated',
    policyVersion: 'context-selection.v1',
    enforcement: 'advisory',
    items: [
      { ref: 'contract:objective', included: true, reason: 'required_contract', tokenEstimate: 9, provenance: 'task-contract' },
      { ref: 'vault:x', included: false, reason: 'redacted', tokenEstimate: 3, provenance: 'parent-transcript' },
    ],
    excludedCandidates: ['vault:x'],
    tokensUsed: 12,
    sourceFingerprint: sha256('input'),
  });

  it('commits manifest artifact + context.manifest journal event; ref resolves back to identical bytes', async () => {
    const res = await persistContextManifestRef(dir, {
      manifest: manifest(),
      operationId: 'op-ctx-1',
    });
    expect(res.seq).toBe(1);
    expect(res.manifestRef.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(res.manifestRef.runId).toBe('run-1');

    const events = [];
    for await (const e of readJournal(dir, 'op-ctx-1')) events.push(e);
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe('context.manifest');
    expect(events[0].safePayload.mode).toBe('curated');
    expect(events[0].safePayload.itemCount).toBe(2);
    expect(events[0].safePayload.excludedCount).toBe(1);
    expect(events[0].safePayload.manifestRef.sha256).toBe(res.manifestRef.sha256);

    // The recorded ref resolves to the exact manifest bytes under the run root.
    const resolved = await resolveRunArtifact(res.manifestRef, {
      runRoot: dir,
      caller: { runId: 'run-1', role: 'owner' },
    });
    expect(resolved.bytes).toBeDefined();
    const parsed = JSON.parse(Buffer.from(resolved.bytes).toString('utf8'));
    expect(parsed.items).toHaveLength(2);
    expect(parsed.sourceFingerprint).toBe(sha256('input'));

    // A caller from another run is denied — provenance boundary holds.
    const cross = await resolveRunArtifact(res.manifestRef, {
      runRoot: dir,
      caller: { runId: 'run-2', role: 'owner' },
    });
    expect(cross.status).toBe('unavailable');
    expect(cross.reason).toBe('cross_run');
  });

  it('rejects malformed manifest with typed error before touching disk', async () => {
    await expect(
      persistContextManifestRef(dir, { manifest: { version: 2 }, operationId: 'op-ctx-2' }),
    ).rejects.toMatchObject({ code: 'malformed_manifest' });
    await expect(
      persistContextManifestRef(dir, { manifest: manifest(), operationId: '' }),
    ).rejects.toMatchObject({ code: 'malformed_manifest' });
    const files = await fs.readdir(dir).catch(() => []);
    expect(files).toEqual([]);
  });
});
