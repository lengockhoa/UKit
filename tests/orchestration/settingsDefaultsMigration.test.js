// One-time, provenance-guarded migration of shipped settings.json defaults:
// v1 sonnet/high -> opus/medium, v2 opus/medium -> sonnet/medium (main = Tier 2).
import { describe, expect, it } from 'vitest';
import {
  mergeSettingsJson,
  settingsDefaultsMigrationKeys,
  SETTINGS_DEFAULTS_MIGRATION_ID,
  SETTINGS_DEFAULTS_MIGRATION_V1_ID,
} from '../../src/core/diffPlan.js';

const rendered = JSON.stringify({ model: 'sonnet', effortLevel: 'medium', alwaysThinkingEnabled: true });
const parse = (t) => JSON.parse(t);
const v1 = { migrateDefaults: true, migrationMarker: SETTINGS_DEFAULTS_MIGRATION_V1_ID };
const run = (existing, options) => parse(mergeSettingsJson(JSON.stringify(existing), rendered, options));

describe('settings defaults migration (v2)', () => {
  it('uses the v2 marker id', () => {
    expect(SETTINGS_DEFAULTS_MIGRATION_ID).toBe('orchestrator-sonnet-v2');
  });

  it('v1-marked opus/medium -> sonnet', () => {
    const existing = JSON.stringify({ model: 'opus', effortLevel: 'medium', custom: 1 });
    expect(settingsDefaultsMigrationKeys(existing, rendered, v1)).toEqual(['model']);
    expect(run({ model: 'opus', effortLevel: 'medium', custom: 1 }, v1)).toMatchObject({ model: 'sonnet', effortLevel: 'medium', custom: 1 });
  });

  it('v1-marked opus/high (user changed effort) is untouched', () => {
    expect(run({ model: 'opus', effortLevel: 'high' }, v1)).toMatchObject({ model: 'opus', effortLevel: 'high' });
  });

  it('v1-marked custom model is untouched', () => {
    expect(run({ model: 'haiku', effortLevel: 'medium' }, v1)).toMatchObject({ model: 'haiku', effortLevel: 'medium' });
  });

  it('opus/medium without any provenance is untouched', () => {
    expect(run({ model: 'opus', effortLevel: 'medium' }, { migrateDefaults: true })).toMatchObject({ model: 'opus' });
    expect(run({ model: 'opus', effortLevel: 'medium' }, { migrateDefaults: true, migrationMarker: 'unknown-marker' })).toMatchObject({ model: 'opus' });
  });

  it('no marker + legacy sonnet/high -> sonnet/medium', () => {
    expect(run({ model: 'sonnet', effortLevel: 'high' }, { migrateDefaults: true })).toMatchObject({ model: 'sonnet', effortLevel: 'medium' });
  });

  it('no marker + legacy mixed keeps the custom key', () => {
    expect(run({ model: 'sonnet', effortLevel: 'low' }, { migrateDefaults: true })).toMatchObject({ model: 'sonnet', effortLevel: 'low' });
  });

  it('v2 already run -> untouched', () => {
    const options = { migrateDefaults: true, migrationMarker: SETTINGS_DEFAULTS_MIGRATION_ID };
    expect(run({ model: 'opus', effortLevel: 'medium' }, options)).toMatchObject({ model: 'opus', effortLevel: 'medium' });
    expect(run({ model: 'sonnet', effortLevel: 'high' }, options)).toMatchObject({ model: 'sonnet', effortLevel: 'high' });
  });

  it('recorded shipped-defaults provenance proves a match', () => {
    const options = { migrateDefaults: true, migrationMarker: 'x', shippedDefaults: { model: 'opus', effortLevel: 'medium' } };
    expect(run({ model: 'opus', effortLevel: 'medium' }, options)).toMatchObject({ model: 'sonnet' });
    expect(run({ model: 'opus', effortLevel: 'low' }, options)).toMatchObject({ model: 'opus', effortLevel: 'low' });
  });

  it('is a no-op unless migration is pending', () => {
    expect(run({ model: 'sonnet', effortLevel: 'high' })).toMatchObject({ model: 'sonnet', effortLevel: 'high' });
    expect(run({ model: 'opus', effortLevel: 'medium' }, { migrateDefaults: false, migrationMarker: SETTINGS_DEFAULTS_MIGRATION_V1_ID })).toMatchObject({ model: 'opus' });
  });
});
