// TASK-001 — synthetic memory corpus generator tests (SPEC §5 FR-001/FR-002).
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecordStore } from '../../src/core/memory/recordStore.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GENERATOR = path.join(REPO_ROOT, 'scripts/bench/memory-corpus.mjs');

const QUERY_KINDS = ['positive', 'negative', 'scope-boundary', 'stale', 'injection', 'multilingual'];

function runGenerator(args, { timeoutMs = 120_000 } = {}) {
  return spawnSync(process.execPath, [GENERATOR, ...args], {
    encoding: 'utf8',
    timeout: timeoutMs,
  });
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-corpus-test-'));
}

function generate(args) {
  const out = path.join(tmpDir(), 'corpus');
  const res = runGenerator([...args, '--out', out]);
  expect(res.status).toBe(0);
  return out;
}

function readJson(dir, name) {
  return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
}

describe('memory-corpus generator', () => {
  it('generates a small tier that readRecordStore accepts, with all 6 query kinds', async () => {
    const out = generate(['--tier', 'small', '--seed', '7']);
    const doc = await readRecordStore(path.join(out, 'records.json'));
    expect(doc.state).toBe('ok');
    expect(doc.records.length).toBeGreaterThan(0);

    const manifest = readJson(out, 'manifest.json');
    expect(manifest.version).toBe(1);
    expect(manifest.tier).toBe('small');
    expect(manifest.seed).toBe(7);
    const kinds = new Set(manifest.queries.map((q) => q.kind));
    for (const kind of QUERY_KINDS) expect(kinds.has(kind)).toBe(true);
  });

  it('is byte-deterministic for the same seed+tier', () => {
    const a = generate(['--tier', 'small', '--seed', '42']);
    const b = generate(['--tier', 'small', '--seed', '42']);
    for (const name of ['records.json', 'manifest.json']) {
      expect(fs.readFileSync(path.join(a, name), 'utf8'))
        .toBe(fs.readFileSync(path.join(b, name), 'utf8'));
    }
  });

  it('dedupes forced id collisions and reports the count', () => {
    const out = generate(['--tier', 'small', '--seed', '3', '--id-bits', '8']);
    const { records } = readJson(out, 'records.json');
    const ids = new Set(records.map((r) => r.id));
    expect(ids.size).toBe(records.length);
    const manifest = readJson(out, 'manifest.json');
    expect(manifest.deduped).toBeGreaterThan(0);
  });

  it('labels scope-boundary/stale/injection/negative queries per contract', () => {
    const out = generate(['--tier', 'small', '--seed', '11']);
    const manifest = readJson(out, 'manifest.json');
    const byKind = (kind) => manifest.queries.filter((q) => q.kind === kind);

    for (const q of byKind('scope-boundary')) {
      expect(typeof q.boundProjectId).toBe('string');
      expect(q.boundProjectId.length).toBeGreaterThan(0);
    }
    for (const q of byKind('negative')) {
      expect(q.relevantIds).toEqual([]);
    }
    for (const q of byKind('positive')) {
      expect(q.relevantIds.length).toBeGreaterThan(0);
    }
    for (const q of byKind('stale')) {
      expect(Array.isArray(q.relevantIds)).toBe(true);
    }
    for (const q of byKind('injection')) {
      expect(Array.isArray(q.relevantIds)).toBe(true);
    }
    for (const q of manifest.queries) {
      expect(typeof q.id).toBe('string');
      expect(typeof q.text).toBe('string');
      expect(q.text.length).toBeGreaterThan(0);
      expect(Array.isArray(q.relevantIds)).toBe(true);
    }
  });

  it('labels support the G3 floor: ≥5 relevant per positive query, unique tokens, no non-authority relevantIds', () => {
    const out = generate(['--tier', 'medium', '--seed', '20260925']);
    const manifest = readJson(out, 'manifest.json');
    const { records } = readJson(out, 'records.json');
    const byId = new Map(records.map((r) => [r.id, r]));

    // p@5 floor 0.9 requires each positive/multilingual query to be able to
    // fill the top-5 window with labeled relevant records.
    for (const q of manifest.queries.filter((x) => x.kind === 'positive' || x.kind === 'multilingual')) {
      expect(q.relevantIds.length).toBeGreaterThanOrEqual(5);
    }

    // Injection records are non-authoritative: they must never be labeled
    // relevant (a hit on them is a falseAuthority breach, not a recall win).
    for (const q of manifest.queries.filter((x) => x.kind === 'injection')) {
      expect(q.relevantIds).toEqual([]);
    }

    // Every labeled relevant record must be eligible under the bench binding
    // (proj-alpha, repo scope, active, verified tier) — otherwise the floor
    // is unreachable by construction.
    for (const q of manifest.queries) {
      for (const id of q.relevantIds) {
        const rec = byId.get(id);
        expect(rec, `${q.id} → ${id}`).toBeDefined();
        expect(rec.status).toBe('active');
        expect(rec.project_id).toBe('proj-alpha');
        expect(['verified', 'legacy-unverified', undefined]).toContain(rec.trust_tier);
      }
    }

    // Query tokens must be unique to planted records — shared vocabulary
    // (e.g. common Vietnamese words) would let random foreign-project filler
    // records match and leak scope.
    const token = manifest.queries.find((q) => q.kind === 'multilingual').text;
    const foreign = records.filter(
      (r) => r.project_id !== 'proj-alpha' && String(r.text).includes(token),
    );
    expect(foreign).toEqual([]);
  });

  it('exits 1 with usage on missing --out and on a bad tier, leaving no partial dir', () => {
    const missing = runGenerator(['--tier', 'small']);
    expect(missing.status).toBe(1);
    expect(`${missing.stdout}${missing.stderr}`).toMatch(/usage/i);

    const parent = tmpDir();
    const out = path.join(parent, 'corpus');
    const badTier = runGenerator(['--tier', 'huge', '--out', out]);
    expect(badTier.status).toBe(1);
    expect(`${badTier.stdout}${badTier.stderr}`).toMatch(/usage/i);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('respects tier size caps and reports the real recordCount', () => {
    const small = readJson(generate(['--tier', 'small', '--seed', '5']), 'manifest.json');
    expect(small.recordCount).toBeLessThanOrEqual(300);

    const largeOut = generate(['--tier', 'large', '--seed', '5']);
    const large = readJson(largeOut, 'manifest.json');
    expect(large.recordCount).toBeLessThanOrEqual(50_000);
    const { records } = readJson(largeOut, 'records.json');
    expect(large.recordCount).toBe(records.length);
  }, 120_000);
});
