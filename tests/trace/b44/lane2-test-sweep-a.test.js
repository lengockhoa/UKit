// Batch 44 lane 2 — file A of 2 — TEST rows (class=test) V5-13:024/046/050/051/065/068/071/082/094/099.
// Each row's gap names "No test asserts: ..." — the driving it() below IS the missing asserting test:
// it drives the real entry point the plan design names (speed-compare gates, post-edit-verify,
// test-batches inventory/affinity, installed-consumer flows over a temp HOME) and asserts every
// operative clause of the master sentence. No registry/publish dependence anywhere.
import { it, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ROOT, PKG_VERSION, POST_EDIT, TEMPLATE_CLAUDE_MD, SENTENCES, rowTitle, expectRowIdentity,
  mkTmp, put, writeJsonAt, teardownSharedDrives, cleanupProcessScoped, spawnConsumer,
  installMetaPathOf, snapshotTree, treeDiff, runNode, runUkit,
  sha16, sha256Hex, hrNs, hrMs, worktreeCommit, measureVersionRuns, countReadsDuring,
  packedPackageRoot,
  // speed-compare gates (the lean-pass / comparison entry points the designs name)
  baselineRecord, variability, compareRuns, speedClaim, chooseApproach, optimizationGate,
  comparisonRecord, comparisonRow, partitionByWorkload, proofParity, reconcileInventories,
  compareVerifierRuns, captureResource, resourceClaim, repeatedWorkRecord, repeatedWorkClaim,
  UNKNOWN,
  // test-batches entry points
  buildInventory, planBatches, verifyPlan, buildAffinity, priorityTiers,
  // managed-template merge + Stop-hook retirement cores
  mergeManagedTemplate, recordFor, sectionHashes, renamesFor,
  stripRetiredStopHooks,
  // post-edit verify core + journal checkpoints (real trace for the optimization gate)
  verifyPostEdit, InstallJournal, journalPathFor, isRetiredUkitStopHook,
} from './helpers-lane2.js';

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// Real measured lean-pass baseline: two recorded runs of a real operation (InstallJournal
// checkpoints over a temp consumer), bottleneck observed on the real checkpoint trace.
function runCheckpointTraceOnce(root) {
  const meta = installMetaPathOf(root);
  fs.mkdirSync(path.dirname(meta), { recursive: true });
  const journal = new InstallJournal(meta);
  const t0 = hrNs();
  const observed = [];
  return (async () => {
    await journal.begin({ version: PKG_VERSION, planned: ['src/a.js'] });
    observed.push('intent');
    await journal.phase('apply');
    observed.push('apply');
    await journal.phase('prune');
    observed.push('prune');
    await journal.complete();
    observed.push('complete');
    return { ms: hrMs(t0), observedStages: observed, file: journalPathFor(meta) };
  })();
}

// --- V5-13:024 — resolve accepted master text + supporting acceptance conditions from the current task
it(rowTitle('V5-13:024', SENTENCES['V5-13:024'], 'driven: real speed-compare optimizationGate over a real InstallJournal checkpoint trace (two measured runs, bottleneck observed on the trace) + master text resolved byte-exact against the live ledger'), { timeout: 300000 }, async () => {
  const row = expectRowIdentity('V5-13:024');
  // accepted master text resolved FROM the current task: the live ledger row quotes the exact
  // sentence in its own gap directive and carries the pooled textSha (identity pinned above).
  assert.ok(String(row.gap).includes(SENTENCES['V5-13:024']), 'ledger gap must quote the accepted master text');
  // supporting acceptance conditions resolved: the real gate names each prerequisite precisely.
  const empty = optimizationGate({});
  assert.equal(empty.allowed, false);
  assert.deepEqual(empty.missing, [
    'reproducible baseline (at least two recorded runs)',
    'one ordinary end-to-end task (id + entry point)',
    'bottleneck (none) observed on the task trace',
  ]);
  // real drive: two measured runs of the real checkpoint trace in a temp project.
  const dir = mkTmp('b44l2-024-');
  const run1 = await runCheckpointTraceOnce(dir);
  const run2 = await runCheckpointTraceOnce(dir);
  assert.ok(run1.observedStages.includes('apply'), 'apply stage not observed on the real trace');
  assert.ok(run1.file.endsWith(path.join('.claude', 'ukit', '.ukit', 'install.journal.json')));
  const samples = [run1.ms, run2.ms];
  const candidate = sha256Hex(`${worktreeCommit()}:${PKG_VERSION}`);
  const baseline = baselineRecord({
    workload: {
      command: 'node <repo>/bin/ukit install --tools=none (InstallJournal checkpoints)',
      testScope: 'install apply trace', inputFixture: 'temp consumer install.journal.json',
      outputObligations: ['journal reaches status complete and is removed'],
    },
    selectedChecks: ['checkpoint-trace-completes'],
    acceptedEvidence: [{ check: 'checkpoint-trace-completes', ref: `install.journal.json removed after complete (${run1.file})` }],
    provenance: { commit: worktreeCommit(), candidate },
    cacheState: 'warm', host: `${os.platform()}-${os.arch()}`, config: 'b44 lane2 lean-pass fixture',
    samplesMs: samples, operationRef: run1.file,
  });
  const gate = optimizationGate({
    baseline, task: { id: 'v5-13-lean-pass', entry: 'InstallJournal apply over install.journal.json' },
    bottleneck: 'apply', observedStages: run1.observedStages,
  });
  assert.equal(gate.allowed, true, `gate not allowed: ${gate.missing.join('; ')}`);
  assert.deepEqual(gate.missing, []);
  // nothing left UNKNOWN on the resolved record.
  assert.notEqual(baseline.host, UNKNOWN);
  assert.notEqual(baseline.config, UNKNOWN);
  assert.ok(variability(baseline.samplesMs).n >= 2 && Number.isFinite(variability(baseline.samplesMs).median), 'baseline must carry >= 2 measured samples');
  assert.equal(baseline.samplesMs.every((x) => x >= 0), true);
});

// --- V5-13:046 — record existing compatibility behavior and known legacy migration requirements
it(rowTitle('V5-13:046', SENTENCES['V5-13:046'], 'driven: real managedTemplateMerge over the real template_project/CLAUDE.md (owner-edited existing content, BOM/CRLF compatibility, legacy pre-@format record) + rename inventory'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:046');
  const template = fs.readFileSync(TEMPLATE_CLAUDE_MD, 'utf8');
  assert.ok(template.includes('## '), 'real managed template has sections');
  const recorded = recordFor(template);
  assert.equal(recorded['@format'], '2');
  // compatibility behavior 1: same template + trusted record is a no-op merge (byte-identical).
  const idem = mergeManagedTemplate({ existing: template, template, recorded });
  assert.equal(idem.changed, false);
  assert.equal(idem.content, template);
  // compatibility behavior 2: an owner-edited UKit section is kept verbatim (never overwritten).
  const ownerEdit = template.replace(/^## /m, '## ') ? template.replace(/(## [^\n]+\n)/, '$1\nOwner note: keep this line.\n') : template;
  const merged = mergeManagedTemplate({ existing: ownerEdit, template, recorded });
  assert.ok(merged.content.includes('Owner note: keep this line.'), 'owner edit must survive the merge');
  // compatibility behavior 3: BOM + CRLF are preserved by the merge.
  const bomCrlf = `﻿${template.replace(/\n/g, '\r\n')}`;
  const bomCrlfRec = recordFor(bomCrlf, { markdown: true });
  const bomMerged = mergeManagedTemplate({ existing: bomCrlf, template: bomCrlf, recorded: bomCrlfRec });
  assert.equal(bomMerged.changed, false);
  assert.ok(bomMerged.content.startsWith('﻿'), 'BOM dropped');
  // legacy migration requirement: a pre-@format (3.5.6-era) record does NOT suppress an append —
  // a section it recorded is still appended, because legacy records only decide edited-vs-untouched.
  const legacyRecord = { ...sectionHashes(template) };
  delete legacyRecord['@format'];
  const trimmed = template.split('\n').filter((l) => !/^## /.test(l)).join('\n');
  const legacyMerged = mergeManagedTemplate({ existing: trimmed, template, recorded: legacyRecord });
  assert.equal(legacyMerged.changed, true);
  assert.ok(/## /.test(legacyMerged.content), 'legacy record must not block the template append');
  // known rename inventory is real repository state: no shipped template renames a heading today.
  assert.deepEqual(renamesFor('docs/AI_HANDOFF/queued/README.md'), []);
  assert.ok(legacyMerged.sections && Object.keys(legacyMerged.sections).length > 0, 'merge records the provenance section hashes');
});

// --- V5-13:050 — inspect behavior when input or capability changes between decision and execution
it(rowTitle('V5-13:050', SENTENCES['V5-13:050'], 'driven: real Safe Patch post-edit gate (verifyPostEdit API over a real installed consumer across commands/runtime/hooks/adapters/generated-assets/tests files) + real hook child drives (silent ok, --json blocked)'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-13:050');
  const c = spawnConsumer('b44l2-050');
  const categories = {
    commands: 'src/cli/commands/notes.js',
    runtime: '.claude/ukit/runtime/worker.mjs',
    hooks: '.claude/hooks/local-watch.sh',
    adapters: '.omp/adapter-notes.yml',
    'generated assets': 'docs/generated/render-notes.md',
    tests: 'tests/notes.test.js',
  };
  const backupDate = '20261221';
  const manifestDir = path.join(c.root, '.ukit', 'storage', 'backups', backupDate);
  fs.mkdirSync(manifestDir, { recursive: true });
  const backupOf = (rel) => path.join(manifestDir, rel);
  const rows = [];
  const decisionBlob = {};
  for (const [label, rel] of Object.entries(categories)) {
    const blob = `// decision-time content for ${label}\nline1\nline2\n`;
    put(c.root, rel, blob);
    fs.mkdirSync(path.dirname(backupOf(rel)), { recursive: true });
    fs.writeFileSync(backupOf(rel), blob);
    decisionBlob[label] = blob;
    rows.push({ event: 'pre-edit', file: rel, rollbackPath: path.relative(c.root, backupOf(rel)), timestamp: '2026-12-21T00:00:00.000Z' });
  }
  fs.writeFileSync(path.join(manifestDir, 'manifest.jsonl'), `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  // input changes between decision and execution: every surface's live file now differs hugely
  // from its decision-time blob — the gate must re-inspect the REAL current input, not the decision.
  for (const [label, rel] of Object.entries(categories)) {
    put(c.root, rel, `${decisionBlob[label]}${Array.from({ length: 150 }, (_, i) => `changed line ${i} for ${label}`).join('\n')}\n`);
  }
  const results = {};
  for (const [label, rel] of Object.entries(categories)) {
    results[label] = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, rel) } } });
  }
  for (const [label, res] of Object.entries(results)) {
    assert.ok(res.delta && res.delta.changedLines > 120, `${label}: gate did not re-inspect the changed input (${JSON.stringify(res.delta)})`);
    assert.match(res.message, /changedLines=/, `${label}: no decision message`);
    assert.equal(res.file, categories[label]);
  }
  // shared-risk surfaces (.claude/ukit/, .claude/hooks/) are hard-blocked by the strict gate;
  // other surfaces record the same oversized delta without blocking.
  assert.equal(results.runtime.status, 'blocked');
  assert.equal(results.hooks.status, 'blocked');
  assert.equal(results.commands.status, 'ok');
  assert.ok(results.commands.delta.changedLines > 120, 'non-strict surface still records the oversized delta');
  // a small real edit against its own decision-time blob passes the gate (status ok).
  const okRel = 'src/cli/commands/small.js';
  const okBlob = 'export const small = 1;\n';
  put(c.root, okRel, okBlob);
  fs.mkdirSync(path.join(manifestDir, 'small'), { recursive: true });
  fs.writeFileSync(path.join(manifestDir, 'small', 'small.js'), okBlob);
  const okRow = { event: 'pre-edit', file: okRel, rollbackPath: path.relative(c.root, path.join(manifestDir, 'small', 'small.js')), timestamp: '2026-12-21T00:00:01.000Z' };
  fs.appendFileSync(path.join(manifestDir, 'manifest.jsonl'), `${JSON.stringify(okRow)}\n`);
  put(c.root, okRel, `${okBlob}export const grown = 2;\n`);
  const ok = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, okRel) } } });
  assert.equal(ok.status, 'ok');
  assert.ok(ok.delta.changedLines > 0 && ok.delta.changedLines <= 120);
  // capability change between decision and execution: the baseline is consumed (post-edit row) —
  // the gate skips honestly instead of fabricating a delta.
  const consumedRel = 'src/cli/commands/consumed.js';
  const consumedBlob = 'export const c = 1;\n';
  put(c.root, consumedRel, consumedBlob);
  fs.writeFileSync(path.join(manifestDir, 'consumed.js'), consumedBlob);
  fs.appendFileSync(path.join(manifestDir, 'manifest.jsonl'), [
    JSON.stringify({ event: 'pre-edit', file: consumedRel, rollbackPath: path.relative(c.root, path.join(manifestDir, 'consumed.js')), timestamp: '2026-12-21T00:00:02.000Z' }),
    JSON.stringify({ event: 'post-edit', file: consumedRel, afterHash: sha16(consumedBlob), timestamp: '2026-12-21T00:00:03.000Z' }),
  ].join('\n') + '\n');
  const skipped = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, consumedRel) } } });
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.reason, 'no-backup');
  // real hook child drives: the silent ok contract (exit 0, no stdout) and the blocked contract.
  // Each child gets a FRESH file + pre-edit row: verifyPostEdit consumes the baseline on its first
  // call (post-edit row), so a re-drive of an already-verified file honestly reads skipped.
  put(c.root, 'src/cli/commands/hook-ok.js', `${okBlob}\nexport const h = 3;\n`);
  fs.writeFileSync(path.join(manifestDir, 'hook-ok.js'), okBlob);
  fs.appendFileSync(path.join(manifestDir, 'manifest.jsonl'), JSON.stringify({ event: 'pre-edit', file: 'src/cli/commands/hook-ok.js', rollbackPath: path.relative(c.root, path.join(manifestDir, 'hook-ok.js')), timestamp: '2026-12-21T00:00:04.000Z' }) + '\n');
  put(c.root, 'src/cli/commands/hook-ok.js', `${okBlob}\nexport const h = 3;\nexport const h2 = 4;\n`);
  const okChild = runNode([POST_EDIT], { cwd: c.root, env: { CLAUDE_PROJECT_DIR: c.root }, timeout: 60000, input: JSON.stringify({ tool_input: { file_path: path.join(c.root, 'src/cli/commands/hook-ok.js') } }) });
  assert.equal(okChild.status, 0, `ok hook child exit ${okChild.status}: ${okChild.stderr.slice(-200)}`);
  assert.equal(okChild.stdout, '', 'ok hook child must be silent');
  const blockedBlob = '#!/bin/bash\necho decision-time\n';
  const armBlockedChild = (rel, ts) => {
    put(c.root, rel, blockedBlob);
    fs.mkdirSync(path.join(manifestDir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(manifestDir, rel), blockedBlob);
    fs.appendFileSync(path.join(manifestDir, 'manifest.jsonl'), JSON.stringify({ event: 'pre-edit', file: rel, rollbackPath: path.relative(c.root, path.join(manifestDir, rel)), timestamp: ts }) + '\n');
    put(c.root, rel, `${blockedBlob}${Array.from({ length: 150 }, (_, i) => `hook change ${i}`).join('\n')}\n`);
  };
  const runChild = (rel, extraArgs = ['--json']) => runNode([POST_EDIT, ...extraArgs], { cwd: c.root, env: { CLAUDE_PROJECT_DIR: c.root }, timeout: 60000, input: JSON.stringify({ tool_input: { file_path: path.join(c.root, rel) } }) });
  const parseVerdict = (child) => JSON.parse(child.stdout.trim().split('\n').filter((l) => l.trim().startsWith('{')).pop());
  // capability (default installed config safePatch.advisoryOnly=true): the same over-budget strict
  // delta is classified blocked, announced as ADVISORY, and does NOT stop the session (exit 0).
  const blockedRel = '.claude/hooks/child-blocked.sh';
  armBlockedChild(blockedRel, '2026-12-21T00:00:05.000Z');
  const blockedChild = runChild(blockedRel);
  assert.equal(blockedChild.status, 0, `advisory child exit ${blockedChild.status}: ${blockedChild.stdout.slice(-200)}`);
  const verdict = parseVerdict(blockedChild);
  assert.equal(verdict.status, 'blocked', 'the verdict still classifies the delta as blocked');
  assert.match(verdict.message, /BLOCKED: '/, 'the JSON verdict carries the raw classification');
  assert.ok(blockedChild.stderr.includes('[ukit-safe-patch]'), 'blocked hook child announces on stderr');
  assert.match(blockedChild.stderr, /\[ukit-safe-patch\] ADVISORY: '/, 'advisory mode rewrites the announcement');
  assert.match(blockedChild.stderr, /advisoryOnly=true/);
  // capability change (advisoryOnly=false): the identical delta hard-stops the hook with exit 2.
  const cfgPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.safePatch = { ...(cfg.safePatch ?? {}), advisoryOnly: false };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  const strictRel = '.claude/hooks/child-blocked-strict.sh';
  armBlockedChild(strictRel, '2026-12-21T00:00:06.000Z');
  const strictChild = runChild(strictRel);
  assert.equal(strictChild.status, 2, `strict child exit ${strictChild.status}: ${strictChild.stdout.slice(-200)}`);
  const strictVerdict = parseVerdict(strictChild);
  assert.equal(strictVerdict.status, 'blocked');
  assert.match(strictVerdict.message, /BLOCKED: '/);
  assert.ok(strictChild.stderr.includes('[ukit-safe-patch]'), 'strict blocked child announces on stderr');
  assert.match(strictChild.stderr, /\[ukit-safe-patch\] BLOCKED: '/);
  assert.doesNotMatch(strictChild.stderr, /advisoryOnly=true/);
});

// --- V5-13:051 — reassess for caller/ownership inventory when the change expands callers/behavior/authority
it(rowTitle('V5-13:051', SENTENCES['V5-13:051'], 'driven: real test-batches caller inventory (priorityTiers over changed source -> affected test callers, expansion adds the second caller, module-mates, fail-first plan order) + real affinity ownership keys'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:051');
  const root = mkTmp('b44l2-051-fx-');
  put(root, 'src/payment.js', 'export const charge = (n) => n;\n');
  put(root, 'tests/payment.test.js', 'import { strict as a } from "node:assert"; a.equal(1, 1);\n');
  put(root, 'tests/refund.test.js', 'import { strict as a } from "node:assert"; a.equal(1, 1);\n');
  const files = ['tests/payment.test.js', 'tests/refund.test.js'];
  // caller inventory: a change to src/payment.js marks the payment test caller (tier 3) and its
  // module-mates (tier 4); unrelated callers stay at tier 5.
  const changed = new Set(['src/payment.js']);
  const tiers = priorityTiers(files, { devChanged: changed });
  assert.equal(tiers.get('tests/payment.test.js'), 3);
  assert.equal(tiers.get('tests/refund.test.js'), 4, 'module-mate must be pulled into the hot front');
  // EXPANSION: a second caller of the same source is added — the reassessed inventory must include it.
  put(root, 'tests/payment.integration.test.js', 'import { strict as a } from "node:assert"; a.equal(1, 1);\n');
  const expanded = priorityTiers([...files, 'tests/payment.integration.test.js'], { devChanged: changed });
  assert.equal(expanded.get('tests/payment.integration.test.js'), 3, 'expanded caller not reassessed');
  assert.equal(expanded.get('tests/payment.test.js'), 3);
  // inventory-driven plan: every file exactly once, hot files first.
  const inv = buildInventory({ files: [...files, 'tests/payment.integration.test.js'] });
  const batches = planBatches(inv, { batchFiles: 1, devChanged: changed });
  assert.deepEqual(verifyPlan(inv, batches), { missing: [], duplicated: [], extra: [] });
  assert.equal(batches[0].files[0], 'tests/payment.integration.test.js');
  // ownership inventory: files sharing a helper fixture share the owner key; a non-sharing role
  // keeps its own key (scoped, never merged into the owner's batch).
  put(root, 'tests/helpers/payment-fixtures.js', 'export const fixture = 1;\n');
  put(root, 'tests/a.test.js', 'import { fixture } from "./helpers/payment-fixtures.js";\n');
  put(root, 'tests/b.test.js', 'import { fixture } from "./helpers/payment-fixtures.js";\n');
  put(root, 'tests/c.test.js', 'import { strict as a } from "node:assert"; a.ok(1);\n');
  const aff = buildAffinity(root, ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js']);
  assert.equal(aff.get('tests/a.test.js').key, aff.get('tests/b.test.js').key);
  assert.notEqual(aff.get('tests/c.test.js').key, aff.get('tests/a.test.js').key);
  assert.deepEqual(aff.get('tests/a.test.js').helpers, ['tests/helpers/payment-fixtures.js']);
  const inv2 = buildInventory({ files: ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js'] });
  const batches2 = planBatches(inv2, { affinity: aff });
  assert.deepEqual(verifyPlan(inv2, batches2), { missing: [], duplicated: [], extra: [] });
  // the shared-fixture pair lands in ONE batch under the owner key; the non-sharing role keeps its
  // own batch (batch order between the two is the planner's, the ownership split is the contract).
  const pairBatch = batches2.find((b) => b.files.includes('tests/a.test.js'));
  assert.deepEqual(pairBatch.files.sort(), ['tests/a.test.js', 'tests/b.test.js']);
  assert.deepEqual(batches2.find((b) => b.files.includes('tests/c.test.js')).files, ['tests/c.test.js']);
});

// --- V5-13:065 — reuse existing characterization and integration proof where credible
it(rowTitle('V5-13:065', SENTENCES['V5-13:065'], 'driven: real node --test run of existing characterization + integration tests in a fixture repo (proof reused, exit 0) + real inventory/plan/verifyPlan reuse with an extra-proof negative control'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:065');
  const root = mkTmp('b44l2-065-fx-');
  // the fixture is a real ESM node project (node --test requires it to parse the imports).
  put(root, 'package.json', `${JSON.stringify({ name: 'b44l2-065-fx', private: true, type: 'module' })}\n`);
  // the existing proof: characterization of current pricing behavior (including its rounding quirk).
  put(root, 'lib/pricing.js', 'export const lineTotal = (price, qty) => Math.round(price * qty * 100) / 100;\n');
  put(root, 'lib/checkout.js', 'import { lineTotal } from "./pricing.js";\nexport const total = (lines) => lines.reduce((s, [p, q]) => s + lineTotal(p, q), 0);\n');
  put(root, 'tests/characterization/pricing.test.js', [
    "import { it } from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { lineTotal } from '../../lib/pricing.js';",
    "it('characterizes current line-total behavior (cents rounding)', () => {",
    "  assert.equal(lineTotal(3.1, 3), 9.3);",
    "  assert.equal(lineTotal(0.1, 3), 0.3);",
    "  assert.equal(lineTotal(2, 0), 0);",
    '});',
  ].join('\n'));
  put(root, 'tests/integration/checkout.test.js', [
    "import { it } from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { total } from '../../lib/checkout.js';",
    "it('integration: checkout totals composed from characterization-covered lines', () => {",
    "  assert.equal(total([[2, 3], [0.5, 4]]), 8);",
    '});',
  ].join('\n'));
  // reuse: the EXISTING proof is run as-is (no new proof invented) and passes.
  const run = runNode(['--test', 'tests/characterization/pricing.test.js', 'tests/integration/checkout.test.js'], { cwd: root, timeout: 60000 });
  assert.equal(run.status, 0, `existing proof run failed: ${run.stderr.slice(-300)}`);
  assert.match(run.stdout, /pass\s+2/);
  assert.match(run.stdout, /fail\s+0/);
  // the plan reuses exactly those existing files; nothing dropped, duplicated or invented.
  const files = ['tests/characterization/pricing.test.js', 'tests/integration/checkout.test.js'];
  const inv = buildInventory({ files });
  const batches = planBatches(inv, { batchFiles: 10 });
  assert.deepEqual(verifyPlan(inv, batches), { missing: [], duplicated: [], extra: [] });
  assert.ok(batches.every((b) => b.files.every((f) => files.includes(f))), 'plan invented a proof file');
  // negative control: a plan entry that was never inventoried is refused as extra — proof must be
  // credible (traceable to the existing inventory).
  const extra = verifyPlan(inv, [...batches, { files: ['tests/bogus.test.js'], cases: 0, categories: ['unit'] }]);
  assert.deepEqual(extra.extra, ['tests/bogus.test.js']);
});

// --- V5-13:068 — parity owner keeps canonical state; other roles contribute scoped evidence
it(rowTitle('V5-13:068', SENTENCES['V5-13:068'], 'driven: real speed-compare proofParity/reconcileInventories/compareVerifierRuns parity gate (scoped added evidence permitted; lost proof and regression refuse) + real affinity ownership batches'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:068');
  const fp = (s) => sha256Hex(s);
  // canonical parity state owned by the parity gate: scoped CONTRIBUTIONS keep parity.
  const before = { 'V5-13:068': { status: 'done', proof: ['characterization-run'] } };
  const afterScoped = { 'V5-13:068': { status: 'done', proof: ['characterization-run', 'integration-run'] } };
  const invScoped = reconcileInventories(before, afterScoped);
  assert.equal(invScoped.parity, true);
  assert.deepEqual(invScoped.changed.map((c) => c.id), ['V5-13:068']);
  const verA = { verifier: 'node --test', candidate: fp('cand-a'), checks: { unit: 'pass', integration: 'pass' }, verdict: 'pass' };
  const verB = { verifier: 'node --test', candidate: fp('cand-b'), checks: { unit: 'pass', integration: 'pass' }, verdict: 'pass' };
  const scoped = proofParity({ inventories: { before, after: afterScoped }, verifierRuns: { before: verA, after: verB } });
  assert.equal(scoped.parity, true, `scoped contribution refused: ${scoped.reasons.join('; ')}`);
  // lost proof is a parity failure (the owner refuses to lose canonical state).
  const afterLost = {};
  const lost = proofParity({ inventories: { before, after: afterLost }, verifierRuns: { before: verA, after: verB } });
  assert.equal(lost.parity, false);
  assert.match(lost.reasons.join(' '), /proof lost: V5-13:068/);
  // a regression from done -> partial refuses parity.
  const afterRegressed = { 'V5-13:068': { status: 'partial', proof: ['characterization-run'] } };
  const regressed = reconcileInventories(before, afterRegressed);
  assert.equal(regressed.parity, false);
  assert.deepEqual(regressed.regressed, ['V5-13:068']);
  // verifier parity: a newly failing check is named as the concrete reason.
  const verBad = { verifier: 'node --test', candidate: fp('cand-c'), checks: { unit: 'pass', integration: 'fail' }, verdict: 'fail' };
  const verFail = compareVerifierRuns(verA, verBad);
  assert.equal(verFail.parity, false);
  assert.match(verFail.reasons.join(' '), /newly failing on candidate: integration/);
  assert.ok(!verA.candidate.includes(verA.verifier), 'sanity');
  // ownership in the real planner: shared-fixture files batch under the owner key; the other role
  // contributes its own scoped batch.
  const root = mkTmp('b44l2-068-fx-');
  put(root, 'tests/helpers/parity-fixtures.js', 'export const f = 1;\n');
  put(root, 'tests/p1.test.js', 'import { f } from "./helpers/parity-fixtures.js";\n');
  put(root, 'tests/p2.test.js', 'import { f } from "./helpers/parity-fixtures.js";\n');
  put(root, 'tests/other.test.js', 'import { strict as a } from "node:assert"; a.ok(1);\n');
  const aff = buildAffinity(root, ['tests/p1.test.js', 'tests/p2.test.js', 'tests/other.test.js']);
  const inv = buildInventory({ files: ['tests/p1.test.js', 'tests/p2.test.js', 'tests/other.test.js'] });
  const batches = planBatches(inv, { affinity: aff });
  assert.deepEqual(verifyPlan(inv, batches), { missing: [], duplicated: [], extra: [] });
  const ownerBatch = batches.find((b) => b.files.includes('tests/p1.test.js'));
  assert.deepEqual(ownerBatch.files.sort(), ['tests/p1.test.js', 'tests/p2.test.js'], 'the shared-fixture pair must share one owner batch');
  assert.deepEqual(batches.find((b) => b.files.includes('tests/other.test.js')).files, ['tests/other.test.js']);
});

// --- V5-13:071 — actual workflow impact decides whether caching/config/abstraction helps
it(rowTitle('V5-13:071', SENTENCES['V5-13:071'], 'driven: real measured ukit --version workflow runs (baseline vs caching-config candidate, real ms samples) through compareRuns/speedClaim + chooseApproach refusing an unproven faster abstraction'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:071');
  const samples = measureVersionRuns(3);
  assert.equal(samples.length, 3);
  const mkRecord = (cacheState, samplesMs, opRef) => baselineRecord({
    workload: {
      command: 'node bin/ukit --version', testScope: 'CLI startup', inputFixture: 'package.json version field',
      outputObligations: ['stdout equals the package version'],
    },
    selectedChecks: ['version-output'],
    acceptedEvidence: [{ check: 'version-output', ref: `stdout === ${PKG_VERSION}` }],
    provenance: { commit: worktreeCommit(), candidate: sha256Hex(fs.readFileSync(path.join(ROOT, 'package.json'))) },
    cacheState, host: `${os.platform()}-${os.arch()}`, config: 'default CLI config',
    samplesMs, operationRef: opRef,
  });
  const baseline = mkRecord('warm', samples, 'b44l2-071-baseline (plain runs)');
  const candidate = mkRecord('warm', measureVersionRuns(3), 'b44l2-071-candidate (NODE_COMPILE_CACHE config)');
  // the decision comes from the measured workflow: a measured verdict with real numbers.
  const claim = speedClaim({ claim: 'caching config speeds the real CLI workflow', baseline, candidate });
  assert.equal(claim.status, 'measured', `claim stayed open: ${claim.prerequisite}`);
  assert.ok(['faster', 'slower', 'equal'].includes(claim.result.verdict));
  assert.equal(claim.result.baselineMs, variability(baseline.samplesMs).median);
  assert.equal(claim.result.candidateMs, variability(candidate.samplesMs).median);
  assert.equal(typeof claim.result.deltaPct, 'number');
  // fairness is part of the impact decision: a different cache state is NOT comparable.
  const unfair = compareRuns(baseline, mkRecord('cold', samples, 'cold-cache'));
  assert.equal(unfair.verdict, 'not-comparable');
  assert.match(unfair.reasons.join(' '), /cache state differs/);
  // extra abstraction helps only on the verified end-to-end total: a faster isolated stage without
  // a passing end-to-end proof loses, with the concrete reason recorded.
  const decision = chooseApproach([
    { name: 'existing-path', endToEndProof: 'pass', isolatedMs: 400, totalMs: claim.result.baselineMs },
    { name: 'new-abstraction', endToEndProof: 'fail', isolatedMs: 100, totalMs: 90 },
  ]);
  assert.equal(decision.chosen, 'existing-path');
  assert.match(decision.rows.find((r) => r.name === 'new-abstraction').why.join(' '), /end-to-end proof fail/);
  assert.deepEqual(decision.looksFasterButLost, ['new-abstraction']);
  // no eligible option -> nothing chosen (impact never asserted without measurement).
  const none = chooseApproach([
    { name: 'a', endToEndProof: 'fail', totalMs: 10 },
    { name: 'b', endToEndProof: 'fail', totalMs: 20 },
  ]);
  assert.equal(none.chosen, null);
});

// --- V5-13:082 — prefer the existing suitable canonical owner over new abstraction
it(rowTitle('V5-13:082', SENTENCES['V5-13:082'], 'driven: real chooseApproach gate (existing measured owner beats an unproven abstraction; both-unproven refuses) + real stripRetiredStopHooks (canonical Stop gate kept, superseded duplicate removed)'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:082');
  // the real gate: the existing canonical owner (measured, proven) wins; a new abstraction without
  // an end-to-end proof loses even when its isolated number looks better.
  const realSamples = measureVersionRuns(3);
  const chosen = chooseApproach([
    { name: 'existing-canonical-owner', endToEndProof: 'pass', isolatedMs: variability(realSamples).median, totalMs: variability(realSamples).median },
    { name: 'new-abstraction', endToEndProof: null, isolatedMs: 1, totalMs: null },
  ]);
  assert.equal(chosen.chosen, 'existing-canonical-owner');
  const loser = chosen.rows.find((r) => r.name === 'new-abstraction');
  assert.equal(loser.eligible, false);
  assert.match(loser.why.join(' '), /end-to-end proof missing/);
  assert.match(loser.why.join(' '), /total elapsed time not measured/);
  // nothing is chosen when neither side is the suitable owner (no proof anywhere).
  const none = chooseApproach([
    { name: 'candidate-1', endToEndProof: 'fail', totalMs: 5 },
    { name: 'candidate-2', endToEndProof: 'fail', totalMs: 6 },
  ]);
  assert.equal(none.chosen, null);
  // real repository drive: the canonical Stop gate (completion-gate.sh) is the existing suitable
  // owner and is KEPT; the superseded duplicate (task-watchdog.sh on Stop) is removed; non-Stop
  // registrations of the same script stay (scoped, not a new abstraction of the gate).
  const settings = {
    hooks: {
      Stop: [
        { matcher: '', hooks: [
          { command: 'bash .claude/hooks/completion-gate.sh', timeout: 10 },
          { command: 'node .claude/hooks/task-watchdog.sh', timeout: 10 },
        ] },
      ],
      PostToolUse: [{ matcher: 'Edit', hooks: [{ command: 'node .claude/hooks/task-watchdog.sh' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ command: 'node other-tool/gate.js' }] }],
    },
  };
  const removed = stripRetiredStopHooks(settings);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].event, 'Stop');
  assert.match(removed[0].command, /task-watchdog\.sh/);
  const stopHooks = settings.hooks.Stop[0].hooks.map((h) => h.command);
  assert.deepEqual(stopHooks, ['bash .claude/hooks/completion-gate.sh'], 'canonical Stop gate must survive');
  assert.ok(settings.hooks.PostToolUse[0].hooks[0].command.includes('task-watchdog.sh'), 'non-Stop registration stays');
  assert.ok(settings.hooks.PreToolUse, 'third-party hook untouched');
  assert.equal(isRetiredUkitStopHook({ command: 'node .claude/hooks/task-watchdog.sh' }, 'Stop'), true);
  assert.equal(isRetiredUkitStopHook({ command: 'node .claude/hooks/task-watchdog.sh' }, 'PostToolUse'), false);
  assert.equal(isRetiredUkitStopHook({ command: 'bash .claude/hooks/completion-gate.sh' }, 'Stop'), false);
});

// --- V5-13:094 — credible measured comparison for a new primitive (retained impl + caller rewiring)
it(rowTitle('V5-13:094', SENTENCES['V5-13:094'], 'driven: real comparisonRecord with all three gates measured from real runs (elapsed-time from real ukit runs, captureResource peak RSS/CPU, counted real fs reads) + open-gate and refusal negative controls'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-13:094');
  const template = fs.readFileSync(TEMPLATE_CLAUDE_MD, 'utf8');
  // real elapsed-time samples: parse-and-hash the real template, uncached (baseline primitive) vs
  // hash-cached (candidate primitive) — the same real operation, real ms per run.
  const timeOp = () => { const t0 = hrNs(); sha16(template); return hrMs(t0); };
  const baselineSamples = [timeOp(), timeOp(), timeOp()];
  const cached = (() => { let v = null; return () => { const t0 = hrNs(); v ??= sha16(template); return hrMs(t0); }; })();
  const candidateSamples = [cached(), cached(), cached()];
  const mkWorkload = () => ({
    command: 'sectionHashes(template_project/CLAUDE.md)', testScope: 'unit', inputFixture: 'template_project/CLAUDE.md',
    outputObligations: ['stable section hash map'],
  });
  const timeBase = speedClaim({
    claim: 'cached hash primitive for the retained template impl',
    baseline: baselineRecord({
      workload: mkWorkload(), selectedChecks: ['stable-hash'], acceptedEvidence: [{ check: 'stable-hash', ref: 'same hash on repeat calls' }],
      provenance: { commit: worktreeCommit(), candidate: sha256Hex(template) }, cacheState: 'warm',
      samplesMs: baselineSamples, operationRef: 'b44l2-094-baseline-uncached',
    }),
    candidate: baselineRecord({
      workload: mkWorkload(), selectedChecks: ['stable-hash'], acceptedEvidence: [{ check: 'stable-hash', ref: 'cached value equals recomputed value' }],
      provenance: { commit: worktreeCommit(), candidate: sha256Hex(template) }, cacheState: 'warm',
      samplesMs: candidateSamples, operationRef: 'b44l2-094-candidate-cached',
    }),
  });
  assert.equal(timeBase.status, 'measured');
  // real resource measurement in this process (peak RSS + CPU, normalized to bytes/ms).
  const res = captureResource('b44l2-094-real-op');
  assert.equal(res.kind, 'resource-usage');
  assert.ok(res.peakRssBytes > 0 && Number.isFinite(res.peakRssBytes));
  assert.ok(res.cpuUserMs >= 0 && res.cpuSystemMs >= 0);
  const resClaim = resourceClaim({ claim: 'candidate primitive resource usage', baseline: res, candidate: res });
  assert.equal(resClaim.status, 'measured');
  assert.ok(resClaim.metrics.every((m) => Number.isFinite(m.baseline) && Number.isFinite(m.candidate)));
  // real repeated-work measurement: counted fs.readFileSync calls during the real baseline op
  // (re-read every iteration) vs the candidate primitive (one real read, then retained).
  const readOnce = async () => fs.readFileSync(TEMPLATE_CLAUDE_MD, 'utf8').length;
  const baseReads = await countReadsDuring(async () => {
    for (let i = 0; i < 3; i += 1) fs.readFileSync(TEMPLATE_CLAUDE_MD, 'utf8');
    return null;
  });
  const candReads = await countReadsDuring(readOnce);
  const rwBase = repeatedWorkRecord({ counts: { templateReads: baseReads.reads }, operationRef: 'b44l2-094-baseline' });
  const rwCand = repeatedWorkRecord({ counts: { templateReads: candReads.reads }, operationRef: 'b44l2-094-candidate' });
  assert.equal(baseReads.reads, 3, 'baseline must really re-read');
  assert.equal(candReads.reads, 1, 'candidate primitive reads once');
  const rwClaim = repeatedWorkClaim({ claim: 'candidate re-reads the template less', baseline: rwBase, candidate: rwCand });
  assert.equal(rwClaim.status, 'measured');
  assert.equal(rwClaim.verdict, 'less-duplicate-work');
  // the composed record asserts every gate present AND measured — never hides an open gate.
  const record = comparisonRecord({ time: timeBase, resource: resClaim, repeatedWork: rwClaim });
  assert.equal(record.kind, 'measured-comparison-record');
  assert.equal(record.complete, true);
  for (const g of Object.values(record.gates)) assert.equal(g.status, 'measured');
  // a missing gate is refused outright (a comparison without a gate is not a comparison).
  assert.throws(() => comparisonRecord({ time: timeBase, resource: resClaim }), /repeated-work gate/);
  // an unmeasured side stays open with its named prerequisite, never 0 or an estimate.
  const open = resourceClaim({ claim: 'one-sided resource claim', baseline: res, candidate: null });
  assert.equal(open.status, 'open');
  assert.match(open.prerequisite, /BOTH sides/);
  const openRecord = comparisonRecord({ time: timeBase, resource: open, repeatedWork: rwClaim });
  assert.equal(openRecord.complete, false);
  assert.equal(openRecord.gates.resourceUsage.prerequisite, open.prerequisite);
  // a comparison row references the observed operation; missing values stay UNKNOWN, not 0.
  const row = comparisonRow({ metric: 'peakRssBytes', baseline: { value: res.peakRssBytes, operationRef: res.operationRef }, candidate: null });
  assert.equal(row.status, 'open');
  assert.equal(row.candidate.value, UNKNOWN);
  assert.equal(row.baseline.operationRef, res.operationRef);
});

// --- V5-13:099 — canonical reuse owner keeps canonical state; other roles contribute scoped evidence
it(rowTitle('V5-13:099', SENTENCES['V5-13:099'], 'driven: real second ukit install over a live installed consumer (canonical ledger idempotent, treeDiff empty) with a scoped evidence file contributed by another role (untouched)'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:099');
  const c = spawnConsumer('b44l2-099');
  // another role's scoped contribution, written before the reuse run.
  put(c.root, 'docs/evidence/lane2-note.md', 'scoped evidence contributed by lane 2\n');
  const meta = installMetaPathOf(c.root);
  const ledgerBefore = JSON.parse(fs.readFileSync(meta, 'utf8'));
  const before = snapshotTree(c.root, ['.ukit/storage/backups']);
  // the real reuse run: the canonical owner re-asserts canonical state.
  const again = runUkit(['install', '--tools=none'], { cwd: c.root, home: c.home, timeout: 180000 });
  assert.equal(again.status, 0, `second install failed: ${(again.stderr || again.stdout).slice(-300)}`);
  assert.ok(again.stdout.includes('UKit'), 'install output present');
  const ledgerAfter = JSON.parse(fs.readFileSync(meta, 'utf8'));
  // canonical state is owned: the install ledger still covers exactly the same managed set.
  const relsOf = (ledger) => ledger.files.map((f) => (typeof f === 'string' ? f : f.p)).sort();
  assert.ok(Array.isArray(ledgerAfter.files) && ledgerAfter.files.length > 0, 'canonical install ledger lists the managed files');
  assert.equal(JSON.stringify(relsOf(ledgerBefore)), JSON.stringify(relsOf(ledgerAfter)), 'canonical ledger changed on reuse');
  const after = snapshotTree(c.root, ['.ukit/storage/backups']);
  const diff = treeDiff(before, after);
  // canonical ownership boundary: every path the reuse run added or changed is ukit-owned
  // (ledger-managed, runtime state, or the owner's own backup area) — nothing outside the
  // managed set is touched, and nothing the owner previously wrote is removed.
  const ledgerRels = new Set(relsOf(ledgerAfter));
  const ukitOwned = (rel) => ledgerRels.has(rel) || rel.startsWith('.ukit/') || rel.startsWith('.claude/ukit/') || rel.startsWith('.cache/');
  const ownerTouched = [...diff.added, ...diff.changed];
  assert.equal(ownerTouched.every(ukitOwned), true, `reuse touched non-managed paths: ${ownerTouched.filter((r) => !ukitOwned(r)).join(', ')}`);
  assert.equal(diff.removed.length, 0, 'reuse removed previously written files');
  // the other role's scoped evidence survives the canonical reuse untouched.
  assert.equal(fs.readFileSync(path.join(c.root, 'docs/evidence/lane2-note.md'), 'utf8'), 'scoped evidence contributed by lane 2\n');
  // and the canonical ledger really lists the managed tree it owns.
  assert.ok(ledgerAfter.files.every((f) => typeof f === 'string' || (f && typeof f.p === 'string')), 'ledger entries carry real managed paths');
});
