import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// BUG-C21-17: the shipped config.json drifted from buildDefaultRuntimeConfig() when
// `codex-context-budget` was added to the code default without updating the template —
// installed projects silently lacked one routed decision class. The shipped file is a
// superset on purpose (operator knobs with no code default), so parity is asserted on
// the keys the code default itself carries.

describe('shipped runtime config parity (BUG-C21-17)', () => {
  it('subagents.decisionPolicy.decisions matches the code default', () => {
    const shipped = JSON.parse(
      readFileSync(resolve(repoRoot, 'templates/ukit/storage/config.json'), 'utf8'),
    );
    const defaults = buildDefaultRuntimeConfig();

    expect(shipped?.subagents?.decisionPolicy?.decisions)
      .toEqual(defaults?.subagents?.decisionPolicy?.decisions);
    expect(shipped.subagents.decisionPolicy.decisions).toContain('codex-context-budget');
  });

  it('every array field under subagents matches the code default', () => {
    // decisions-only parity left smallTaskUseCases/keepMainModelFor/optimizeOrder
    // drifting silently — same drift class as C21-17. Guard all of them.
    const shipped = JSON.parse(
      readFileSync(resolve(repoRoot, 'templates/ukit/storage/config.json'), 'utf8'),
    );
    const defaults = buildDefaultRuntimeConfig();

    const arrayPaths = [];
    (function walk(node, path) {
      if (Array.isArray(node)) arrayPaths.push(path);
      else if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
      }
    })(defaults.subagents ?? {}, ['subagents']);

    for (const path of arrayPaths) {
      const at = (obj) => path.reduce((acc, key) => acc?.[key], obj);
      expect(at(shipped), `${path.join('.')} drifted from code default`).toEqual(at(defaults));
    }
  });
});
