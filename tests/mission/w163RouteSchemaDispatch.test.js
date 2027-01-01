// @test-size medium
// V5-05 wave 16 (N=3): route schema at persistence (validateRuntimeConfig / update merge) and at dispatch (installed hook and
// Codex CLI), plus serialized concurrent access to one file across the three adapter stamps.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';
import { fs, path, installBase, removeTmp, project } from './w81InstalledPathHarness.js';

beforeAll(installBase);
afterAll(removeTmp);
const withRf = (rf) => buildDefaultRuntimeConfig({ orchestration: { routeFallback: rf } });

describe('route schema at persistence', () => {
  // V5-05 #131
  it('an invalid fallback tier, reason or substitute is rejected before it can be persisted by the update merge', () => {
    for (const [rf, re] of [
      [{ unavailable: { turbo: 'quota' } }, /unavailable\.turbo is not a worker tier/],
      [{ unavailable: { code: 'moody' } }, /unavailable\.code must be false or one of/],
      [{ prohibited: ['nonexistent-model'] }, /prohibited entry "nonexistent-model"/],
      [{ substitute: { code: 'code' } }, /substitute\.code must map a worker tier to a different worker tier/],
    ]) {
      expect(validateRuntimeConfig(withRf(rf)).errors.join(' ')).toMatch(re);
      const existing = JSON.stringify({ orchestration: { routeFallback: rf } });
      const m = mergeRuntimeConfigText(existing, `${JSON.stringify(buildDefaultRuntimeConfig())}\n`);
      expect(m.changed).toBe(false);
      expect(m.text).toBe(existing); // the user file is left untouched, not silently rewritten
      expect(m.report.fallback).toMatch(/merged-config-invalid/);
    }
  });

  // V5-05 #131
  it('a valid fallback config persists through the merge unchanged', () => {
    const rf = { unavailable: { code: 'capacity' }, prohibited: ['lite'], substitute: { code: 'smart' } };
    expect(validateRuntimeConfig(withRf(rf)).valid).toBe(true);
    const m = mergeRuntimeConfigText(JSON.stringify({ orchestration: { routeFallback: rf } }), `${JSON.stringify(buildDefaultRuntimeConfig())}\n`);
    expect(JSON.parse(m.text).orchestration.routeFallback).toEqual(rf);
  });
});

describe('route schema at dispatch from the installed entry points', { timeout: 60000 }, () => {
  // V5-05 #140
  it('the hook and the Codex CLI both reach the same dispatch owner and record the same fallback provenance', () => {
    const p = project({ orchestration: { routeFallback: { unavailable: { code: 'quota' } } } });
    p.prompt('Add a CSV export to src/report.js.');
    expect(p.agent('h1', 'Add a CSV export to src/a.js').verdict).toBeNull();
    const c = p.cli('dispatch', 'start', 'c1', 'Add a CSV export to src/b.js');
    expect(c.code).toBe(0);
    const by = Object.fromEntries(p.dispatches().map((d) => [d.toolUseId, d]));
    expect(by.h1.routeFallback).toEqual({ from: 'code', to: 'smart', reason: 'quota' });
    expect(by.c1.routeFallback).toEqual(by.h1.routeFallback);
    expect(p.events().filter((e) => e.kind === 'dispatch').map((e) => e.engine)).toEqual(['claude', 'codex']);
  });

  // V5-05 #140
  it('a blocked route is refused at both entry points with the same recorded reason and nothing is launched', () => {
    const p = project({ orchestration: { routeFallback: { unavailable: { code: 'quota' }, prohibited: ['smart', 'lite'] } } });
    p.prompt('Add a CSV export to src/report.js.');
    const h = p.agent('h1', 'Add a CSV export to src/a.js');
    expect(h.verdict.permissionDecision).toBe('deny');
    const c = p.cli('dispatch', 'start', 'c1', 'Add a CSV export to src/b.js');
    expect(c.code).toBe(1);
    expect(c.out).toContain('REFUSED - No eligible worker route: code tier is quota');
    expect(p.dispatches().map((d) => d.routeBlocked.reason)).toEqual(['quota', 'quota']);
  });

  // V5-05 #75
  it('concurrent writes to one file from the claude, omp and codex adapters are serialized by the shared scope control', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    expect(p.agent('a1', 'Edit src/shared.js').verdict).toBeNull();
    const omp = p.hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'a2', ukit_harness: 'omp', tool_input: { description: 'x', prompt: 'Edit src/shared.js' } });
    expect(omp.verdict.permissionDecisionReason).toContain('running dispatch a1');
    const cx = p.cli('dispatch', 'start', 'a3', 'Edit src/shared.js', '--session', 's1');
    expect(cx.code).toBe(1);
    expect(cx.out).toContain('running dispatch a1');
    // a disjoint file is not blocked, and the file is free again after the owner ends
    expect(p.agent('a4', 'Edit src/other.js').verdict).toBeNull();
    p.done('a1');
    expect(p.agent('a5', 'Edit src/shared.js').verdict).toBeNull();
  });
});
