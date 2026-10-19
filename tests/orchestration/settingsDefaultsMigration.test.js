// One-time, ownership-proven migration of the old shipped settings.json defaults
// (model sonnet / effortLevel high) to the orchestrator defaults (opus / medium).
import { describe, expect, it } from 'vitest';
import { mergeSettingsJson, settingsDefaultsMigrationKeys } from '../../src/core/diffPlan.js';

const rendered = JSON.stringify({ model: 'opus', effortLevel: 'medium', alwaysThinkingEnabled: true });
const parse = (t) => JSON.parse(t);

describe('settings defaults migration', () => {
  it('migrates only keys still equal to the old shipped default when pending', () => {
    const existing = JSON.stringify({ model: 'sonnet', effortLevel: 'high', custom: 1 });
    expect(settingsDefaultsMigrationKeys(existing, rendered)).toEqual(['model', 'effortLevel']);
    expect(parse(mergeSettingsJson(existing, rendered, { migrateDefaults: true }))).toMatchObject({ model: 'opus', effortLevel: 'medium', custom: 1 });
  });

  it('preserves deliberate overrides (value differs from the old default)', () => {
    const existing = JSON.stringify({ model: 'haiku', effortLevel: 'max' });
    expect(settingsDefaultsMigrationKeys(existing, rendered)).toEqual([]);
    expect(parse(mergeSettingsJson(existing, rendered, { migrateDefaults: true }))).toMatchObject({ model: 'haiku', effortLevel: 'max' });
  });

  it('is a no-op unless migration is pending (already ran / untracked file)', () => {
    const existing = JSON.stringify({ model: 'sonnet', effortLevel: 'high' });
    expect(parse(mergeSettingsJson(existing, rendered))).toMatchObject({ model: 'sonnet', effortLevel: 'high' });
    expect(parse(mergeSettingsJson(existing, rendered, { migrateDefaults: false }))).toMatchObject({ model: 'sonnet', effortLevel: 'high' });
  });

  it('mixed: migrates the default key, keeps the custom one', () => {
    const existing = JSON.stringify({ model: 'sonnet', effortLevel: 'low' });
    expect(parse(mergeSettingsJson(existing, rendered, { migrateDefaults: true }))).toMatchObject({ model: 'opus', effortLevel: 'low' });
  });
});
