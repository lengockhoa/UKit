#!/usr/bin/env node
// UVE shadow validation: seed real mutations into UKit's own source, compute the UVE selection WITHOUT running it,
// run the full relevant suite dirs to find the tests that actually fail, and compare.
//   failing test file outside the selection = FALSE NEGATIVE = correctness defect in the selection rules.
// The mutation list lives ONLY here: the selector (uve.mjs) never imports it, so selection cannot be tuned to the faults.
//
//   node scripts/bench/uve-shadow.mjs --scratch <dir outside /tmp> [--dirs tests/core,tests/index] [--only <n,n>] [--write-gate]
// The scratch dir is a git worktree of HEAD (created if absent, node_modules symlinked); every mutation is reverted.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const scratch = path.resolve(arg('--scratch', '/Volumes/KHOA_EXTENAL/ukit-release-tmp/uve-shadow-wt'));
const DIRS = (arg('--dirs', 'tests/core,tests/index,tests/cli,tests/consistency')).split(',');
const only = arg('--only') ? new Set(arg('--only').split(',').map(Number)) : null;
const outFile = arg('--out', path.join(REPO, 'docs', 'release', 'uve-evidence', `shadow-${new Date().toISOString().slice(0, 10)}.json`));
if (/^\/(private\/)?tmp\//.test(scratch)) { console.error('scratch must not live under /tmp'); process.exit(2); }

// kind: wrong-arithmetic | inverted-condition | missing-null-check | changed-default | serialization-change | shared-helper
export const MUTATIONS = [
  { id: 1, kind: 'inverted-condition', file: 'src/core/npmCommand.js', from: "if (platform !== 'win32') return", to: "if (platform === 'win32') return" },
  { id: 2, kind: 'changed-default', file: 'src/index/sensitivePath.js', from: "segments.includes('.aws')", to: "segments.includes('.awsX')" },
  { id: 3, kind: 'serialization-change', file: 'src/index/paths.js', from: ".replace(/\\\\/g, '/');\n}\n\nexport function isLikelyTestFilePath", to: ".replace(/\\\\/g, '\\\\');\n}\n\nexport function isLikelyTestFilePath" },
  { id: 4, kind: 'changed-default', file: 'src/index/paths.js', from: 'INDEX_SCHEMA_VERSION = 13', to: 'INDEX_SCHEMA_VERSION = 14' },
  { id: 5, kind: 'changed-default', file: 'src/core/runtimeConfig.js', from: "  code: 'code',\n  judgment", to: "  code: 'smart',\n  judgment" },
  { id: 6, kind: 'missing-null-check', file: 'src/core/runtimeConfig.js', from: 'if (configured === undefined || configured === null) {', to: 'if (configured === undefined) {' },
  { id: 7, kind: 'wrong-arithmetic', file: 'src/index/importResolution.js', from: 'while (map.size > maxEntries)', to: 'while (map.size >= maxEntries)' },
  { id: 8, kind: 'shared-helper', file: 'src/index/paths.js', from: "lower.startsWith('tests/')", to: "lower.startsWith('testz/')" },
  { id: 9, kind: 'wrong-arithmetic', file: 'src/core/npmCommand.js', from: ".replace(/\\^/g, '^^')", to: ".replace(/\\^/g, '^')" },
  { id: 10, kind: 'inverted-condition', file: 'src/index/sensitivePath.js', from: "base.toLowerCase().startsWith('.env')", to: "!base.toLowerCase().startsWith('.env')" },
];

const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { cwd: scratch, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...o });
const toPosix = (p) => p.split(path.sep).join('/');

function ensureScratch() {
  if (!fs.existsSync(path.join(scratch, '.git'))) {
    const r = spawnSync('git', ['worktree', 'add', '--detach', scratch, 'HEAD'], { cwd: REPO, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git worktree add failed: ${r.stderr}`);
  }
  const nm = path.join(scratch, 'node_modules');
  if (!fs.existsSync(nm)) fs.symlinkSync(path.join(REPO, 'node_modules'), nm);
  const st = sh('git', ['status', '--porcelain', '--untracked-files=no']).stdout.trim();
  if (st) throw new Error(`scratch worktree is dirty (revert first): ${st}`);
}

function refreshIndex(changed = null) {
  const a = [path.join(REPO, 'template_project/.claude/ukit/index/refresh-index.mjs'), '--root', scratch];
  if (changed) a.push('--changed', changed);
  const r = sh(process.execPath, a);
  if (r.status !== 0) throw new Error(`index refresh failed: ${r.stderr || r.stdout}`);
}

function runVitest(files, label) {
  const report = path.join(scratch, `.ukit-shadow-${label}.json`);
  const r = sh(path.join(scratch, 'node_modules/.bin/vitest'), ['run', ...files, '--reporter=json', `--outputFile=${report}`], { timeout: 55 * 60 * 1000 });
  let json = null;
  try { json = JSON.parse(fs.readFileSync(report, 'utf8')); } catch { /* handled */ }
  fs.rmSync(report, { force: true });
  if (!json) throw new Error(`vitest produced no report (${label}): ${(r.stderr || '').slice(-500)}`);
  const failed = json.testResults.filter((s) => s.status !== 'passed' || (s.assertionResults ?? []).some((a) => a.status === 'failed')).map((s) => toPosix(path.relative(scratch, s.name)));
  return { files: json.testResults.length, failed: [...new Set(failed)].sort(), durationMs: null };
}

const uve = await import(pathToFileURL(path.join(REPO, 'template_project/.claude/ukit/index/uve.mjs')).href);

ensureScratch();
const listOut = path.join(scratch, '.ukit-shadow-list.json');
sh(path.join(scratch, 'node_modules/.bin/vitest'), ['list', '--filesOnly', `--json=${listOut}`]);
const universeAll = JSON.parse(fs.readFileSync(listOut, 'utf8')).map((r) => toPosix(path.relative(scratch, r.file)));
fs.rmSync(listOut, { force: true });
const universe = universeAll.filter((f) => DIRS.some((d) => f.startsWith(`${d}/`))).sort();
console.error(`[uve-shadow] universe ${universe.length} files in ${DIRS.join(',')} (of ${universeAll.length} total)`);

refreshIndex();
const t0 = Date.now();
const base = runVitest(DIRS, 'baseline');
console.error(`[uve-shadow] baseline: ${base.files} files, ${base.failed.length} failing (pre-existing, excluded), ${Math.round((Date.now() - t0) / 1000)} s`);
const baselineFailed = new Set(base.failed);

const results = [];
for (const m of MUTATIONS) {
  if (only && !only.has(m.id)) continue;
  const abs = path.join(scratch, m.file);
  const orig = fs.readFileSync(abs, 'utf8');
  const n = orig.split(m.from).length - 1;
  if (n !== 1) { results.push({ id: m.id, kind: m.kind, file: m.file, error: `mutation anchor matched ${n} times` }); continue; }
  try {
    fs.writeFileSync(abs, orig.replace(m.from, () => m.to));
    refreshIndex(m.file); // the normal flow: index refreshed after an edit
    const changed = (sh('git', ['diff', '--name-only']).stdout.split('\n').filter(Boolean)).concat(sh('git', ['ls-files', '--others', '--exclude-standard']).stdout.split('\n').filter(Boolean)).filter((f) => !f.startsWith('.ukit/') && !f.startsWith('.cache/'));
    fs.rmSync(path.join(scratch, '.ukit', 'storage', 'uve'), { recursive: true, force: true });
    const plan = uve.buildPlan({ root: scratch, universe, changed, runner: { name: 'vitest' }, lastEnv: null });
    const selected = new Set(Object.keys(plan.files).filter((f) => plan.files[f].status === 'required' || plan.files[f].status === 'cached' && false));
    const run = runVitest(DIRS, `m${m.id}`);
    const failing = run.failed.filter((f) => !baselineFailed.has(f));
    const detected = failing.length > 0;
    const falseNeg = failing.filter((f) => !selected.has(f));
    results.push({ id: m.id, kind: m.kind, file: m.file, changed, forcedAll: plan.forcedAll, selected: selected.size, universe: universe.length, selectionRatio: +(selected.size / universe.length).toFixed(4), failingTests: failing, detected, falseNegatives: falseNeg });
    console.error(`[uve-shadow] #${m.id} ${m.kind} ${m.file}: selected ${selected.size}/${universe.length}, failing ${failing.length}, FN ${falseNeg.length}`);
  } finally {
    sh('git', ['checkout', '--', m.file]); // revert the mutation (file-scoped)
    refreshIndex(m.file);
  }
}

const ok = results.filter((r) => !r.error);
const detectedOnes = ok.filter((r) => r.detected);
const totalFailing = detectedOnes.reduce((a, r) => a + r.failingTests.length, 0);
const totalFN = ok.reduce((a, r) => a + r.falseNegatives.length, 0);
const out = {
  schema: 1, kind: 'uve-shadow', date: new Date().toISOString(), head: sh('git', ['rev-parse', 'HEAD']).stdout.trim(), suiteDirs: DIRS, universe: universe.length, baselineFailing: base.failed,
  mutations: ok.length, mutationsDetectedByTests: detectedOnes.length, failingTestFilesTotal: totalFailing, falseNegatives: totalFN,
  recall: totalFailing ? +((totalFailing - totalFN) / totalFailing).toFixed(4) : null,
  meanSelectionRatio: ok.length ? +(ok.reduce((a, r) => a + r.selectionRatio, 0) / ok.length).toFixed(4) : null,
  note: 'recall = failing test files inside the UVE selection / all failing test files; a false negative is a failing file outside the selection. Selection = status required (cached evidence not applied in shadow).',
  results,
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ mutations: out.mutations, detected: out.mutationsDetectedByTests, failing: totalFailing, falseNegatives: totalFN, recall: out.recall, meanSelectionRatio: out.meanSelectionRatio, out: outFile }));
if (process.argv.includes('--write-gate') && !results.some((r) => r.error)) uve.writeGate(REPO, { seeded: ok.length, missed: totalFN, extra: { shadow: path.basename(outFile) } });
process.exit(totalFN === 0 && !results.some((r) => r.error) ? 0 : 1);
