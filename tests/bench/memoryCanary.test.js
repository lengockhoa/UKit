// TASK-004 — canary delta review + kill-switch drill tests (SPEC §5 FR-009/FR-010).
// The delta report is aggregate-only (counts, latency bands, error codes,
// token budget classes — never query text, record bodies, or secrets). The
// kill-switch drill proves instant rollback for read AND writer with zero
// store mutation.
import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { search } from '../../src/core/memory/retrieval.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { loadV2Records } from '../../src/core/memory/storeV2Loader.js';
import { loadRecordsDetailed } from '../../src/core/memory/storeV2.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CANARY = path.join(REPO_ROOT, 'scripts/bench/memory-canary.mjs');
const CORPUS_GEN = path.join(REPO_ROOT, 'scripts/bench/memory-corpus.mjs');
const PROJECT_ID = 'proj-alpha';

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeCorpus(tier) {
  const dir = tmpDir('ukit-canary-corpus-');
  const result = spawnSync(process.execPath, [CORPUS_GEN, '--tier', tier, '--out', dir], {
    cwd: REPO_ROOT, encoding: 'utf8', timeout: 120_000,
  });
  expect(result.status).toBe(0);
  return dir;
}

function runCanary(args, { timeoutMs = 300_000 } = {}) {
  return spawnSync(process.execPath, [CANARY, ...args], {
    cwd: REPO_ROOT, encoding: 'utf8', timeout: timeoutMs,
  });
}

/** Seed a temp project store: v2 records.json + config patch. */
function seedProject(recordsPath, configPatch = {}) {
  const projectRoot = tmpDir('ukit-canary-proj-');
  const v2Dir = path.join(projectRoot, '.ukit', 'storage', 'memory', 'v2');
  fs.mkdirSync(v2Dir, { recursive: true });
  fs.copyFileSync(recordsPath, path.join(v2Dir, 'records.json'));
  fs.writeFileSync(
    path.join(projectRoot, '.ukit', 'storage', 'config.json'),
    `${JSON.stringify(configPatch, null, 2)}\n`,
  );
  return projectRoot;
}

function writeConfig(projectRoot, patch) {
  fs.writeFileSync(
    path.join(projectRoot, '.ukit', 'storage', 'config.json'),
    `${JSON.stringify(patch, null, 2)}\n`,
  );
}

async function storeGeneration(projectRoot) {
  const doc = await loadRecordsDetailed(projectRoot);
  return doc.generation;
}

const ADD_ENVELOPE = {
  op: 'add',
  payload: {
    type: 'derived_fact',
    scope: 'repo',
    text: 'canary kill-switch drill probe record',
    provenance: 'test',
    createdBy: 'test',
  },
};

// Keys that must never appear anywhere in the aggregate report.
const FORBIDDEN_KEY_RE = /prompt|body|secret|content|text|password|credential|payload|summary|searchable/i;

function collectKeys(value, acc = []) {
  if (Array.isArray(value)) {
    for (const entry of value) collectKeys(entry, acc);
  } else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      acc.push(key);
      collectKeys(value[key], acc);
    }
  }
  return acc;
}

describe('memory-canary delta report', () => {
  let report;

  beforeAll(() => {
    const corpus = makeCorpus('medium');
    const out = path.join(tmpDir('ukit-canary-out-'), 'report.json');
    const result = runCanary(['--tier', 'medium', '--fixture-root', corpus, '--out', out]);
    expect(result.status).toBe(0);
    report = JSON.parse(fs.readFileSync(out, 'utf8'));
  }, 300_000);

  it('case 1 (happy): {baseline, candidate, delta} with aggregate fields only', () => {
    expect(report).toHaveProperty('baseline');
    expect(report).toHaveProperty('candidate');
    expect(report).toHaveProperty('delta');
    for (const run of [report.baseline, report.candidate]) {
      expect(run.counts).toMatchObject({ queries: expect.any(Number), hits: expect.any(Number) });
      expect(run.latencyBands).toMatchObject({ p50: expect.any(Number), p95: expect.any(Number), p99: expect.any(Number), over: expect.any(Number) });
      expect(typeof run.errorCodes).toBe('object');
      expect(run.tokenBudget).toMatchObject({ small: expect.any(Number), medium: expect.any(Number), large: expect.any(Number) });
    }
    expect(report.delta).toMatchObject({
      queries: expect.any(Number),
      hits: expect.any(Number),
      latencyBands: expect.any(Object),
      errorCodes: expect.any(Object),
      tokenBudget: expect.any(Object),
    });
    // Shadow candidate must produce candidate-path receipts; baseline none.
    expect(report.candidate.receipts.total).toBeGreaterThan(0);
    expect(report.baseline.receipts.total).toBe(0);
  });

  it('case 2 (security): report carries no content keys or corpus text', () => {
    const keys = collectKeys(report);
    const offenders = keys.filter((key) => FORBIDDEN_KEY_RE.test(key));
    expect(offenders).toEqual([]);
    const raw = JSON.stringify(report);
    expect(raw).not.toContain('benchq-'); // query text
    expect(raw).not.toContain('lorem');   // record body tokens
  });
});

describe('kill-switch drill (FR-010)', () => {
  let corpus;

  beforeAll(() => {
    corpus = makeCorpus('small');
  }, 120_000);

  it('case 3 (read): killSwitch flips the v2 read lane off; store unchanged', async () => {
    const projectRoot = seedProject(path.join(corpus, 'records.json'), {
      memoryV2: { eligibility: { stage: 'default' }, index: { stage: 'default' } },
    });
    const liveQueryText = JSON.parse(fs.readFileSync(path.join(corpus, 'manifest.json'), 'utf8')).queries[0].text;
    const before = await storeGeneration(projectRoot);

    const live = await loadV2Records(projectRoot, {}, {
      config: { memoryV2: { eligibility: { stage: 'default' } } },
      projectId: PROJECT_ID,
    });
    expect(live.state).toBe('ok');
    expect(live.records.length).toBeGreaterThan(0);
    const liveHits = await search(liveQueryText, 'all', 5, { projectRoot, projectId: PROJECT_ID });
    expect(liveHits.length).toBeGreaterThan(0);
    expect(liveHits.every((hit) => ['project_rule', 'derived_fact', 'procedure', 'episode'].includes(hit.source))).toBe(true);

    // Flip the kill switch — next read resolves 'off', legacy lane serves.
    writeConfig(projectRoot, { memoryV2: { killSwitch: true } });
    const killed = await loadV2Records(projectRoot, {}, {
      config: { memoryV2: { killSwitch: true } },
      projectId: PROJECT_ID,
    });
    expect(killed.state).toBe('missing');
    const killedHits = await search(liveQueryText, 'all', 5, { projectRoot, projectId: PROJECT_ID });
    expect(killedHits.every((hit) => !['project_rule', 'derived_fact', 'procedure', 'episode'].includes(hit.source))).toBe(true);

    expect(await storeGeneration(projectRoot)).toBe(before);
  });

  it('case 4 (write): killSwitch disables the writer; zero store mutation', async () => {
    const projectRoot = seedProject(path.join(corpus, 'records.json'), {
      memoryV2: { writer: { stage: 'default' } },
    });
    const before = await storeGeneration(projectRoot);

    const live = await mutateMemory({ kind: 'project', projectRoot }, ADD_ENVELOPE);
    expect(live.status).toBe('ok');
    const afterWrite = await storeGeneration(projectRoot);
    expect(afterWrite).not.toBe(before);

    writeConfig(projectRoot, { memoryV2: { killSwitch: true } });
    const killed = await mutateMemory({ kind: 'project', projectRoot }, {
      ...ADD_ENVELOPE,
      payload: { ...ADD_ENVELOPE.payload, text: 'post-kill write must not land' },
    });
    expect(killed.status).toBe('disabled');
    expect(killed.reason).toBe('rollout-stage');
    expect(await storeGeneration(projectRoot)).toBe(afterWrite);
  });

  it("case 5 (per-plane 'off'): same effect as killSwitch for that plane only", async () => {
    const projectRoot = seedProject(path.join(corpus, 'records.json'), {
      memoryV2: { writer: { stage: 'off' }, eligibility: { stage: 'default' } },
    });
    const before = await storeGeneration(projectRoot);

    // Writer plane off → disabled; eligibility still live → v2 read works.
    const write = await mutateMemory({ kind: 'project', projectRoot }, ADD_ENVELOPE);
    expect(write.status).toBe('disabled');
    expect(write.reason).toBe('rollout-stage');
    const read = await loadV2Records(projectRoot, {}, {
      config: { memoryV2: { eligibility: { stage: 'default' } } },
      projectId: PROJECT_ID,
    });
    expect(read.state).toBe('ok');
    expect(await storeGeneration(projectRoot)).toBe(before);

    // Eligibility plane off → read lane off; writer untouched by that flag.
    const readOff = await loadV2Records(projectRoot, {}, {
      config: { memoryV2: { eligibility: { stage: 'off' } } },
      projectId: PROJECT_ID,
    });
    expect(readOff.state).toBe('missing');
  });

  it('case 6 (canary unlisted): behaves off — no candidate-path receipts', () => {
    const out = path.join(tmpDir('ukit-canary-out-'), 'unlisted.json');
    const result = runCanary([
      '--tier', 'small', '--fixture-root', corpus, '--out', out,
      '--candidate-stage', 'canary', '--canary-projects', '',
    ]);
    expect(result.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(report.candidate.receipts.total).toBe(0);
    expect(report.candidate.resolvedStage).toBe('off');
    expect(report.delta.hits).toBe(0);
  });
});
