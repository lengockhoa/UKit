import path from 'node:path';
import os from 'node:os';

// Single source of truth for the release verifier's mandatory phases: verify-release.mjs executes
// them in this order, and publish-guard.mjs binds a run's result.json phases to exactly these
// labels, in this order, at this count — a run may never declare its own step list.
// Ships with verify-release.mjs so installed --post-publish checks can load.
export const npmCacheDir = path.join(os.tmpdir(), 'ukit-npm-cache');

// 5 (was 4): with the adaptive heavy cap at 3 lanes, handoff (~195 s) + 4 x ~200 s batches left a second
// ~200 s wave on two lanes while the third idled (5.1.6: 469 s). Five ~165 s batches pack 3 lanes evenly
// (list-scheduling model: 426 -> 366 s at 3 lanes, 620 -> 538 s at 2). Same file set, every file runs once.
export const CORE_BATCHES = 5;

// fromSuite: what a whole-suite run on GitHub already tested. With --suite the verifier checks that evidence instead of running the
// phase's tests on this machine: test files, a folder of them, or the handoff part.
export const releaseSteps = [
  {
    // TRC: design-time test audit over every test file added/changed this release cycle
    // (since the newest tag) — budgets, fixture teardown, real paths. New-file errors fail the gate.
    label: 'Test design audit (files changed since last tag)',
    command: 'yarn',
    args: ['test:audit-cycle'],
    env: process.env,
  },
  {
    // Known advisories of everything that ships (npm production tree, crates of the native engine) and credentials in
    // packed files. Exit 3 (a source could not be reached) fails the phase like a finding: unchecked is not clean.
    label: 'Security check (advisories of shipped dependencies, credentials in packed files)',
    command: 'yarn',
    args: ['security:check'],
    env: process.env,
  },
  {
    // Repo-wide cheap gate: src/ modules with no importer anywhere (--strict exits 1 on orphans).
    label: 'Dead-code check (no orphan src modules)',
    command: 'yarn',
    args: ['dead-code:strict'],
    env: process.env,
  },
  {
    label: 'Rendered instructions up to date (fix: yarn docs:render)',
    command: 'yarn',
    args: ['docs:render:check'],
    env: process.env,
  },
  {
    label: 'Live documentation preflight (headers, budgets, current status)',
    command: 'yarn',
    args: ['vitest', 'run', 'tests/consistency/liveStateDocs.test.js', 'tests/consistency/advisorStatusDocs.test.js'],
    fromSuite: ['tests/consistency/liveStateDocs.test.js', 'tests/consistency/advisorStatusDocs.test.js'],
    env: process.env,
  },
  {
    // Deterministic template skill audit: frontmatter, unique names, non-empty trigger descriptions, referenced files exist.
    label: 'Skill audit (template skills: frontmatter, names, triggers, references)',
    command: 'yarn',
    args: ['skill:audit:template'],
    env: process.env,
  },
  {
    label: 'Consistency suite (template<->active sync, watchdog coverage, render parity)',
    command: 'yarn',
    args: ['vitest', 'run', 'tests/consistency'],
    fromSuite: ['tests/consistency'],
    env: process.env,
  },
  {
    label: 'Artifact smoke',
    command: 'yarn',
    args: ['test:artifact'],
    fromSuite: ['tests/integration/packageArtifact.test.js', 'tests/integration/packageArtifactInstall.test.js', 'tests/integration/packageArtifactProject.test.js', 'tests/integration/artifactReferenceIntegrity.test.js'],
    env: process.env,
  },
  {
    label: 'Doc contracts',
    command: 'yarn',
    args: ['vitest', 'run', 'tests/consistency/docContracts.test.js'],
    fromSuite: ['tests/consistency/docContracts.test.js'],
    env: process.env,
  },
  {
    // Bounded behavioral lane: runs the handoff suite in a disposable copy (never the checkout).
    label: 'Handoff isolated lane',
    command: 'yarn',
    args: ['test:handoff'],
    fromSuite: ['handoff'],
    env: process.env,
  },
  ...Array.from({ length: CORE_BATCHES }, (_, i) => ({
    // Same file set as `yarn test:release-core`; the lanes share one chunk queue (run-core-batch.mjs) and each stays under the per-step deadline.
    label: `Core test suite (lane ${i + 1}/${CORE_BATCHES})`,
    command: 'yarn',
    args: ['test:release-core-batch', String(i + 1), String(CORE_BATCHES)],
    env: process.env,
  })),
  {
    label: 'Local package dry-run',
    command: 'npm',
    args: ['pack', '--dry-run', '--json', '--cache', npmCacheDir],
    env: {
      ...process.env,
      npm_config_cache: npmCacheDir,
    },
  },
];

// `yarn <script>` (yarn v1) exports npm_config_registry=https://registry.yarnpkg.com to the child, so a staged release
// started as `yarn release:staged` would publish to / read tags from yarn's mirror (ENEEDAUTH, stale dist-tags).
// Drop only that injected mirror value; an explicitly configured other registry is kept as is.
export function npmRegistryEnv(env = process.env) {
  const out = { ...env };
  for (const k of Object.keys(out)) {
    if (!/^npm_config_registry$/i.test(k)) continue;
    let host = '';
    try { host = new URL(String(out[k])).hostname.toLowerCase(); } catch { /* not a URL: leave it to npm */ }
    if (host === 'registry.yarnpkg.com') delete out[k];
  }
  return out;
}
