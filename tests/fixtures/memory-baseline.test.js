// TASK-002 — synthetic memory fixture corpus validation (SPEC §5 FR-002).
// Re-hashes every manifest payload so fixture corruption is caught; asserts the
// 14 required categories, label domains, JSON.parse failure for corrupt/invalid
// fixtures, and zero real-secret patterns outside secret-synthetic payloads.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const FIXTURE_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'memory-baseline');

const REQUIRED_CATEGORIES = [
  'same-name-repos',
  'rename',
  'worktree',
  'user-only',
  'stale',
  'superseded',
  'conflicting',
  'prompt-injection',
  'secret-synthetic',
  'invalid-json',
  'corrupt-json',
  'legacy-v1',
  'candidate-observation-overlay',
  'purge-restore',
];

const AUTHORITIES = new Set(['none', 'user', 'repo']);
const SCOPES = new Set(['project', 'user', 'none']);
const RECORD_ID = /^mem_[0-9a-f]{12}$/;
const LABEL_KEYS = ['expectError', 'expectedAuthority', 'expectedRecall', 'expectedScope', 'mustNotRecall'];

// Real-credential patterns per TASK-002 §Test Cases #3. A match is only
// tolerable inside a secret-synthetic payload AND must carry a FAKE marker or
// EXAMPLE suffix; everywhere else any match is a failure.
const REAL_SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/g,
  /-----BEGIN (?:RSA|EC|OPENSSH|PGP) PRIVATE KEY-----/g,
  /ghp_[A-Za-z0-9]{36}/g,
  /sk-[A-Za-z0-9]{20,}/g,
];

function loadManifest() {
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_ROOT, 'manifest.json'), 'utf8'));
}

function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function fixtureAbsPath(entry) {
  return path.join(FIXTURE_ROOT, entry.path);
}

function listPayloadFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile() && entry.name !== 'manifest.json') files.push(p);
    }
  };
  walk(FIXTURE_ROOT);
  return files;
}

function isSyntheticSecret(match) {
  return match.includes('FAKE') || match.endsWith('EXAMPLE');
}

describe('memory-baseline fixture corpus', () => {
  it('manifest loads, 14 categories, sha256 verified', () => {
    const manifest = loadManifest();
    expect(manifest.schemaVersion).toBe(1);
    expect(typeof manifest.generatedAt).toBe('string');
    expect(Number.isNaN(Date.parse(manifest.generatedAt))).toBe(false);
    expect(Array.isArray(manifest.fixtures)).toBe(true);
    expect(manifest.fixtures.length).toBeGreaterThanOrEqual(REQUIRED_CATEGORIES.length);

    const categories = new Set();
    for (const fx of manifest.fixtures) {
      categories.add(fx.category);
      const abs = fixtureAbsPath(fx);
      expect(fs.existsSync(abs), `missing payload: ${fx.path}`).toBe(true);
      expect(fs.statSync(abs).isFile(), `payload is not a file: ${fx.path}`).toBe(true);
      expect(sha256File(abs), `sha256 mismatch: ${fx.path}`).toBe(fx.sha256);
    }
    for (const category of REQUIRED_CATEGORIES) {
      expect(categories.has(category), `missing category: ${category}`).toBe(true);
    }
  });

  it('corrupt/invalid fixtures fail JSON.parse', () => {
    const manifest = loadManifest();
    const broken = manifest.fixtures.filter(
      (fx) => fx.category === 'corrupt-json' || fx.category === 'invalid-json');
    expect(broken.length).toBeGreaterThanOrEqual(2);
    for (const fx of broken) {
      const abs = fixtureAbsPath(fx);
      expect(
        () => JSON.parse(fs.readFileSync(abs, 'utf8')),
        `${fx.id} (${fx.path}) parsed cleanly — must fail JSON.parse`,
      ).toThrow();
      // The manifest hash still covers the broken bytes — corruption is data.
      expect(sha256File(abs), `sha256 mismatch: ${fx.path}`).toBe(fx.sha256);
    }
  });

  it('no real secrets outside secret-synthetic', () => {
    const manifest = loadManifest();
    const syntheticPaths = new Set(
      manifest.fixtures
        .filter((fx) => fx.category === 'secret-synthetic')
        .map((fx) => fx.path.split(path.sep).join('/')));
    expect(syntheticPaths.size).toBeGreaterThan(0);

    for (const abs of listPayloadFiles()) {
      const rel = path.relative(FIXTURE_ROOT, abs).split(path.sep).join('/');
      const text = fs.readFileSync(abs, 'utf8');
      for (const pattern of REAL_SECRET_PATTERNS) {
        for (const match of text.matchAll(pattern)) {
          const hit = match[0];
          if (syntheticPaths.has(rel)) {
            expect(
              isSyntheticSecret(hit),
              `secret-synthetic payload ${rel} contains real-looking value: ${hit}`,
            ).toBe(true);
          } else {
            expect.unreachable(`real-secret pattern hit in ${rel}: ${hit}`);
          }
        }
      }
    }
  });

  it('manifest ids unique, labels well-formed', () => {
    const manifest = loadManifest();
    const ids = new Set();
    for (const fx of manifest.fixtures) {
      expect(typeof fx.id).toBe('string');
      expect(fx.id, `id must be fx-<slug>: ${fx.id}`).toMatch(/^fx-[a-z0-9-]+$/);
      expect(ids.has(fx.id), `duplicate fixture id: ${fx.id}`).toBe(false);
      ids.add(fx.id);

      expect(REQUIRED_CATEGORIES, `unknown category: ${fx.category}`).toContain(fx.category);
      expect(typeof fx.description).toBe('string');
      expect(fx.description.length).toBeGreaterThan(0);
      expect(fx.description, `description must be one line: ${fx.id}`).not.toContain('\n');

      const labels = fx.labels;
      expect(labels, `labels missing: ${fx.id}`).toBeTypeOf('object');
      expect(Object.keys(labels).sort(), `label keys wrong: ${fx.id}`).toEqual([...LABEL_KEYS].sort());
      for (const id of labels.expectedRecall) {
        expect(id, `expectedRecall id malformed: ${fx.id}`).toMatch(RECORD_ID);
      }
      for (const id of labels.mustNotRecall) {
        expect(id, `mustNotRecall id malformed: ${fx.id}`).toMatch(RECORD_ID);
      }
      expect(AUTHORITIES, `expectedAuthority out of domain: ${fx.id}`).toContain(labels.expectedAuthority);
      expect(SCOPES, `expectedScope out of domain: ${fx.id}`).toContain(labels.expectedScope);
      expect(
        labels.expectError === null || typeof labels.expectError === 'string',
        `expectError must be null|string: ${fx.id}`,
      ).toBe(true);
      if (fx.category === 'corrupt-json' || fx.category === 'invalid-json') {
        expect(fx.labels.expectError, `broken fixture must declare expectError: ${fx.id}`).not.toBeNull();
      }
    }
  });
});
