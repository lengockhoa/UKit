#!/usr/bin/env node
// UVE shadow validation: seed real mutations into UKit's own source, compute the UVE selection WITHOUT running it,
// run the full relevant suite dirs to find the tests that actually fail, and compare.
//   failing test file outside the selection = FALSE NEGATIVE = correctness defect in the selection rules.
// The mutation list lives ONLY here: the selector (uve.mjs) never imports it, so selection cannot be tuned to the faults.
//
//   node scripts/bench/uve-shadow.mjs --scratch <dir outside /tmp> [--dirs tests/core,tests/index] [--only <n,n>]
// The scratch dir is a git worktree of HEAD (created if absent, node_modules symlinked); every mutation is reverted.
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { confirmMisses } from './uve-shadow-confirm.mjs';
import { changedPaths, runBlindSelection, vacuousPlan } from './uve-shadow-select.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const scratch = path.resolve(arg('--scratch', path.join(os.tmpdir(), 'ukit-uve-shadow-wt')));
const DIRS = (arg('--dirs', 'tests/core,tests/index,tests/cli,tests/consistency,tests/mission,tests/contract')).split(',');
const only = arg('--only') ? new Set(arg('--only').split(',').map(Number)) : null;
const outFile = arg('--out', path.join(REPO, 'docs', 'release', 'uve-evidence', `shadow-${new Date().toISOString().slice(0, 10)}.json`));
if (/^\/(private\/)?tmp\//.test(scratch)) { console.error('scratch must not live under /tmp'); process.exit(2); }

// category (gate criteria, uve.mjs GATE_CRITERIA.requiredKinds): shared-core | contract | fixture | test-discovery-config | function | module
const M = (id, category, kind, file, from, to) => ({ id, category, kind, file, from, to });
export const MUTATIONS = [
  M(1, 'function', 'function-edit (inverted condition)', 'src/core/npmCommand.js', "if (platform !== 'win32') return", "if (platform === 'win32') return"),
  M(2, 'function', 'function-edit (missing null check)', 'src/core/runtimeConfig.js', 'if (configured === undefined || configured === null) {', 'if (configured === undefined) {'),
  M(3, 'module', 'module-edit (changed default)', 'src/index/sensitivePath.js', "segments.includes('.aws')", "segments.includes('.awsX')"),
  M(4, 'module', 'module-edit (wrong arithmetic)', 'src/index/importResolution.js', 'while (map.size > maxEntries)', 'while (map.size >= maxEntries)'),
  M(5, 'shared-core', 'shared-core-edit (path predicate)', 'src/index/paths.js', "lower.startsWith('tests/')", "lower.startsWith('testz/')"),
  M(6, 'test-discovery-config', 'test-config-edit (env flag)', 'vitest.config.js', "UKIT_BLOCK_BREAKER: '0'", "UKIT_BLOCK_BREAKER: '1'"),
  M(7, 'function', 'function-edit (loosened guard)', 'src/core/fileOps.js', "if (!trimmed || trimmed === '.' || trimmed === '..') {", "if (!trimmed || trimmed === '.') {"),
  M(8, 'function', 'function-edit (wrong return)', 'src/core/packageManager.js', "if (declared.startsWith('pnpm')) return 'pnpm';", "if (declared.startsWith('pnpm')) return 'npm';"),
  M(9, 'module', 'module-edit (changed default)', 'src/core/skillProfile.js', 'export const DEFAULT_WORD_THRESHOLD = 500;', 'export const DEFAULT_WORD_THRESHOLD = 5000;'),
  M(10, 'shared-core', 'shared-core-edit (inverted condition)', 'src/core/metadata.js', "if (!data || data.tool !== 'ukit') return data;", "if (!data || data.tool === 'ukit') return data;"),
  M(11, 'shared-core', 'shared-core-edit (path builder)', 'src/core/paths.js', "manifestPath: path.join(packageRoot, 'manifests', 'platform.full.yaml'),", "manifestPath: path.join(packageRoot, 'manifests', 'platform.fullX.yaml'),"),
  M(12, 'shared-core', 'shared-core-edit (changed default)', 'src/core/runtimeConfig.js', "export const DEFAULT_MODEL_ROLES = Object.freeze({\n  code: 'code',", "export const DEFAULT_MODEL_ROLES = Object.freeze({\n  code: 'smart',"),
  M(13, 'shared-core', 'shared-core-edit (label)', 'src/core/status.js', "if (agentKey === 'codex') return 'OpenAI Codex';", "if (agentKey === 'codex') return 'Codex';"),
  M(14, 'contract', 'contract-edit (supported versions)', 'template_project/.claude/ukit/index/execution-contracts.mjs', 'export const SUPPORTED_PLAN_VERSIONS = [1, 2];', 'export const SUPPORTED_PLAN_VERSIONS = [1];'),
  M(15, 'contract', 'contract-edit (plan version)', 'template_project/.claude/ukit/index/execution-contracts.mjs', 'export const EXECUTION_PLAN_VERSION = 2;', 'export const EXECUTION_PLAN_VERSION = 3;'),
  M(16, 'contract', 'contract-edit (manifest schema version)', 'manifests/hostCapabilities.yaml', 'version: 1\nhosts:', 'version: 2\nhosts:'),
  M(17, 'contract', 'contract-edit (execution contract field)', 'template_project/.claude/ukit/index/execution-contracts.mjs', "    verificationPolicy: 'minimal-or-targeted',", "    verificationPolicy: 'none',"),
  M(18, 'fixture', 'fixture-edit (mission prompt)', 'tests/fixtures/mission/twenty-prompts.json', 'Prompt number 1: implement widget1', 'Prompt number 1: implement widget1X'),
  M(19, 'fixture', 'fixture-edit (mission scenario)', 'tests/fixtures/mission/git-scenario.json', '"Add comprehensive testing."', '"Add comprehensive testing"'),
  M(20, 'fixture', 'fixture-edit (lane corpus)', 'tests/fixtures/laneDevCorpus.js', "prompt: 'Raise MAX_RETRIES from 3 to 5'", "prompt: 'Rewrite the whole retry subsystem'"),
  M(21, 'fixture', 'fixture-edit (route corpus expected mode)', 'tests/fixtures/v3RouteCorpus.js', "prompt: 'Change 0 to - in this helper',\n    targetFile: 'src/core/fileOps.js',\n    expectedMode: 'tiny-fix',", "prompt: 'Change 0 to - in this helper',\n    targetFile: 'src/core/fileOps.js',\n    expectedMode: 'local-fix',"),
  M(22, 'test-discovery-config', 'test-config-edit (test timeout)', 'vitest.config.js', 'testTimeout: 15_000,', 'testTimeout: 1,'),
  M(23, 'test-discovery-config', 'test-discovery-edit (exclude glob)', 'vitest.config.js', "'**/tests/handoff/**',", "'**/tests/handoff/**', '**/tests/mission/**',"),
  M(24, 'test-discovery-config', 'test-config-edit (telemetry root env)', 'vitest.config.js', 'UKIT_TELEMETRY_DENY_ROOT: import.meta.dirname,', "UKIT_TELEMETRY_DENY_ROOT: '/nonexistent',"),
];

const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { cwd: scratch, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout: 1_800_000, ...o });
const toPosix = (p) => p.split(path.sep).join('/');
// Run vitest through node + its entry file: identical on every platform (the .bin shim is a .cmd on Windows and cannot be spawned without a shell).
const vitest = (args, o = {}) => sh(process.execPath, [path.join(scratch, 'node_modules', 'vitest', 'vitest.mjs'), ...args], o);

function ensureScratch() {
  if (!fs.existsSync(path.join(scratch, '.git'))) {
    const r = spawnSync('git', ['worktree', 'add', '--detach', scratch, 'HEAD'], { cwd: REPO, encoding: 'utf8', timeout: 60_000 });
    if (r.status !== 0) throw new Error(`git worktree add failed: ${r.error?.message ?? r.signal ?? ''} ${r.stderr}`);
  }
  const nm = path.join(scratch, 'node_modules');
  if (!fs.existsSync(nm)) fs.symlinkSync(path.join(REPO, 'node_modules'), nm, process.platform === 'win32' ? 'junction' : undefined); // junction: no admin/dev-mode needed on Windows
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
  const r = vitest(['run', ...files, '--reporter=json', `--outputFile=${report}`], { timeout: 55 * 60 * 1000 });
  let json = null;
  try { json = JSON.parse(fs.readFileSync(report, 'utf8')); } catch { /* handled */ }
  fs.rmSync(report, { force: true });
  if (!json) throw new Error(`vitest produced no report (${label}): ${(r.stderr || '').slice(-500)}`);
  const bad = json.testResults.filter((s) => s.status !== 'passed' || (s.assertionResults ?? []).some((a) => a.status === 'failed'));
  const failed = bad.map((s) => toPosix(path.relative(scratch, s.name)));
  // Failing case titles + first message line (bounded) so isolation reruns record WHICH assertion failed.
  const detail = bad.flatMap((s) => {
    const cases = (s.assertionResults ?? []).filter((a) => a.status === 'failed');
    if (!cases.length) return [`<file> ${String(s.message ?? '').split('\n')[0].slice(0, 200)}`];
    return cases.map((a) => `${a.fullName ?? a.title}: ${String(a.failureMessages?.[0] ?? '').split('\n')[0].slice(0, 200)}`);
  }).slice(0, 5);
  return { files: json.testResults.length, failed: [...new Set(failed)].sort(), detail, durationMs: null };
}

const uve = await import(pathToFileURL(path.join(REPO, 'template_project/.claude/ukit/index/uve.mjs')).href);
// Native impact authority: the shipped prebuilt for this platform (verified by loader override); fails closed to conservative when absent.
const nativeBin = uve.repoPrebuiltBin(REPO);
if (!process.env.UKIT_NATIVE_BIN && nativeBin) process.env.UKIT_NATIVE_BIN = nativeBin;

ensureScratch();
// Immutable snapshot: the scratch worktree is clean at a commit; record commit + tree so the comparison is reproducible.
const snapshot = { head: sh('git', ['rev-parse', 'HEAD']).stdout.trim(), tree: sh('git', ['rev-parse', 'HEAD^{tree}']).stdout.trim(), clean: true };
const listOut = path.join(scratch, '.ukit-shadow-list.json');
vitest(['list', '--filesOnly', `--json=${listOut}`]);
const universeAll = JSON.parse(fs.readFileSync(listOut, 'utf8')).map((r) => toPosix(path.relative(scratch, r.file)));
fs.rmSync(listOut, { force: true });
const universe = universeAll.filter((f) => DIRS.some((d) => f.startsWith(`${d}/`))).sort();
console.error(`[uve-shadow] universe ${universe.length} files in ${DIRS.join(',')} (of ${universeAll.length} total)`);

refreshIndex();
const t0 = Date.now();
const base = runVitest(DIRS, 'baseline');
console.error(`[uve-shadow] baseline: ${base.files} files, ${base.failed.length} failing (pre-existing, excluded), ${Math.round((Date.now() - t0) / 1000)} s`);
const baselineFailed = new Set(base.failed);
// Warm the native impact checkpoint on the clean, indexed baseline (what a green run does in normal use). Without it native
// answers cold-state/fullRequired and nothing can be proven unaffected, which would make every comparison vacuous.
{
  const warm = await uve.planWithUve({ root: scratch, universe, changed: [], runner: { name: 'vitest' }, semanticEnabled: false });
  // A green run also notes the environment of what passed; without that note every test is required again.
  uve.recordEnvironment(scratch, universe.filter((f) => !baselineFailed.has(f)), { runner: { name: 'vitest' } });
  const c = await uve.commitImpactCheckpoint(warm);
  console.error(`[uve-shadow] native checkpoint: ${JSON.stringify(c)} authority=${warm.authority}`);
  if (!c.committed) throw new Error(`native checkpoint not committed (${c.reason}); refusing a vacuous run`);
}

const results = [];
const gitRaw = (a) => sh('git', a).stdout;
for (const m of MUTATIONS) {
  if (only && !only.has(m.id)) continue;
  const abs = path.join(scratch, m.file);
  const orig = fs.readFileSync(abs, 'utf8');
  m.from = m.from.replace(/\\n/g, '\n'); m.to = m.to.replace(/\\n/g, '\n');
  // What the mutation actually does: a clean rerun can retire a miss (uve.mjs SUPERSEDE_RULE) only for the identical mutation.
  const mutationDigest = crypto.createHash('sha256').update(JSON.stringify([m.category, m.kind, m.file, m.from, m.to])).digest('hex');
  const n = orig.split(m.from).length - 1;
  if (n !== 1) { results.push({ id: m.id, kind: m.kind, file: m.file, mutationDigest, error: `mutation anchor matched ${n} times` }); continue; }
  try {
    fs.writeFileSync(abs, orig.replace(m.from, () => m.to));
    refreshIndex(m.file); // the normal flow: index refreshed after an edit
    // changed = the mutated file + any non-generated dirt (generated outputs are filtered by uve.mjs itself)
    const changed = changedPaths(sh('git', ['diff', '--name-only']).stdout, sh('git', ['ls-files', '--others', '--exclude-standard']).stdout);
    fs.rmSync(path.join(scratch, '.ukit', 'storage', 'uve', 'evidence'), { recursive: true, force: true }); // no cached test evidence in shadow (the native impact checkpoint is kept)
    const plan = await runBlindSelection(uve, { root: scratch, universe, changed }); // blind boundary: scripts/bench/uve-shadow-select.mjs
    const nothingChosen = vacuousPlan(m, plan); if (nothingChosen) throw new Error(`mutation ${m.id}: ${nothingChosen}`);
    const selected = new Set(Object.keys(plan.files).filter((f) => plan.files[f].status === 'required'));
    const acct = plan.counts.required + plan.counts.cached + plan.counts.unaffected + plan.counts.executed;
    const run = runVitest(DIRS, `m${m.id}`);
    const failing = run.failed.filter((f) => !baselineFailed.has(f));
    const detected = failing.length > 0;
    const outside = failing.filter((f) => !selected.has(f));
    // Harness rule (uve-shadow-confirm.mjs): an outside-selection failure counts as a miss only if it reproduces alone
    // under the mutation and passes alone on the unmutated baseline; the rest stay in the artifact as unconfirmed.
    const mutatedText = orig.replace(m.from, () => m.to);
    const { confirmed: falseNeg, unconfirmed, confirmedEvidence } = await confirmMisses({
      candidates: outside,
      rerun: async (file, { mutated }) => {
        fs.writeFileSync(abs, mutated ? mutatedText : orig);
        try { const r = runVitest([file], `m${m.id}-iso`); return { failed: r.failed.length > 0, detail: r.failed.length ? r.detail : null }; } finally { fs.writeFileSync(abs, mutatedText); }
      },
    });
    results.push({ id: m.id, category: m.category, kind: m.kind, file: m.file, mutationDigest, authority: plan.authority, changed, forcedAll: plan.forcedAll, selected: selected.size, universe: universe.length, accountingEqual: acct === universe.length, counts: plan.counts, selectionRatio: +(selected.size / universe.length).toFixed(4), failingTests: failing, detected, outsideSelection: outside, falseNegatives: falseNeg, falseNegativeEvidence: confirmedEvidence, unconfirmedOutside: unconfirmed });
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
  schema: 2, kind: 'uve-shadow', date: new Date().toISOString(), head: sh('git', ['rev-parse', 'HEAD']).stdout.trim(), snapshot, rulesHash: uve.rulesHash(), platform: uve.prebuildKey(), producingVersion: JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version, suiteDirs: DIRS, universe: universe.length, baselineFailing: base.failed,
  accountingEqualAll: ok.every((r) => r.accountingEqual), mutations: ok.length, mutationsDetectedByTests: detectedOnes.length, failingTestFilesTotal: totalFailing, falseNegatives: totalFN, unconfirmedOutsideTotal: ok.reduce((a, r) => a + (r.unconfirmedOutside?.length ?? 0), 0),
  recall: totalFailing ? +((totalFailing - totalFN) / totalFailing).toFixed(4) : null,
  meanSelectionRatio: ok.length ? +(ok.reduce((a, r) => a + r.selectionRatio, 0) / ok.length).toFixed(4) : null,
  note: 'recall = failing test files inside the UVE selection / all failing test files; a false negative is a failing file outside the selection that fails alone more often under the mutation than on the baseline, 5 interleaved reruns per side (uve-shadow-confirm.mjs); other outside-selection failures are kept as unconfirmedOutside with their rerun evidence. Selection = status required (cached evidence not applied in shadow).',
  missRule: uve.SHADOW_MISS_RULE,
  results,
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ mutations: out.mutations, detected: out.mutationsDetectedByTests, failing: totalFailing, falseNegatives: totalFN, recall: out.recall, meanSelectionRatio: out.meanSelectionRatio, out: outFile }));
// Gate production is separate and evidence-driven: `node template_project/.claude/ukit/index/test-batches.mjs uve gate --evaluate`.
process.exit(totalFN === 0 && !results.some((r) => r.error) ? 0 : 1);
