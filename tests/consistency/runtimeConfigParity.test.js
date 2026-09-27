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
      readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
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
      readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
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

  // TASK-222 (C30): the shipped template must mirror every codeIntel key the
  // code default carries — including the embedding/analogy/cochange/summaries/
  // graph blocks and retriever.weights.vector added this cycle.
  it('every codeIntel key in the code default exists in the shipped template with the same value', () => {
    const shipped = JSON.parse(
      readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
    );
    const defaults = buildDefaultRuntimeConfig();

    const leafPaths = [];
    (function walk(node, path) {
      if (node && typeof node === 'object' && !Array.isArray(node)) {
        for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
      } else {
        leafPaths.push(path);
      }
    })(defaults.codeIntel ?? {}, ['codeIntel']);

    expect(leafPaths.length).toBeGreaterThan(0);
    for (const path of leafPaths) {
      const at = (obj) => path.reduce((acc, key) => acc?.[key], obj);
      expect(at(shipped), `${path.join('.')} drifted from code default`).toEqual(at(defaults));
    }

    // Spot-check the C30 additions explicitly.
    expect(shipped.codeIntel.embedding).toEqual({ provider: 'hashed', dimensions: 256 });
    expect(shipped.codeIntel.graph).toEqual({ enabled: true, store: 'json' });
    expect(shipped.codeIntel.retriever.weights.vector).toBe(0.6);
  });

  // C52 TASK-001: the shipped template must carry the new additive blocks
  // (decisionPlane / continuity / learning.candidates+overlays / experiments)
  // deep-equal to the code defaults — same drift class as BUG-C21-17.
  it('shipped template carries the C52 blocks identical to the code defaults', () => {
    const shipped = JSON.parse(
      readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
    );
    const defaults = buildDefaultRuntimeConfig();

    // toEqual on two undefined subtrees passes vacuously — pin presence first.
    expect(defaults.decisionPlane?.stage).toBe('default');
    expect(shipped.decisionPlane).toEqual(defaults.decisionPlane);
    expect(shipped.continuity).toEqual(defaults.continuity);
    expect(shipped.experiments).toEqual(defaults.experiments);
    expect(shipped.learning.candidates).toEqual(defaults.learning.candidates);
    expect(shipped.learning.overlays).toEqual(defaults.learning.overlays);
  });
  // TASK-C85-016 (BL-016), case 8: the shipped template must carry the
  // crossCheck block identical to the code default — same drift class as
  // BUG-C21-17. The maintainer-level override schema ships ON with empty
  // bounded maps; drift here would silently drop or smuggle depth bounds.
  it('shipped template carries the crossCheck block identical to the code default', () => {
    const shipped = JSON.parse(
      readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
    );
    const defaults = buildDefaultRuntimeConfig();

    expect(defaults.crossCheck).toBeDefined();
    expect(defaults.crossCheck.enabled).toBe(true);
    expect(shipped.crossCheck).toEqual(defaults.crossCheck);
  });
});

