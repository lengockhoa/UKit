import path from 'node:path';
import os from 'node:os';

// Single source of truth for the release verifier's mandatory phases: verify-release.mjs executes
// them in this order, and publish-guard.mjs binds a run's result.json phases to exactly these
// labels, in this order, at this count — a run may never declare its own step list.
// Ships with verify-release.mjs so installed --post-publish checks can load.
export const npmCacheDir = path.join(os.tmpdir(), 'ukit-npm-cache');

export const releaseSteps = [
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
  {
    label: 'Core test suite',
    command: 'yarn',
    args: ['test:release-core', '--bail', '5'], // stop after 5 failures instead of finishing a doomed 4 min run
    env: process.env,
  },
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
