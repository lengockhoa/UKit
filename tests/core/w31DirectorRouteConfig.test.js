// Wave 3 (N=1): V5-05 Director binding and route configuration validation (config.json is the normal entry on
// Claude Code, Codex and omp: `ukit doctor`/loader validate it, `ukit update` merges it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig, resolveDirector, inspectRuntimeConfig, loadRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';
import { resolveWorkerRoute } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w31-cfg-')); dirs.push(d); return d; };
const withRf = (rf) => { const c = buildDefaultRuntimeConfig(); c.orchestration.routeFallback = rf; return c; };
const errs = (rf) => validateRuntimeConfig(withRf(rf)).errors.filter((e) => e.includes('routeFallback'));
const template = () => fs.readFileSync(path.join(root, 'template_project/ukit/storage/config.json'), 'utf8').replace('{{ukit.version}}', '9.9.9');
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

describe('Director engine and default model', () => {
  // V5-05 #57
  it('falls back to the default Director exactly when the engine is unsupported, never on a model change', () => {
    expect(resolveDirector({ orchestration: { director: { engine: 'gemini', model: 'x' } } })).toEqual({ engine: 'claude-code', model: null });
    expect(resolveDirector({ orchestration: { director: 'codex' } })).toEqual({ engine: 'claude-code', model: null });
    expect(resolveDirector({ orchestration: { director: { engine: 'codex', model: '  ' } } })).toEqual({ engine: 'codex', model: null });
    expect(resolveDirector({ orchestration: { director: { engine: 'omp', model: 'm-1' } } })).toEqual({ engine: 'omp', model: 'm-1' });
  });
  // V5-05 #58
  it('keeps supported inputs and reports unsupported ones as errors instead of silently accepting them', () => {
    for (const engine of ['claude-code', 'codex', 'omp']) {
      const c = buildDefaultRuntimeConfig(); c.orchestration.director = { engine, model: null };
      expect(validateRuntimeConfig(c).valid).toBe(true);
    }
    const bad = buildDefaultRuntimeConfig(); bad.orchestration.director = { engine: 'codex', model: 42 };
    expect(validateRuntimeConfig(bad).errors).toContain('orchestration.director.model must be null (host default) or a non-empty string.');
  });
});

describe('orchestration.routeFallback validation', () => {
  // V5-05 #123
  it('validates route classes, reasons, provider references and substitute eligibility', () => {
    expect(errs({ unavailable: { code: 'quota', smart: false }, prohibited: ['lite', 'claude-opus-5', 'unic-code', 'slow'], substitute: { code: 'smart' } })).toEqual([]);
    expect(errs({ unavailable: { mega: 'quota' } })[0]).toMatch(/unavailable\.mega is not a worker tier/);
    expect(errs({ unavailable: { code: 'busy' } })[0]).toMatch(/unavailable\.code must be false or one of/);
    expect(errs({ prohibited: ['claude-opsu-5'] })[0]).toMatch(/does not reference a configured tier, model id or omp role/);
    expect(errs({ prohibited: 'smart' })[0]).toMatch(/prohibited must be an array/);
    expect(errs({ substitute: { code: 'code' } })[0]).toMatch(/different worker tier/);
    expect(errs({ substitute: { code: 'vision' } })[0]).toMatch(/different worker tier/);
    expect(errs([])).toEqual(['orchestration.routeFallback must be an object.']);
  });
  // V5-05 #322
  it('an invalid route written to config.json is reported by the doctor path and the loader keeps defaults', async () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true });
    const c = buildDefaultRuntimeConfig();
    c.orchestration.routeFallback = { prohibited: ['smrat'] };
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify(c));
    const insp = await inspectRuntimeConfig(dir, { homeDir: dir });
    expect(insp.valid).toBe(false);
    expect(insp.errors.join(' ')).toMatch(/routeFallback\.prohibited entry "smrat"/);
    const loaded = await quiet(() => loadRuntimeConfig(dir, { homeDir: dir }));
    expect(loaded.orchestration.routeFallback).toBeUndefined();
  });
  // V5-05 #324
  it('an invalid route never corrupts stored valid settings on update and never makes a prohibited worker eligible', () => {
    const stored = JSON.parse(template());
    stored.version = '9.9.8';
    stored.orchestration.routeFallback = { prohibited: ['smart'], unavailable: { code: 'quota' } };
    const valid = mergeRuntimeConfigText(JSON.stringify(stored), template());
    expect(JSON.parse(valid.text).orchestration.routeFallback).toEqual({ prohibited: ['smart'], unavailable: { code: 'quota' } });
    const broken = { ...stored, orchestration: { ...stored.orchestration, routeFallback: { prohibited: ['smart'], unavailable: { code: 'quota', huge: 'quota' } } } };
    const text = JSON.stringify(broken, null, 2);
    const out = mergeRuntimeConfigText(text, template());
    expect(out).toMatchObject({ text, changed: false });
    expect(out.report.fallback).toMatch(/merged-config-invalid.*routeFallback\.unavailable\.huge/);
    // the worker decision on the raw (hook-read) value still refuses the prohibited tier
    const r = resolveWorkerRoute({ config: broken, tier: 'code' });
    expect(r.tier).toBe('lite');
    expect(r.fallback.skipped).toContainEqual({ tier: 'smart', reason: 'prohibited' });
  });
  // V5-05 #86
  it('an owner route fallback preset and Director override survive a template merge unchanged', () => {
    const stored = JSON.parse(template());
    stored.version = '9.9.8';
    stored.orchestration.director = { engine: 'codex', model: 'gpt-x' };
    stored.orchestration.routeFallback = { substitute: { code: 'lite' }, prohibited: ['claude-opus-5'] };
    stored.orchestration.maxConcurrentSubagents = 3;
    const out = JSON.parse(mergeRuntimeConfigText(JSON.stringify(stored), template()).text);
    expect(out.version).toBe('9.9.9');
    expect(out.orchestration.director).toEqual({ engine: 'codex', model: 'gpt-x' });
    expect(out.orchestration.routeFallback).toEqual({ substitute: { code: 'lite' }, prohibited: ['claude-opus-5'] });
    expect(out.orchestration.maxConcurrentSubagents).toBe(3);
  });
});
