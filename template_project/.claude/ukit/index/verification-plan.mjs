import fs from 'node:fs/promises';
import path from 'node:path';
import { getDeclaredPackageManager, isTestLikeFile, unique } from './lib/kit.mjs';


// Single source of truth for deriveVerificationPlan (V5-13). Dependency-free ESM:
// shipped into user projects and re-exported by src/index/verificationPlan.js.
// Callers that already hold a context pass `contextResult`; otherwise the shipped
// index-core is loaded lazily (or inject `resolveContext`). Extra legacy params
// (`fingerprintEntries`, `pkg`) are ignored: the module reads package.json/Cargo.toml itself.
const PACKAGE_MANAGER_LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
];

function detectPackageManagerFromFingerprint({ fingerprintEntries = [], pkg = null } = {}) {
  const declared = getDeclaredPackageManager(pkg);
  if (declared) return declared;
  const existingFiles = new Set(
    fingerprintEntries.filter((entry) => entry && entry.mtimeMs !== null).map((entry) => entry.filePath),
  );
  for (const [lockfile, packageManager] of PACKAGE_MANAGER_LOCKFILES) {
    if (existingFiles.has(lockfile)) return packageManager;
  }
  return 'npm';
}

async function defaultResolveContext(options) {
  const core = await import('./lib/index-core.mjs');
  return core.resolveContext(options);
}

const RISKY_SKILL_IDS = new Set(['discover-security', 'repo-maintenance']);
// SPEC-typed-verdicts §2.5: commands matching a test runner can mint a
// `test-verified` verdict; everything else a plan routes is `check-only`.
const TEST_RUNNER_COMMAND = /(?:^|\s)(?:vitest|jest|mocha|ava|pytest|py\.test)(?:\s|$)|(?:^|\s)cargo\s+(?:\+[\w.\-]+\s+)?(?:test|nextest)(?:\s|$)|(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+test(?::[^\s]+)?(?:\s|$)/i;
// A test script that is only a JavaScript runner cannot run a related test of another language (mixed repos).
// Read word by word: anything not recognised counts as "may run it", so the related test is still handed over.
function shellCommands(script) {
  const out = [[]]; let word = null; let quote = null;
  const end = () => { if (word !== null) out.at(-1).push(word); word = null; };
  for (let i = 0; i < script.length; i += 1) {
    const c = script[i];
    if (quote) { if (c === quote) quote = null; else word += c; }
    else if (c === '"' || c === "'") { quote = c; word ??= ''; }
    else if (c === ' ' || c === '\t' || c === '\r') end();
    else if (';|\n'.includes(c) || (c === '&' && script[i - 1] !== '>' && script[i + 1] !== '>')) { end(); out.push([]); }
    else word = (word ?? '') + c;
  }
  end();
  return out.filter((words) => words.length);
}
// Programs that run no tests: they may stand beside a runner.
const NO_TESTS = new Set(['echo', 'true', 'exit', 'tsc', 'eslint', 'prettier', 'is-ci', 'rimraf']);
// Wrapper -> the flags of it that take the next word; what follows its flags and assignments is the real command.
const WRAPPERS = {
  'cross-env': [], 'cross-env-shell': [], env: ['-u', '-C'], npx: ['-p', '--package'], bunx: ['-p', '--package'],
  dotenv: ['-e', '-v', '-p', '-c'], 'env-cmd': ['-f', '-e', '-r'],
  c8: ['-r', '--reporter', '-x', '--exclude', '-n', '--include', '-o', '--reports-dir'], nyc: ['-r', '--reporter', '-x', '--exclude', '-n', '--include', '-t', '--temp-dir'],
};
/** 'js' | 'none' (runs no tests) | 'other' (something else, or unknown) for one command of a test script. */
function commandKind(words, scripts, seen) {
  let i = 0;
  const assignments = () => { while (/^[A-Za-z_]\w*=/.test(words[i] ?? '')) i += 1; };
  const flags = (takesValue) => {
    while (words[i]?.startsWith('-')) { if (words[i] === '--') { i += 1; return; } i += takesValue.includes(words[i]) ? 2 : 1; }
  };
  const named = (name) => {
    if (seen.has(name)) return 'other';
    return scriptKind(String(scripts[name]), scripts, new Set([...seen, name]));
  };
  for (;;) {
    assignments();
    const word = words[i] ?? '';
    const name = /(?:^|\/)node_modules\/\.bin\/([^/]+)$/.exec(word)?.[1] ?? word;
    if (WRAPPERS[name]) { i += 1; flags(WRAPPERS[name]); continue; }
    if (/^(?:npm|pnpm|yarn|bun)$/.test(name)) {
      i += 1;
      // A workspace or filter option runs the scripts of other packages, which are not read here.
      if (words.slice(i).some((w) => /^(?:-r|-w|--recursive|--workspaces?(?:=.*)?|--filter(?:=.*)?|workspaces?)$/.test(w))) return 'other';
      flags([]);
      const sub = words[i] ?? '';
      if (/^(?:exec|dlx|x)$/.test(sub)) { i += 1; flags(['-p', '--package']); continue; }
      if (sub === 'run' || sub === 'run-script') { i += 1; flags([]); if (Object.hasOwn(scripts, words[i] ?? '')) return named(words[i]); if (name === 'npm') return 'other'; continue; }
      if (name === 'bun' && sub === 'test') return 'js';
      if (Object.hasOwn(scripts, sub)) return named(sub);
      if (name === 'npm') return sub === 'exec' ? 'js' : 'other';
      continue;
    }
    i += 1;
    const next = words[i] ?? '';
    if (/^(?:vitest|jest|mocha|ava)$/.test(name)) return 'js';
    if ((name === 'react-scripts' || name === 'craco' || name === 'ng') && next === 'test') return 'js';
    if (name === 'vue-cli-service' && /^test(?::|$)/.test(next)) return 'js';
    if (name === 'playwright' && next === 'test') return 'js';
    if (name === 'cypress' && next === 'run') return 'js';
    if (name === 'tsx' && next === '--test') return 'js';
    if (name === 'node') {
      while (words[i]?.startsWith('-')) { if (words[i] === '--test') return 'js'; i += /^(?:-r|--require|--import|--loader)$/.test(words[i]) ? 2 : 1; }
      return /(?:^|\/)node_modules\/(?:jest|vitest|mocha)\/[^ ]*?(?:jest|vitest|mocha)(?:\.[cm]?js)?$/.test(words[i] ?? '') ? 'js' : 'other';
    }
    return NO_TESTS.has(name) ? 'none' : 'other';
  }
}
function scriptKind(script, scripts, seen = new Set(['test'])) {
  if (/\$\(|`|[<>]\(/.test(script)) return 'other'; // a command substitution runs a command the words do not show
  const kinds = shellCommands(script).map((words) => commandKind(words, scripts, seen));
  if (kinds.includes('other')) return 'other';
  return kinds.includes('js') ? 'js' : 'none';
}
// A script that runs the tests of another package (workspaces, another folder) reads a file path from that folder, not
// from the project root. Unsure counts as yes: the whole script is run then, and no file is appended to it.
const OTHER_FOLDER_FLAG = /^(?:-r|-w|-F|-C|--recursive|--workspaces?(?:=.*)?|--filter(?:=.*)?|--prefix(?:=.*)?|--cwd(?:=.*)?|--dir(?:=.*)?|workspaces?)$/;
function runsElsewhere(script, scripts, seen = new Set(['test'])) {
  return shellCommands(script).some((words) => {
    const runner = words.findIndex((w) => /(?:^|\/)(?:vitest|jest|mocha|ava)$/.test(w));
    const own = runner < 0 ? words : words.slice(0, runner); // flags after a runner are the runner's
    if (own.some((w) => /^(?:cd|pushd|lerna|turbo|nx)$/.test(w))) return true;
    const pm = own.findIndex((w) => /^(?:npm|pnpm|yarn|bun)$/.test(w));
    if (pm < 0) return false;
    if (own.slice(pm + 1).some((w) => OTHER_FOLDER_FLAG.test(w))) return true;
    return own.slice(pm + 1).some((w) => Object.hasOwn(scripts, w) && !seen.has(w) && runsElsewhere(String(scripts[w]), scripts, new Set([...seen, w])));
  });
}
const OTHER_LANGUAGE_TEST = /\.(?:py|go|rs|rb|java|kt|php|swift|cs|dart|exs?)$/i;
/** What a test script can be handed: `runs(file)` is false for another language under a JavaScript runner,
 * `delegated` is true when the script runs in other folders and no file path may be appended. */
export function testScriptReach(scripts = {}) {
  const script = String(scripts.test ?? '');
  const jsOnly = scriptKind(script, scripts) === 'js';
  return { runs: (file) => !(jsOnly && OTHER_LANGUAGE_TEST.test(file)), delegated: runsElsewhere(script, scripts) };
}
const TRACKED_VERIFICATION_FILES = [
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
];
const MAX_VERIFICATION_ENV_CACHE_ENTRIES = 16;
const MAX_VERIFICATION_PLAN_CACHE_ENTRIES = 32;
const PROJECT_VERIFICATION_ENV_CACHE = new Map();
const VERIFICATION_PLAN_CACHE = new Map();

/** Test seam: drop memoized verification plans. */
export function resetVerificationPlanCache() {
  VERIFICATION_PLAN_CACHE.clear();
}

export async function deriveVerificationPlan({
  rootDir = process.cwd(),
  intent = '',
  targetFile = null,
  taskType = null,
  contextResult = null,
  impactContext = null,
  skillIds = [],
  autonomyLevel = 'balanced',
  resolveContext = defaultResolveContext,
  uvePlan = undefined, // injectable (tests); default: computed by uve.planWithUve - the ONE test-selection source
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const resolvedContext = contextResult ?? await resolveContext({
    rootDir: absoluteRoot,
    intent,
    targetFile,
    taskType,
  });
  const context = summarizeContext(resolvedContext);
  const effectiveTaskType = resolvedContext?.taskType ?? taskType ?? 'simple';
  const projectVerification = await readProjectVerificationFingerprint(absoluteRoot, targetFile);
  const verificationPlanCacheKey = buildVerificationPlanCacheKey({
    rootDir: absoluteRoot,
    projectFingerprint: projectVerification.fingerprint,
    targetFile,
    taskType: effectiveTaskType,
    skillIds,
    context,
    impactContext,
    autonomyLevel,
  });

  const cachedPlan = uvePlan === undefined ? getRecentCacheEntry(VERIFICATION_PLAN_CACHE, verificationPlanCacheKey) : null;
  if (cachedPlan) {
    return cachedPlan;
  }

  const planPromise = (async () => {
    const projectEnvironment = await loadProjectVerificationEnvironment({
      rootDir: absoluteRoot,
      projectFingerprint: projectVerification.fingerprint,
      fingerprintEntries: projectVerification.entries,
      pkg: projectVerification.pkg,
    });
    const scripts = projectEnvironment.scripts;
    const packageManager = projectEnvironment.packageManager;
    const hasCargo = projectEnvironment.hasCargo;
    const primaryTargets = unique([
      ...(context.primaryTargets ?? []),
      ...(targetFile ? [targetFile] : []),
    ]);
    // Test selection comes from the canonical UVE plan (native-impact authority, dependency-distance order).
    // Only when no index exists (no plan possible) do the context-declared tests stand in, and that is recorded.
    const uveSel = await selectTestsViaUve({ rootDir: absoluteRoot, changed: [...primaryTargets], uvePlan });
    // Without the native program the plan may require every test for safety, which names none as related to the change:
    // then the tests the index context links to it stand in.
    const traced = uveSel.ok && !(uveSel.tests.length === 0 && uveSel.authority === 'conservative-fallback');
    const relatedTests = traced
      ? uveSel.tests
      : unique([
        ...(context.relatedTests ?? []),
        ...(targetFile && isTestLikeFile(targetFile) ? [targetFile] : []),
      ]);
    const { runs: runsUnderScript, delegated } = testScriptReach(scripts);
    const testCommand = (testFile) => buildScriptCommand(packageManager, 'test', delegated ? [] : [testFile]);
    const commands = [];
    const fallbackCommands = [];
    const reasons = [];
    const notes = [];
    const docsOnly = primaryTargets.length > 0
      && primaryTargets.every((filePath) => filePath.startsWith('docs/'));
    const impactTests = traced ? [] : unique(impactContext?.recommendedTestFiles ?? []);
    const impactRisk = Boolean(
      impactContext?.requiresImpactCheck
      || (impactContext?.riskLabels ?? []).length > 0,
    );
    const sharedSimple = effectiveTaskType === 'shared-simple' || taskType === 'shared-simple';
    const risky = effectiveTaskType === 'non-trivial'
      || sharedSimple
      || impactRisk
      || skillIds.some((skillId) => RISKY_SKILL_IDS.has(skillId));

    let mode = 'minimal';

    if (docsOnly) {
      mode = 'docs-only';
      reasons.push('docsOnly');
      if (scripts.lint) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
      }

      notes.push('Docs-focused change: prefer docs syntax/format verification if available; broad test runs are not the default.');
    } else {
      if (relatedTests.length > 0) {
        mode = 'targeted-tests-first';
        reasons.push('relatedTests');
        if (scripts.test) {
          for (const testFile of relatedTests.filter(runsUnderScript).slice(0, 2)) {
            commands.push(testCommand(testFile));
          }
        } else {
          notes.push(`Run related tests first: ${relatedTests.slice(0, 2).join(', ')}`);
        }
      }

      if (impactTests.length > 0 && scripts.test) {
        mode = relatedTests.length > 0 ? mode : 'impact-tests-first';
        reasons.push('impactTests');
        for (const testFile of impactTests.filter(runsUnderScript).slice(0, 2)) {
          commands.push(testCommand(testFile));
        }
      }

      if (delegated && commands.length > 0) notes.push(`The test script runs other folders, so it is run whole; related tests: ${unique([...relatedTests, ...impactTests]).slice(0, 2).join(', ')}`);

      const others = unique([...relatedTests, ...impactTests]).filter((testFile) => !runsUnderScript(testFile));
      if (others.length > 0) notes.push(`Run related tests with their own runner: ${others.slice(0, 2).join(', ')}`);

      if (risky) {
        reasons.push('riskySkillOrTask');
        if (scripts.test) {
          fallbackCommands.push(buildScriptCommand(packageManager, 'test'));
        }
      }

      if (scripts.lint) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
      }
      if (scripts.typecheck) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'typecheck'));
      }

      if (commands.length === 0 && scripts.test && risky) {
        mode = 'broader-verification';
        reasons.push('highRiskFallback');
        commands.push(buildScriptCommand(packageManager, 'test'));
      }

      // Non-empty floor (RULES.md test-selection §3): when nothing targeted and
      // no fallback resolved, the plan must still route the broadest test
      // script the project declares — an empty selection is never permitted.
      if (commands.length === 0 && fallbackCommands.length === 0) {
        const floorScript = scripts['test:release-core'] ? 'test:release-core' : (scripts.test ? 'test' : null);
        if (floorScript) {
          reasons.push('nonEmptyFloor');
          fallbackCommands.push(buildScriptCommand(packageManager, floorScript));
        }
      }
      // Selection provenance goes last so compact output keeps the decision reasons visible.
      reasons.push(uveSel.ok ? `uve:${uveSel.authority}` : 'uve:index-unavailable');
    }

    const cargoTargets = unique([...primaryTargets, ...relatedTests]);
    // V5-16: a crate nested in a mixed repo (no root Cargo.toml) still gets cargo verification via --manifest-path.
    if ((hasCargo || cargoTargets.some((file) => /\.rs$/i.test(file))) && !docsOnly) {
      const cargo = await deriveCargoCommands({
        rootDir: absoluteRoot,
        targets: cargoTargets,
        risky,
        rootManifest: hasCargo,
      });
      if (cargo.commands.length > 0) {
        if (mode === 'minimal') mode = 'targeted-tests-first';
        reasons.push('cargoProject');
        commands.push(...cargo.commands);
        if (cargo.omittedDependents?.length) notes.push(`More dependent crates not in this plan (run before release): ${cargo.omittedDependents.join(', ')}`);
      }
      fallbackCommands.push(...cargo.fallbackCommands);
    }

    if (commands.length === 0 && fallbackCommands.length === 0) {
      notes.push('Match verification effort to scope; no project test/lint/typecheck scripts were detected.');
    }

    const primaryCommandList = unique(commands);
    // SPEC-typed-verdicts §2.5: each routed command carries the verdict kind it can
    // honestly produce — test runners prove `test-verified`; type-check/lint-only
    // commands are `check-only` and cannot satisfy lanes requiring runtime proof.
    const verdictKind = {};
    for (const command of [...primaryCommandList, ...fallbackCommands]) {
      verdictKind[command] = TEST_RUNNER_COMMAND.test(command) ? 'test-verified' : 'check-only';
    }
    const laneRequiresRuntimeProof = !docsOnly
      && (risky || primaryTargets.some((filePath) => !isTestLikeFile(filePath)));
    if (laneRequiresRuntimeProof
      && primaryCommandList.every((command) => verdictKind[command] === 'check-only')) {
      notes.push('verify: check-only insufficient for this lane — verify on the real surface (run the feature / inspect the artifact).');
    }
    const fallbackCommandList = unique(fallbackCommands.filter((command) => !primaryCommandList.includes(command)));
    const reasonList = unique(reasons);
    const noteList = unique(notes);

    return {
      taskType: effectiveTaskType,
      packageManager,
      mode,
      commands: primaryCommandList,
      fallbackCommands: fallbackCommandList,
      reasons: reasonList,
      notes: noteList,
      verdictKind,
      executionPolicy: deriveExecutionPolicy({
        taskType: effectiveTaskType,
        mode,
        commands: primaryCommandList,
        fallbackCommands: fallbackCommandList,
        reasons: reasonList,
        context,
        autonomyLevel,
      }),
      context,
    };
  })().catch((error) => {
    VERIFICATION_PLAN_CACHE.delete(verificationPlanCacheKey);
    throw error;
  });

  setRecentCacheEntry(
    VERIFICATION_PLAN_CACHE,
    verificationPlanCacheKey,
    planPromise,
    MAX_VERIFICATION_PLAN_CACHE_ENTRIES,
  );
  return planPromise;
}

// Ask the canonical UVE plan which tests the primary targets require, nearest dependents first.
// Tests that are required only because the plan could not prove them unaffected (no dependency path) are not
// "related": they are covered by the broad fallback command added when authority is conservative.
export async function selectTestsViaUve({ rootDir, changed, uvePlan, timeoutMs = 8000 }) {
  try {
    let plan = uvePlan;
    if (plan === undefined) {
      const uve = await import('./uve.mjs');
      const idx = uve.loadIndex(rootDir);
      if (!idx.ok || !changed.length) return { ok: false };
      const universe = idx.files.map((f) => f.filePath).filter(isTestLikeFile);
      plan = await uve.planWithUve({ root: rootDir, universe, changed, index: idx, nativeOptions: { timeoutMs } });
      const cov = await import('./uve-coverage.mjs');
      cov.applyCoverage(plan, { root: rootDir, coverageMap: cov.readCoverageMap(rootDir) }); // add-only runtime-coverage lane
      cov.applyHiddenLinks(plan, { root: rootDir, index: idx, graph: uve.buildGraph(rootDir, idx) }); // add-only alias/glob/spawn lane
      cov.applyFailureHistory(plan, cov.readFailureHistory(rootDir));
    }
    if (!plan?.files) return { ok: false };
    const direct = new Set(Object.keys(plan.files).filter((f) => plan.files[f].status === 'required' && plan.files[f].reasons.some((r) => /^(is itself|imports \(transitively\)|test file changed|tests-map)/.test(r) || /^changed /.test(r))));
    const ordered = (plan.order ?? []).filter((f) => plan.files[f]?.status === 'required');
    const tests = ordered.filter((f) => direct.has(f) || plan.files[f].reasons.some((r) => / -> |is itself|test file changed|^(?:runtime coverage|failure history): /.test(r)));
    // Cached dependents still depend on the change (and run when the gate is closed): list them after the required ones.
    const cachedDependents = Object.keys(plan.files).filter((f) => plan.files[f].status === 'cached' && plan.files[f].reasons.some((r) => /^(is itself|imports \(transitively\))/.test(r) || / -> /.test(r))).sort();
    tests.push(...cachedDependents);
    return { ok: true, tests: unique(tests), authority: plan.authority ?? 'conservative-fallback', plan };
  } catch { return { ok: false }; }
}

function summarizeContext(contextResult) {
  const primaryTargets = unique(contextResult?.primaryTargets ?? []);
  const relatedTests = unique([
    ...(contextResult?.relatedTests ?? []),
    ...primaryTargets.filter(isTestLikeFile),
  ]);

  return {
    primaryTargets,
    analogFiles: contextResult?.analogFiles ?? [],
    sharedAbstractions: contextResult?.sharedAbstractions ?? [],
    relatedTests,
    styleFiles: contextResult?.styleFiles ?? [],
  };
}

async function readPackageJson(rootDir) {
  try {
    const raw = await fs.readFile(path.join(rootDir, 'package.json'), 'utf8');
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

async function readProjectVerificationFingerprint(rootDir, targetFile = null) {
  const entries = [];
  let pkg = null;

  try {
    const packageJsonPath = path.join(rootDir, 'package.json');
    const [raw, stat] = await Promise.all([
      fs.readFile(packageJsonPath, 'utf8'),
      fs.stat(packageJsonPath),
    ]);
    pkg = JSON.parse(raw.replace(/^\uFEFF/, ''));
    entries.push({
      filePath: 'package.json',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  } catch {
    entries.push({
      filePath: 'package.json',
      size: null,
      mtimeMs: null,
    });
  }

  const trackedFiles = getDeclaredPackageManager(pkg)
    ? []
    : TRACKED_VERIFICATION_FILES.slice(1);

  for (const relativePath of trackedFiles) {
    const absolutePath = path.join(rootDir, relativePath);
    try {
      const stat = await fs.stat(absolutePath);
      entries.push({
        filePath: relativePath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      entries.push({
        filePath: relativePath,
        size: null,
        mtimeMs: null,
      });
    }
  }

  try {
    const stat = await fs.stat(path.join(rootDir, 'Cargo.toml'));
    entries.push({ filePath: 'Cargo.toml', size: stat.size, mtimeMs: stat.mtimeMs });
  } catch { /* not a Rust project */ }
  // V5-16: lockfile and toolchain pins change the derived cargo commands.
  for (const relativePath of ['Cargo.lock', 'rust-toolchain', 'rust-toolchain.toml']) {
    try {
      const stat = await fs.stat(path.join(rootDir, relativePath));
      entries.push({ filePath: relativePath, size: stat.size, mtimeMs: stat.mtimeMs });
    } catch { /* absent */ }
  }
  if (entries.some((e) => e.filePath === 'Cargo.toml') || /\.rs$/i.test(String(targetFile ?? ''))) {
    entries.push(...await nestedCargoFingerprintEntries(rootDir));
  }

  return {
    pkg,
    entries,
    fingerprint: JSON.stringify(entries),
  };
}

// V5-16: member/nested crate manifests decide the package name, declared features, path dependents and nested
// lockfile/toolchain policy of a cargo plan, so a cached plan must not outlive a change to any of them. Same bounded
// walk as findCrateDependents (depth 4; target/node_modules/.git and dot dirs skipped); root files are keyed above.
const NESTED_CARGO_FILES = ['Cargo.toml', 'Cargo.lock', 'rust-toolchain', 'rust-toolchain.toml'];
export async function nestedCargoFingerprintEntries(rootDir, { maxEntries = 256 } = {}) {
  const out = [];
  const walk = async (dir, depth) => {
    if (out.length >= maxEntries) return;
    let entries; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    if (dir !== rootDir) {
      for (const e of entries) {
        if (!e.isFile() || !NESTED_CARGO_FILES.includes(e.name)) continue;
        try {
          const stat = await fs.stat(path.join(dir, e.name));
          out.push({ filePath: path.relative(rootDir, path.join(dir, e.name)).split(path.sep).join('/'), size: stat.size, mtimeMs: stat.mtimeMs });
        } catch { /* raced away */ }
      }
    }
    if (depth >= 4) return;
    for (const e of entries.filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      if (['target', 'node_modules', '.git', '.cache', '.ukit'].includes(e.name) || e.name.startsWith('.')) continue;
      await walk(path.join(dir, e.name), depth + 1);
    }
  };
  await walk(path.resolve(rootDir), 0);
  return out.slice(0, maxEntries);
}

async function loadProjectVerificationEnvironment({
  rootDir,
  projectFingerprint,
  fingerprintEntries = [],
  pkg = null,
}) {
  const cacheKey = JSON.stringify({
    rootDir,
    projectFingerprint,
  });
  const cachedEnvironment = getRecentCacheEntry(PROJECT_VERIFICATION_ENV_CACHE, cacheKey);
  if (cachedEnvironment) {
    return cachedEnvironment;
  }

  const environmentPromise = Promise.resolve(pkg ?? readPackageJson(rootDir))
    .then((resolvedPkg) => ({
      pkg: resolvedPkg,
      scripts: extractScripts(resolvedPkg),
      packageManager: detectPackageManagerFromFingerprint({ fingerprintEntries, pkg: resolvedPkg }),
      hasCargo: fingerprintEntries.some((entry) => entry?.filePath === 'Cargo.toml' && entry.mtimeMs !== null),
    }))
    .catch((error) => {
      PROJECT_VERIFICATION_ENV_CACHE.delete(cacheKey);
      throw error;
    });

  setRecentCacheEntry(
    PROJECT_VERIFICATION_ENV_CACHE,
    cacheKey,
    environmentPromise,
    MAX_VERIFICATION_ENV_CACHE_ENTRIES,
  );
  return environmentPromise;
}

function extractScripts(pkg = null) {
  const scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  // `npm init` writes a test script that only fails: it is not a test command (the ledger ignores it too).
  if (!/^\s*echo\s+\\?["']Error: no test specified\\?["']\s*&&\s*exit 1\s*$/.test(String(scripts.test ?? ''))) return scripts;
  const { test: _placeholder, ...rest } = scripts;
  return rest;
}

// Cargo verification: `.rs` targets map to their owning crate (nearest Cargo.toml with a [package] name).
// An integration test under tests/ is run by target (`--test`); a unit-test source file by `-p <crate> <module>`;
// anything else by `-p <crate>`. Without a resolvable crate the broad `cargo test` is the fallback only.
export function parseCargoPackageName(toml) {
  // [package] runs until the next section header line; arrays (authors = ["x"]) and single quotes are allowed.
  const section = /^\[package\][ \t]*\r?$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(String(toml ?? ''));
  const match = section && /^\s*name\s*=\s*(?:"([^"]+)"|'([^']+)')/m.exec(section[1]);
  return match ? (match[1] ?? match[2]) : null;
}

async function findOwningCrate(rootDir, relativeFile) {
  let dir = path.dirname(path.join(rootDir, relativeFile));
  while (dir.startsWith(rootDir)) {
    try {
      const name = parseCargoPackageName(await fs.readFile(path.join(dir, 'Cargo.toml'), 'utf8'));
      if (name) return { name, dir };
    } catch { /* keep walking up */ }
    if (dir === rootDir) break;
    dir = path.dirname(dir);
  }
  return null;
}

// V5-16 L063/L067 project policy. A committed Cargo.lock means the lockfile is policy: run `--locked` so verification
// never silently re-resolves dependencies. A rust-toolchain file in a nested crate is ignored by rustup when cargo runs
// from the repo root, so its channel is pinned explicitly (`cargo +<channel>`). Default features never stand in for
// every combination: a target that gates code on `cfg(feature = "x")` for a feature the crate declares also gets a run
// with exactly those features enabled.
async function readText(file) { try { return await fs.readFile(file, 'utf8'); } catch { return null; } }

async function findUp(rootDir, startDir, names) {
  let dir = startDir;
  while (dir.startsWith(rootDir)) {
    for (const name of names) { const text = await readText(path.join(dir, name)); if (text != null) return { dir, name, text }; }
    if (dir === rootDir) break;
    dir = path.dirname(dir);
  }
  return null;
}

export function parseToolchainChannel(name, text) {
  if (name === 'rust-toolchain.toml' || /^\s*\[toolchain\]/m.test(text)) {
    const m = /^\s*channel\s*=\s*["']([^"']+)["']/m.exec(text);
    // S35 audit: the channel lands in a shell command (`cargo +<channel>`); an unsafe value is dropped, not run.
    const channel = m ? m[1].trim() : '';
    return /^[\w.\-]+$/.test(channel) ? channel : null;
  }
  const line = String(text).split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return line && /^[\w.\-]+$/.test(line) ? line : null;
}

export function parseCargoFeatures(toml) {
  const section = /^\[features\][ \t]*\r?$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(String(toml ?? ''));
  if (!section) return [];
  return [...section[1].matchAll(/^\s*([A-Za-z0-9_\-]+)\s*=/gm)].map((m) => m[1]);
}

export function gatedFeatures(source) {
  const out = new Set();
  for (const attr of String(source ?? '').matchAll(/#!?\[cfg(?:_attr)?\(([^\]]*)\]/g)) {
    for (const f of attr[1].matchAll(/feature\s*=\s*"([^"]+)"/g)) out.add(f[1]);
  }
  return [...out];
}

// `cargo test` builds the dev profile, where debug_assertions is on: code gated on it has a release branch no default run compiles.
export const profileGated = (source) => /\bcfg(?:_attr)?!?\s*\([^\n]*\bdebug_assertions\b/.test(String(source ?? ''));

async function cargoPolicy(rootDir, crateDir) {
  const lock = await findUp(rootDir, crateDir, ['Cargo.lock']);
  const toolchain = await findUp(rootDir, crateDir, ['rust-toolchain.toml', 'rust-toolchain']);
  const rootToolchain = toolchain && toolchain.dir === rootDir;
  const channel = toolchain && !rootToolchain ? parseToolchainChannel(toolchain.name, toolchain.text) : null;
  return { cargo: channel ? `cargo +${channel}` : 'cargo', locked: lock ? ' --locked' : '' };
}

// V5-16 L264: an interface change in a library crate must verify the workspace crates that depend on it by path.
// Section-scoped scan of the manifests under the repo (bounded depth; target/node_modules/.git skipped).
// Target-specific tables quote a cfg() predicate: [target.'cfg(unix)'.dependencies] / [target."cfg(windows)".dev-dependencies.x].
const CARGO_DEP_SECTION = /^\[(?:target\.(?:'[^'\]\n]*'|"[^"\]\n]*")\.|[\w.\-"]+\.)?(?:dev-|build-)?dependencies(?:\.[^\]]+)?\][ \t]*\r?$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/gm;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The workspace declares the crate by path in [workspace.dependencies] (inline or as a table): members that inherit it
// (`core-lib.workspace = true`, `core-lib = { workspace = true }`) depend on it by path too.
function workspacePathDep(rootToml, name) {
  const esc = escRe(name);
  const table = new RegExp(`^\\[workspace\\.dependencies\\.${esc}\\][ \\t]*\\r?$(?:(?!^\\s*\\[)[\\s\\S])*?^\\s*path\\s*=`, 'm');
  const section = /^\[workspace\.dependencies\][ \t]*\r?$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(rootToml);
  return Boolean((section && new RegExp(`^\\s*${esc}\\s*=\\s*\\{[^}\\n]*path\\s*=`, 'm').test(section[1])) || table.test(rootToml));
}
// One dependency section `m` (header + body) names the crate by path: inline table, renamed (`package = "..."`),
// a `[dependencies.<crate>]` sub-table, or a workspace-inherited entry when the workspace dependency is a path.
function dependsOn(m, name, wsPath) {
  const esc = escRe(name);
  const header = /^\[([^\]]+)\]/.exec(m[0])?.[1] ?? '';
  const sub = new RegExp(`(?:^|\\.)(?:dev-|build-)?dependencies\\.(?:"${esc}"|${esc})$`).test(header);
  if (sub) return /^\s*path\s*=/m.test(m[1]) || (wsPath && /^\s*workspace\s*=\s*true\b/m.test(m[1]));
  if (!/(?:^|\.)(?:dev-|build-)?dependencies$/.test(header)) return false;
  const inherit = wsPath ? `|^\\s*${esc}\\s*=\\s*\\{[^}\\n]*workspace\\s*=\\s*true|^\\s*${esc}\\.workspace\\s*=\\s*true` : '';
  return new RegExp(`^\\s*${esc}\\s*=\\s*\\{[^}\\n]*path\\s*=|^\\s*${esc}\\.path\\s*=|package\\s*=\\s*["']${esc}["'][^}\\n]*path\\s*=|path\\s*=[^}\\n]*package\\s*=\\s*["']${esc}["']${inherit}`, 'm').test(m[1]);
}
// A dependent crate without a single test still has to compile against the change, but `cargo test` on it executes nothing
// and is refused as evidence. Unreadable, source-less or very large crates count as tested.
async function hasNoTests(dir) {
  let seen = 0;
  const testFree = async (at) => {
    let entries; try { entries = await fs.readdir(at, { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      const file = path.join(at, e.name);
      if (e.isDirectory()) { if (e.name !== 'target' && !e.name.startsWith('.') && !await testFree(file)) return false; continue; }
      if (!e.name.endsWith('.rs')) continue;
      if ((seen += 1) > 200 || /#!?\[[^\]]*test|proptest!|^\s*\/\/[\/!].*```/m.test((await readText(file)) ?? '#[test]')) return false;
    }
    return true;
  };
  return await testFree(dir) && seen > 0;
}
async function findCrateDependents(rootDir, crate) {
  const out = [];
  const wsPath = workspacePathDep((await readText(path.join(rootDir, 'Cargo.toml'))) ?? '', crate.name);
  const walk = async (dir, depth) => {
    let entries; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    if (dir !== crate.dir && entries.some((e) => e.isFile() && e.name === 'Cargo.toml')) {
      const toml = (await readText(path.join(dir, 'Cargo.toml'))) ?? '';
      const name = parseCargoPackageName(toml);
      if (name && name !== crate.name && [...toml.matchAll(CARGO_DEP_SECTION)].some((m) => dependsOn(m, crate.name, wsPath))) out.push({ name, dir });
    }
    if (depth >= 4) return;
    for (const e of entries) if (e.isDirectory() && !['target', 'node_modules', '.git', '.cache', '.ukit'].includes(e.name) && !e.name.startsWith('.')) await walk(path.join(dir, e.name), depth + 1);
  };
  await walk(rootDir, 0);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// V5-16 #45: a crate under the repo that the root workspace does not own (listed in `exclude`, or not matched by
// `members`) is a vendored/nested crate, not the current workspace target: `cargo test -p` from the root cannot
// select it, so it is addressed by its own manifest and is never pulled in as a workspace dependent.
function tomlArray(body, key) {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*\\[([\\s\\S]*?)\\]`, 'm').exec(body ?? '');
  return m ? [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1].replace(/\/+$/, '')) : null;
}
const globRe = (g) => new RegExp(`^${g.split('/').map((seg) => (seg === '**' ? '.*' : escRe(seg).replace(/\\\*/g, '[^/]*'))).join('/')}$`);
export function workspaceOwns(rootToml, relDir) {
  const section = /^\[workspace\][ \t]*\r?$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(String(rootToml ?? ''));
  if (!section || relDir === '' || relDir === '.') return true;
  const exclude = tomlArray(section[1], 'exclude') ?? [];
  if (exclude.some((e) => relDir === e || relDir.startsWith(`${e}/`) || globRe(e).test(relDir))) return false;
  const members = tomlArray(section[1], 'members');
  return members == null ? true : members.some((m) => globRe(m).test(relDir));
}

// S35 audit: plan commands are shell strings; a path or filter token outside [\w./-] is single-quoted.
const shq = (s) => (/^[\w./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`);
// `@ + = , :` are literal in every shell we target (past the first character), so such paths stay unquoted.
const shqPath = (s) => (/^[\p{L}\p{M}\p{N}_./-][\p{L}\p{M}\p{N}_./@+=,:-]*$/u.test(s) ? s : shq(s));
const relManifest = (rootDir, dir) => shq(path.relative(rootDir, path.join(dir, 'Cargo.toml')).split(path.sep).join('/'));

export async function deriveCargoCommands({ rootDir, targets = [], risky = false, rootManifest = true } = {}) {
  const commands = [];
  const featureCommands = [];
  const profileCommands = [];
  const nestedFallbacks = [];
  const dependentCommands = [];
  let rootPolicy = null;
  const rootToml = rootManifest ? ((await readText(path.join(rootDir, 'Cargo.toml'))) ?? '') : '';
  for (const target of targets.filter((file) => /\.rs$/i.test(file)).slice(0, 4)) {
    const found = await findOwningCrate(rootDir, target);
    if (!found) continue;
    const { cargo, locked } = await cargoPolicy(rootDir, found.dir);
    const relCrate = (dir) => path.relative(rootDir, dir).split(path.sep).join('/');
    const owned = !rootManifest || workspaceOwns(rootToml, relCrate(found.dir));
    // Without a root manifest (or for a crate the root workspace does not own) cargo cannot select it from the
    // repo root: point it at the crate's manifest.
    const manifest = rootManifest && owned ? '' : ` --manifest-path ${relManifest(rootDir, found.dir)}`;
    const crate = { ...found, name: `${found.name}${manifest}${locked}` };
    if (manifest) nestedFallbacks.push(`${cargo} test${manifest}${locked}`);
    const relToCrate = path.relative(crate.dir, path.join(rootDir, target)).split(path.sep).join('/');
    const integration = /^tests\/([^/]+?)(?:\.rs|\/main\.rs)$/.exec(relToCrate);
    const stem = path.basename(relToCrate, '.rs');
    // S35 audit: a bin/example/bench target is its own test harness; a name filter on it runs 0 tests (false green).
    const kind = /^(src\/bin|examples|benches)\/([^/]+?)(?:\.rs$|\/)/.exec(relToCrate);
    const harness = kind ? [{ 'src/bin': 'bin', examples: 'example', benches: 'bench' }[kind[1]], kind[2]] : null;
    let base;
    if (integration) {
      base = `${cargo} test -p ${crate.name} --test ${shq(integration[1])}`;
    } else if (harness) {
      base = `${cargo} test -p ${crate.name} --${harness[0]} ${shq(harness[1])}`;
    } else if (/^src\//.test(relToCrate) && !['lib', 'main', 'mod'].includes(stem)) {
      base = `${cargo} test -p ${crate.name} ${shq(stem)}`;
    } else {
      base = `${cargo} test -p ${crate.name}`;
    }
    commands.push(base);
    const declared = parseCargoFeatures(await readText(path.join(found.dir, 'Cargo.toml')));
    const source = await readText(path.join(rootDir, target));
    const gated = gatedFeatures(source).filter((f) => declared.includes(f)).sort();
    if (gated.length) featureCommands.push(base.replace(' test -p ', ` test --features ${gated.join(',')} -p `));
    if (profileGated(source)) profileCommands.push(base.replace(' test -p ', ' test --release -p '));
    if (/^src\//.test(relToCrate) && !integration && !harness) {
      for (const dep of await findCrateDependents(rootDir, found)) {
        if (rootManifest && !workspaceOwns(rootToml, relCrate(dep.dir))) continue;
        const p = await cargoPolicy(rootDir, dep.dir);
        const m = rootManifest ? '' : ` --manifest-path ${relManifest(rootDir, dep.dir)}`;
        dependentCommands.push(`${p.cargo} ${await hasNoTests(dep.dir) ? 'check --all-targets' : 'test'} -p ${dep.name}${m}${p.locked}`);
      }
    }
  }
  if (rootManifest) rootPolicy = await cargoPolicy(rootDir, rootDir);
  // Default-feature runs first (bounded to 2), then at most one feature-gated and one release-profile run for the edited code.
  const unique_ = [...new Set(commands)].slice(0, 2);
  const depCmds = [...new Set(dependentCommands)].filter((c) => !unique_.includes(c));
  const withFeatures = [...unique_, ...[...new Set(featureCommands)].slice(0, 1), ...[...new Set(profileCommands)].slice(0, 1), ...depCmds.slice(0, 2)];
  // Dependents beyond the bound are named, never dropped silently.
  const omittedDependents = depCmds.slice(2).map((c) => (/ -p (\S+)/.exec(c) || [])[1]).filter(Boolean);
  const rootFallback = rootPolicy ? `${rootPolicy.cargo} test${rootPolicy.locked}` : 'cargo test';
  return {
    commands: withFeatures,
    ...(omittedDependents.length ? { omittedDependents } : {}),
    fallbackCommands: !rootManifest ? (risky ? [...new Set(nestedFallbacks)].slice(0, 2) : []) : (unique_.length === 0 || risky ? [rootFallback] : []),
  };
}

// V5-16 S35: bug triage recommends a test command for its top target. A Rust target (a `.rs` file outside the cargo
// `target/` dir) gets the cargo command of its owning crate; null means "not Rust" and the caller keeps its own runner.
export async function cargoTestCommandFor(rootDir, file) {
  if (typeof file !== 'string' || !/\.rs$/i.test(file)) return null;
  // Only a cargo build dir is skipped: a `target/` next to a Cargo.toml (crate or workspace), not a `target` module.
  const parts = file.split(/[\\/]/);
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (parts[i] !== 'target') continue;
    try { await fs.access(path.join(rootDir, ...parts.slice(0, i), 'Cargo.toml')); return null; } catch { /* a module dir */ }
  }
  let rootManifest = false;
  try { await fs.access(path.join(rootDir, 'Cargo.toml')); rootManifest = true; } catch { /* nested crate only */ }
  const plan = await deriveCargoCommands({ rootDir, targets: [file], rootManifest });
  return plan.commands[0] ?? plan.fallbackCommands[0] ?? (rootManifest ? 'cargo test' : null);
}

function buildScriptCommand(packageManager, scriptName, args = []) {
  // The plan is a shell string: a test path with spaces, `(group)`, `[id]` or `$id` must stay one argument.
  const filteredArgs = args.filter(Boolean).map(shqPath);

  if (packageManager === 'npm') {
    if (scriptName === 'test') {
      return ['npm', 'test', filteredArgs.length > 0 ? '--' : '', ...filteredArgs]
        .filter(Boolean)
        .join(' ');
    }

    return ['npm', 'run', scriptName, filteredArgs.length > 0 ? '--' : '', ...filteredArgs]
      .filter(Boolean)
      .join(' ');
  }

  return [packageManager, scriptName, ...filteredArgs].join(' ');
}

function deriveExecutionPolicy({
  taskType = 'simple',
  mode = 'minimal',
  commands = [],
  fallbackCommands = [],
  reasons = [],
  context = {},
  autonomyLevel = 'balanced',
} = {}) {
  const relatedTests = context.relatedTests ?? [];
  const sharedAbstractions = context.sharedAbstractions ?? [];
  const docsOnly = mode === 'docs-only' || reasons.includes('docsOnly');
  const risky = taskType === 'non-trivial'
    || reasons.includes('riskySkillOrTask')
    || reasons.includes('highRiskFallback');
  const hasPrimaryCommands = commands.length > 0;
  const hasTargetedPrimaryCommands = (mode === 'targeted-tests-first' || mode === 'impact-tests-first') && hasPrimaryCommands;
  const sharedScope = sharedAbstractions.length > 0;
  const noRelatedTests = relatedTests.length === 0;
  const broadOnlyPrimary = hasPrimaryCommands && !hasTargetedPrimaryCommands && noRelatedTests;
  const isConservative = autonomyLevel === 'conservative';
  const isFreeRun = autonomyLevel === 'free-run' || autonomyLevel === 'vibecode'; // V5-14: vibecode is an explicit owner opt-in to run to completion; no routine broad-verification ask
  // G22: a broad-only risky lane is verification Claude can run itself (once, batched). Only the owner's explicit
  // conservative autonomy keeps the confirm-first ask; balanced/free-run/vibecode run it and report the result.
  const requiresHumanConfirmationForBroadOrRisky = isConservative && !isFreeRun && risky && broadOnlyPrimary;
  const shouldAutoRunPrimaryCommands = hasPrimaryCommands && !docsOnly && !requiresHumanConfirmationForBroadOrRisky;
  const shouldEscalateToFallbacks = !docsOnly && fallbackCommands.length > 0 && (risky || sharedScope);
  const shouldAutoRunFallbacks = shouldEscalateToFallbacks && !requiresHumanConfirmationForBroadOrRisky && !isConservative;

  let policyMode = 'recommend-only';
  if (docsOnly) {
    policyMode = 'docs-light';
  } else if (hasTargetedPrimaryCommands && shouldEscalateToFallbacks) {
    policyMode = 'auto-run-targeted-then-fallback';
  } else if (hasTargetedPrimaryCommands) {
    policyMode = 'auto-run-targeted';
  } else if (requiresHumanConfirmationForBroadOrRisky) {
    policyMode = 'confirm-then-broad';
  } else if (shouldAutoRunPrimaryCommands) {
    policyMode = 'auto-run-primary';
  }

  const policyReasons = unique([
    ...reasons,
    sharedScope ? 'sharedScope' : null,
    noRelatedTests ? 'noRelatedTests' : null,
  ]);

  return {
    policyMode,
    shouldAutoRunPrimaryCommands,
    shouldAutoRunTargetedVerification: hasTargetedPrimaryCommands && shouldAutoRunPrimaryCommands,
    shouldEscalateToFallbacks,
    shouldAutoRunFallbacks,
    requiresHumanConfirmationForBroadOrRisky,
    preferredOrder: [...commands, ...fallbackCommands],
    reasons: policyReasons,
  };
}

function buildVerificationPlanCacheKey({
  rootDir,
  projectFingerprint,
  targetFile,
  taskType,
  skillIds = [],
  context = {},
  impactContext = null,
  autonomyLevel = 'balanced',
} = {}) {
  return JSON.stringify({
    rootDir,
    projectFingerprint,
    targetFile: String(targetFile || '').trim(),
    taskType: String(taskType || '').trim(),
    skillIds: unique(skillIds).sort(),
    context,
    impactContext: {
      tests: unique(impactContext?.recommendedTestFiles ?? []),
      requiresImpactCheck: Boolean(impactContext?.requiresImpactCheck),
      riskLabels: unique(impactContext?.riskLabels ?? []),
    },
    autonomyLevel: String(autonomyLevel || 'balanced').trim(),
  });
}

function getRecentCacheEntry(cache, key) {
  if (!cache.has(key)) {
    return null;
  }

  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function setRecentCacheEntry(cache, key, value, maxEntries) {
  if (cache.has(key)) {
    cache.delete(key);
  }

  cache.set(key, value);

  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}

