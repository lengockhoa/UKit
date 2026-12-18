import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as srcTier from '../../src/index/tierSelection.js';
import * as canonTier from '../../template_project/.claude/ukit/index/tier-selection.mjs';
import * as srcAccept from '../../src/decision/accept.js';
import * as canonAccept from '../../template_project/.claude/ukit/index/decision-accept.mjs';

// A src twin and the shipped template module must behave identically for supported AND failing input:
// same values, same error shapes, same (absent) side effects.
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w34-twin-')); roots.push(d); return d; };
const NOW = Date.parse('2026-12-01T00:00:00Z');
const writeMap = (root, doc) => {
  const f = path.join(root, canonTier.TIER_MAP_PATH_REL);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof doc === 'string' ? doc : JSON.stringify(doc));
};

describe('src twin and shipped module parity on failing input', () => {
  // V5-13 #283
  // V5-13 #263
  it('corrupt, stale, future and foreign tier maps load as null through both, a valid one loads identically', async () => {
    const cases = [
      '{ not json',
      { version: 2, decision: 'promote', derivedAt: '2026-12-01T00:00:00Z' },
      { version: 1, decision: 'maybe', derivedAt: '2026-12-01T00:00:00Z' },
      { version: 1, decision: 'hold', derivedAt: '2026-11-01T00:00:00Z' },
      { version: 1, decision: 'hold', derivedAt: '2027-01-01T00:00:00Z' },
    ];
    for (const doc of cases) {
      const root = tmp();
      writeMap(root, doc);
      const a = await srcTier.loadTierMap(root, { now: () => NOW });
      const b = await canonTier.loadTierMap(root, { now: () => NOW });
      expect(a, JSON.stringify(doc)).toBeNull();
      expect(b).toBeNull();
    }
    const root = tmp();
    writeMap(root, { version: 1, decision: 'promote', derivedAt: '2026-11-30T12:00:00Z', byMode: { fix: 'code', ask: 'claude-opus-4' }, joinedRoutes: 40, agreement: 0.9 });
    const a = await srcTier.loadTierMap(root, { now: () => NOW });
    expect(a).toEqual(await canonTier.loadTierMap(root, { now: () => NOW }));
    expect(a.byMode).toEqual({ fix: 'code' }); // a model id never leaks through either
  });

  // V5-13 #283
  it('a failing write reports the same error shape through both and leaves no temp file behind', async () => {
    const root = tmp();
    // the target directory is a file: mkdir fails for both
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache'), 'not a dir');
    const a = await srcTier.writeTierMap(root, { version: 1 });
    const b = await canonTier.writeTierMap(root, { version: 1 });
    expect(a.written).toBe(false);
    expect(a).toEqual(b);
    expect(a.error).toMatch(/EEXIST|ENOTDIR/);
    expect(fs.readdirSync(path.join(root, '.ukit', 'storage'))).toEqual(['cache']);
  });

  // V5-13 #283
  it('accept-policy resolution gives identical results for malformed and valid config through both', () => {
    const inputs = [[null, 'off'], [{}, 'canary'], [{ decisionPlane: { accept: 'yes' } }, 'default'], [{ decisionPlane: { accept: { enabled: true, confidenceThreshold: 7, equivalenceMargin: 0.9, preferences: ['x'] } } }, 'canary'], [{ decisionPlane: { enabled: false, accept: { enabled: true } } }, 'default'], [{ decisionPlane: { accept: { enabled: true, confidenceThreshold: 0.9 } } }, 'default']];
    const outs = inputs.map(([c, s]) => srcAccept.resolveAcceptPolicy(c, s));
    expect(outs).toEqual(inputs.map(([c, s]) => canonAccept.resolveAcceptPolicy(c, s)));
    expect(new Set(outs.map((o) => JSON.stringify(o))).size).toBeGreaterThan(1); // inputs actually exercise different branches
    const eq = srcAccept.detectEquivalence({ probabilities: { a: 0.5, b: 0.48 }, candidates: ['a', 'b'] });
    expect(eq).toEqual(canonAccept.detectEquivalence({ probabilities: { a: 0.5, b: 0.48 }, candidates: ['a', 'b'] }));
  });
});
