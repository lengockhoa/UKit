# v1.1.7 Impact Confidence Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use `executing-plans` to implement this plan task-by-task. Also auto-use `testing-quality` for TDD and `code-review` before final completion.

**Goal:** Add impact-aware post-change coverage so UKit/Claude can identify what a code change may affect: callers, callees, importers, mirrors/templates, and impact tests.

**Architecture:** Keep UKit fast before editing by using the existing route/context flow, then add a second impact pass after code changes. The impact pass should be index-backed and bounded: changed file/symbol → local function call relations → import graph callers/importers → mirror/template risk map → related/impact tests → compact confidence report. Do not read the whole repo blindly.

**Tech Stack:** Node.js ESM, yarn, Vitest, existing UKit source index artifacts under `.cache/index`, installed helper templates under `templates/.claude/ukit/index/`.

---

## Core Product Rule

Normal teammates should still only need:

```bash
ukit install
```

All new helpers are internal AI/maintainer orchestration. Do not document them as a required end-user workflow.

---

## Current Source Map

Important files to inspect first:

- `src/index/buildIndex.js` — builds index artifacts under `.cache/index`.
- `src/index/queryIndex.js` — query/ranking and import graph support bundle.
- `src/index/resolveContext.js` — current minimal context resolver.
- `src/index/verificationPlan.js` — verification command planner.
- `src/index/taskRouting.js` — route summary, skill selection, next action.
- `src/index/relatedTests.js` — relations/analogs/test artifact loading.
- `templates/.claude/ukit/index/lib/index-core.mjs` — installed mirror of index core behavior.
- `templates/.claude/ukit/index/route-task.mjs` — installed route helper.
- `templates/.claude/hooks/skill-router.sh` — Claude skill routing hook.
- `templates/.claude/settings.json` — hook wiring.
- `manifests/platform.full.yaml` — installed file manifest.

Primary tests:

- `tests/index/indexing.test.js`
- `tests/index/taskRouting.test.js`
- `tests/index/verificationPlan.test.js`
- `tests/hooks/skillRouterHook.test.js`
- `tests/integration/installPipeline.test.js`
- `tests/integration/packageArtifact.test.js`

---

## Desired User-Facing Behavior

After a coding change, Claude should be able to say something like:

```text
Impact checked:
- Changed `src/index/buildIndex.js` / symbol `buildCodeIndex`.
- Checked callees: collectFiles, resolveScanRoots, writeArtifact.
- Checked importers/callers: src/cli/commands/install.js, scripts/index/refresh-index.mjs.
- Mirror risk: templates/.claude/ukit/index/lib/index-core.mjs must stay aligned.
- Recommended tests: tests/index/indexing.test.js, tests/integration/installPipeline.test.js.
Remaining risk: full suite not run.
```

This is the target confidence improvement: Claude should not just edit the primary file and stop.

---

# Task 1: Add shared impact catalog

**Purpose:** Centralize knowledge about shared-risk files and source/template mirror pairs.

**Files:**

- Create: `src/index/impactCatalog.js`
- Test: `tests/index/impactCatalog.test.js`
- Later mirror into: `templates/.claude/ukit/index/lib/index-core.mjs`

## Step 1: Write failing tests

Create `tests/index/impactCatalog.test.js`.

Test cases:

```js
import { describe, expect, test } from 'vitest';
import {
  classifyImpactRisk,
  findMirrorCounterparts,
  isSharedImpactFile,
} from '../../src/index/impactCatalog.js';

describe('impact catalog', () => {
  test('classifies source index files as shared impact', () => {
    expect(isSharedImpactFile('src/index/buildIndex.js')).toBe(true);
    expect(classifyImpactRisk(['src/index/buildIndex.js']).riskLabels).toContain('shared-index-runtime');
  });

  test('classifies installer pipeline files as shared install impact', () => {
    expect(isSharedImpactFile('src/core/runInstallPipeline.js')).toBe(true);
    expect(classifyImpactRisk(['src/core/runInstallPipeline.js']).riskLabels).toContain('shared-install-runtime');
  });

  test('finds mirror counterparts for source index core files', () => {
    expect(findMirrorCounterparts(['src/index/buildIndex.js'])).toEqual([
      {
        filePath: 'templates/.claude/ukit/index/lib/index-core.mjs',
        reason: 'installed index-core mirror embeds source index behavior',
        source: 'src/index/buildIndex.js',
      },
    ]);
  });

  test('finds source counterparts for installed mirrors', () => {
    const mirrors = findMirrorCounterparts(['templates/.claude/ukit/runtime/output-compression.mjs']);
    expect(mirrors).toContainEqual({
      filePath: 'src/core/output/index.js',
      reason: 'source output compression runtime should stay aligned with installed hook runtime',
      source: 'templates/.claude/ukit/runtime/output-compression.mjs',
    });
  });

  test('does not classify ordinary docs as shared impact', () => {
    expect(isSharedImpactFile('docs/README.md')).toBe(false);
    expect(classifyImpactRisk(['docs/README.md']).requiresImpactCheck).toBe(false);
  });
});
```

## Step 2: Run failing test

Run:

```bash
yarn test tests/index/impactCatalog.test.js
```

Expected: FAIL because `src/index/impactCatalog.js` does not exist yet.

## Step 3: Implement minimal catalog

Create `src/index/impactCatalog.js`.

Required exports:

```js
const SHARED_IMPACT_PATTERNS = [
  {
    regex: /^src\/index\//,
    label: 'shared-index-runtime',
  },
  {
    regex: /^src\/core\/(runInstallPipeline|applyPlan|buildPlan|diffPlan|metadata|migrateLegacy|uninstall|runtimeConfig|runtimePaths)\.js$/,
    label: 'shared-install-runtime',
  },
  {
    regex: /^src\/core\/(output|token|compact)\//,
    label: 'shared-token-runtime',
  },
  {
    regex: /^templates\/\.claude\/hooks\//,
    label: 'installed-hook-runtime',
  },
  {
    regex: /^templates\/\.claude\/ukit\//,
    label: 'installed-helper-runtime',
  },
  {
    regex: /^manifests\/platform\.full\.yaml$/,
    label: 'install-manifest',
  },
  {
    regex: /^templates\//,
    label: 'published-template-surface',
  },
];

const MIRROR_PAIRS = [
  {
    source: 'src/index/buildIndex.js',
    mirror: 'templates/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds source index behavior',
  },
  {
    source: 'src/index/queryIndex.js',
    mirror: 'templates/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds source query behavior',
  },
  {
    source: 'src/index/resolveContext.js',
    mirror: 'templates/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds context resolution behavior',
  },
  {
    source: 'src/index/verificationPlan.js',
    mirror: 'templates/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds verification planning behavior',
  },
  {
    source: 'src/index/taskRouting.js',
    mirror: 'templates/.claude/ukit/index/route-task.mjs',
    reason: 'installed route-task helper mirrors source task routing behavior',
  },
  {
    source: 'src/index/routeCatalog.js',
    mirror: 'templates/.claude/ukit/index/route-catalog.mjs',
    reason: 'installed route catalog must match source route catalog',
  },
  {
    source: 'src/core/output/index.js',
    mirror: 'templates/.claude/ukit/runtime/output-compression.mjs',
    reason: 'source output compression runtime should stay aligned with installed hook runtime',
  },
  {
    source: 'src/core/token/index.js',
    mirror: 'templates/.claude/ukit/runtime/token-utils.mjs',
    reason: 'source token runtime should stay aligned with installed token utilities',
  },
  {
    source: 'src/core/compact/threshold.js',
    mirror: 'templates/.claude/ukit/runtime/compact-threshold.mjs',
    reason: 'source compact threshold runtime should stay aligned with installed compact threshold hook',
  },
];

function normalizePath(filePath) {
  return String(filePath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function isSharedImpactFile(filePath) {
  const normalized = normalizePath(filePath);
  return SHARED_IMPACT_PATTERNS.some((entry) => entry.regex.test(normalized));
}

export function classifyImpactRisk(filePaths = []) {
  const normalizedPaths = [...new Set(filePaths.map(normalizePath).filter(Boolean))];
  const riskLabels = [];

  for (const filePath of normalizedPaths) {
    for (const entry of SHARED_IMPACT_PATTERNS) {
      if (entry.regex.test(filePath) && !riskLabels.includes(entry.label)) {
        riskLabels.push(entry.label);
      }
    }
  }

  return {
    changedFiles: normalizedPaths,
    riskLabels,
    requiresImpactCheck: riskLabels.length > 0,
  };
}

export function findMirrorCounterparts(filePaths = []) {
  const normalizedSet = new Set(filePaths.map(normalizePath).filter(Boolean));
  const counterparts = [];

  for (const pair of MIRROR_PAIRS) {
    if (normalizedSet.has(pair.source)) {
      counterparts.push({ filePath: pair.mirror, reason: pair.reason, source: pair.source });
    }
    if (normalizedSet.has(pair.mirror)) {
      counterparts.push({ filePath: pair.source, reason: pair.reason, source: pair.mirror });
    }
  }

  return counterparts.filter((entry, index, list) => (
    list.findIndex((candidate) => candidate.filePath === entry.filePath && candidate.source === entry.source) === index
  ));
}

export { MIRROR_PAIRS, SHARED_IMPACT_PATTERNS };
```

## Step 4: Run test

Run:

```bash
yarn test tests/index/impactCatalog.test.js
```

Expected: PASS.

---

# Task 2: Add function-level call artifact to index build

**Purpose:** Build a lightweight function/symbol call graph so impact checks can identify callees and potential callers.

**Files:**

- Modify: `src/index/paths.js`
- Modify: `src/index/buildIndex.js`
- Test: `tests/index/indexing.test.js`
- Mirror later: `templates/.claude/ukit/index/lib/index-core.mjs`

## Step 1: Add failing index test

In `tests/index/indexing.test.js`, add a test near existing artifact/index build tests.

Suggested test:

```js
test('builds function call artifact for exported functions', async () => {
  const tmpDir = await makeTempProject({
    'src/math.js': `
      export function addOne(value) {
        return normalize(value) + 1;
      }

      function normalize(value) {
        return Number(value);
      }

      const ignored = () => normalize(1);
    `,
  });

  await buildCodeIndex({ rootDir: tmpDir });

  const calls = JSON.parse(await fs.readFile(path.join(tmpDir, '.cache/index/calls.json'), 'utf8'));
  expect(calls.schemaVersion).toBe(1);
  expect(calls.items).toContainEqual(expect.objectContaining({
    filePath: 'src/math.js',
    symbol: 'addOne',
    exported: true,
    calls: expect.arrayContaining(['normalize', 'Number']),
  }));
});
```

Adjust helper names to match existing test helpers in `tests/index/indexing.test.js`. Do not invent `makeTempProject` if the file uses a different helper; reuse existing test style.

## Step 2: Run failing test

Run:

```bash
yarn test tests/index/indexing.test.js -t "builds function call artifact"
```

Expected: FAIL because `calls.json` is not written.

## Step 3: Add artifact name

In `src/index/paths.js`, add:

```js
calls: 'calls.json',
```

inside `INDEX_ARTIFACTS`.

## Step 4: Implement lightweight call extraction

In `src/index/buildIndex.js`:

1. Add `calls` accumulator near `symbols` and `imports`.
2. When parsing code file, also return `calls: extractFunctionCalls(filePath, scriptContent)`.
3. Reuse previous calls artifact for unchanged files the same way symbols/imports are reused.
4. Write `calls.json` when parsed artifacts are not fully reused.

Add helper functions:

```js
const CALL_IGNORE_WORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof',
  'Number', 'String', 'Boolean', 'Array', 'Object', 'Promise', 'Set', 'Map',
]);

function extractFunctionBlocks(filePath, content) {
  const blocks = [];

  for (const match of content.matchAll(/export\s+(async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{/g)) {
    blocks.push({ symbol: match[2], exported: true, bodyStart: match.index + match[0].length });
  }

  for (const match of content.matchAll(/function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{/g)) {
    const prefix = content.slice(Math.max(0, match.index - 16), match.index);
    if (/export\s+$/.test(prefix)) continue;
    blocks.push({ symbol: match[1], exported: false, bodyStart: match.index + match[0].length });
  }

  for (const match of content.matchAll(/export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*\{/g)) {
    blocks.push({ symbol: match[1], exported: true, bodyStart: match.index + match[0].length });
  }

  for (const match of content.matchAll(/const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*\{/g)) {
    const prefix = content.slice(Math.max(0, match.index - 16), match.index);
    if (/export\s+$/.test(prefix)) continue;
    blocks.push({ symbol: match[1], exported: false, bodyStart: match.index + match[0].length });
  }

  return blocks
    .map((block) => ({ ...block, body: sliceBalancedBlock(content, block.bodyStart) }))
    .filter((block) => block.body);
}

function sliceBalancedBlock(content, startIndex) {
  let depth = 1;
  for (let index = startIndex; index < content.length; index += 1) {
    const char = content[index];
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (depth === 0) return content.slice(startIndex, index);
  }
  return '';
}

function extractFunctionCalls(filePath, content) {
  return extractFunctionBlocks(filePath, content).map((block) => {
    const calls = [];
    for (const match of block.body.matchAll(/(?:\b|\.)([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)) {
      const name = match[1];
      if (!name || CALL_IGNORE_WORDS.has(name)) continue;
      if (!calls.includes(name)) calls.push(name);
    }
    return {
      filePath,
      symbol: block.symbol,
      exported: block.exported,
      calls,
    };
  });
}
```

Do not over-engineer AST parsing in this task. This is a lightweight confidence tool, not a compiler.

## Step 5: Run targeted tests

Run:

```bash
yarn test tests/index/indexing.test.js -t "builds function call artifact"
yarn test tests/index/indexing.test.js
```

Expected: PASS.

---

# Task 3: Add source impact resolver

**Purpose:** Given changed files and optional symbols, return bounded impact context: callees, callers, importers, mirror counterparts, risk labels, related tests, recommended tests.

**Files:**

- Create: `src/index/impactContext.js`
- Modify: `src/index/relatedTests.js` only if needed to export reusable helpers; prefer not to modify if avoidable.
- Test: `tests/index/impactContext.test.js`

## Step 1: Write failing tests

Create `tests/index/impactContext.test.js`.

Minimum tests:

```js
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { resolveImpactContext } from '../../src/index/impactContext.js';
import { createTempDir, writeFiles } from '../helpers.js';

describe('resolveImpactContext', () => {
  test('returns callees and callers for a changed symbol', async () => {
    const tmpDir = await createTempDir();
    await writeFiles(tmpDir, {
      'src/math.js': `
        export function addOne(value) {
          return normalize(value) + 1;
        }
        function normalize(value) { return Number(value); }
      `,
      'src/useMath.js': `
        import { addOne } from './math.js';
        export function run() { return addOne(1); }
      `,
      'tests/math.test.js': `
        import { run } from '../src/useMath.js';
        test('run', () => expect(run()).toBe(2));
      `,
    });
    await buildCodeIndex({ rootDir: tmpDir });

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/math.js'],
      changedSymbols: ['addOne'],
    });

    expect(impact.changedFiles).toEqual(['src/math.js']);
    expect(impact.changedSymbols).toEqual(['addOne']);
    expect(impact.callees).toContainEqual(expect.objectContaining({ symbol: 'normalize', fromSymbol: 'addOne' }));
    expect(impact.callers).toContainEqual(expect.objectContaining({ filePath: 'src/useMath.js' }));
    expect(impact.importers).toContain('src/useMath.js');
    expect(impact.relatedTests).toContain('tests/math.test.js');
  });

  test('returns mirror counterparts and risk labels for shared source files', async () => {
    const tmpDir = await createTempDir();
    await writeFiles(tmpDir, {
      'src/index/buildIndex.js': 'export function buildCodeIndex() {}',
      'templates/.claude/ukit/index/lib/index-core.mjs': 'export function buildCodeIndex() {}',
    });
    await buildCodeIndex({ rootDir: tmpDir });

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/index/buildIndex.js'],
    });

    expect(impact.riskLabels).toContain('shared-index-runtime');
    expect(impact.mirrorCounterparts).toContainEqual(expect.objectContaining({
      filePath: 'templates/.claude/ukit/index/lib/index-core.mjs',
    }));
    expect(impact.requiresImpactCheck).toBe(true);
  });
});
```

Important: adapt `createTempDir` / `writeFiles` imports to actual helpers in `tests/helpers.js`. If helper names differ, inspect and use the existing helper style.

## Step 2: Run failing test

Run:

```bash
yarn test tests/index/impactContext.test.js
```

Expected: FAIL because `impactContext.js` does not exist.

## Step 3: Implement resolver

Create `src/index/impactContext.js`.

Core logic:

```js
import path from 'node:path';
import { getArtifactPath, INDEX_ARTIFACTS } from './paths.js';
import { classifyImpactRisk, findMirrorCounterparts } from './impactCatalog.js';
import { loadRelatedTestArtifacts, inferRelatedTestsFromArtifacts } from './relatedTests.js';

async function readArtifact(rootDir, artifactName) {
  try {
    const raw = await fs.readFile(getArtifactPath(path.resolve(rootDir), artifactName), 'utf8');
    return JSON.parse(raw);
  } catch {
    return { items: [] };
  }
}
```

Need import `fs`.

Return shape:

```js
{
  changedFiles: [],
  changedSymbols: [],
  riskLabels: [],
  requiresImpactCheck: false,
  callees: [{ filePath, fromSymbol, symbol }],
  callers: [{ filePath, symbol, reason }],
  importers: [],
  dependencies: [],
  mirrorCounterparts: [{ filePath, reason, source }],
  relatedTests: [],
  recommendedTestFiles: [],
  explanations: {
    callees: [],
    callers: [],
    importers: [],
    relatedTests: [],
    mirrorCounterparts: [],
  }
}
```

Implementation rules:

1. Normalize changed files.
2. Load artifacts:
   - `calls.json`
   - `imports.json`
   - `relations.json` via `loadRelatedTestArtifacts` if convenient.
   - `tests-map.json`/relations/analogs via existing related test helpers.
3. Callees:
   - for each call record matching changed file and changed symbol, list calls.
4. Callers:
   - if changed symbols given, scan `calls.items` for records whose `calls` includes any changed symbol.
   - exclude same symbol in same file unless useful.
5. Importers:
   - scan imports where resolved direct `to` points to changed module where possible.
   - Minimum implementation can use raw relative import matching:
     - changed `src/math.js`
     - importer `src/useMath.js` with `to: './math.js'`
   - Better: reuse `resolveImportSpecifier` if exported from build/query layer. If not easy, keep simple and rely on tests.
6. Related tests:
   - candidate files = changed files + importers + caller files + mirror counterparts.
   - infer tests from relations/tests-map.
7. Recommended tests:
   - related tests first.
   - add integration/package tests for risk labels:
     - `shared-index-runtime` → `tests/index/indexing.test.js`, `tests/index/taskRouting.test.js`
     - `shared-install-runtime` → `tests/integration/installPipeline.test.js`
     - `installed-hook-runtime` → `tests/hooks/skillRouterHook.test.js`, `tests/integration/installPipeline.test.js`
     - `published-template-surface` / `install-manifest` → `tests/integration/packageArtifact.test.js`, `tests/integration/installPipeline.test.js`

Keep limits:

```js
const DEFAULT_IMPACT_LIMITS = {
  maxCallers: 8,
  maxCallees: 8,
  maxImporters: 8,
  maxTests: 8,
  maxMirrors: 4,
};
```

## Step 4: Run tests

Run:

```bash
yarn test tests/index/impactContext.test.js
```

Expected: PASS.

Then:

```bash
yarn test tests/index/indexing.test.js tests/index/impactContext.test.js
```

Expected: PASS.

---

# Task 4: Integrate impact context into verification planner

**Purpose:** Verification should include tests from caller/importer/mirror impact, not only direct related tests.

**Files:**

- Modify: `src/index/verificationPlan.js`
- Test: `tests/index/verificationPlan.test.js`

## Step 1: Add failing tests

In `tests/index/verificationPlan.test.js`, add tests for new optional inputs:

```js
test('includes impact recommended tests before broad fallback', async () => {
  const tmpDir = await createTempDir();
  await writeFiles(tmpDir, {
    'package.json': JSON.stringify({ scripts: { test: 'vitest run' } }),
  });

  const plan = await deriveVerificationPlan({
    rootDir: tmpDir,
    taskType: 'shared-simple',
    contextResult: {
      taskType: 'shared-simple',
      primaryTargets: ['src/index/buildIndex.js'],
      relatedTests: [],
      sharedAbstractions: [],
      analogFiles: [],
      styleFiles: [],
    },
    impactContext: {
      recommendedTestFiles: [
        'tests/index/indexing.test.js',
        'tests/integration/installPipeline.test.js',
      ],
      riskLabels: ['shared-index-runtime'],
      requiresImpactCheck: true,
    },
  });

  expect(plan.mode).toBe('impact-tests-first');
  expect(plan.commands).toEqual([
    'npm test -- tests/index/indexing.test.js',
    'npm test -- tests/integration/installPipeline.test.js',
  ]);
  expect(plan.reasons).toContain('impactTests');
  expect(plan.executionPolicy.policyMode).toMatch(/impact|targeted/);
});
```

Adapt package manager expectation if existing helper defaults to `yarn` when `yarn.lock` exists. In tmp dir with no lock and no `packageManager`, source defaults to npm.

## Step 2: Run failing test

Run:

```bash
yarn test tests/index/verificationPlan.test.js -t "impact recommended tests"
```

Expected: FAIL because `impactContext` is ignored.

## Step 3: Implement planner support

In `src/index/verificationPlan.js`:

1. Add parameter:

```js
impactContext = null,
```

2. Compute:

```js
const impactTests = unique(impactContext?.recommendedTestFiles ?? []);
const impactRisk = Boolean(impactContext?.requiresImpactCheck || (impactContext?.riskLabels ?? []).length > 0);
```

3. Before risky broad fallback, if `impactTests.length > 0` and `scripts.test`:

```js
mode = relatedTests.length > 0 ? mode : 'impact-tests-first';
reasons.push('impactTests');
for (const testFile of impactTests.slice(0, 2)) {
  commands.push(buildScriptCommand(packageManager, 'test', [testFile]));
}
```

4. Treat `impactRisk` like risky for fallback broad tests, but do not force broad before impact tests.

5. Add execution policy mode:

- If `mode === 'impact-tests-first'`, policy should allow auto-run primary commands.
- Suggested `policyMode`: `auto-run-impact` or `auto-run-targeted-impact`.

## Step 4: Run tests

Run:

```bash
yarn test tests/index/verificationPlan.test.js
```

Expected: PASS.

---

# Task 5: Add `impact-context` installed helper

**Purpose:** Give Claude/Codex a concrete helper to run after edits.

**Files:**

- Create source CLI helper if desired: `scripts/index/impact-context.mjs`
- Create installed helper: `templates/.claude/ukit/index/impact-context.mjs`
- Modify manifest: `manifests/platform.full.yaml`
- Test: `tests/integration/installPipeline.test.js`
- Test: `tests/cli/indexTools.test.js` if exposing as `ukit index impact`

Recommendation: implement installed helper first. Exposing `ukit index impact` is optional. Do not make it user-facing in docs as required workflow.

## Step 1: Add manifest failing test

In `tests/integration/installPipeline.test.js`, add or extend installed helper test to assert:

```js
await fs.access(path.join(tmpDir, '.claude/ukit/index/impact-context.mjs'));
```

Also test executable/helper runs if there is an existing packed helper smoke pattern.

## Step 2: Add manifest item

In `manifests/platform.full.yaml`, near other `ukit-index-*` scripts, add:

```yaml
  - id: ukit-index-impact-context-script
    type: command
    sourceTemplate: .claude/ukit/index/impact-context.mjs
    targetPath: .claude/ukit/index/impact-context.mjs
    requires:
      - ukit-index-core-lib
      - ukit-index-cache-utils-script
    mergeStrategy: overwrite_with_backup
    variables: []
    enabledByDefault: true
    packs:
      - core
```

## Step 3: Implement installed helper

Create `templates/.claude/ukit/index/impact-context.mjs`.

CLI usage:

```bash
node .claude/ukit/index/impact-context.mjs --changed src/index/buildIndex.js --symbol buildCodeIndex
node .claude/ukit/index/impact-context.mjs --changed src/index/buildIndex.js,src/index/queryIndex.js
```

Output compact lines:

```text
[ukit:impact]
changed: src/index/buildIndex.js
symbols: buildCodeIndex
risk: shared-index-runtime
callees: collectFiles, resolveScanRoots, writeArtifact
callers: scripts/index/build-index.mjs, scripts/index/refresh-index.mjs
mirrors: templates/.claude/ukit/index/lib/index-core.mjs
related-tests: tests/index/indexing.test.js, tests/integration/installPipeline.test.js
verify: yarn test tests/index/indexing.test.js | yarn test tests/integration/installPipeline.test.js
```

Implementation options:

- Best: export `resolveImpactContext` from installed `index-core.mjs` after Task 7 mirror sync, then helper imports from `./lib/index-core.mjs`.
- Temporary: duplicate minimal helper logic in `impact-context.mjs`, but avoid long-term drift.

Do not print huge lists. Cap display:

- callees 5
- callers/importers 5
- mirrors 3
- tests 4
- verify commands 3

## Step 4: Run install pipeline test

Run:

```bash
yarn test tests/integration/installPipeline.test.js -t "impact-context"
yarn test tests/integration/installPipeline.test.js
```

Expected: PASS.

---

# Task 6: Integrate impact pending/check into route state after edits

**Purpose:** If Claude edits a shared-impact file, route state should remember that impact check is pending.

**Files:**

- Modify: `templates/.claude/hooks/skill-router.sh`
- Modify: `templates/.claude/ukit/index/route-task.mjs`
- Test: `tests/hooks/skillRouterHook.test.js`
- Test: `tests/index/taskRouting.test.js`

## Step 1: Add failing hook test

In `tests/hooks/skillRouterHook.test.js`, add test:

- Simulate PreToolUse Write/Edit payload with `tool_input.file_path: 'src/index/buildIndex.js'`.
- Run skill-router hook.
- Read `.claude/ukit/skill-router-state.json`.
- Expect:

```js
expect(state.pendingImpactCheck).toEqual(expect.objectContaining({
  changedFiles: ['src/index/buildIndex.js'],
  required: true,
}));
expect(state.pendingImpactCheck.riskLabels).toContain('shared-index-runtime');
```

## Step 2: Implement pending state

In `templates/.claude/hooks/skill-router.sh`:

1. Add shared impact pattern logic. Keep it compact; ideally import from installed `index-core.mjs` if mirrored there.
2. When payload has `tool_input.file_path` and event/tool is Edit/Write/MultiEdit, classify file.
3. If shared impact, persist:

```js
pendingImpactCheck: {
  changedFiles: [filePath],
  changedSymbols: [],
  required: true,
  riskLabels,
  helperHint: `impact-context.mjs changed=${filePath}`,
  updatedAt: now,
}
```

4. Preserve existing route state fields. Do not wipe route summary.

## Step 3: Update route-task display

In `templates/.claude/ukit/index/route-task.mjs`:

- When previous state has `pendingImpactCheck.required`, print:

```text
impact-pending: src/index/buildIndex.js | risk=shared-index-runtime | helper=impact-context.mjs changed=src/index/buildIndex.js
```

- Include pending impact fingerprint in route request key only if it changes output. Do not cause endless cache churn.

## Step 4: Run tests

Run:

```bash
yarn test tests/hooks/skillRouterHook.test.js
yarn test tests/index/taskRouting.test.js
```

Expected: PASS.

---

# Task 7: Mirror source impact logic into installed `index-core.mjs`

**Purpose:** Installed helpers must work after `ukit install`, not only source runtime.

**Files:**

- Modify: `templates/.claude/ukit/index/lib/index-core.mjs`
- Modify: `templates/.claude/ukit/index/impact-context.mjs`
- Test: `tests/integration/installPipeline.test.js`
- Test: `tests/integration/packageArtifact.test.js`

## Step 1: Sync exports

Add to installed `index-core.mjs` equivalents of:

- `INDEX_ARTIFACTS.calls`
- call extraction in `buildCodeIndex`
- `classifyImpactRisk`
- `findMirrorCounterparts`
- `resolveImpactContext`

Important: installed `index-core.mjs` is a bundled mirror. Keep implementation behavior aligned with source.

## Step 2: Add integration test

In `tests/integration/installPipeline.test.js`, add a test that:

1. Runs `ukit install` into temp project.
2. Writes sample `src/a.js`, `src/b.js`, `tests/a.test.js`.
3. Runs installed build index:

```bash
node .claude/ukit/index/build-index.mjs
```

4. Runs:

```bash
node .claude/ukit/index/impact-context.mjs --changed src/a.js --symbol foo
```

5. Expects output includes:

- `[ukit:impact]`
- `changed: src/a.js`
- `callers:` or `related-tests:` depending fixture

## Step 3: Run tests

Run:

```bash
yarn test tests/integration/installPipeline.test.js -t "impact-context"
yarn test tests/integration/packageArtifact.test.js
```

Expected: PASS.

---

# Task 8: Add `shared-simple` classification

**Purpose:** Prompt can be simple, but changed/target file can be shared-risk. UKit should widen impact confidence without treating every task as huge.

**Files:**

- Modify: `src/index/resolveContext.js`
- Modify: `src/index/taskRouting.js`
- Modify: `templates/.claude/ukit/index/route-task.mjs`
- Modify: `templates/.claude/hooks/skill-router.sh`
- Test: `tests/index/taskRouting.test.js`
- Test: `tests/hooks/skillRouterHook.test.js`

## Step 1: Add failing routing tests

In `tests/index/taskRouting.test.js`:

```js
test('classifies simple prompts targeting shared index files as shared-simple', async () => {
  const route = await deriveTaskRoute({
    rootDir: fixtureRoot,
    promptText: 'fix this small issue',
    targetFile: 'src/index/buildIndex.js',
  });

  expect(route.routingContext.taskType).toBe('shared-simple');
  expect(route.routeSummary.line).toContain('task=shared-simple');
  expect(route.routeSummary.helperHint || route.routeSummary.nextActionType).toBeTruthy();
});
```

Use existing fixture setup in the file.

## Step 2: Update budgets

In `src/index/resolveContext.js`:

```js
const TASK_TYPE_BUDGETS = {
  trivial: { minFiles: 1, maxFiles: 2 },
  simple: { minFiles: 2, maxFiles: 5 },
  'shared-simple': { minFiles: 3, maxFiles: 8 },
  'non-trivial': { minFiles: 4, maxFiles: 8 },
};
```

## Step 3: Update task inference

In `src/index/taskRouting.js`:

- import `isSharedImpactFile` or `classifyImpactRisk`.
- If inferred type is `simple` or `trivial` and `targetFile` is shared impact, return `shared-simple`.

Also update installed `route-task.mjs` and hook logic.

## Step 4: Update verification risk

In `src/index/verificationPlan.js`, treat `shared-simple` as impact-risk but not necessarily broad-risk:

```js
const sharedSimple = context?.taskType === 'shared-simple' || taskType === 'shared-simple';
```

Use this to prefer impact tests and integration fallbacks.

## Step 5: Run tests

Run:

```bash
yarn test tests/index/taskRouting.test.js tests/index/verificationPlan.test.js tests/hooks/skillRouterHook.test.js
```

Expected: PASS.

---

# Task 9: Completion confidence formatting

**Purpose:** Provide compact, reliable language Claude can include in final responses.

**Files:**

- Modify: `src/index/impactContext.js`
- Modify: `templates/.claude/ukit/index/lib/index-core.mjs`
- Modify: `templates/.claude/ukit/index/impact-context.mjs`
- Test: `tests/index/impactContext.test.js`

## Step 1: Add formatter test

In `tests/index/impactContext.test.js`:

```js
import { formatImpactConfidenceSummary } from '../../src/index/impactContext.js';

test('formats compact confidence summary', () => {
  const summary = formatImpactConfidenceSummary({
    changedFiles: ['src/index/buildIndex.js'],
    changedSymbols: ['buildCodeIndex'],
    riskLabels: ['shared-index-runtime'],
    callees: [{ symbol: 'collectFiles' }],
    callers: [{ filePath: 'src/cli/commands/install.js' }],
    mirrorCounterparts: [{ filePath: 'templates/.claude/ukit/index/lib/index-core.mjs' }],
    relatedTests: ['tests/index/indexing.test.js'],
    recommendedTestFiles: ['tests/index/indexing.test.js'],
  });

  expect(summary).toContain('Changed: src/index/buildIndex.js');
  expect(summary).toContain('Symbols: buildCodeIndex');
  expect(summary).toContain('Risk: shared-index-runtime');
  expect(summary).toContain('Mirrors: templates/.claude/ukit/index/lib/index-core.mjs');
});
```

## Step 2: Implement formatter

Add function:

```js
export function formatImpactConfidenceSummary(impact = {}) {
  const lines = ['Impact checked:'];
  if (impact.changedFiles?.length) lines.push(`- Changed: ${impact.changedFiles.slice(0, 3).join(', ')}`);
  if (impact.changedSymbols?.length) lines.push(`- Symbols: ${impact.changedSymbols.slice(0, 5).join(', ')}`);
  if (impact.riskLabels?.length) lines.push(`- Risk: ${impact.riskLabels.join(', ')}`);
  if (impact.callees?.length) lines.push(`- Callees: ${impact.callees.map((item) => item.symbol).filter(Boolean).slice(0, 5).join(', ')}`);
  if (impact.callers?.length) lines.push(`- Callers: ${impact.callers.map((item) => item.filePath).filter(Boolean).slice(0, 5).join(', ')}`);
  if (impact.importers?.length) lines.push(`- Importers: ${impact.importers.slice(0, 5).join(', ')}`);
  if (impact.mirrorCounterparts?.length) lines.push(`- Mirrors: ${impact.mirrorCounterparts.map((item) => item.filePath).slice(0, 3).join(', ')}`);
  if (impact.recommendedTestFiles?.length) lines.push(`- Recommended tests: ${impact.recommendedTestFiles.slice(0, 5).join(', ')}`);
  if (!impact.recommendedTestFiles?.length) lines.push('- Remaining risk: no impact tests were identified from the index.');
  return lines.join('\n');
}
```

## Step 3: Use in helper output

`impact-context.mjs` should print both compact machine lines and optional summary. Keep output concise.

---

# Task 10: Documentation / AGENTS instruction update

**Purpose:** Encode the new rule so Claude/Codex/OpenCode know to do an impact pass after edits.

**Files:**

- Modify: `templates/AGENTS.md`
- Modify: `templates/CLAUDE.md`
- Modify: current root docs if necessary:
  - `AGENTS.md`
  - `CLAUDE.md`
  - `docs/MEMORY.md`
  - `docs/CODE_MAP.md`
- Test: docs grep or integration install snapshots if tests cover templates.

## Add this rule

Add a section similar to:

```md
## Post-Edit Impact Check

After editing code, especially shared runtime/index/template files, perform an impact pass before claiming completion:

- identify changed files and changed symbols when possible
- inspect direct callees/dependencies
- inspect callers/importers
- inspect source/template mirrors if any
- select tests from direct related tests plus importer/integration impact
- report remaining risk explicitly

Use the installed helper when available:

`node .claude/ukit/index/impact-context.mjs --changed <path> [--symbol <name>]`

This helper is internal AI orchestration. End users should still only need `ukit install`.
```

Do not over-document command as a human workflow.

## Run tests

```bash
yarn test tests/integration/installPipeline.test.js
```

Expected: PASS.

---

# Task 11: Final verification and release readiness

## Step 1: Run targeted suite

```bash
yarn test tests/index/impactCatalog.test.js tests/index/impactContext.test.js tests/index/indexing.test.js tests/index/taskRouting.test.js tests/index/verificationPlan.test.js
```

Expected: PASS.

## Step 2: Run hook/integration suite

```bash
yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js
```

Expected: PASS.

## Step 3: Run full suite

```bash
yarn test
```

Expected: PASS.

## Step 4: Run release verify

```bash
yarn release:verify
```

Expected: PASS.

---

# Implementation Notes / Constraints

## Keep bounded context

Do not implement “read whole repo after every edit”. The correct behavior is bounded impact closure:

```text
changed file/symbol → callees → callers/importers → mirrors → tests/contracts
```

## Avoid compiler-level complexity

Do not add Babel/TypeScript parser dependency in v1.1.7 unless absolutely necessary. Lightweight regex call extraction is enough for confidence hints.

## Keep installed mirror aligned

Any source behavior used by installed helpers must be mirrored into:

`templates/.claude/ukit/index/lib/index-core.mjs`

Tests must prove packed/install helper behavior, not only source modules.

## Keep teammate workflow simple

Do not teach normal users new commands. Internal helpers are for Claude/Codex/OpenCode orchestration.

## Expected release headline

`v1.1.7 — Impact Confidence`

Changelog bullets should say:

- Added impact-aware post-edit context checks.
- Added lightweight function call indexing for caller/callee confidence.
- Added source/template mirror risk detection.
- Added impact-aware verification planning.
- Added pending impact hints for shared runtime/template edits.
- Preserved the `ukit install` workflow.
