import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

// 3.3.0 zero-config: every routing stage ships 'default' in both the shipped
// config and the code floor (buildDefaultRuntimeConfig). Rollback is still
// free: drop the key in the project config or set stage:"off" — the resolver
// treats absent/malformed as 'off'. This file pins the shipped state so a
// stage change is a deliberate, reviewed edit — not drift.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const shippedConfig = JSON.parse(
  readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
);
const installConfig = JSON.parse(
  readFileSync(resolve(repoRoot, '.ukit/storage/config.json'), 'utf8'),
);

const ROUTING_KEYS = ['routeSchema', 'rigor', 'fastPath', 'escalation'];

describe('stage-key shipped rollout (3.3.0)', () => {
  // case 1
  it('ships every routing stage key at "default"', () => {
    for (const key of ROUTING_KEYS) {
      expect(shippedConfig.routing?.[key]?.stage).toBe('default');
    }
  });

  // case 2
  it("keeps the repo's own install config routing block identical to the shipped block", () => {
    expect(installConfig.routing).toEqual(shippedConfig.routing);
  });

  // case 4
  it('passes validateRuntimeConfig with no routing.* errors', () => {
    const validation = validateRuntimeConfig(shippedConfig);

    expect(validation.errors.filter((e) => e.startsWith('routing'))).toEqual([]);
  });
});

