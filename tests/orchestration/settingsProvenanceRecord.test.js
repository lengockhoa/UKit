// Fresh install records settingsShippedDefaults in install.json; metadata keeps it across runs.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('settings provenance record wiring', () => {
  const read = (p) => fs.readFileSync(path.resolve(__dirname, '../../src/core', p), 'utf8');
  it('pipeline records shipped defaults on create and metadata preserves them', () => {
    const pipeline = read('runInstallPipeline.js');
    expect(pipeline).toMatch(/entry\.action === 'create'[\s\S]*settingsShippedDefaults = \{/);
    expect(pipeline).toMatch(/writeInstallMetadata\([\s\S]*?\n\s*settingsShippedDefaults,\n[\s\S]*?\}\);/);
    expect(read('metadata.js')).toMatch(/metadata\.settingsShippedDefaults = shippedDefaults/);
  });
});
