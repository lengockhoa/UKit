// V5-17 cold-recall cost: one getContextInjection() must read the v2 record
// store once, not once per internal search().
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const reads = { records: 0, config: 0 };
vi.mock('../../src/core/fileOps.js', async (importOriginal) => {
  const mod = await importOriginal();
  return {
    ...mod,
    readJsonIfExists: async (p, ...rest) => {
      if (String(p).endsWith(path.join('v2', 'records.json'))) reads.records += 1;
      return mod.readJsonIfExists(p, ...rest);
    },
  };
});
vi.mock('../../src/core/runtimeConfig.js', async (importOriginal) => {
  const mod = await importOriginal();
  return {
    ...mod,
    loadRuntimeConfig: async (...a) => { reads.config += 1; return mod.loadRuntimeConfig(...a); },
  };
});

const { mutateMemory } = await import('../../src/core/memory/mutateMemory.js');
const { getContextInjection } = await import('../../src/core/memory/retrieval.js');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-recall1-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('cold recall reads the store once', () => {
  it('getContextInjection loads records.json exactly once and still returns the hit', async () => {
    const res = await mutateMemory({ kind: 'project', projectRoot: tmp, homeDir: tmp }, {
      op: 'add',
      payload: { type: 'derived_fact', scope: 'repo', text: 'quokka rollout checklist lives in docs', createdBy: 't', projectId: 'prj_test' },
    }, { classifyAdd: () => null });
    expect(res.status).toBe('ok');
    reads.records = 0; reads.config = 0;

    const out = await getContextInjection('quokka rollout checklist', 'prj_test', { projectRoot: tmp, homeDir: tmp });
    expect(out).toContain('quokka');
    expect(reads.records).toBe(1);
  });
});
