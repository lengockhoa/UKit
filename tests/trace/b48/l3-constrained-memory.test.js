// @test-size medium
// V5-04 the installed runner when a test file really runs out of memory: the same project is run twice, once as it is and once with
// a V8 heap limit that its hungry file cannot live in. Nothing is simulated: the batch process is ended by V8 itself.
// Plan: one installed project and two real runs in beforeAll, one case, removed in afterAll.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evidenceOut } from '../evidenceOut.mjs';
import { installed } from './_l3-installed.js';

const REPO = path.resolve(import.meta.dirname, '../../..');
const light = (n) => `import { it, expect } from 'vitest';\nfor (let i = 0; i < 5; i += 1) it('${n} ' + i, () => expect(i).toBeLessThan(5));\n`;
const HUNGRY = "import { it, expect } from 'vitest';\nit('small before', () => expect(1).toBe(1));\nit('needs 300 MB', () => { const keep = []; for (let i = 0; i < 300; i += 1) keep.push(Array.from({ length: 131072 }, (_, k) => k + i + 0.5)); expect(keep.length).toBe(300); }, 60000);\n";
let I; let free; let tight;
beforeAll(() => {
  I = installed({ 'package.json': '{"name":"ram","version":"1.0.0","private":true,"type":"module"}', '.gitignore': 'node_modules\n.ukit\n.claude\n', 'tests/a.test.js': light('a'), 'tests/b.test.js': light('b'), 'tests/hungry.test.js': HUNGRY }, 'l3-ram-');
  I.ukit('install'); fs.symlinkSync(path.join(REPO, 'node_modules'), I.file('node_modules'), 'junction');
  const run = (name, options) => {
    if (options) I.env.NODE_OPTIONS = options; else delete I.env.NODE_OPTIONS;
    const out = path.join(I.root, name);
    const r = I.run(process.execPath, [I.file('.claude/ukit/index/test-batches.mjs'), 'run', '--framework', 'vitest', '--workers', '1', '--batch-files', '1', '--critical-free-mb', '0', '--out', out, '--json']);
    return { exit: r.exit, out: r.out, summary: JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8')) };
  };
  free = run('free', null); tight = run('tight', '--max-old-space-size=96');
  // the two real summaries, kept for the schedule report (docs/release/evidence/v5-b48-l3-schedule-report.vi.md)
  const kept = ({ exit, summary: s }) => ({ exit, verdict: s.verdict, counts: s.counts, inventory: s.inventory, fileErrors: s.fileErrors.map((e) => e.file) });
  fs.writeFileSync(evidenceOut('docs/release/evidence/v5-b48-l3-constrained-memory.json'), `${JSON.stringify({ kind: 'ukit-v5-b48-l3-constrained-memory', observation: 'installed replay', how: 'the installed test-batches.mjs run by a script, once without a limit and once with a 96 MB V8 heap per process; the memory error is real, the machine itself was not short of memory', driver: 'tests/trace/b48/l3-constrained-memory.test.js', heapLimitMb: 96, platform: `${process.platform} ${process.arch}`, free: kept(free), tight: kept(tight) }, null, 1)}\n`);
}, 400_000);
afterAll(() => I?.clean());

describe('installed runner under a real memory limit', () => {
  it('V5-04:381 the same required cases are planned both times; without memory for one file the total fails and is never green', () => {
    expect([free.exit, free.summary.verdict, free.summary.counts.passed]).toEqual([0, 'PASS', 12]);
    expect(tight.summary.inventory).toEqual(free.summary.inventory);
    // the two files that fit still count; the hungry file is an error by name and none of its cases reads as passed
    expect([tight.exit, tight.summary.verdict, tight.summary.counts.passed]).toEqual([1, 'FAIL', 10]);
    expect(tight.summary.fileErrors.map((e) => e.file)).toEqual(['tests/hungry.test.js']);
    expect(tight.summary.fileResults['tests/hungry.test.js']).toMatchObject({ passed: 0, collectionError: true });
  });
});
