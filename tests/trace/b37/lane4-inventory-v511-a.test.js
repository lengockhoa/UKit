// @test-size large
// b37 lane-4 ownership inventory (V5-11:061-079) — 8 rows, one literal it() each.
//
// Real drives only: npm pack of this worktree + an isolated global install; installed CLI
// drives (`ukit install`, `ukit diff`, `ukit uninstall --dry-run`); the installed src/core
// modules driven in-process (runInstallPipeline, uninstallUkit, readInstallMetadata,
// loadManifest, adapters registry); two measured child processes for the caching comparison
// (V5-11:071). No network, no registry reads. Resource profile: npm pack + global install
// (~2-4 min once), real fixture installs, 2 scan-driver children, all state under os.tmpdir().
// Split from lane4-inventory.test.js (Group A): every it() block moved byte-identical;
// lane4-helpers.mjs and the module-level pack+install memo untouched (re-paid per worker).

// ---------------------------------------------------------------------------
// Group A — ownership inventory over the installed copy (V5-11:061-079)
// ---------------------------------------------------------------------------
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

import {
  ROOT,
  SENTENCES,
  expectGapTie,
  expectRowIdentity,
  gitHead,
  publishRecord,
  installMetaPathOf,
  makeProject,
  runInstalled,
  runInstalledPipeline,
  importInstalled,
  ensureInstalled,
  disposeInstalled,
  installedPackageJson,
  installedWalk,
  inventoryFixture,
  convergeFixture,
  measuredScanDrive,
  decideAdoption,
  driveRecord,
  envOf,
  parseDeliveryStdout,
  ledgerFile,
  ledgerRow,
  kill,
  semverAtLeast,
  versionAtLeast,
  TREE_PACKAGE,
} from './lane4-helpers.mjs';

import {
  baselineRecord,
  captureResource,
  comparisonRecord,
  repeatedWorkClaim,
  repeatedWorkRecord,
  resourceClaim,
  speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';

const deliveryModuleUrl = pathToFileURL(path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs')).href;
const delivery = await import(deliveryModuleUrl);

let ctx;
const withCtx = async () => {
  if (!ctx) ctx = await ensureInstalled();
  return ctx;
};

beforeAll(async () => {
  await withCtx();
}, 600_000);

afterAll(() => {
  disposeInstalled();
});

// Silence the in-process module chatter (pipelines/uninstall warn by design); restores always.
const silenced = async (fn) => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return await fn();
  } finally {
    log.mockRestore();
    warn.mockRestore();
    err.mockRestore();
  }
};

// Row identity binding: sentence byte-check against the ledger + flip-safe gap tie.
const bindRow = (ws, id) => {
  const row = expectRowIdentity(ws, id);
  expect(expect.getState().currentTestName).toContain(SENTENCES[`${ws}:${id}`]);
  const tie = expectGapTie(ws, id);
  expect(['partial', 'done']).toContain(tie);
  return row;
};

const record = (drive, invocation, expected, observed, terminal) => {
  const rec = driveRecord({
    drive,
    environment: envOf(),
    invocation,
    expected,
    observed,
    terminal: terminal ?? { exitCode: 0, signal: null, ms: 0 },
  });
  expect(Object.keys(rec).sort()).toEqual(['drive', 'environment', 'expected', 'invocation', 'observed', 'terminal']);
  expect(rec.environment.platform).toBe(process.platform);
  return rec;
};

const relOf = (root, abs) => path.relative(root, abs);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const genCache = new Map();
const gen = (ctxValue, args) => {
  const key = JSON.stringify(args);
  if (!genCache.has(key)) genCache.set(key, parseDeliveryStdout(ctxValue, args));
  return genCache.get(key);
};
describe('b37 lane4 — ownership inventory and preservation (V5-11:061-079)', () => {
  it('[V5-11:061] "[Implement Ownership inventory and preservation] Establish the current implementation and expected effect of installed managed assets and user state." — real installed copy drives the managed-vs-user ownership inventory', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '061');
    const ctxValue = await withCtx();
    const fixture = await inventoryFixture(ctxValue);
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');
    const { readInstallMetadata } = await importInstalled(ctxValue, 'src/core/metadata.js');

    const meta = await readInstallMetadata(fixture.metaPath);
    expect(meta).not.toBeNull();
    expect(meta.tool).toBe('ukit');
    expect(meta.schemaVersion).toBe(2);
    expect(meta.files.length).toBeGreaterThan(100);
    for (const entry of meta.files) {
      expect(typeof entry.p).toBe('string');
      expect(typeof entry.t).toBe('string');
      expect(entry.t.length).toBeGreaterThan(0);
      if (typeof entry.h === 'string') expect(entry.h).toMatch(/^[0-9a-f]{64}$/);
    }
    const missing = meta.files.filter((e) => !fs.existsSync(path.join(fixture.root, e.p)));
    expect(missing).toEqual([]);

    const t0 = Date.now();
    const dry = await silenced(() => uninstallUkit({ projectRoot: fixture.root, dryRun: true }));
    const ms = Date.now() - t0;
    expect(dry.wasInstalled).toBe(true);
    expect(dry.attempted).toBeGreaterThan(0);
    expect(dry.wouldRemove.length).toBeGreaterThan(0);
    const wouldRel = dry.wouldRemove.map((abs) => relOf(fixture.root, abs)).sort();
    for (const userPath of ['docs/notes.md', 'docs/WORKLOG.md', '.claude/skills/my-custom-skill/SKILL.md', 'PROJECT_IMPORTANT.md']) {
      expect(wouldRel, `user state ${userPath} must not be in the removal inventory`).not.toContain(userPath);
    }
    expect(dry.preservedOwnerEdited.map((abs) => relOf(fixture.root, abs))).toContain('.claude/settings.json');
    expect(dry.preservedPaths.some((abs) => path.basename(abs) === 'PROJECT_IMPORTANT.md')).toBe(true);
    expect(dry.wouldBackup).toBe(true);

    const cli = runInstalled(ctxValue, fixture.root, ['uninstall', '--dry-run'], { timeout: 120_000 });
    expect(cli.status).toBe(0);
    const cliPaths = String(cli.stdout).split('\n').filter((l) => l.startsWith('  - ')).map((l) => l.slice(4).trim()).sort();
    expect(cliPaths).toEqual(wouldRel);
    expect(String(cli.stdout)).toContain(`[UKit] Would remove ${dry.wouldRemove.length} path(s). Run without --dry-run to actually uninstall.`);
    expect(String(cli.stdout)).toContain('[UKit] Preserved PROJECT_IMPORTANT.md.');

    record(
      'installed `ukit uninstall --dry-run` CLI + installed src/core/uninstall.js dryRun over a real CLI-installed project',
      { bin: ctxValue.bin, args: ['uninstall', '--dry-run'], core: 'uninstallUkit({projectRoot, dryRun:true})', trackedFiles: meta.files.length },
      { schemaVersion: 2, managed: 'tracked install.json files inventory', userState: 'untracked docs/skills + owner-edited settings + PROJECT_IMPORTANT.md preserved' },
      { wouldRemove: wouldRel.length, preservedOwnerEdited: dry.preservedOwnerEdited.length, wouldBackup: dry.wouldBackup, cliEquality: true },
      { exitCode: cli.status, signal: cli.signal, ms },
    );
  });

  it('[V5-11:065] "Identify superseded hooks, adapters, registries, and native paths by real callers." — real converge + legacy-fallback callers identify the superseded paths', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '065');
    const ctxValue = await withCtx();
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');
    const fixture = await silenced(() => convergeFixture(ctxValue));

    // superseded hook: the retired Stop-gate shim is replaced by the coordinator-delegating
    // template body, registered exactly once, and the v3 task-watchdog Stop blocker never returns.
    const cmds = (hooks, ev) => (hooks?.[ev] ?? []).flatMap((g) => (g.hooks ?? []).map((h) => h.command));
    for (const ev of ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle']) {
      expect(cmds(fixture.settingsAfter.hooks, ev).join('\n')).not.toMatch(/task-watchdog/);
    }
    const gateRegistrations = cmds(fixture.settingsAfter.hooks, 'Stop').filter((c) => /completion-gate/.test(c));
    expect(gateRegistrations).toHaveLength(1);
    const gateBody = fs.readFileSync(path.join(fixture.root, fixture.oldGate), 'utf8');
    expect(gateBody).toContain('stop-coordinator.mjs');
    expect(gateBody).not.toContain('compatibility shim');

    // superseded registry: the schema-1 registry (regressed to version '3.10.4', no
    // schemaVersion) converged back to the schema-2 registry with the shipped hook set
    expect(fixture.after.schemaVersion).toBe(2);
    expect(fixture.after.version).not.toBe('3.10.4');
    expect(fixture.after.files.some((e) => e.p === '.claude/hooks/completion-gate.sh')).toBe(true);

    // superseded adapter: the retired Antigravity adapter has no live manifest caller …
    const walk = await installedWalk(ctxValue);
    expect(walk.generated.antigravityTargets).toEqual([]);
    // npm never packs a .gitignore, so exactly that one manifest template is absent from the
    // installed copy (the real installer handles it as a skip; every other template ships).
    expect(walk.generated.missingTemplates).toEqual(['.gitignore']);
    const legacyRoot = makeProject(ctxValue, 'legacy-cleanup');
    const put = (rel, bytes) => {
      const abs = path.join(legacyRoot, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
    };
    put('.antigravity/rules/rules.md', 'legacy antigravity rules\n');
    put('.antigravity/README.md', 'legacy antigravity readme\n');
    const linkTarget = path.join(ctxValue.base, 'legacy-link-target');
    fs.mkdirSync(linkTarget, { recursive: true });
    fs.writeFileSync(path.join(linkTarget, 'skill.md'), 'survives link-only removal\n');
    fs.symlinkSync(linkTarget, path.join(legacyRoot, '.antigravity/skills'));
    put('.claude/ukit/mcp/.venv/marker', 'legacy mcp venv\n');
    put('.claude/ukit/scripts/setup-mcp.sh', '#!/bin/sh\nlegacy\n');
    put('.omp/AGENTS.md', 'legacy omp\n');
    put('opencode.json', '{}\n');
    put('vendor/extra.txt', 'outside managed prefixes\n');
    fs.mkdirSync(path.dirname(installMetaPathOf(legacyRoot)), { recursive: true });
    fs.writeFileSync(installMetaPathOf(legacyRoot), JSON.stringify({ tool: 'ukit', version: '2.1.9' }));

    const t0 = Date.now();
    const res = await silenced(() => uninstallUkit({ projectRoot: legacyRoot, dryRun: false }));
    const ms = Date.now() - t0;
    expect(res.wasInstalled).toBe(true);
    expect(res.removed).toBeGreaterThan(0);
    const plantedLegacy = ['.antigravity/rules/rules.md', '.antigravity/README.md', '.claude/ukit/scripts/setup-mcp.sh', '.omp/AGENTS.md', 'opencode.json'];
    for (const legacy of plantedLegacy) {
      expect(fs.existsSync(path.join(legacyRoot, legacy)), `legacy caller must remove ${legacy}`).toBe(false);
    }
    expect(fs.existsSync(path.join(legacyRoot, '.claude/ukit/mcp'))).toBe(false);
    expect(fs.existsSync(path.join(legacyRoot, '.antigravity/skills'))).toBe(false);
    expect(fs.readFileSync(path.join(linkTarget, 'skill.md'), 'utf8')).toBe('survives link-only removal\n');
    expect(fs.existsSync(path.join(legacyRoot, 'vendor/extra.txt'))).toBe(true);

    record(
      'mixed v3/v4 converge through installed runInstallPipeline + legacy-fallback uninstallUkit dryRun:false over planted v2.x leftovers',
      { pipeline: 'runInstallPipeline (converge)', legacy: 'uninstallUkit({projectRoot, dryRun:false}) on old-format install.json', plantedLegacy: 7 },
      { hooks: 'shim replaced, one completion-gate Stop registration, no task-watchdog Stop', registry: 'schemaVersion 2 with the shipped hook set restored', adapter: 'no .antigravity manifest caller', legacy: 'antigravity/mcp/setup-mcp/omp/opencode removed; outside-prefix vendor untouched; link target survives' },
      { gateRegistrations: gateRegistrations.length, schemaVersion: fixture.after.schemaVersion, removedLegacy: res.removed, antigravityManifestTargets: walk.generated.antigravityTargets.length },
      { exitCode: 0, signal: null, ms },
    );
  });

  it('[V5-11:068] "Keep the owner of ownership inventory and preservation responsible for canonical state and permit other roles to contribute scoped evidence." — real owner record drives canonical state; scoped roles only contribute evidence', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '068');
    const ctxValue = await withCtx();
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');
    const root = makeProject(ctxValue, 'owner-canonical');
    const install = runInstalled(ctxValue, root, ['install'], { timeout: 300_000 });
    expect(install.status).toBe(0);
    const metaPath = installMetaPathOf(root);
    const canonicalBytes = fs.readFileSync(metaPath, 'utf8');
    const canonical = JSON.parse(canonicalBytes);
    expect(canonical.tool).toBe('ukit');

    // the owner's dry-run inventory reads the canonical record without mutating it
    const t0 = Date.now();
    const dry1 = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    const ms = Date.now() - t0;
    expect(dry1.wasInstalled).toBe(true);
    expect(fs.readFileSync(metaPath, 'utf8')).toBe(canonicalBytes);

    // scoped contribution 1: a forged tool field is refused — non-owner records are not canonical
    fs.writeFileSync(metaPath, JSON.stringify({ ...canonical, tool: 'not-ukit' }));
    const refused = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    expect(refused.wasInstalled).toBe(false);
    expect(refused.removed).toBe(0);
    expect(fs.readFileSync(metaPath, 'utf8')).toBe(JSON.stringify({ ...canonical, tool: 'not-ukit' }));
    fs.writeFileSync(metaPath, canonicalBytes);

    // scoped contribution 2: a planted path outside the managed prefixes is skipped, never removed
    const forged = { ...canonical, files: [...canonical.files, { p: 'vendor/extra.txt', t: 'file', h: '0'.repeat(64) }] };
    fs.writeFileSync(metaPath, JSON.stringify(forged));
    fs.mkdirSync(path.join(root, 'vendor'), { recursive: true });
    fs.writeFileSync(path.join(root, 'vendor/extra.txt'), 'planted outside managed prefixes\n');
    const dry2 = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    expect(dry2.wouldRemove.map((abs) => relOf(root, abs))).not.toContain('vendor/extra.txt');
    expect(fs.existsSync(path.join(root, 'vendor/extra.txt'))).toBe(true);
    fs.writeFileSync(metaPath, canonicalBytes);

    // scoped contribution 3: an untracked file inside a managed dir is not canonical either
    fs.writeFileSync(path.join(root, '.claude/user-note.txt'), 'user content\n');
    const dry3 = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    expect(dry3.wouldRemove.map((abs) => relOf(root, abs))).not.toContain('.claude/user-note.txt');
    expect(fs.readFileSync(metaPath, 'utf8')).toBe(canonicalBytes);

    await kill('forged tool field accepted as the canonical record', async () => {
      expect(refused.wasInstalled).toBe(true);
    });
    await kill('outside-prefix planted path adopted into the removal inventory', async () => {
      expect(dry2.wouldRemove.map((abs) => relOf(root, abs))).toContain('vendor/extra.txt');
    });

    record(
      'installed uninstallUkit dryRun drives canonical-state ownership over a real CLI-installed project (forged tool, planted outside-prefix path, untracked user file)',
      { core: 'uninstallUkit({projectRoot, dryRun:true})', canonicalRecord: installMetaPathOf(root), mutations: 'restored byte-identically after each scoped probe' },
      { owner: 'tool:"ukit" record is the only canonical state', scopedRoles: 'forged tool refused; outside-prefix skipped with warning; untracked user file untouched' },
      { wasInstalledRefused: refused.wasInstalled === false, canonicalUnchanged: true, removedOfScoped: 0 },
      { exitCode: 0, signal: null, ms },
    );
  });

  it('[V5-11:071] "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps ownership inventory and preservation." — measured per-scan inventory vs cached snapshot decides by workflow impact', { timeout: 600_000 }, async () => {
    bindRow('V5-11', '071');
    const ctxValue = await withCtx();
    const scan = measuredScanDrive(ctxValue);
    const baseline = scan.baseline;
    const candidate = scan.candidate;

    // correctness first: parity holds on both sides while nothing changes
    expect(baseline.parityOk).toBe(true);
    expect(candidate.parityOk).toBe(true);
    // the workflow event: an owner edit lands between scans — the fresh inventory catches it,
    // the cached snapshot misses it. That miss is the actual workflow impact being decided on.
    expect(baseline.probe.caught).toBe(true);
    expect(candidate.probe.caught).toBe(false);
    expect(candidate.probe.staleObserved).toBe(true);

    const pub = publishRecord();
    const workload = {
      command: 'uninstallUkit dryRun ownership inventory scan (installed copy)',
      testScope: 'ownership inventory and preservation scan',
      inputFixture: 'b37-lane4 real pipeline-installed project (installed copy)',
      outputObligations: ['parity-observed', 'owner-edit-invalidation-observed', 'comparison-record-complete'],
    };
    const selectedChecks = ['parity-observed', 'owner-edit-invalidation-observed', 'comparison-record-complete'];
    const acceptedEvidence = [
      { check: 'parity-observed', ok: true, ref: 'scan driver: warm view vs fresh view sets equal' },
      { check: 'owner-edit-invalidation-observed', ok: true, ref: 'owner-edit probe: baseline catches, cached snapshot misses' },
      { check: 'comparison-record-complete', ok: true, ref: 'comparisonRecord complete with all three gates measured' },
    ];
    const host = `${process.platform} node ${process.version}`;
    const config = 'S=3 samples x 4 scans, per-side child process, installed copy';
    const provenance = { commit: gitHead(ROOT), candidate: pub.record.candidate };
    const run = (samplesMs, operationRef) => baselineRecord({
      workload,
      selectedChecks,
      acceptedEvidence,
      provenance,
      cacheState: 'warm',
      host,
      config,
      samplesMs,
      operationRef,
    });
    const baselineRec = run(baseline.samplesMs, 'per-scan inventory (shipped primitive)');
    const candidateRec = run(candidate.samplesMs, 'cached inventory snapshot');

    const speed = speedClaim({ claim: 'caching the ownership inventory scan speeds up repeated scans', baseline: baselineRec, candidate: candidateRec });
    const resource = resourceClaim({
      claim: 'caching the inventory scan changes process resource usage',
      baseline: captureResource('per-scan inventory resource usage', { resourceUsage: baseline.resourceUsage }),
      candidate: captureResource('cached snapshot resource usage', { resourceUsage: candidate.resourceUsage }),
    });
    const repeated = repeatedWorkClaim({
      claim: 'caching removes duplicate manifest inventories',
      baseline: repeatedWorkRecord({ counts: baseline.counts, operationRef: 'per-scan inventory work counts' }),
      candidate: repeatedWorkRecord({ counts: candidate.counts, operationRef: 'cached snapshot work counts' }),
    });
    expect(speed.status).toBe('measured');
    expect(resource.status).toBe('measured');
    expect(repeated.status).toBe('measured');
    const comparison = comparisonRecord({ time: speed, resource, repeatedWork: repeated });
    expect(comparison.complete).toBe(true);

    const decision = decideAdoption({
      parityOk: baseline.parityOk && candidate.parityOk,
      speed,
      repeated,
      resource,
      staleObserved: candidate.probe.staleObserved,
    });
    // measured faster (or equal) AND less duplicate work — yet adoption is refused because the
    // cache misses owner edits between scans. Decision follows the workflow, not the speed delta.
    expect(decision.faster).toBe(true);
    expect(decision.lessDuplicate).toBe(true);
    expect(decision.adopt).toBe(false);

    // kill: without the invalidation event the same rule adopts the cache — the refusal is
    // driven by the observed workflow impact, not by a hardcoded rejection of caching.
    await kill('decision refusing the cache without the observed invalidation', async () => {
      expect(decideAdoption({ parityOk: true, speed, repeated, resource, staleObserved: false }).adopt).toBe(false);
    });
    await kill('decision computed from an unmeasured gate', async () => {
      decideAdoption({ parityOk: true, speed: { status: 'open', gate: 'elapsed-time', prerequisite: 'no samples' }, repeated, resource, staleObserved: false });
    });
    await kill('a comparison record hiding an open gate behind a complete claim', async () => {
      const forged = comparisonRecord({
        time: { status: 'open', gate: 'elapsed-time', claim: 'fabricated', prerequisite: 'no samples' },
        resource,
        repeatedWork: repeated,
      });
      expect(forged.complete).toBe(true);
    });

    record(
      'two child processes drive the installed uninstallUkit inventory: baseline per-scan (12 real scans) vs candidate cached snapshot (1 real + 11 cached) + owner-edit invalidation probe',
      { driver: 'node -e (no spawnSync inside), sides: baseline|candidate', samples: `${baseline.samplesMs.length} x ${candidate.samplesMs.length}`, gates: ['elapsed-time', 'resource-usage', 'repeated-work'] },
      { parity: 'wouldRemove sets equal while nothing changes', workflow: 'owner edit between scans: fresh inventory catches, cache misses', decision: 'adopt only if faster && less duplicate work && no staleness' },
      { baselineMedianMs: Math.round([...baseline.samplesMs].sort()[1]), candidateMedianMs: Math.round([...candidate.samplesMs].sort()[1]), verdict: speed.result.verdict, deltaPct: speed.result.deltaPct, adopt: decision.adopt, tracked: baseline.tracked },
      { exitCode: 0, signal: null, ms: Math.round(baseline.samplesMs.reduce((a, b) => a + b, 0) + candidate.samplesMs.reduce((a, b) => a + b, 0)) },
    );
  });

  it('[V5-11:074] "Compare ownership inventory and preservation with related behavior that its existing callers legitimately depend on." — paired pipeline-preservation vs uninstall-classification on one seeded state', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '074');
    const ctxValue = await withCtx();
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');
    const root = makeProject(ctxValue, 'preserve-compare');
    const home = path.join(ctxValue.base, 'homes', 'preserve-compare');
    fs.mkdirSync(home, { recursive: true });

    await silenced(() => runInstalledPipeline(ctxValue, root, { homeDir: home }));
    const userSkill = path.join(root, '.claude/skills/my-custom/SKILL.md');
    fs.mkdirSync(path.dirname(userSkill), { recursive: true });
    fs.writeFileSync(userSkill, 'mine\n');
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/notes.md'), '# docs\n');
    const claudeMdAbs = path.join(root, 'CLAUDE.md');
    const ownerBytes = fs.readFileSync(claudeMdAbs, 'utf8');
    fs.writeFileSync(claudeMdAbs, `${ownerBytes}\n<!-- owner edit (b37-lane4) -->\n`);

    // related behavior 1: the install/update pipeline (the caller every install depends on)
    // preserves the seeded user state and the owner edit byte-identically.
    const t0 = Date.now();
    await silenced(() => runInstalledPipeline(ctxValue, root, { homeDir: home }));
    const ms = Date.now() - t0;
    expect(fs.readFileSync(userSkill, 'utf8')).toBe('mine\n');
    expect(fs.readFileSync(path.join(root, 'docs/notes.md'), 'utf8')).toBe('# docs\n');
    expect(fs.readFileSync(claudeMdAbs, 'utf8')).toBe(`${ownerBytes}\n<!-- owner edit (b37-lane4) -->\n`);

    // related behavior 2: the ownership inventory (uninstall classification) over the SAME
    // post-update state must agree with the pipeline on every seeded user path.
    const dry = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    const wouldRel = new Set(dry.wouldRemove.map((abs) => relOf(root, abs)));
    for (const p of ['.claude/skills/my-custom/SKILL.md', 'docs/notes.md']) {
      expect(wouldRel.has(p), `uninstall inventory must preserve ${p}`).toBe(false);
    }
    expect(dry.preservedOwnerEdited.map((abs) => relOf(root, abs))).toContain('CLAUDE.md');
    expect(wouldRel.has('CLAUDE.md')).toBe(false);

    await kill('uninstall inventory classifying the owner-edited managed file as removable', async () => {
      expect(wouldRel.has('CLAUDE.md')).toBe(true);
    });

    record(
      'installed runInstallPipeline update drive + installed uninstallUkit dryRun classification over one seeded project state',
      { pipeline: 'runInstallPipeline (install then update)', inventory: 'uninstallUkit({projectRoot, dryRun:true})', seeded: ['.claude/skills/my-custom/SKILL.md', 'docs/notes.md', 'CLAUDE.md owner edit'] },
      { pipelinePreserves: 'user files + owner-edited managed template byte-identical', inventoryAgrees: 'same paths absent from wouldRemove; owner edit reported preserved' },
      { userSkillSurvived: true, ownerEditSurvived: true, preservedOwnerEdited: dry.preservedOwnerEdited.length, wouldRemove: dry.wouldRemove.length },
      { exitCode: 0, signal: null, ms },
    );
  });

  it('[V5-11:076] "Confirm what could invalidate safe planned operations with user settings, Skills, memory, and task state preserved after a candidate, requirement, or environment change." — real drives name what invalidates safe planned operations', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '076');
    const ctxValue = await withCtx();
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');
    const root = makeProject(ctxValue, 'invalidate');
    const install = runInstalled(ctxValue, root, ['install'], { timeout: 300_000 });
    expect(install.status).toBe(0);
    const metaPath = installMetaPathOf(root);
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/notes.md'), '# memory/task state (user-owned)\n');
    fs.mkdirSync(path.join(root, '.claude/skills/my-custom-skill'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/my-custom-skill/SKILL.md'), '---\nname: my-custom-skill\n---\nuser skill\n');
    fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), 'owner-owned, never tracked\n');
    const settingsPath = path.join(root, '.claude/settings.json');
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    settings.env = { ...(settings.env ?? {}), B37_USER_KEY: 'user-owned-value' };
    fs.writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);

    // environment change: a tracked child path whose parent directory is a symlink escapes the
    // project root — a safe planned operation must refuse to remove through it.
    const outside = path.join(ctxValue.base, 'invalidate-ext');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, 'link-child.txt'), 'lives outside the project\n');
    fs.symlinkSync(outside, path.join(root, '.claude/ext'));
    const canonical = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    fs.writeFileSync(metaPath, JSON.stringify({
      ...canonical,
      files: [...canonical.files, { p: '.claude/ext/link-child.txt', t: 'file', h: sha256(fs.readFileSync(path.join(outside, 'link-child.txt'))) }],
    }));
    const dryPlan = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    expect(dryPlan.skippedSymlinkParents.length).toBeGreaterThan(0);
    expect(dryPlan.skippedSymlinkParents.some((abs) => abs.endsWith('.claude/ext/link-child.txt'))).toBe(true);
    expect(dryPlan.wouldRemove.map((abs) => relOf(root, abs))).not.toContain('.claude/ext/link-child.txt');

    // candidate change: corrupted (forged) install metadata invalidates the planned operation —
    // the inventory refuses instead of classifying.
    fs.writeFileSync(metaPath, JSON.stringify({ ...canonical, tool: 'not-ukit' }));
    const refused = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    expect(refused.wasInstalled).toBe(false);
    fs.writeFileSync(metaPath, JSON.stringify(canonical));

    // execution after the named invalidations: user settings, Skills, memory/task state preserved.
    const t0 = Date.now();
    const res = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: false }));
    const ms = Date.now() - t0;
    expect(res.removed).toBeGreaterThan(0);
    const settingsAfter = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(settingsAfter.env.B37_USER_KEY).toBe('user-owned-value');
    expect(fs.existsSync(path.join(root, '.claude/skills/my-custom-skill/SKILL.md'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'docs/notes.md'), 'utf8')).toBe('# memory/task state (user-owned)\n');
    expect(fs.existsSync(path.join(root, 'PROJECT_IMPORTANT.md'))).toBe(true);
    expect(res.backupPaths.length).toBeGreaterThan(0);
    expect(fs.readFileSync(path.join(outside, 'link-child.txt'), 'utf8')).toBe('lives outside the project\n');

    await kill('planned operation removing through a symlinked parent', async () => {
      expect(dryPlan.wouldRemove.map((abs) => relOf(root, abs))).toContain('.claude/ext/link-child.txt');
    });

    record(
      'installed uninstallUkit dryRun + dryRun:false over a real CLI-installed project with a symlinked-parent trap, forged metadata, and seeded user state',
      { core: 'uninstallUkit({projectRoot, dryRun:true|false})', invalidations: ['symlinked parent of a tracked path', 'forged install metadata (tool)', 'owner edits between plan and execution'] },
      { plan: 'symlink-parent child skipped and reported; forged metadata refused', execution: 'settings/Skills/memory/task state preserved; PROJECT_IMPORTANT.md backed up; external target content intact' },
      { skippedSymlinkParents: dryPlan.skippedSymlinkParents.length, removed: res.removed, preservedUserState: true, backups: res.backupPaths.length },
      { exitCode: 0, signal: null, ms },
    );
  });

  it('[V5-11:078] "Specify how installed managed assets and user state hands off a verified result or precise outstanding prerequisite to the next real caller." — exhausted backup slots hand off a precise outstanding prerequisite', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '078');
    const ctxValue = await withCtx();
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');
    const root = makeProject(ctxValue, 'handoff-backups');
    const install = runInstalled(ctxValue, root, ['install'], { timeout: 300_000 });
    expect(install.status).toBe(0);
    fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), 'owner-owned content that must survive\n');
    // occupy every backup slot with different bytes: .ukit-backup, .ukit-backup.1 … .100
    for (let i = 0; i <= 100; i += 1) {
      const name = i === 0 ? 'PROJECT_IMPORTANT.md.ukit-backup' : `PROJECT_IMPORTANT.md.ukit-backup.${i}`;
      fs.writeFileSync(path.join(root, name), `occupied slot ${i} with different bytes\n`);
    }

    const t0 = Date.now();
    const dry = await silenced(() => uninstallUkit({ projectRoot: root, dryRun: true }));
    const ms = Date.now() - t0;
    expect(dry.wasInstalled).toBe(true);
    expect(dry.wouldRemove.length).toBeGreaterThan(0);
    expect(dry.wouldBackup).toBe(false);
    expect(dry.preservedPaths.some((abs) => path.basename(abs) === 'PROJECT_IMPORTANT.md')).toBe(true);
    const warning = dry.backupWarnings.find((w) => w.includes('Backup name space exhausted'));
    expect(warning, 'exhausted backup slots must produce the precise prerequisite warning').toBeTruthy();
    expect(warning).toContain('(101 candidates in use)');
    expect(warning).toContain('Free a backup slot and rerun `ukit uninstall`.');

    // the same precise prerequisite hands off through the installed CLI to the next real caller
    const cli = runInstalled(ctxValue, root, ['uninstall', '--dry-run'], { timeout: 120_000 });
    expect(cli.status).toBe(0);
    const cliOut = `${cli.stdout}${cli.stderr}`;
    expect(cliOut).toContain('Backup name space exhausted');
    expect(cliOut).toContain('Free a backup slot and rerun `ukit uninstall`.');
    const cliPaths = String(cli.stdout).split('\n').filter((l) => l.startsWith('  - ')).map((l) => l.slice(4).trim()).sort();
    expect(cliPaths).toEqual(dry.wouldRemove.map((abs) => relOf(root, abs)).sort());

    await kill('a preserved PROJECT_IMPORTANT.md misreported as backed up', async () => {
      expect(dry.wouldBackup).toBe(true);
    });

    record(
      'installed uninstallUkit dryRun + `ukit uninstall --dry-run` CLI over a project whose 101 PROJECT_IMPORTANT.md backup slots are occupied with different bytes',
      { core: 'planImportantBackup collision walk', cli: ['uninstall', '--dry-run'], slots: 101 },
      { verifiedResult: 'wouldRemove inventory still enumerated', prerequisite: 'exhausted warning names the exact fix: free a backup slot and rerun uninstall' },
      { wouldRemove: dry.wouldRemove.length, wouldBackup: dry.wouldBackup, warningEmitted: true, cliHandoff: true },
      { exitCode: cli.status, signal: cli.signal, ms },
    );
  });

  it('[V5-11:079] "Follow installed managed assets and user state from the package or installed entry point to the caller that actually owns the operation." — installed CLI to core caller chain followed by real drives', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '079');
    const ctxValue = await withCtx();
    const fixture = await inventoryFixture(ctxValue);
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');

    // the real caller chain, read from the installed copy: bin -> runCli -> dispatch -> command -> core
    const binSource = fs.readFileSync(path.join(ctxValue.pkgRoot, 'bin/ukit'), 'utf8');
    expect(binSource).toContain('runCli');
    expect(binSource).toMatch(/cli\/index\.js/);
    const dispatchSource = fs.readFileSync(path.join(ctxValue.pkgRoot, 'src/cli/index.js'), 'utf8');
    expect(dispatchSource).toContain("'uninstall'");
    expect(dispatchSource).toContain('runUninstall');
    expect(dispatchSource).toContain('./commands/uninstall.js');
    const commandSource = fs.readFileSync(path.join(ctxValue.pkgRoot, 'src/cli/commands/uninstall.js'), 'utf8');
    expect(commandSource).toContain('uninstallUkit');
    expect(commandSource).toContain('../../core/uninstall.js');

    // the chain produces one inventory: the CLI drive and the core drive agree exactly
    const dry = await silenced(() => uninstallUkit({ projectRoot: fixture.root, dryRun: true }));
    const cli = runInstalled(ctxValue, fixture.root, ['uninstall', '--dry-run'], { timeout: 120_000 });
    expect(cli.status).toBe(0);
    const cliPaths = String(cli.stdout).split('\n').filter((l) => l.startsWith('  - ')).map((l) => l.slice(4).trim()).sort();
    expect(cliPaths).toEqual(dry.wouldRemove.map((abs) => relOf(fixture.root, abs)).sort());
    expect(String(cli.stdout)).toContain(`[UKit] Would remove ${dry.wouldRemove.length} path(s)`);
    expect(String(cli.stdout)).toContain('[UKit] Preserved PROJECT_IMPORTANT.md.');
    const help = runInstalled(ctxValue, fixture.root, ['uninstall', '--help'], { timeout: 60_000 });
    expect(help.status).toBe(0);
    expect(String(help.stdout)).toContain('Usage: ukit uninstall [options]');

    await kill('CLI dry-run and core dry-run disagreeing on the removal inventory', async () => {
      expect(cliPaths).toEqual(['fabricated-mismatch']);
    });

    record(
      'installed bin/ukit -> src/cli/index.js dispatch -> src/cli/commands/uninstall.js -> src/core/uninstall.js chain driven by real CLI drives and the installed core module',
      { chain: ['bin/ukit', 'src/cli/index.js', 'src/cli/commands/uninstall.js', 'src/core/uninstall.js'], drives: ['uninstall --help', 'uninstall --dry-run', 'uninstallUkit dryRun'] },
      { owner: 'the core module owns the operation; the CLI only hands off', equality: 'CLI stdout inventory == core structured inventory' },
      { cliPaths: cliPaths.length, corePaths: dry.wouldRemove.length, helpUsage: true },
      { exitCode: cli.status, signal: cli.signal, ms: 0 },
    );
  });

});
