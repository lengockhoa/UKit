// @test-size medium
// Part 2 sections 10 and 20: the same verification repeated many times. The runner lives in this process for all rounds, so
// whatever one round forgets (a listener, an open file, a timer, a growing table) is still here in the last one; the project
// is looked at from outside for what a round leaves on disk or in the process table.
//   UKIT_L2_ROUNDS=200 UKIT_L2_RECORD=<file.json> npx vitest run tests/trace/b48/l2-long-run.test.js   writes the long record.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeContext, parseArgs, runSuite } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { makeRepo, REPO } from './l2-project.mjs';

const ROUNDS = Number(process.env.UKIT_L2_ROUNDS ?? 24); const posix = process.platform !== 'win32';
v8.setFlagsFromString('--expose-gc'); const gc = vm.runInNewContext('gc');
const T = (n) => `import { it, expect } from 'vitest';\nit('t${n}', () => { expect(${n}).toBe(${n}); });\n`;
const FILES = { 'package.json': '{"name":"long","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n', 'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n", 'tests/a.test.js': T(1), 'tests/b.test.js': T(2) };
const EVENTS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'exit', 'warning', 'uncaughtException', 'unhandledRejection'];
const kinds = (l) => l.reduce((o, k) => ({ ...o, [k]: (o[k] ?? 0) + 1 }), {});
const sample = async () => {
  await new Promise((r) => setTimeout(r, 20)); gc();
  return { listeners: EVENTS.map((e) => process.listenerCount(e)), files: posix ? fs.readdirSync('/dev/fd').length : null, resources: kinds(process.getActiveResourcesInfo().filter((k) => k !== 'Timeout')), timers: process.getActiveResourcesInfo().filter((k) => k === 'Timeout').length, heapMb: Math.round(process.memoryUsage().heapUsed / 104857.6) / 10 };
};
/** What must hold between the state after the warm-up rounds and the state after the last one. */
export const leaks = (rows, warm) => {
  const a = rows[warm]; const z = rows.at(-1); const out = [];
  if (JSON.stringify(a.listeners) !== JSON.stringify(z.listeners)) out.push('listeners');
  // one handle opened or closed by the test host itself is not one per round
  if (z.files != null && z.files - a.files > 2) out.push('files');
  if (z.timers - a.timers > 2) out.push('timers');
  for (const k of Object.keys(z.resources)) if (z.resources[k] - (a.resources[k] ?? 0) > 2) out.push(k);
  if ((z.heapMb - a.heapMb) / (rows.length - 1 - warm) > 0.5) out.push('heap');
  return out;
};

describe('UVE part 2: long repeated verification', () => {
  let p; const rows = []; const verdicts = [];
  beforeAll(async () => {
    p = await makeRepo(FILES);
    for (let i = 0; i < ROUNDS; i += 1) {
      const r = await runSuite(makeContext(parseArgs(['run', '--framework', 'vitest', '--batch-files', '1']), p.root), 'vitest', { slots: false, waitForMemory: async () => ({ ok: true, waitedMs: 0 }) });
      verdicts.push(`${r.verdict} ${r.counts.passed} ${r.batches.completed}`); rows.push(await sample());
    }
    if (process.env.UKIT_L2_RECORD) {
      const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
      fs.writeFileSync(process.env.UKIT_L2_RECORD, `${JSON.stringify({ kind: 'uve-long-run', schema: 1, date: new Date().toISOString(), commit, node: process.version, platform: `${process.platform}-${process.arch}`, command: `UKIT_L2_ROUNDS=${ROUNDS} npx vitest run tests/trace/b48/l2-long-run.test.js`, rounds: ROUNDS, verdicts, rows })}\n`);
    }
  }, 60_000 + ROUNDS * 30_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L256 UVE-P2:L539 the runner keeps no listener, file, timer, handle or memory per round', () => {
    expect(new Set(verdicts)).toEqual(new Set(['PASS 2 2'])); expect(verdicts).toHaveLength(ROUNDS);
    expect(leaks(rows, 4), JSON.stringify([rows[4], rows.at(-1)])).toEqual([]);
  });
  it.skipIf(!posix)('UVE-P2:L539 no process of any round is still alive', () => {
    const ps = spawnSync('ps', ['-Ao', 'pid=,command='], { encoding: 'utf8', maxBuffer: 32 << 20 }).stdout.split('\n');
    expect(ps.length).toBeGreaterThan(10);
    expect(ps.filter((l) => l.includes(p.root))).toEqual([]);
  });
  it('UVE-P2:L256 UVE-P2:L539 repeated command runs keep a bounded history on disk', async () => {
    const runs = p.abs('.ukit/storage/test-batches/runs'); const count = () => fs.readdirSync(runs).length; const seen = [];
    for (let i = 0; i < 8; i += 1) { expect((await p.cli(['run'])).json.verdict).toBe('PASS'); seen.push(count()); }
    expect(Math.max(...seen)).toBeLessThanOrEqual(6); expect(seen.at(-1)).toBe(seen.at(-2));
  }, 300_000);
  it('the comparison itself notices each kind of leak', () => {
    const flat = Array.from({ length: 24 }, () => ({ listeners: [1, 1], files: 20, resources: { PipeWrap: 2 }, timers: 1, heapMb: 50 }));
    const grow = (f) => flat.map((r, i) => ({ ...r, ...f(i) }));
    expect(leaks(flat, 4)).toEqual([]);
    expect(leaks(grow((i) => ({ listeners: [1, 1 + i] })), 4)).toEqual(['listeners']);
    expect(leaks(grow((i) => ({ files: 20 + i })), 4)).toEqual(['files']);
    expect(leaks(grow((i) => ({ timers: 1 + i })), 4)).toEqual(['timers']);
    expect(leaks(grow((i) => ({ resources: { PipeWrap: 2 + i } })), 4)).toEqual(['PipeWrap']);
    expect(leaks(grow((i) => ({ heapMb: 50 + i })), 4)).toEqual(['heap']);
  });
});
