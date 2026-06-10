import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.resolve(__dirname, '../../templates/ukit/storage/config.json');

describe('compact.tokenThreshold default tightened to 50,000', () => {
  it('runtimeConfig default compact.tokenThreshold is tightened', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.compact.tokenThreshold).toBeLessThan(100_000);
    expect(config.compact.tokenThreshold).toBe(50_000);
  });

  it('user-provided compact.tokenThreshold overrides default', () => {
    const userValue = 50_000;
    const config = buildDefaultRuntimeConfig({ compact: { tokenThreshold: userValue } });

    expect(config.compact.tokenThreshold).toBe(userValue);
  });

  it('template config json parses and carries new threshold', () => {
    const raw = readFileSync(TEMPLATE_PATH, 'utf8');
    const templateConfig = JSON.parse(raw);

    expect(templateConfig.compact.tokenThreshold).toBe(50_000);
  });
});
