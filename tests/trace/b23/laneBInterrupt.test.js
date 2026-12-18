// @test-size medium
// Real interruption: a test file SIGKILLs its own vitest runner (real child, real signal) in batch 2 of a real runSuite;
// no stub replaces the batch runner. Proves INCOMPLETE/exit 2 from the real detection, then a fresh rerun of the same
// plan recovers PASS. 1 case, 4 real vitest child runs.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXIT, makeContext, parseArgs, runSuite } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const T = (body) => `import { it, expect } from 'vitest';\nimport fs from 'node:fs';\n${body}\n`;
const freshMem = async () => ({ ok: true, waitedMs: 0 });

describe('interrupted execution through the real runner', () => {
  it('a runner really killed by a signal mid-batch keeps the run INCOMPLETE (exit 2); a fresh rerun of the same plan recovers PASS', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b23i-')));
    roots.push(root);
    const flag = path.join(root, 'recovered.flag').replace(/\\/g, '/');
    const files = {
      'package.json': '{"name":"fx","type":"module"}\n', 'vitest.config.js': 'export default {};\n',
      'tests/a.test.js': T("it('one', () => expect(1).toBe(1));"),
      // Until the flag exists this file kills its own vitest runner (parent of the fork worker) with SIGKILL.
      'tests/b.test.js': T(`it('two', () => { if (!fs.existsSync(${JSON.stringify(flag)})) process.kill(process.ppid, 'SIGKILL'); expect(2).toBe(2); });`),
    };
    for (const [rel, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), c); }
    fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'));
    const ctxFor = () => makeContext(parseArgs(['run', '--framework', 'vitest', '--batch-files', '1']), root);

    const broken = await runSuite(ctxFor(), 'vitest', { slots: false, waitForMemory: freshMem });
    expect(broken).toMatchObject({ verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE });
    expect(broken.infraFailures).toHaveLength(1);
    expect(broken.infraFailures[0]).toMatchObject({ batch: 2, files: ['tests/b.test.js'] });
    expect(broken.infraFailures[0].kind).toMatch(/^killed-|no-report|runner-crash/);
    expect(broken.fileResults['tests/a.test.js']).toMatchObject({ passed: 1, batchComplete: true });

    fs.writeFileSync(flag, 'ok');
    const again = await runSuite(ctxFor(), 'vitest', { slots: false, waitForMemory: freshMem });
    expect(again).toMatchObject({ verdict: 'PASS', exitCode: EXIT.PASS });
  }, 90_000);
});
