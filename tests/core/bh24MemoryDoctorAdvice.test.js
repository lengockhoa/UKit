import { describe, expect, it } from 'vitest';

import { damagedLegacyRemedy } from '../../src/cli/commands/doctor.js';

describe('doctor advice for a damaged legacy memory file', () => {
  const on = { memoryV2: { writer: { stage: 'default' } } };

  it('says a repaired file is picked up only when a migration can run', () => {
    expect(damagedLegacyRemedy({ config: on })).toContain('picked up by the next `ukit memory list`');
    for (const config of [
      { memoryV2: { ...on.memoryV2, enabled: false } },
      { memoryV2: { ...on.memoryV2, autoMigrate: false } },
      { memoryV2: { ...on.memoryV2, killSwitch: true } },
    ]) expect(damagedLegacyRemedy({ config })).toBe('repair or move the file');
  });

  it('tells how to recreate a user.json that was moved away', () => {
    expect(damagedLegacyRemedy({ config: on, userFileDamaged: true })).toContain('`ukit install`');
  });
});
