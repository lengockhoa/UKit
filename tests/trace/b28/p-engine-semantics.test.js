// @test-size small
// audit-F required change #1: the producer engine is never mislabelled — an explicit UKIT_HOST/UKIT_HARNESS wins
// first, CODEX_HOME alone is NOT a codex marker (a shell profile exports it everywhere), curated detectHost-
// equivalent markers decide the rest, ambiguity resolves 'unknown'; records without a producer get the neutral
// label. Cases: 9 (direct import of the real template evidence.mjs — it IS the product module).
import { describe, expect, it } from 'vitest';
import { engineOf, producerOf, producerLabel } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

describe('engineOf matches detectHost semantics (audit-F #1)', () => {
  it('OMP_SESSION_ID together with CODEX_HOME resolves omp, never codex', () => {
    expect(engineOf({ OMP_SESSION_ID: 'x', CODEX_HOME: '/u/.codex' })).toBe('omp');
  });
  it('an explicit UKIT_HARNESS=omp wins over CODEX_HOME', () => {
    expect(engineOf({ UKIT_HARNESS: 'omp', CODEX_HOME: '/u/.codex' })).toBe('omp');
  });
  it('an explicit UKIT_HOST=claude-code wins over any markers', () => {
    expect(engineOf({ UKIT_HOST: 'claude-code', OMP_SESSION_ID: 'x', CODEX_SANDBOX: '1' })).toBe('claude-code');
  });
  it('CODEX_HOME alone is unknown: it is not a codex marker', () => {
    expect(engineOf({ CODEX_HOME: '/u/.codex' })).toBe('unknown');
  });
  it('curated codex markers (CODEX_SANDBOX) still resolve codex', () => {
    expect(engineOf({ CODEX_SANDBOX: '1' })).toBe('codex');
  });
  it('markers from two engine sets are ambiguous and resolve unknown', () => {
    expect(engineOf({ CLAUDECODE: '1', OMP_SESSION_ID: 'x' })).toBe('unknown');
  });
  it('an explicit but unknown engine value resolves unknown, never a guess', () => {
    expect(engineOf({ UKIT_HARNESS: 'someshell', OMP_SESSION_ID: 'x' })).toBe('unknown');
  });
  it('producerOf stamps the engine, a 12-hex session digest (never the raw key) and the held generation', () => {
    const p = producerOf({ sessionKey: 'sess-abc', controllerGeneration: 2, command: 'node test.js', env: {} });
    expect(p.engine).toBe('unknown'); // the explicitly passed empty env, not the ambient one
    expect(p.session).toMatch(/^[0-9a-f]{12}$/);
    expect(p.session).not.toBe('sess-abc');
    expect(p.generation).toBe(2);
    expect(p.command).toBe('node test.js');
    expect(producerOf({ sessionKey: 'k', controllerGeneration: null }).generation).toBeUndefined();
  });
  it('producerLabel: records without a producer read as current-version unknown, never a version guess', () => {
    expect(producerLabel({})).toBe('unknown (no producer recorded)');
    expect(producerLabel({ producer: { engine: 'unknown' } })).toBe('unknown (no producer recorded)');
    expect(producerLabel({ producer: { engine: 'omp' } })).toBe('omp');
  });
});
