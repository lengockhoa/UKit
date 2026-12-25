#!/usr/bin/env node
// Repo-only: replays one small, real correction per V5 workstream. For each commit the correction's own test runs
// twice in a throwaway worktree: with the product files of the parent (the captured failure) and with those of the commit.
// usage: node scripts/e2e/v5-first-correction-replay.mjs <out.json> [V5-01 ...]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PAIRS = {
  'V5-01': ['f981a333f', 'tests/mission/w51MasterIntake.test.js'],
  'V5-03': ['dcffd90fc', 'tests/decision/acceptControllerFence.test.js'],
  'V5-04': ['35646145c', 'tests/mission/dispatchCap.test.js'],
  'V5-05': ['233abb964', 'tests/mission/w85PresetAdapters.test.js'],
  'V5-06': ['e8cde877d', 'tests/index/w83PlaybookGuidance.test.js'],
  'V5-07': ['0c43ed5d0', 'tests/hooks/w134SolRecoveryStatus.test.js'],
  'V5-08': ['2c8ed2933', 'tests/mission/w83HostJobRecovery.test.js'],
  'V5-09': ['01a0f7c52', 'tests/trace/b48/l5-stop-unknown-job.test.js'],
  'V5-10': ['ca04ab698', 'tests/mission/w86OwnerReportVi.test.js'],
  'V5-12': ['a7533fa18', 'tests/trace/b48/l4-suite-listing.test.js'],
  'V5-14': ['9f24d9998', 'tests/trace/b23/e-owner-asks-essentials.test.js'],
  'V5-15': ['13696c8af', 'tests/trace/b48/l5-batch-scope.test.js'],
  'V5-16': ['5e6cef0bf', 'tests/index/s35TriageCacheCargo.test.js'],
  'V5-17': ['b549f7339', 'tests/memory/w123MemoryControl.test.js'],
  'V5-18': ['ecde979ae', 'tests/index/importBoostAnchor.test.js'],
  'V5-19': ['65726fc2c', 'tests/trace/b21/v5-19-waits-stop-trace.test.js'],
  'V5-20': ['940838222', 'tests/mission/w93EnglishFastPath.test.js'],
};
const ROOT = process.cwd();
const PRODUCT = /^(src|template_project|template_user|scripts|bin|manifests)\//;
const git = (args, cwd = ROOT) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 27, timeout: 300_000 });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${r.stderr}`);
  return r.stdout.trim();
};
const clean = (s, wt) => String(s).replace(/\u001b\[[0-9;]*m/g, '').replaceAll(fs.realpathSync(wt), '<tree>').replaceAll(wt, '<tree>').replaceAll(os.tmpdir(), '<tmp>').replace(/\/(?:Users|home)\/[^/\s"']+/g, '<home>').split('\n')[0].slice(0, 240);

function run(wt, file) {
  const out = path.join(wt, '.replay.json');
  fs.rmSync(out, { force: true });
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', file, '--maxWorkers=1', '--minWorkers=1', '--reporter=json', `--outputFile=${out}`], { cwd: wt, encoding: 'utf8', timeout: 400_000, maxBuffer: 1 << 27 });
  const cases = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')).testResults.flatMap((t) => t.assertionResults) : [];
  return {
    exitCode: r.status, ms: Date.now() - t0,
    passed: cases.filter((c) => c.status === 'passed').length,
    failed: cases.filter((c) => c.status === 'failed').map((c) => ({ title: c.title, message: clean(c.failureMessages[0] ?? '', wt) })),
  };
}

if (process.argv[1]?.endsWith('v5-first-correction-replay.mjs')) {
  const [outFile, ...only] = process.argv.slice(2);
  const record = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : { kind: 'ukit-v5-first-correction-replay', node: process.version, platform: process.platform, items: {} };
  for (const [ws, [sha, test]] of Object.entries(PAIRS).filter(([w]) => !only.length || only.includes(w))) {
    const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-replay-'));
    try {
      git(['worktree', 'add', '-q', '--detach', '--force', wt, sha]);
      fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(wt, 'node_modules'), 'dir');
      const stat = git(['show', sha, '--numstat', '--no-renames', '--format=']).split('\n').map((l) => l.split('\t'));
      const product = stat.filter((x) => PRODUCT.test(x[2])).map(([a, d, file]) => ({ file, lines: Number(a) + Number(d) }));
      const after = run(wt, test);
      for (const { file } of product) {
        const had = spawnSync('git', ['cat-file', '-e', `${sha}^:${file}`], { cwd: ROOT, timeout: 30_000 }).status === 0;
        if (had) git(['checkout', '-q', `${sha}^`, '--', file], wt); else fs.rmSync(path.join(wt, file));
      }
      const before = run(wt, test);
      record.items[ws] = { commit: git(['rev-parse', sha]), parent: git(['rev-parse', `${sha}^`]), subject: git(['show', '-s', '--format=%s', sha]), test, product, before, after };
      console.log(ws, sha, 'lines', product.reduce((n, x) => n + x.lines, 0), 'before', before.exitCode, before.failed.length, 'after', after.exitCode, after.passed, after.failed.length, '|', before.failed[0]?.message?.slice(0, 120));
    } catch (e) { console.log(ws, 'ERROR', e.message.slice(0, 300)); } finally {
      spawnSync('git', ['worktree', 'remove', '--force', wt], { cwd: ROOT, timeout: 60_000 });
    }
    record.recordedAt = new Date().toISOString();
    fs.writeFileSync(outFile, `${JSON.stringify(record, null, 1)}\n`);
  }
}
