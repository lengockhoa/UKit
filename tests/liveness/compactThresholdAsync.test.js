import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// TASK-066 — BUG-C22-01 (R1): compact-threshold.mjs ran synchronous fs
// (readContextCapacityRecord → readFileSync, execution-ledger isDirectRun →
// realpathSync) inside the armed hardcap-gate deadline. A stalled mount parks the
// event loop so the unref'd deadline can never fire. The fix converted the fs
// chain to async; every caller MUST await — a sync call now yields a Promise and
// the gate computes `hard cap undefined`, bricking every Bash/Edit/Write
// (observed live this cycle). These assertions lock the async contract in.

const RUNTIME = path.resolve('.claude/ukit/runtime/compact-threshold.mjs');
const RUNTIME_TEMPLATE = path.resolve('template_project/.claude/ukit/runtime/compact-threshold.mjs');
const GATE = path.resolve('.claude/ukit/runtime/context-hardcap-core.mjs');
const GATE_TEMPLATE = path.resolve('template_project/.claude/ukit/runtime/context-hardcap-core.mjs');
const LEDGER = path.resolve('.claude/ukit/runtime/execution-ledger.mjs');
const LEDGER_TEMPLATE = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');

const ASYNC_EXPORTS = [
  'readContextCapacityRecord',
  'resolveCompactCapacity',
  'buildCompactThresholds',
  'isHardCapExceeded',
  'resetCompactPressureState',
  'buildCompactPressureState',
  'resolveCompactPhase',
  'registerPromptPressure',
  'registerOutputPressure',
  'registerThresholdCompactPlan',
  'buildThresholdCompactPlan',
];

for (const [label, modPath] of [['installed', RUNTIME], ['template', RUNTIME_TEMPLATE]]) {
  describe(`BUG-C22-01 async fs contract (${label} compact-threshold)`, () => {
    it('every converted export is an AsyncFunction', async () => {
      const mod = await import(pathToFileURL(modPath).href);
      for (const name of ASYNC_EXPORTS) {
        expect(typeof mod[name], name).toBe('function');
        expect(mod[name].constructor.name, name).toBe('AsyncFunction');
      }
    });

    it('buildCompactThresholds resolves real thresholds from a bare projectRoot', async () => {
      const mod = await import(pathToFileURL(modPath).href);
      const thresholds = await mod.buildCompactThresholds({ projectRoot: '/nonexistent-c22-test-root' });
      expect(thresholds.hardCapTokens).toBeGreaterThan(0);
      expect(thresholds.softThreshold).toBeGreaterThan(0);
    });
  });
}

describe('BUG-C22-01 gate callers await the async API', () => {
  for (const [label, gatePath] of [['installed', GATE], ['template', GATE_TEMPLATE]]) {
    it(`${label} context-hardcap-gate awaits every buildCompact* call`, () => {
      const src = fs.readFileSync(gatePath, 'utf8');
      // A stale sync call is exactly the bricking regression — there must be none.
      const callLines = src.split('\n').filter((line) => /mod\.buildCompact\w+\(/.test(line));
      const awaited = callLines.filter((line) => /await\s+mod\.buildCompact\w+\(/.test(line));
      expect(callLines.length).toBeGreaterThanOrEqual(3);
      expect(callLines.filter((line) => !/await\s+mod\.buildCompact/.test(line))).toEqual([]);
      expect(awaited.length).toBe(callLines.length);
    });
  }

  it('execution-ledger skips realpathSync for non-matching importers (both copies)', () => {
    for (const ledgerPath of [LEDGER, LEDGER_TEMPLATE]) {
      const src = fs.readFileSync(ledgerPath, 'utf8');
      const fn = src.slice(src.indexOf('function isDirectRun'));
      const guard = fn.indexOf('path.basename(selfPath) !== path.basename(resolved)');
      const realpath = fn.indexOf('realpathSync(');
      expect(guard).toBeGreaterThan(-1);
      expect(realpath).toBeGreaterThan(-1);
      expect(guard).toBeLessThan(realpath);
    }
  });

  it('importing execution-ledger from an unrelated argv exits promptly (no realpath stall)', () => {
    // argv[1] is this test script — basename mismatch → isDirectRun() must not touch fs.
    const res = spawnSync(process.execPath, [
      '--input-type=module', '-e',
      `await import(${JSON.stringify(pathToFileURL(LEDGER).href)});`,
    ], { encoding: 'utf8', timeout: 10_000 });
    expect(res.status).toBe(0);
  });
});
