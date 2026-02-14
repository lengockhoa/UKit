import { describe, it, expect } from 'vitest';
import { detectProviders } from '../../src/context/detectProviders.js';

describe('detectProviders', () => {
  it('returns unic as always supported', async () => {
    const result = await detectProviders();
    expect(result.providers.unic.supported).toBe(true);
    expect(result.allSupported).toBe(true);
  });
});
