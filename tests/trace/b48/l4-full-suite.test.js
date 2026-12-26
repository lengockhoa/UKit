// @test-size large
// b48 lane 4: the recorder that runs one suite directly and through the shipped batch runner, on a small checkout of its own.
// The whole suite of the released commit is judged from its records in l7-suite-resources.test.js. Cases: 2.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inputsOf, judge, reevaluate } from './l4-full-suite.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const arm = (run, name) => run.samples.find((s) => s.arm === name);
let dir; let out; let record; const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: dir, encoding: 'utf8' }).trim();
const go = () => spawnSync(process.execPath, [path.join(REPO, 'tests/trace/b48/l4-full-suite.mjs'), dir, out], { encoding: 'utf8', timeout: 170_000 });
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-suite-')); out = path.join(dir, '..', `${path.basename(dir)}.json`);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  put('package.json', '{"type":"module"}\n'); put('.gitignore', 'node_modules\n.ukit\n.cache\n'); put('src/a.js', 'export const a = 1;\n'); fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules')), path.join(dir, 'node_modules'));
  // 2026-12-23: the skip below is text of a generated fixture project, not a skipped test of this repository
  for (let i = 0; i < 5; i += 1) put(`tests/t${i}.test.js`, `import { expect, it } from 'vitest'; import { a } from '../src/a.js';\nit('case ${i}', () => expect(a).toBe(1));\nit.skip('later ${i}', () => {});\n`);
  fs.cpSync(path.join(REPO, 'template_project/.claude/ukit'), path.join(dir, 'template_project/.claude/ukit'), { recursive: true }); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'one');
}, 60_000);
afterAll(() => { for (const p of [dir, out]) fs.rmSync(p, { recursive: true, force: true, maxRetries: 5 }); });

describe.skipIf(process.platform === 'win32')('b48 l4: whole suite record', () => {
  it('the recorder runs both ways over the same cases, refuses uncommitted inputs, and keeps the older run when the inputs change', () => {
    expect(go().status).toBe(0); record = JSON.parse(fs.readFileSync(out, 'utf8')); const [one] = record.runs;
    expect(one.samples.map((s) => [s.arm, s.exitCode, s.files, s.cases, s.executed, s.skipped, s.failed])).toEqual([['direct', 0, 5, 10, 10, 5, []], ['batches', 0, 5, 10, 10, 5, []]]);
    expect(judge(one)).toMatchObject({ equivalent: true, onceEach: true }); expect(arm(one, 'batches').command).toContain('test-batches.mjs run --json'); expect(reevaluate(record, inputsOf(dir)).current).toEqual(one);
    fs.writeFileSync(path.join(dir, 'src/a.js'), 'export const a = 1; // two\n'); expect(go().status).toBe(2); git('commit', '-qam', 'two');
    expect(reevaluate(record, inputsOf(dir))).toEqual({ current: null, changed: ['src'] }); expect(go().status).toBe(0); record = JSON.parse(fs.readFileSync(out, 'utf8')); expect(record.runs).toHaveLength(2); expect(record.runs[0]).toEqual(one); expect(reevaluate(record, inputsOf(dir)).current).toEqual(record.runs[1]);
  }, 170_000);

  it('a run that lost a case, failed, repeated work or used more of everything is not accepted', () => {
    const run = structuredClone(record.runs[0]); const as = (patch) => { const r = structuredClone(run); Object.assign(arm(r, 'direct'), { wallMs: 100, treePeakMb: 100 }); Object.assign(arm(r, 'batches'), { wallMs: 90, treePeakMb: 90, ...patch }); return judge(r).proven(); };
    expect(as({})).toBe(true); expect(as({ wallMs: 200 })).toBe(true); expect(as({ treePeakMb: 300 })).toBe(true); expect([{ wallMs: 200, treePeakMb: 300 }, { cases: 9 }, { outcomes: 'x' }, { exitCode: 1 }, { failed: ['a'] }, { executed: 20 }].map(as)).toEqual(Array(6).fill(false));
  });
});
