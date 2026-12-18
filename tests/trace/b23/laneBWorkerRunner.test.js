// @test-size medium
// Real runner (runSuite -> runWithReuseGate -> runBatch -> real vitest children, real /usr/bin/time RSS) proof for the reused-worker
// recycle contract (RSS measured by the product). 1 case, 3 real vitest child runs.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeContext, parseArgs, runSuite, timeWrapper } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const NM = path.resolve('node_modules');
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b23b-')));
  roots.push(root);
  const all = { 'package.json': '{"name":"fx","type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...files };
  for (const [rel, c] of Object.entries(all)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), c); }
  fs.symlinkSync(NM, path.join(root, 'node_modules'));
  return root;
}
const T = (body) => `import { it, expect } from 'vitest';\n${body}\n`;
const CLEAN = T("it('ok', () => expect(1).toBe(1));");
const freshMem = async () => ({ ok: true, waitedMs: 0 });
const ctxFor = (root, over = {}) => ({ ...makeContext(parseArgs(['run', '--framework', 'vitest', '--batch-files', '1', '--persistent-workers']), root), ...over });

describe('reused worker through the real runner', () => {
  it.skipIf(!timeWrapper())('worker memory: the runner measures real child RSS itself and recycles the worker once it exceeds the limit', async () => {
    const root = project({ 'tests/a.test.js': CLEAN, 'tests/b.test.js': CLEAN, 'tests/c.test.js': CLEAN });
    // The limit (30 MB) is far below any node+vitest process; the RSS compared against it is the product's own measurement.
    const out = await runSuite(ctxFor(root, { recyclePolicy: { maxActions: 50, maxRssMb: 30 } }), 'vitest', { slots: false, waitForMemory: freshMem });
    expect(out.verdict).toBe('PASS');
    const measured = out.batchDetail[0].peakMb;
    expect(measured).toBeGreaterThan(30);
    expect(out.persistentWorkers.reusedBatches).toBe(1);
    expect(out.persistentWorkers.recycled).toBe(`rss ${measured} MB >= 30 MB`);
    expect(out.persistentWorkers.retired).toBe(false);
  }, 60_000);
});
