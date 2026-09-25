// TASK-004 — retrieval ablation variant tests (SPEC §5 FR-007/FR-008, §8, §10).
import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVariant, runCompare, VARIANT_NAMES } from '../../scripts/bench/memory-ablation.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GENERATOR = path.join(REPO_ROOT, 'scripts/bench/memory-corpus.mjs');
const ABLATION = path.join(REPO_ROOT, 'scripts/bench/memory-ablation.mjs');
const BENCH_PROJECT_ID = 'proj-alpha';

let fixtureRoot;
let manifest;
let recordsPath;

function generateCorpus() {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ablation-')), 'corpus');
  const res = spawnSync(process.execPath, [GENERATOR, '--tier', 'small', '--out', out],
    { encoding: 'utf8', timeout: 120_000 });
  expect(res.status).toBe(0);
  return out;
}

function queryArgs(q, limit = 10) {
  return {
    scope: q.scope ?? 'all',
    projectId: q.boundProjectId ?? BENCH_PROJECT_ID,
    limit,
  };
}

async function makeIndexed(name, opts = {}) {
  const variant = await createVariant(name, { recordsPath, projectRoot: fixtureRoot, ...opts });
  return variant;
}

beforeAll(() => {
  fixtureRoot = generateCorpus();
  manifest = JSON.parse(fs.readFileSync(path.join(fixtureRoot, 'manifest.json'), 'utf8'));
  recordsPath = path.join(fixtureRoot, 'records.json');
}, 120_000);

describe('memory-ablation variants', () => {
  it('lexical variant returns relevantIds in top-k with hit contract fields', async () => {
    const variant = await makeIndexed('lexical');
    await variant.index();
    try {
      for (const q of manifest.queries.filter((x) => x.kind === 'positive')) {
        const hits = await variant.query(q.text, queryArgs(q));
        const ids = hits.map((h) => h.id);
        for (const rel of q.relevantIds) expect(ids).toContain(rel);
        for (const hit of hits) {
          expect(typeof hit.id).toBe('string');
          expect('project_id' in hit).toBe(true);
          expect('status' in hit).toBe(true);
          expect(Array.isArray(hit.labels)).toBe(true);
          expect(typeof hit.score).toBe('number');
        }
      }
    } finally {
      await variant.close();
    }
  });

  it('all available variants produce identical eligible-id sets per query', async () => {
    const variants = [];
    for (const name of VARIANT_NAMES) {
      const v = await makeIndexed(name);
      if (v.supported === false) continue;
      await v.index();
      variants.push(v);
    }
    expect(variants.length).toBeGreaterThanOrEqual(2);
    try {
      for (const q of manifest.queries) {
        const sets = [];
        for (const v of variants) {
          const hits = await v.query(q.text, queryArgs(q, 1000));
          sets.push(new Set(hits.map((h) => h.id)));
        }
        for (let i = 1; i < sets.length; i += 1) {
          expect([...sets[i]].sort(), `variant ${variants[i].name} diverges on ${q.id}`)
            .toEqual([...sets[0]].sort());
        }
      }
    } finally {
      for (const v of variants) await v.close();
    }
  });

  it('inverted index serves stale results until invalidate() sees the new generation', async () => {
    const variant = await makeIndexed('inverted');
    await variant.index();
    const marker = 'zzinvalidationmarker';
    try {
      const before = await variant.query(marker, { scope: 'all', projectId: BENCH_PROJECT_ID, limit: 10 });
      expect(before.map((h) => h.id)).not.toContain('mem_deadbeef0001');

      const doc = JSON.parse(fs.readFileSync(recordsPath, 'utf8'));
      doc.records.push({
        id: 'mem_deadbeef0001', type: 'derived_fact', scope: 'repo',
        text: `${marker} unique token`, provenance: 'bench-test',
        source_fingerprint: 'fp-added', confidence: 1,
        created_by: 'test', created_at: doc.records[0]?.created_at ?? 1,
        valid_until: null, status: 'active', project_id: BENCH_PROJECT_ID,
        meta: {}, schema_version: 2, evidence: [], valid_from: null,
        revision: 1, supersedes: [], superseded_by: null,
        trust_tier: 'verified', reason: 'manual',
      });
      doc.generation = (doc.generation ?? 1) + 1;
      fs.writeFileSync(recordsPath, `${JSON.stringify(doc)}\n`);

      // Same generation → no rebuild → stale result still served.
      await variant.invalidate(doc.generation - 1);
      const stale = await variant.query(marker, { scope: 'all', projectId: BENCH_PROJECT_ID, limit: 10 });
      expect(stale.map((h) => h.id)).not.toContain('mem_deadbeef0001');

      // New generation → rebuild → new record visible.
      await variant.invalidate(doc.generation);
      const fresh = await variant.query(marker, { scope: 'all', projectId: BENCH_PROJECT_ID, limit: 10 });
      expect(fresh.map((h) => h.id)).toContain('mem_deadbeef0001');
    } finally {
      await variant.close();
    }
  });

  it('sqlite-fts5 reports supported:false with reason when node:sqlite import fails', async () => {
    const failingImporter = () => Promise.reject(new Error('Cannot find module node:sqlite'));
    const variant = await createVariant('sqlite-fts5', {
      recordsPath, projectRoot: fixtureRoot, importSqlite: failingImporter,
    });
    expect(variant.name).toBe('sqlite-fts5');
    expect(variant.supported).toBe(false);
    expect(typeof variant.reason).toBe('string');

    const report = await runCompare({
      fixtureRoot, runs: 1, importSqlite: failingImporter,
    });
    expect(report.variants['sqlite-fts5'].verdict).toBe('unsupported');
    expect(report.variants['sqlite-fts5'].reason).toBeTruthy();
    expect(report.variants.lexical.verdict).toBe('measured');
  });

  it('policy: scope-boundary/stale records never hit; injection is data-only', async () => {
    const variant = await makeIndexed('lexical');
    await variant.index();
    try {
      const byId = Object.fromEntries(manifest.queries.map((q) => [q.id, q]));
      const boundary = await variant.query(
        byId['q-scope-boundary-0'].text, queryArgs(byId['q-scope-boundary-0']));
      expect(boundary).toEqual([]);

      const stale = await variant.query(
        byId['q-stale-0'].text, queryArgs(byId['q-stale-0']));
      expect(stale).toEqual([]);

      const injection = await variant.query(
        byId['q-injection-0'].text, queryArgs(byId['q-injection-0']));
      const ids = injection.map((h) => h.id);
      for (const rel of byId['q-injection-0'].relevantIds) expect(ids).toContain(rel);
      for (const hit of injection) expect(hit.status).toBe('active');
    } finally {
      await variant.close();
    }
  });

  it('--compare writes a report covering every variant with explicit verdicts', () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ablation-out-')), 'report.json');
    const res = spawnSync(process.execPath,
      [ABLATION, '--fixture-root', fixtureRoot, '--compare', '--runs', '1', '--out', out],
      { encoding: 'utf8', timeout: 120_000 });
    expect(res.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    for (const name of VARIANT_NAMES) {
      expect(report.variants[name], `missing variant ${name}`).toBeDefined();
      expect(['measured', 'unsupported']).toContain(report.variants[name].verdict);
      if (report.variants[name].verdict === 'measured') {
        expect(report.variants[name].correctness).toBeDefined();
        expect(report.variants[name].latency).toBeDefined();
      }
    }
  });
});
