// TASK-008 — M04.2 learning candidates (SPEC §5 FR-016, FR-018; C11).
// observeLearningSignal normalizes repeated corrections/suppressions/
// escalations/verification-gaps into memoryV2 observation records;
// maybeCreateCandidate promotes them to LearningCandidate records
// (provenance 'learning-candidate', meta.status 'proposed') only after
// configured recurrence + cross-session evidence. Report-only at 'shadow';
// promotion stays manual and unapproved candidates never affect policy.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  observeLearningSignal,
  maybeCreateCandidate,
  classifyCandidateScope,
  detectCandidateConflicts,
} from '../../src/core/memory/learningCandidates.js';
import { addRecord, queryRecords } from '../../src/core/memory/storeV2.js';
import {
  listMemoryItems,
  listPendingPatternCandidates,
} from '../../src/core/memory/store.js';

let tmpDir;

const CONFIG_REL = path.join('.ukit', 'storage', 'config.json');

async function writeConfig(learning) {
  await fs.mkdir(path.dirname(path.join(tmpDir, CONFIG_REL)), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, CONFIG_REL),
    JSON.stringify({ learning }),
  );
}

const correction = (sessionId, extra = {}) => ({
  kind: 'correction',
  text: 'Prefer ControlInput over raw input',
  sessionId,
  projectId: 'demo-project',
  evidenceRef: `ev-${sessionId}`,
  ...extra,
});

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-learning-candidates-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('observeLearningSignal', () => {
  it('persists a normalized observation record when the feature is staged on', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 3 } });

    const record = await observeLearningSignal(tmpDir, correction('s1'));

    expect(record).toBeTruthy();
    expect(record.provenance).toBe('learning-observation');
    expect(record.meta.kind).toBe('correction');
    expect(record.meta.sessionId).toBe('s1');
    expect(typeof record.meta.signature).toBe('string');
    expect(record.meta.signature.length).toBeGreaterThan(0);
  });

  it('is a no-op when learning.candidates.stage is off', async () => {
    await writeConfig({ candidates: { stage: 'off' } });

    const record = await observeLearningSignal(tmpDir, correction('s1'));

    expect(record).toBeNull();
    const records = await queryRecords(tmpDir, {});
    expect(records.filter((r) => r.provenance === 'learning-observation')).toHaveLength(0);
  });
});

describe('maybeCreateCandidate', () => {
  it('promotes 3 cross-session correction signals into a proposed candidate', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 3 } });
    await observeLearningSignal(tmpDir, correction('s1'));
    await observeLearningSignal(tmpDir, correction('s2'));
    await observeLearningSignal(tmpDir, correction('s3'));

    const candidate = await maybeCreateCandidate(tmpDir);

    expect(candidate).toBeTruthy();
    expect(candidate.provenance).toBe('learning-candidate');
    expect(candidate.meta.status).toBe('proposed');
    expect(candidate.meta.scope).toBe('session');
    expect(candidate.meta.condition).toBeTruthy();
    expect(candidate.meta.proposedDelta).toBeTruthy();
    expect(Array.isArray(candidate.meta.evidenceRefs)).toBe(true);
    expect(candidate.meta.evidenceRefs.length).toBeGreaterThanOrEqual(3);
    expect(candidate.meta.occurrences).toBe(3);
    expect(candidate.meta.sessions).toBe(3);

    // Idempotent: a second run must not create a duplicate candidate.
    const again = await maybeCreateCandidate(tmpDir);
    const candidates = (await queryRecords(tmpDir, {}))
      .filter((r) => r.provenance === 'learning-candidate');
    expect(candidates).toHaveLength(1);
    expect(again.id).toBe(candidate.id);
  });

  it('does not create a candidate below the recurrence threshold', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 3 } });
    await observeLearningSignal(tmpDir, correction('s1'));
    await observeLearningSignal(tmpDir, correction('s2'));

    expect(await maybeCreateCandidate(tmpDir)).toBeNull();
    const candidates = (await queryRecords(tmpDir, {}))
      .filter((r) => r.provenance === 'learning-candidate');
    expect(candidates).toHaveLength(0);
  });

  it('does not create a candidate when repeats come from a single session', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 3 } });
    await observeLearningSignal(tmpDir, correction('s1'));
    await observeLearningSignal(tmpDir, correction('s1'));
    await observeLearningSignal(tmpDir, correction('s1'));

    expect(await maybeCreateCandidate(tmpDir)).toBeNull();
  });
});

describe('classifyCandidateScope', () => {
  it('keeps session-specific signals at session scope — never leaks to project/user', () => {
    expect(classifyCandidateScope({ scopeHint: 'session' })).toBe('session');
    expect(classifyCandidateScope({})).toBe('session');
    expect(classifyCandidateScope({ scopeHint: 'project' })).toBe('project');
    expect(classifyCandidateScope({ scopeHint: 'user' })).toBe('user');
    // Garbage hints degrade to the narrowest scope.
    expect(classifyCandidateScope({ scopeHint: 'global' })).toBe('session');
  });

  it('a session-scoped signal in the group pins the candidate to session scope', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 3 } });
    await observeLearningSignal(tmpDir, correction('s1', { scopeHint: 'project' }));
    await observeLearningSignal(tmpDir, correction('s2', { scopeHint: 'session' }));
    await observeLearningSignal(tmpDir, correction('s3', { scopeHint: 'project' }));

    const candidate = await maybeCreateCandidate(tmpDir);

    expect(candidate).toBeTruthy();
    expect(candidate.meta.scope).toBe('session');
    expect(candidate.scope).toBe('session');
  });
});

describe('detectCandidateConflicts', () => {
  it('flags a candidate that contradicts an existing project constraint; project outranks user', async () => {
    await addRecord(tmpDir, {
      type: 'project_rule',
      scope: 'repo',
      text: 'Indentation must use tabs',
      provenance: 'legacy:conventions',
      createdBy: 'test',
      projectId: 'demo-project',
      meta: { target: 'indentation', value: 'tabs' },
    });

    const candidate = {
      scope: 'user',
      target: 'indentation',
      proposedDelta: { field: 'indentation', value: 'spaces' },
    };
    const existing = await queryRecords(tmpDir, { projectId: 'demo-project' });
    const conflicts = detectCandidateConflicts(candidate, existing);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].type).toBe('contradiction');
    expect(conflicts[0].outranked).toBe(true);
    expect(conflicts[0].resolution).toBe('conditional-refinement');
  });

  it('attaches conflicts to the created candidate record', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 3 } });
    await addRecord(tmpDir, {
      type: 'project_rule',
      scope: 'repo',
      text: 'Indentation must use tabs',
      provenance: 'legacy:conventions',
      createdBy: 'test',
      projectId: 'demo-project',
      meta: { target: 'indentation', value: 'tabs' },
    });
    const signal = (sessionId) => ({
      kind: 'correction',
      text: 'Use spaces for indentation',
      target: 'indentation',
      proposedDelta: { field: 'indentation', value: 'spaces' },
      scopeHint: 'user',
      sessionId,
      projectId: 'demo-project',
    });
    await observeLearningSignal(tmpDir, signal('s1'));
    await observeLearningSignal(tmpDir, signal('s2'));
    await observeLearningSignal(tmpDir, signal('s3'));

    const candidate = await maybeCreateCandidate(tmpDir);

    expect(candidate).toBeTruthy();
    expect(candidate.meta.scope).toBe('user');
    expect(candidate.meta.conflicts).toHaveLength(1);
    expect(candidate.meta.conflicts[0].type).toBe('contradiction');
    expect(candidate.meta.conflicts[0].outranked).toBe(true);
  });
});

describe('authority — unapproved candidates never affect stable policy', () => {
  it('a proposed candidate is pending-listed but never read as a rule', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 3 } });
    await observeLearningSignal(tmpDir, correction('s1'));
    await observeLearningSignal(tmpDir, correction('s2'));
    await observeLearningSignal(tmpDir, correction('s3'));
    const candidate = await maybeCreateCandidate(tmpDir);
    expect(candidate).toBeTruthy();

    // No project_rule record exists for the candidate.
    const rules = await queryRecords(tmpDir, { type: 'project_rule', projectId: 'demo-project' });
    expect(rules).toHaveLength(0);

    // It surfaces through the existing pending-candidate listing (no second store).
    const pending = await listPendingPatternCandidates(tmpDir, 'demo-project');
    expect(pending).toHaveLength(1);
    expect(pending[0].status).toBe('pending');
    expect(pending[0].kind).toBe('learning-candidate');

    // Stable policy read path (memory list/export) never sees it as a rule.
    const items = await listMemoryItems(tmpDir);
    const project = items.find((item) => item.id === 'project:demo-project');
    expect(project.content.conventions).toHaveLength(0);
    expect(project.content.activeRules).toHaveLength(0);
  });
});
