// @test-size small
// final-report.mjs run reads a part that only the rescue run served from rescue/, the way suite.mjs reads it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { storeRun } from '../../scripts/release/final-report.mjs';

const roots = []; afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const FILE = 'tests/a.test.js';
const PARTS = ['linux1', 'mac1', 'tools', 'handoff'];

function world({ rescued = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-fr-rescue-')); roots.push(root);
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q'); fs.mkdirSync(path.join(root, 'tests')); fs.writeFileSync(path.join(root, FILE), 'x\n');
  git('add', '.'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'c');
  const head = git('rev-parse', 'HEAD');
  const dir = path.join(root, 'out');
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), JSON.stringify(v)); };
  for (const part of PARTS) {
    const base = rescued && part === 'mac1' ? 'rescue/' : '';
    const own = part === 'mac1' ? [FILE] : [];
    put(`${base}${part}/plan.json`, { part, head, inventory: [FILE], files: own, quiet: [] }); put(`${base}${part}/exit.json`, 0);
    put(`${base}${part}/machine.json`, { platform: part.startsWith('mac') ? 'darwin' : 'linux', arch: 'arm64', node: 'v22' });
    put(`${base}${part}/report.json`, { testResults: own.map((f) => ({ name: `/w/${f}`, status: 'passed', startTime: 1, endTime: 2, assertionResults: [{ status: 'passed', fullName: 'works' }] })) });
  }
  if (rescued) put('runs.json', [{ dir: '', id: 1, done: PARTS.filter((p) => p !== 'mac1'), never: ['mac1'] }, { dir: 'rescue', id: 2, done: ['mac1'], never: [] }]);
  put('summary.json', { head, run: 1, verdict: 'PASS', parts: PARTS });
  fs.mkdirSync(path.join(root, 'docs/release/evidence'), { recursive: true });
  return { root, dir, state: { record: { claims: [{ refs: [`test:${FILE}#works`] }], kept: [], noTiming: [] }, ledger: {}, cases: [] } };
}

describe('final-report storeRun with a rescue run', () => {
  it('reads the rescued part and its machine from rescue/', () => {
    const { root, dir, state } = world();
    const run = storeRun(root, dir, state);
    expect(run.files).toEqual([expect.objectContaining({ file: FILE, passed: 1, failed: 0 })]);
    expect(run.platform).toMatch(/darwin arm64/);
  });
  it('still reads a run without a rescue', () => {
    const { root, dir, state } = world({ rescued: false });
    expect(storeRun(root, dir, state).passed).toBe(1);
  });
});
