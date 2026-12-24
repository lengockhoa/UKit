import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json');
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');

// TASK-048 §Test Cases — docs + atomic 2.5.0 release gate.
// Case 1: docs reflect landed C20 behavior. Case 3: version only bumps inside the same
// cycle that ships it (encoded here as the expected 2.5.0 bump being present). Case 5:
// docs must not overclaim cache/role/runtime-equivalence.
describe('TASK-048 docs + 2.5.0 release gate', () => {
  it('package.json version is at least 2.5.0 (atomic bump shipped; later patch bumps must not break this gate)', () => {
    const [major, minor, patch] = pkg.version.split('.').map(Number);
    const atLeast250 = major > 2 || (major === 2 && (minor > 5 || (minor === 5 && patch >= 0)));
    expect(atLeast250).toBe(true);
  });

  it('CHANGELOG.md has a 2.5.0 entry', () => {
    expect(read('docs/archive/CHANGELOG-2.5.1-2.6.11.md')).toMatch(/^## 2\.5\.0 /m);
  });

  it('README.md explains PROJECT_IMPORTANT.md for users', () => {
    const readme = read('README.md');
    expect(readme).toContain('PROJECT_IMPORTANT.md');
  });

  it('docs/PROJECT.md documents the ownership + seed-once contract', () => {
    const project = read('docs/PROJECT.md');
    expect(project).toContain('PROJECT_IMPORTANT');
    expect(project).toMatch(/seed/i);
  });

  it('docs/MEMORY.md records skip-file / uninstall-backup / cache lessons', () => {
    const memory = read('docs/MEMORY.md');
    expect(memory).toMatch(/PROJECT_IMPORTANT|skip-file|skip file/i);
    expect(memory).toMatch(/backup/i);
  });

  it('docs/PROMPT_CACHING.md states the once-per-epoch deterministic mandate rule', () => {
    const caching = read('docs/PROMPT_CACHING.md');
    expect(caching).toMatch(/epoch/i);
    expect(caching).toMatch(/PROJECT_IMPORTANT|mandate/i);
  });

  it('no overclaim: docs only claim stable deterministic bytes, never system-role / provider-hit / runtime-equivalence', () => {
    const caching = read('docs/PROMPT_CACHING.md');
    expect(caching).toContain(
      'renders stable deterministic bytes intended to preserve cacheable prefixes',
    );

    const docs = [
      read('README.md'),
      read('docs/PROJECT.md'),
      read('docs/MEMORY.md'),
      caching,
      read('CHANGELOG.md'),
    ].join('\n');

    // Every line that mentions the mandate/feature must not carry a forbidden claim.
    const featureLines = docs
      .split('\n')
      .filter((l) => /PROJECT_IMPORTANT|mandate/i.test(l));
    for (const line of featureLines) {
      expect(line).not.toMatch(/system role/i);
      expect(line).not.toMatch(/provider[- ]cache hit|guaranteed cache hit|cache hit guaranteed/i);
      expect(line).not.toMatch(/runtime[- ]equivalent|equivalent runtime/i);
    }
  });
});
