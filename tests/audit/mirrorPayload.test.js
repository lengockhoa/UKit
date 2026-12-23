// TASK-012 audit: shipped mirror + engine payload.
// Guards the two stale-payload defects found in this audit (shipped runtime
// state files) plus cheap parity checks between .mjs twins and their src/
// counterparts.

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = path.join(PACKAGE_ROOT, 'template_project');

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

describe('shipped payload carries no runtime state', () => {
  it('template .ukit/storage/cache ships no telemetry rows', () => {
    // Defect: template_project/.ukit/storage/cache/hook-latency/unknown.jsonl was a
    // stale dev-session telemetry file installed into every user's cache dir.
    const cacheDir = path.join(TEMPLATE, '.ukit', 'storage', 'cache');
    const shipped = walk(cacheDir).filter((f) => !path.basename(f).startsWith('.'));
    expect(shipped, `stale runtime state shipped: ${shipped.join(', ')}`).toEqual([]);
  });

  it('template .claude/ukit ships no hook-written state files', () => {
    // Defect: template_project/.claude/ukit/skill-router-state.json was a stale
    // hook-runtime artifact committed to the template (never installed — the
    // manifest ships only index/*.mjs + runtime/ — dead payload).
    const stateFiles = [
      'skill-router-state.json',
      'route-cache.json',
      'verification-progress.json',
      'verify-context-cache.json',
      'triage-cache.json',
      'permission-usage.json',
      'permission-audit.log',
    ];
    const present = stateFiles.filter((name) =>
      fs.existsSync(path.join(TEMPLATE, '.claude', 'ukit', name)));
    expect(present, `runtime state files in template: ${present.join(', ')}`).toEqual([]);
  });
});

describe('.mjs twin parity with src/', () => {
  it('route-catalog.mjs is the one implementation: src/index/routeCatalog.js only re-exports it', () => {
    const src = fs.readFileSync(path.join(PACKAGE_ROOT, 'src/index/routeCatalog.js'), 'utf8');
    expect(src.replace(/^\/\/.*\n/gm, '')).toBe("export * from '../../template_project/.claude/ukit/index/route-catalog.mjs';\n");
  });

  it('installed mirror file list matches template (no mirror-only drift)', () => {
    // The installed .claude/ukit mirror is produced by sync-installed-mirror.mjs.
    // Every installed file must have a template source; template-only files are
    // allowed only for hook-written state (none should exist after this audit).
    const installedDir = path.join(PACKAGE_ROOT, '.claude', 'ukit');
    if (!fs.existsSync(installedDir)) return; // mirror not materialized here
    const installed = walk(installedDir)
      .map((f) => path.relative(installedDir, f))
      .filter((rel) => !rel.includes('.ukit/') && !rel.endsWith('.bak'));
    const templateSet = new Set(
      walk(path.join(TEMPLATE, '.claude', 'ukit')).map((f) =>
        path.relative(path.join(TEMPLATE, '.claude', 'ukit'), f)));
    const mirrorOnly = installed.filter((rel) => !templateSet.has(rel));
    // Runtime state written by hooks/helpers at runtime is expected mirror-only:
    //   - `*-cache.json` regenerated caches (query-index.mjs:35,
    //     resolve-context.mjs:39, route-task.mjs:1484/2571, triage/verify-context)
    //   - `<file>.lock/` live async-lock dirs and `<file>.lock.reclaim-*/`
    //     quarantine dirs left behind by async-lock.mjs reclaim
    //   - hook-written state/log files with no cache/lock pattern
    const runtimeStateFiles = new Set([
      'skill-router-state.json',
      'verification-progress.json',
      'permission-usage.json',
      'permission-audit.log',
    ]);
    // Installer-generated: the host's prebuilt native binary + its manifest are copied from the
    // package `prebuilds/` (src/native/prebuilds.js installNativePrebuild), never from the template.
    const isInstallerGenerated = (rel) => /^native\/(manifest\.json|ukit-native(\.exe)?)$/.test(rel.split(path.sep).join('/'));
    const isRuntimeState = (rel) =>
      isInstallerGenerated(rel) ||
      runtimeStateFiles.has(rel) ||
      rel.endsWith('-cache.json') ||
      rel.includes('.lock/') ||
      rel.includes('.lock.reclaim-');
    const unexplained = mirrorOnly.filter((rel) => !isRuntimeState(rel));
    expect(unexplained, `mirror-only files with no template source: ${unexplained.join(', ')}`).toEqual([]);
  });
});

// Test Plan case 1: the shipped .mjs twins embed their deps (not byte-identical to
// src/), so equivalence is proven behaviorally — same fixture in, JSON-equal
// decision out. Both implementations read the same .cache/index artifacts
// (INDEX_SCHEMA_VERSION 8 on both sides), so one build serves both queries.
describe('.mjs twin output equivalence with src/ (test-plan case 1)', () => {
  async function makeFixture() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mirror-fixture-'));
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
      name: 'fixture', version: '0.0.0', scripts: { test: 'vitest run' },
    }));
    fs.writeFileSync(path.join(root, 'src', 'login.js'),
      'export function login(user) {\n  return user.name.toLowerCase();\n}\n');
    fs.writeFileSync(path.join(root, 'src', 'session.js'),
      'import { login } from "./login.js";\nexport function start(user) {\n  return login(user);\n}\n');
    // Every catalog skill "installed" so skill selection exercises the full
    // ROUTE_CATALOG instead of degrading to an empty match set.
    const { ROUTE_CATALOG } = await import(pathToFileURL(
      path.join(TEMPLATE, '.claude/ukit/index/route-catalog.mjs')).href);
    for (const entry of ROUTE_CATALOG) {
      const skillPath = path.join(root, entry.path);
      fs.mkdirSync(path.dirname(skillPath), { recursive: true });
      fs.writeFileSync(skillPath, `# ${entry.id}\n`);
    }
    return root;
  }

  it('query-index.mjs queryCodeIndex returns JSON-equal results to src/index/queryIndex.js', async () => {
    const root = await makeFixture();
    const srcIndex = await import(pathToFileURL(
      path.join(PACKAGE_ROOT, 'src/index/queryIndex.js')).href);
    const srcBuild = await import(pathToFileURL(
      path.join(PACKAGE_ROOT, 'src/index/buildIndex.js')).href);
    const mirrorCore = await import(pathToFileURL(
      path.join(TEMPLATE, '.claude/ukit/index/lib/index-core.mjs')).href);

    await srcBuild.buildCodeIndex({ rootDir: root });
    for (const query of ['login', 'session start', 'nonexistent-symbol-zzz']) {
      const srcResults = await srcIndex.queryCodeIndex({ rootDir: root, query, limit: 5 });
      const mirrorResults = await mirrorCore.queryCodeIndex({ rootDir: root, query, limit: 5 });
      expect(mirrorResults, `query "${query}" diverged`).toEqual(srcResults);
    }
  });

  it('route-task.mjs routeTask returns the same routing decision as src deriveTaskRoute', async () => {
    const root = await makeFixture();
    // routeTask reads user-level config/playbooks via os.homedir() with no
    // override seam; point HOME at an empty dir so both sides resolve the same
    // (empty) user layer deterministically.
    const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mirror-home-'));
    const previousHome = process.env.HOME;
    process.env.HOME = emptyHome;
    try {
      const { routeTask, compactRouteSummary } = await import(pathToFileURL(
        path.join(TEMPLATE, '.claude/ukit/index/route-task.mjs')).href);
      const { deriveTaskRoute } = await import(pathToFileURL(
        path.join(PACKAGE_ROOT, 'src/index/taskRouting.js')).href);

      const input = {
        rootDir: root,
        promptText: 'fix the null crash in src/login.js when user.name is missing',
        targetFile: 'src/login.js',
        commandNamespace: '.claude',
      };
      const mirrorState = await routeTask(input);
      const srcRoute = await deriveTaskRoute({ ...input, homeDir: emptyHome });

      expect(mirrorState.activeSkills)
        .toEqual(srcRoute.activeSkills.map((item) => ({ id: item.id })));
      const mirrorContext = mirrorState.routingContext ?? {};
      for (const key of ['taskType', 'intentMode', 'executionMode', 'lastExplicitUserPromptText']) {
        expect(mirrorContext[key], `routingContext.${key} diverged`)
          .toEqual(srcRoute.routingContext[key]);
      }

      // The .mjs wrapper mutates the summary after buildRouteSummary (tierLane,
      // expectedSourceFiles, executionContract.modelTier, continuation-state
      // advancement) — strip exactly those wrapper-owned fields from whichever
      // side carries them, then the compacted summaries must be JSON-equal.
      const mirrorSummary = JSON.parse(JSON.stringify(mirrorState.routeSummary ?? null));
      const srcSummary = JSON.parse(JSON.stringify(compactRouteSummary(srcRoute.routeSummary) ?? null));
      for (const summary of [mirrorSummary, srcSummary]) {
        delete summary.tierLane;
        delete summary.expectedSourceFiles;
        delete summary.expectedSourceProvenance;
        if (summary.executionContract && typeof summary.executionContract === 'object') {
          delete summary.executionContract.modelTier;
          // plan v2: the wrapper stamps the resolved skills + playbook into plan.routing (stampPlanRouting).
          if (summary.executionContract.routing) { delete summary.executionContract.routing.playbook; delete summary.executionContract.routing.skills; }
        }
        if (summary.continuationState && typeof summary.continuationState === 'object') {
          for (const key of ['repeatCount', 'stuckRisk', 'rescueMode', 'wideningBlocked', 'milestonePriority']) {
            delete summary.continuationState[key];
          }
        }
      }
      expect(mirrorSummary).toEqual(srcSummary);

      // C92-A-01: the toEqual above pushes BOTH sides through the same lossy
      // compactRouteSummary — a symmetric drop is invisible by construction.
      // Pin the six shared-resolver fields against the UNCOMPACTED src
      // summary so the persisted (compacted) mirror can never hide a dropped
      // field again. emission is additive-nullable on the live route, so the
      // compacted side must hold the identical value — including null.
      const uncompactedSrc = srcRoute.routeSummary ?? {};
      for (const key of [
        'rigor',
        'fastPath',
        'riskFloor',
        'resumable',
        'decisionShadow',
        'escalationTriggers',
      ]) {
        expect(
          mirrorSummary[key],
          `persisted routeSummary.${key} diverged from the uncompacted src route`,
        ).toEqual(uncompactedSrc[key] ?? (key === 'escalationTriggers' ? [] : null));
      }
    } finally {
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
    }
  });
});
