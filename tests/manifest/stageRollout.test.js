import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

// C48 TASK-004 — stage-key shadow rollout. The shipped config is the rollout lever:
// routing.rigor / routing.fastPath / routing.escalation flip off -> shadow while
// routing.routeSchema stays off and the code floor (buildDefaultRuntimeConfig) stays
// off, so deleting the key is a free rollback (SPEC §14). This file pins the shipped
// state so a later stage change is a deliberate, reviewed edit — not drift.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const shippedConfig = JSON.parse(
  readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
);
const installConfig = JSON.parse(
  readFileSync(resolve(repoRoot, '.ukit/storage/config.json'), 'utf8'),
);

const SHADOW_KEYS = ['rigor', 'fastPath', 'escalation'];

describe('stage-key shadow rollout (C48 TASK-004)', () => {
  // case 1
  it('ships rigor/fastPath/escalation at "shadow" with routeSchema still "off"', () => {
    for (const key of SHADOW_KEYS) {
      expect(shippedConfig.routing?.[key]?.stage).toBe('shadow');
    }
    expect(shippedConfig.routing?.routeSchema?.stage).toBe('off');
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
