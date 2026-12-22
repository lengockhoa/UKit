// Replaying fix commits: the harness on a small history, and what it recorded on this repository's own.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fixCommits, replay } from '../../../scripts/bench/uve-history-replay.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { repo } from '../b27/_uve-fixture.js';
import { t } from './l1-kit.js';

const open = []; const had = process.env.UKIT_NATIVE_BIN;
afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); if (had === undefined) delete process.env.UKIT_NATIVE_BIN; else process.env.UKIT_NATIVE_BIN = had; });
const uses = (name, value) => t(`import { ${name} } from '../src/${name}.js';`, value);

describe('replay of fix commits', () => {
  it('UVE:368 UVE:369 every fix is taken back on its own commit, oldest first, and nothing newer is there to learn from', async () => {
    process.env.UKIT_NATIVE_BIN = resolveHostBinary();
    const p = await repo({ 'src/sum.js': 'export const sum = (a, b) => a - b;\n', 'src/low.js': 'export const low = (a, b) => (a < b ? b : a);\n', 'src/aside.js': 'export const aside = 1;\n', 'tests/aside.test.js': uses('aside', 'aside'), 'tests/sum.test.js': uses('sum', 'sum(1, 0) === 1'), 'tests/low.test.js': uses('low', 'low(1, 1) === 1') }, { index: false }); open.push(p);
    const commit = (subject, files) => { for (const [f, s] of Object.entries(files)) p.write(f, s); p.git('add', '-A'); p.git('commit', '-qm', subject); return p.git('rev-parse', 'HEAD').stdout.trim(); };
    const first = commit('fix: sum adds', { 'src/sum.js': 'export const sum = (a, b) => a + b;\n', 'tests/sum.test.js': uses('sum', 'sum(1, 2) === 3') });
    commit('docs only, no fix', { 'README.md': 'x\n' }); commit('fix: wording', { 'src/aside.js': 'export const aside = 2;\n' }); // no test came along, so nothing says what to select
    const second = commit('fix: low is the smaller one', { 'src/low.js': "import { aside } from './aside.js';\nexport const low = (a, b) => (a < b ? a : b) * (aside / 2);\n", 'tests/low.test.js': uses('low', 'low(1, 2) === 1') });
    commit('feat: later', { 'src/later.js': "export { sum } from './sum.js';\n", 'tests/later.test.js': uses('later', 'true') });
    const commits = fixCommits(p.root); expect(commits.map((c) => [c.sha, c.sources, c.tests])).toEqual([[first, ['src/sum.js'], ['tests/sum.test.js']], [second, ['src/low.js'], ['tests/low.test.js']]]);
    const doc = await replay({ repo: p.root, scratch: path.join(p.home, 'walk'), commits });
    expect(doc.results.map((r) => [r.sha, r.head, r.error, r.changed, r.detectors, r.missed])).toEqual([[first, first, undefined, ['src/sum.js'], ['tests/sum.test.js'], []], [second, second, undefined, ['src/low.js'], ['tests/low.test.js'], []]]);
    expect(doc.results.map((r) => [r.authority, r.universe, r.selected])).toEqual([['native-impact', 3, 1], ['native-impact', 3, 1]]); // three test files then; the one added later is not known
    expect(doc).toMatchObject({ regressions: 2, detectors: 2, missed: 0 });
  }, 240_000);
});
