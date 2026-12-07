import path from 'node:path';
import os from 'node:os';

// Single source of truth for the release verifier's mandatory phases: verify-release.mjs executes
// them in this order, and publish-guard.mjs binds a run's result.json phases to exactly these
// labels, in this order, at this count — a run may never declare its own step list.
// Ships with verify-release.mjs so installed --post-publish checks can load.
export const npmCacheDir = path.join(os.tmpdir(), 'ukit-npm-cache');

export const CORE_BATCHES = 4;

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
    env: process.env,
  },
  {
    label: 'Artifact smoke',
    command: 'yarn',
    args: ['test:artifact'],
    env: process.env,
  },
  {
    label: 'Doc contracts',
    command: 'yarn',
    args: ['vitest', 'run', 'tests/consistency/docContracts.test.js'],
    env: process.env,
  },
  {
    // Bounded behavioral lane: runs the handoff suite in a disposable copy (never the checkout).
    label: 'Handoff isolated lane',
    command: 'yarn',
    args: ['test:handoff'],
    env: process.env,
  },
  ...Array.from({ length: CORE_BATCHES }, (_, i) => ({
    // Same file set as `yarn test:release-core`, split so no single step nears the per-step deadline.
    label: `Core test suite (batch ${i + 1}/${CORE_BATCHES})`,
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
