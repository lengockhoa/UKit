import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { proposeFromPatterns } from '../../src/learning/patternProposals.js';
import { proposePatternCandidate } from '../../src/core/memory/store.js';

let tmpDir;

const ARTIFACT = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');

function patternsArtifact(patterns) {
  return {
    generatedAt: '2026-09-20T00:00:00.000Z',
    ledgersScanned: 5,
    ledgersWithFailures: 2,
    patterns,
  };
}

let tmpHome;

beforeEach(async () => {
  // Registry lives under ~/.ukit: never let this suite mint into the real one.
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-patprop-home-'));
  vi.stubEnv('HOME', tmpHome);
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-patprop-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'demo-project',
    packageManager: 'npm@10.0.0',
  }, null, 2));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0',
    agent: 'claude-code',
    memory: { enabled: true },
  }, null, 2));
  // A real install already has the v2 store; prime it so writes take the v2 path.
  const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(v2Dir, { recursive: true });
  await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({ schemaVersion: 2, generation: 0, tombstones: [], records: [] }));
  // ...and its migration marker. Without it, the legacy mirror that
  // proposePatternCandidate writes is re-migrated on the next read as a second
  // `v1-<hash>` record (a test-setup artifact; installs always have the marker).
  await fs.writeFile(path.join(v2Dir, 'migrated-from-v1.json'), JSON.stringify({ migratedAt: Date.now(), counts: { total: 0, byType: {} }, backupDir: null }));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tmpHome, { recursive: true, force: true });
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeArtifact(patterns) {
  await fs.writeFile(path.join(tmpDir, ARTIFACT), JSON.stringify(patternsArtifact(patterns), null, 2));
}

describe('proposeFromPatterns', () => {
  it('turns an eligible pattern (count>=3, sessions>=2) into a proposed candidate with templated text', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'] },
    ]);

    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: true });

    expect(result.error).toBeUndefined();
    expect(result.patternsScanned).toBe(1);
    expect(result.eligible).toBe(1);
    expect(result.proposed).toHaveLength(1);
    expect(result.proposed[0].status).toBe('proposed');
    expect(result.proposed[0].signature).toBe('yarn test');
    expect(result.proposed[0].text).toBe(
      'Command "yarn test" failed 4× across 3 sessions (exit unproven); seen on src/a.js.',
    );
  });

  it('names the error class from exit codes and timeouts', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: [], exitCodes: [1] },
      { signature: 'yarn build', count: 4, sessions: 3, commands: ['yarn build'], files: [], exitCodes: [124], timedOut: true },
    ]);
    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: true });
    expect(result.proposed[0].text).toContain('exit 1');
    expect(result.proposed[1].text).toContain('timed out');
  });

  it('does not create a candidate that has no command and no file to name', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: [], files: [] },
    ]);
    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: false });
    expect(result.proposed[0].status).toBe('skipped');
    const { queryRecords } = await import('../../src/core/memory/storeV2.js');
    expect((await queryRecords(tmpDir, {})).filter((r) => r.provenance === 'pattern-candidate')).toHaveLength(0);
  });

  it('writes candidates as trust_tier candidate with a 90 day expiry and file evidence', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'a.js'), 'x');
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'], exitCodes: [1] },
    ]);
    await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: false });
    const { queryRecords } = await import('../../src/core/memory/storeV2.js');
    const rec = (await queryRecords(tmpDir, {})).find((r) => r.provenance === 'pattern-candidate');
    expect(rec.trust_tier).toBe('candidate');
    expect(rec.valid_until).toBeGreaterThan(Date.now() + 80 * 86400000);
    expect(rec.evidence.map((e) => e.locator)).toContain('src/a.js');
  });

  it('a hand-written proposal has no expiry; approving it keeps it recalled past 90 days', async () => {
    const { proposePatternCandidate, resolvePatternCandidate } = await import('../../src/core/memory/store.js');
    const { queryRecords } = await import('../../src/core/memory/storeV2.js');
    const { eligible } = await import('../../src/core/memory/policy.js');
    await proposePatternCandidate(tmpDir, 'demo-project', { text: 'Always run yarn lint before pushing.', detectedFrom: 'cli' });
    const pending = (await queryRecords(tmpDir, {})).find((r) => r.provenance === 'pattern-candidate');
    expect(pending.valid_until ?? null).toBeNull();
    await resolvePatternCandidate(tmpDir, 'demo-project', pending.meta.id, 'approve');
    const after = (await queryRecords(tmpDir, {})).find((r) => r.id === pending.id);
    expect(after.valid_until ?? null).toBeNull();
    const later = Date.now() + 120 * 86400000;
    expect(eligible({ ...after }, { projectId: after.project_id, now: later }).ok).toBe(true);
  });

  it('an approved mined lesson clears its 90 day expiry; an unapproved one still expires', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'], exitCodes: [1] },
      { signature: 'yarn lint', count: 4, sessions: 3, commands: ['yarn lint'], files: ['src/b.js'], exitCodes: [1] },
    ]);
    await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: false });
    const { queryRecords } = await import('../../src/core/memory/storeV2.js');
    const { resolvePatternCandidate } = await import('../../src/core/memory/store.js');
    const { eligible } = await import('../../src/core/memory/policy.js');
    const recs = (await queryRecords(tmpDir, {})).filter((r) => r.provenance === 'pattern-candidate');
    const approve = recs.find((r) => r.meta.signature === 'yarn test');
    const keep = recs.find((r) => r.meta.signature === 'yarn lint');
    expect(keep.valid_until).toBeGreaterThan(Date.now() + 80 * 86400000);
    await resolvePatternCandidate(tmpDir, 'demo-project', approve.meta.id, 'approve');
    const all = await queryRecords(tmpDir, {});
    const approved = all.find((r) => r.id === approve.id);
    const stillPending = all.find((r) => r.id === keep.id);
    const later = Date.now() + 120 * 86400000;
    expect(approved.valid_until ?? null).toBeNull();
    expect(eligible({ ...approved }, { projectId: approved.project_id, now: later }).ok).toBe(true);
    expect(stillPending.valid_until).toBeGreaterThan(Date.now() + 80 * 86400000);
    expect(stillPending.valid_until).toBeLessThan(later);
  });

  it('an approved lesson is promoted to verified and no longer pending', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'], exitCodes: [1] },
    ]);
    await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: false });
    const { queryRecords } = await import('../../src/core/memory/storeV2.js');
    const { resolvePatternCandidate } = await import('../../src/core/memory/store.js');
    const { eligible } = await import('../../src/core/memory/policy.js');
    const rec = (await queryRecords(tmpDir, {})).find((r) => r.provenance === 'pattern-candidate');
    expect(eligible({ ...rec }, { projectId: rec.project_id }).ok).toBe(false);
    await resolvePatternCandidate(tmpDir, 'demo-project', rec.meta.id, 'approve');
    const after = (await queryRecords(tmpDir, {})).find((r) => r.id === rec.id);
    expect(after.trust_tier).toBe('verified');
    expect(after.meta.legacyStatus).toBe('approved');
    expect(eligible(after, { projectId: after.project_id }).ok).toBe(true);
  });

  it('skips patterns below the count or sessions threshold', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 2, sessions: 2, commands: [], files: [] },
      { signature: 'yarn lint', count: 5, sessions: 1, commands: [], files: [] },
    ]);

    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: true });

    expect(result.eligible).toBe(0);
    expect(result.proposed.every((p) => p.status === 'skipped')).toBe(true);
    expect(result.proposed).toHaveLength(2);
  });

  it('marks duplicates when an existing pending record shares normalized text or meta.signature', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'] },
    ]);
    const text = 'Verification pattern "yarn test" failed 4× across 3 sessions — check src/a.js before retrying.';
    await proposePatternCandidate(tmpDir, 'demo-project', { text, signature: 'yarn test' });

    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: false });

    expect(result.proposed).toHaveLength(1);
    expect(result.proposed[0].status).toBe('duplicate');
  });

  it('returns eligible:0 and empty proposed without throwing when artifact and ledgers are missing', async () => {
    const emptyRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-patprop-empty-'));
    try {
      const result = await proposeFromPatterns(emptyRoot, 'demo-project', { dryRun: true });
      expect(result.error).toBeUndefined();
      expect(result.patternsScanned).toBe(0);
      expect(result.eligible).toBe(0);
      expect(result.proposed).toEqual([]);
    } finally {
      await fs.rm(emptyRoot, { recursive: true, force: true });
    }
  });
});

describe('proposeFromReedits', () => {
  it('proposes a lesson naming the file and carrying commit evidence', async () => {
    const { proposeFromReedits } = await import('../../src/learning/patternProposals.js');
    const { queryRecords } = await import('../../src/core/memory/storeV2.js');
    const reedits = [{ file: 'src/a.js', fixes: 4, sha: 'abcdef1234567', shas: [] }];
    const dry = await proposeFromReedits(tmpDir, 'demo-project', { reedits, dryRun: true });
    expect(dry.proposed[0].status).toBe('proposed');
    expect(dry.proposed[0].text).toContain('src/a.js');
    expect(dry.proposed[0].text).toContain('4 fix commits');
    await proposeFromReedits(tmpDir, 'demo-project', { reedits, dryRun: false });
    const rec = (await queryRecords(tmpDir, {})).find((r) => r.meta?.signature === 'reedit:src/a.js');
    expect(rec.trust_tier).toBe('candidate');
    expect(rec.evidence.some((e) => e.kind === 'command' && e.locator === 'commit:abcdef1234567')).toBe(true);
    const again = await proposeFromReedits(tmpDir, 'demo-project', { reedits, dryRun: false });
    expect(again.proposed[0].status).toBe('duplicate');
  });
});

describe('decision step (unic-decision) at patternProposals level', () => {
  // 'docs/notes.rst' is neither source nor data: the rules call it ambiguous.
  const reedits = [
    { file: 'docs/notes.rst', fixes: 4, sha: 'aaaaaaa1111111', shas: [] },
    { file: 'src/real.js', fixes: 4, sha: 'bbbbbbb2222222', shas: [] },
  ];
  const answering = (value) => ({
    requestBatch: vi.fn(async ({ questions }) => ({
      status: 'accepted',
      answers: questions.map((q) => ({ decisionKey: q.decisionKey, validationStatus: 'valid', value })),
    })),
  });
  const written = async () => {
    const { queryRecords } = await import('../../src/core/memory/storeV2.js');
    return (await queryRecords(tmpDir, {})).map((r) => r.meta?.signature).filter((s) => String(s).startsWith('reedit:')).sort();
  };

  it('a candidate the decision downgrades to noise is not written; lessons are untouched', async () => {
    const { proposeFromReedits } = await import('../../src/learning/patternProposals.js');
    const client = answering(0.1);
    const res = await proposeFromReedits(tmpDir, 'demo-project', { reedits, dryRun: false, client, stage: 'canary' });
    expect(client.requestBatch).toHaveBeenCalledTimes(1);
    expect(res.decision).toMatchObject({ asked: 1, answered: 1, changed: 1 });
    expect(res.proposed.find((p) => p.signature === 'reedit:docs/notes.rst').status).toBe('skipped');
    expect(await written()).toEqual(['reedit:src/real.js']);
  });

  it('a yes answer never promotes or adds anything beyond the rule result', async () => {
    const { proposeFromReedits } = await import('../../src/learning/patternProposals.js');
    const res = await proposeFromReedits(tmpDir, 'demo-project', { reedits, dryRun: false, client: answering(0.99), stage: 'canary' });
    expect(res.decision.changed).toBe(0);
    expect(await written()).toEqual(['reedit:docs/notes.rst', 'reedit:src/real.js']);
  });

  it.each([
    ['stage off', () => answering(0.1), 'off'],
    ['stage shadow', () => answering(0.1), 'shadow'],
    ['provider throws', () => ({ requestBatch: vi.fn(async () => { throw new Error('down'); }) }), 'canary'],
    ['provider invalid answer', () => ({ requestBatch: vi.fn(async ({ questions }) => ({ status: 'accepted', answers: questions.map((q) => ({ decisionKey: q.decisionKey, validationStatus: 'invalid', value: 0 })) })) }), 'canary'],
    ['no client', () => null, 'canary'],
  ])('%s keeps the deterministic result unchanged', async (_name, makeClient, stage) => {
    const { proposeFromReedits } = await import('../../src/learning/patternProposals.js');
    const res = await proposeFromReedits(tmpDir, 'demo-project', { reedits, dryRun: false, client: makeClient(), stage });
    expect(res.proposed.map((p) => p.status)).toEqual(['proposed', 'proposed']);
    expect(await written()).toEqual(['reedit:docs/notes.rst', 'reedit:src/real.js']);
  });
});
