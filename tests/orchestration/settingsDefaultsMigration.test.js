// One-time, provenance-guarded migration of shipped settings.json defaults:
// v1 sonnet/high -> opus/medium, v2 opus/medium -> sonnet/medium, v3 sonnet/medium -> opus/medium
// (owner direction: main = Tier 3 orchestrator that hands coding lanes to Tier 2 workers).
import { describe, expect, it } from 'vitest';
import {
  mergeSettingsJson,
  settingsDefaultsMigrationKeys,
  SETTINGS_DEFAULTS_MIGRATION_ID,
  SETTINGS_DEFAULTS_MIGRATION_V1_ID,
  SETTINGS_DEFAULTS_MIGRATION_V2_ID,
} from '../../src/core/diffPlan.js';

const rendered = JSON.stringify({ model: 'opus', effortLevel: 'medium', alwaysThinkingEnabled: true });
const parse = (t) => JSON.parse(t);
const v1 = { migrateDefaults: true, migrationMarker: SETTINGS_DEFAULTS_MIGRATION_V1_ID };
const v2 = { migrateDefaults: true, migrationMarker: SETTINGS_DEFAULTS_MIGRATION_V2_ID };
const run = (existing, options) => parse(mergeSettingsJson(JSON.stringify(existing), rendered, options));

describe('settings defaults migration (v3: opus main)', () => {
  it('uses the v3 marker id and keeps the v2 id for provenance', () => {
    expect(SETTINGS_DEFAULTS_MIGRATION_ID).toBe('orchestrator-opus-v3');
    expect(SETTINGS_DEFAULTS_MIGRATION_V2_ID).toBe('orchestrator-sonnet-v2');
  });

  it('v2-marked sonnet/medium (the shipped v2 default) -> opus, other keys kept', () => {
    const existing = JSON.stringify({ model: 'sonnet', effortLevel: 'medium', custom: 1 });
    expect(settingsDefaultsMigrationKeys(existing, rendered, v2)).toEqual(['model']);
    expect(run({ model: 'sonnet', effortLevel: 'medium', custom: 1 }, v2)).toMatchObject({ model: 'opus', effortLevel: 'medium', custom: 1 });
  });

  it('v2-marked sonnet/high (user changed effort) is untouched', () => {
    expect(run({ model: 'sonnet', effortLevel: 'high' }, v2)).toMatchObject({ model: 'sonnet', effortLevel: 'high' });
  });

  it('v2-marked custom model is untouched', () => {
    expect(run({ model: 'haiku', effortLevel: 'medium' }, v2)).toMatchObject({ model: 'haiku', effortLevel: 'medium' });
  });

  it('v1-marked opus/medium already equals the new default: nothing to migrate', () => {
    expect(settingsDefaultsMigrationKeys(JSON.stringify({ model: 'opus', effortLevel: 'medium' }), rendered, v1)).toEqual([]);
    expect(run({ model: 'opus', effortLevel: 'medium' }, v1)).toMatchObject({ model: 'opus', effortLevel: 'medium' });
  });

  it('sonnet/medium without any provenance is untouched', () => {
    expect(run({ model: 'sonnet', effortLevel: 'medium' }, { migrateDefaults: true, migrationMarker: 'unknown-marker' })).toMatchObject({ model: 'sonnet' });
  });

  it('no marker + legacy sonnet/high -> opus/medium', () => {
    expect(run({ model: 'sonnet', effortLevel: 'high' }, { migrateDefaults: true })).toMatchObject({ model: 'opus', effortLevel: 'medium' });
  });

  it('no marker + sonnet/medium (pre-marker install): only the legacy-shipped model key moves to opus', () => {
    expect(run({ model: 'sonnet', effortLevel: 'medium', statusLine: { type: 'x' } }, { migrateDefaults: true, migrationMarker: null }))
      .toMatchObject({ model: 'opus', effortLevel: 'medium', statusLine: { type: 'x' } });
  });

  it('no marker + legacy mixed migrates only the shipped key', () => {
    expect(run({ model: 'sonnet', effortLevel: 'low' }, { migrateDefaults: true })).toMatchObject({ model: 'opus', effortLevel: 'low' });
  });

  it('v3 already run -> untouched (a later switch back to sonnet is the user\'s choice)', () => {
    const options = { migrateDefaults: true, migrationMarker: SETTINGS_DEFAULTS_MIGRATION_ID };
    expect(run({ model: 'sonnet', effortLevel: 'medium' }, options)).toMatchObject({ model: 'sonnet', effortLevel: 'medium' });
  });

  it('recorded shipped-defaults provenance proves a match', () => {
    const options = { migrateDefaults: true, migrationMarker: 'x', shippedDefaults: { model: 'sonnet', effortLevel: 'medium' } };
    expect(run({ model: 'sonnet', effortLevel: 'medium' }, options)).toMatchObject({ model: 'opus' });
    expect(run({ model: 'sonnet', effortLevel: 'low' }, options)).toMatchObject({ model: 'sonnet', effortLevel: 'low' });
  });

  it('is a no-op unless migration is pending', () => {
    expect(run({ model: 'sonnet', effortLevel: 'high' })).toMatchObject({ model: 'sonnet', effortLevel: 'high' });
    expect(run({ model: 'sonnet', effortLevel: 'medium' }, { migrateDefaults: false, migrationMarker: SETTINGS_DEFAULTS_MIGRATION_V2_ID })).toMatchObject({ model: 'sonnet' });
  });
});
