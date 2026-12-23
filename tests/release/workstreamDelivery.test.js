// The delivery record of a release: per workstream the shipped files, the bytes of the verified commit against the published
// package, and the workstream's own test files the verification ran.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { WORKSTREAMS, deliveryOf, executedTests, filesOf } from '../../scripts/release/workstream-delivery.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-wsd-')); afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const trace = { refs: { r1: 'test:tests/a.test.js#one', r2: 'test:tests/b.test.js#two', r3: 'doc:docs/x.md' }, requirements: [{ evidence: ['r1', 'r3'] }, { evidence: ['r2'] }] };
const texts = { 'tests/a.test.js': "import '../src/x.js'; // .claude/ukit/run.mjs", 'tests/b.test.js': "'src/x.js' 'src/only-once.js' '.claude/ukit/run.mjs' 'src/not-tracked.js'" };
const tagFiles = new Set(['src/x.js', 'src/only-once.js', 'template_project/.claude/ukit/run.mjs']);
const deliver = (pkg, executed = new Set(Object.keys(texts))) => deliveryOf({ traces: Object.fromEntries(WORKSTREAMS.map((w) => [w, trace])), readTest: (t) => texts[t] ?? null, tagFiles, tagBytes: (f) => Buffer.from(f), packageBytes: (f) => pkg(f), executed });

it('names the shipped files at least two cited test files use, and nothing that is not in the release', () => {
  expect(filesOf(trace, (t) => texts[t] ?? null, tagFiles)).toEqual({ tests: ['tests/a.test.js', 'tests/b.test.js'], files: ['src/x.js', 'template_project/.claude/ukit/run.mjs'] });
});
it('reports a published file with other bytes, a file the package lacks and a cited test the verification did not run', () => {
  expect(deliver((f) => Buffer.from(f))['V5-20']).toMatchObject({ different: [], tests: { cited: 2, notExecuted: [] } });
  const bad = deliver((f) => (f === 'src/x.js' ? Buffer.from('changed') : null), new Set(['tests/a.test.js']))['V5-02'];
  expect(bad.different).toEqual([{ file: 'src/x.js', published: createHash('sha256').update('changed').digest('hex') }, { file: 'template_project/.claude/ukit/run.mjs', published: 'missing' }]);
  expect(bad.tests).toEqual({ cited: 2, executed: ['tests/a.test.js'], notExecuted: ['tests/b.test.js'] });
});
it('reads the executed test files from the progress records and logs of the verification, not from failed lines', () => {
  fs.writeFileSync(path.join(dir, 'phase-1-progress.json.worker-1-ab.json'), JSON.stringify({ file: '/w/repo/tests/mission/p.test.js', state: 'afterAll' })); fs.writeFileSync(path.join(dir, 'phase-1-progress.json.worker-1-cd.json'), '{');
  fs.writeFileSync(path.join(dir, 'phase-2.log'), ' \x1b[32m✓\x1b[39m tests/a.test.js (3 tests)\n ❯ tests/failed.test.js (1 test | 1 failed)\n');
  expect([...executedTests(dir)].sort()).toEqual(['tests/a.test.js', 'tests/mission/p.test.js']);
});
