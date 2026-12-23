#!/usr/bin/env node
// Replays real fix commits of a repository, oldest first: the source part of a fix is taken back on the tree of that very
// commit, UVE selects for that change without knowing its origin, and the tests the fix brought along say what had to be selected.
//   node scripts/bench/uve-history-replay.mjs --repo <git repo> --scratch <new dir> --out <file> [--limit 10] [--scan 400]
// One clone walks forward through time. Its state (index, native checkpoint) only ever comes from commits already passed.
// Reference: the test files changed by the fix that pass with it and fail without it, not the whole suite of every commit.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as uve from '../../template_project/.claude/ukit/index/uve.mjs';
import { runBlindSelection } from './uve-shadow-select.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REFRESH = path.join(HERE, 'template_project/.claude/ukit/index/refresh-index.mjs');
const CODE = /\.(m?js|cjs|ts)$/;
const TEST = /\.test\.(m?js|cjs|ts)$/;
const posix = (p) => p.split(path.sep).join('/');

const run = (cmd, args, cwd, o = {}) => spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 600_000, ...o });
function git(cwd, ...args) {
  const r = run('git', args, cwd);
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout;
}

/** Fix commits that changed code and test files, oldest first. */
export function fixCommits(repo, { scan = 400, limit = 10 } = {}) {
  const found = [];
  for (const line of git(repo, 'log', '--first-parent', '--no-merges', `-${scan}`, '--format=%H%x09%ct%x09%s').split('\n').filter(Boolean)) {
    const [sha, time, ...subject] = line.split('\t');
    if (!/\bfix/i.test(subject.join('\t'))) continue;
    const changed = git(repo, 'diff-tree', '--no-commit-id', '--name-only', '--diff-filter=M', '-r', sha).split('\n').filter(Boolean);
    const tests = git(repo, 'diff-tree', '--no-commit-id', '--name-only', '--diff-filter=AM', '-r', sha).split('\n').filter((f) => TEST.test(f));
    const sources = changed.filter((f) => CODE.test(f) && !/(^|\/)tests?\//.test(f));
    if (sources.length && tests.length) found.push({ sha, time: Number(time), subject: subject.join('\t'), sources, tests });
    if (found.length === limit) break;
  }
  return found.reverse();
}

function runTests(root, files) {
  const report = path.join(root, '.ukit-replay.json');
  run(process.execPath, [path.join(root, 'node_modules/vitest/vitest.mjs'), 'run', ...files, '--minWorkers=1', '--maxWorkers=2', '--reporter=json', `--outputFile=${report}`], root);
  let json; try { json = JSON.parse(fs.readFileSync(report, 'utf8')); } catch { return null; } finally { fs.rmSync(report, { force: true }); }
  if (!json.testResults.length) return null; // nothing ran, so nothing is known
  const failed = json.testResults.filter((r) => r.status !== 'passed').map((r) => posix(path.relative(fs.realpathSync(root), r.name)));
  return { ran: json.testResults.length, failed: failed.sort() };
}

export async function replay({ repo, scratch, commits, log = () => {} }) {
  if (fs.existsSync(scratch)) throw new Error('--scratch must not exist yet');
  git(repo, 'clone', '--quiet', '--shared', '--no-checkout', repo, scratch);
  const root = fs.realpathSync(scratch);
  const refresh = (files = []) => { const r = run(process.execPath, [REFRESH, '--root', root, ...(files.length ? ['--changed', files.join(',')] : [])], root); if (r.status !== 0) throw new Error(`index refresh failed: ${r.stderr || r.stdout}`); };
  const results = [];
  for (const c of commits) {
    git(root, 'checkout', '--quiet', '--force', '--detach', c.sha);
    if (!fs.existsSync(path.join(root, 'node_modules'))) fs.symlinkSync(fs.realpathSync(path.join(repo, 'node_modules')), path.join(root, 'node_modules'), 'junction');
    const row = { sha: c.sha, time: c.time, subject: c.subject, sources: c.sources, tests: c.tests, head: git(root, 'rev-parse', 'HEAD').trim(), ahead: Number(git(root, 'rev-list', '--count', `${c.sha}..HEAD`)) };
    try {
      refresh();
      const universe = git(root, 'ls-files').split('\n').filter((f) => TEST.test(f)).sort();
      const fixed = runTests(root, c.tests);
      const start = await uve.planWithUve({ root, universe, changed: [], runner: { name: 'vitest' }, semanticEnabled: false });
      row.checkpoint = await uve.commitImpactCheckpoint(start);
      row.environment = uve.recordEnvironment(root, universe, { runner: { name: 'vitest' } }); // the state before the change counts as verified, with its environment
      const patch = path.join(root, '.git', 'ukit-replay.diff');
      fs.writeFileSync(patch, git(root, 'diff', '--binary', `${c.sha}^`, c.sha, '--', ...c.sources));
      git(root, 'apply', '-R', patch);
      refresh(c.sources);
      const changed = git(root, 'diff', '--name-only').split('\n').filter(Boolean);
      const plan = await runBlindSelection(uve, { root, universe, changed }); // decided before the reference ran on this tree
      const selected = new Set(Object.keys(plan.files).filter((f) => plan.files[f].status === 'required'));
      const broken = runTests(root, c.tests);
      const detectors = !fixed || !broken ? null : broken.failed.filter((f) => !fixed.failed.includes(f));
      Object.assign(row, { changed, universe: universe.length, selected: selected.size, authority: plan.authority, forcedAll: plan.forcedAll, passWithFix: fixed && fixed.ran - fixed.failed.length, detectors, missed: detectors?.filter((f) => !selected.has(f)) ?? null });
    } catch (e) { row.error = String(e.message).slice(0, 300); }
    log(`${c.sha.slice(0, 8)} selected ${row.selected}/${row.universe} detectors ${row.detectors?.length} missed ${row.missed?.length} ${row.error ?? ''}`);
    results.push(row);
  }
  const usable = results.filter((r) => !r.error && r.detectors?.length);
  return {
    schema: 1, kind: 'uve-history-replay', date: new Date().toISOString(), platform: uve.prebuildKey(), rulesHash: uve.rulesHash(), order: 'oldest commit first',
    reference: 'test files changed by the fix commit that pass with the fix and fail when its source part is taken back; the rest of the suite was not run',
    commits: results.length, regressions: usable.length, detectors: usable.reduce((n, r) => n + r.detectors.length, 0), missed: usable.reduce((n, r) => n + r.missed.length, 0), results,
  };
}

const arg = (name, fallback = null) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const repo = path.resolve(arg('--repo', HERE)); const out = arg('--out'); const scratch = arg('--scratch');
  if (!out || !scratch) { console.error('usage: uve-history-replay.mjs --repo <git repo> --scratch <new dir> --out <file> [--limit 10] [--scan 400]'); process.exit(2); }
  const bin = process.env.UKIT_NATIVE_BIN ?? uve.repoPrebuiltBin(HERE); if (bin) process.env.UKIT_NATIVE_BIN = bin;
  const doc = await replay({ repo, scratch: path.resolve(scratch), commits: fixCommits(repo, { scan: Number(arg('--scan', 400)), limit: Number(arg('--limit', 10)) }), log: (l) => console.error(`[replay] ${l}`) });
  fs.writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(JSON.stringify({ commits: doc.commits, regressions: doc.regressions, detectors: doc.detectors, missed: doc.missed }));
  process.exit(doc.missed ? 1 : 0);
}
