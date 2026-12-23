import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Written by scripts/e2e/uve-migration.mjs: a real 5.0.15 installation, moved with `ukit update`, next to a fresh installation.
const r = JSON.parse(readFileSync(new URL('../../docs/release/evidence/uve-migration.json', import.meta.url), 'utf8'));

describe('a project from before UVE', () => {
  it('UVE:449 starts without the engine and gets the packaged one from an ordinary update', () => {
    expect(r.from).toBe('5.0.15');
    expect(r.before.version).toBe('5.0.15');
    expect(r.before.engine).toMatchObject({ plan: false, files: 0 });
    expect(r.before.callers.length).toBeGreaterThan(20);
    expect(r.after.version).toBe(r.to);
    expect(r.after.engine.matches).toBe(true);
  });
  it('UVE:449 every caller is the file of a fresh installation and none keeps its old content', () => {
    expect(r.after.callers.length).toBeGreaterThanOrEqual(r.before.callers.length);
    expect(r.after.callers).toEqual(expect.arrayContaining(['.claude/ukit/index/verify-context.mjs', '.claude/ukit/runtime/hook-chain-runner.mjs', '.omp/hooks/pre/ukit-bridge.js', 'AGENTS.md', 'CLAUDE.md']));
    expect(r.callersKeptFromOldVersion).toEqual([]);
    expect(r.callersThatDifferFromFresh).toEqual([]);
    expect(r.callersRemoved).toEqual([]);
    // The project's own documents keep their text on an update.
    expect(r.otherDifferences.every((f) => f.startsWith('docs/'))).toBe(true);
  });
  it('UVE:449 a changed file is verified through the engine by the runner and by the advice after an edit', () => {
    expect(r.run).toMatchObject({ verdict: 'PASS', uve: true, passed: 2, changed: ['src/a.js'] });
    expect(r.run.reasons['tests/a.test.js']).toContain('src/a.js');
    expect(r.verifyContext.exit).toBe(0);
    expect(r.verifyContext.text).toMatch(/reasons: .*uve:native-impact/);
  });
});
