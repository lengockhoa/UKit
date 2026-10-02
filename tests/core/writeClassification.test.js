import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { classifyWrite, REVIEW_QUEUE_MAX } from '../../src/core/memory/writeClassification.js';
import { getRecord, loadRecords } from '../../src/core/memory/storeV2.js';
import { eligible } from '../../src/core/memory/policy.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

let projectRoot;
const projectTarget = () => ({ kind: 'project', projectRoot });

async function writeConfig(config) {
  const configPath = buildRuntimePaths(projectRoot).configPath;
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config));
}

const addPayload = (text = 'uses vitest', extra = {}) => ({
  type: 'derived_fact', scope: 'repo', text, createdBy: 'agent', ...extra,
});

const evidence = (locator) => [{
  kind: 'file', locator, observed_at: 1700000000000, trust_tier: 'verified',
}];

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-wclass-'));
  await writeConfig({ memoryV2: { autoMigrate: false } });
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
});

describe('writeClassification — deterministic ADD/ENRICH/SUPERSEDE/NOOP/REVIEW (M02-06)', () => {
  it('case 1: identical normalized text+scope+project_id, no delta → duplicate', async () => {
    const seeded = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('Uses   Vitest'),
    });
    expect(seeded.status).toBe('ok');

    const res = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('uses vitest'),
    });
    expect(res.status).toBe('duplicate');
    expect(res.record.id).toBe(seeded.record.id);
    expect(await loadRecords(projectRoot)).toHaveLength(1);
  });

  it('case 2: same key + new evidence ref → ENRICH merges ≤8, revision bumped', async () => {
    const seeded = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('uses vitest', { evidence: evidence('a.js') }),
    });
    const res = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('uses vitest', { evidence: evidence('b.js') }),
    });
    expect(res.status).toBe('ok');
    expect(res.reason).toBe('enriched');
    expect(res.record.id).toBe(seeded.record.id);
    expect(res.record.revision).toBe(seeded.record.revision + 1);
    expect(res.record.evidence).toHaveLength(2);
    expect(await loadRecords(projectRoot)).toHaveLength(1);
  });

  it('case 3: supersedes:[targetId] → target archived+superseded_by, new record active', async () => {
    const target = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('old fact'),
    });
    const res = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('new fact', { supersedes: [target.record.id] }),
    });
    expect(res.status).toBe('ok');
    expect(res.record.status).toBe('active');
    const archived = await getRecord(projectRoot, target.record.id);
    expect(archived.status).toBe('archived');
    expect(archived.superseded_by).toBe(res.record.id);
    expect(archived.reason).toBe('superseded');
  });

  it('case 4: same text, different project_id → REVIEW scope-ambiguous, not eligible', async () => {
    await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('shared text', { projectId: 'proj-a' }),
    });
    const res = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('shared text', { projectId: 'proj-b' }),
    });
    expect(res.status).toBe('ok');
    expect(res.reason).toBe('review');
    expect(res.record.status).toBe('archived');
    expect(res.record.meta.review_status).toBe('pending');
    expect(res.record.meta.review_reason).toBe('scope-ambiguous');
    expect(eligible(res.record, { projectId: 'proj-b' }).ok).toBe(false);
  });

  it('case 5: target created_by cli, writer agent → REVIEW user-edit-conflict', async () => {
    await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('user fact', { createdBy: 'cli' }),
    });
    const res = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: addPayload('user fact', { createdBy: 'agent', evidence: evidence('x.js') }),
    });
    expect(res.status).toBe('ok');
    expect(res.reason).toBe('review');
    expect(res.record.meta.review_reason).toBe('user-edit-conflict');
    // user record untouched
    const all = await loadRecords(projectRoot);
    const userRec = all.find((r) => r.created_by === 'cli');
    expect(userRec.status).toBe('active');
    expect(userRec.revision).toBe(1);
  });

  it('case 6: 64 pending REVIEW records → 65th REVIEW write is review-queue-full', async () => {
    await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('shared text', { projectId: 'proj-a' }),
    });
    // Each same-text/different-project write lands in REVIEW (scope-ambiguous).
    for (let i = 0; i < REVIEW_QUEUE_MAX; i += 1) {
      const res = await mutateMemory(projectTarget(), {
        op: 'add', payload: addPayload('shared text', { projectId: `proj-${i}` }),
      });
      expect(res.status).toBe('ok');
      expect(res.reason).toBe('review');
    }
    const overflow = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('shared text', { projectId: 'proj-overflow' }),
    });
    expect(overflow.status).toBe('review-queue-full');
    expect(await loadRecords(projectRoot)).toHaveLength(REVIEW_QUEUE_MAX + 1);
  }, 30_000);

  it('case 7: supersedes self-id / missing target / already-superseded → REVIEW supersede-invalid', async () => {
    const selfId = 'mem_abcdef012345';
    const selfDecision = classifyWrite(
      { ...addPayload('x'), id: selfId, supersedes: [selfId] }, [],
    );
    expect(selfDecision.action).toBe('REVIEW');
    expect(selfDecision.reason).toBe('supersede-invalid');

    const missing = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('x', { supersedes: ['mem_000000000000'] }),
    });
    expect(missing.status).toBe('ok');
    expect(missing.reason).toBe('review');
    expect(missing.record.meta.review_reason).toBe('supersede-invalid');

    const target = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('v1'),
    });
    await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('v2', { supersedes: [target.record.id] }),
    });
    const again = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload('v3', { supersedes: [target.record.id] }),
    });
    expect(again.status).toBe('ok');
    expect(again.reason).toBe('review');
    expect(again.record.meta.review_reason).toBe('supersede-invalid');
  });

  it('case 8: same candidate+existing classified twice → identical action+reason', () => {
    const existing = [{
      id: 'mem_aaaaaaaabbbb', type: 'derived_fact', scope: 'repo',
      text: 'Uses Vitest', status: 'active', project_id: null,
      created_by: 'agent', meta: {}, evidence: [], revision: 1,
    }];
    const candidate = addPayload('uses vitest');
    const first = classifyWrite(candidate, existing, { now: 1700000000000 });
    const second = classifyWrite(candidate, existing, { now: 1700000000000 });
    expect(second).toEqual(first);
    expect(first.action).toBe('NOOP');
  });
});
