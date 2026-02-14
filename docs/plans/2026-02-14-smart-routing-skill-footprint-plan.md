# Smart Routing + Skill Footprint Optimization Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make UKit-generated Claude setups fast for simple tasks while preserving correctness for medium/high-impact tasks using impact-aware routing and selective skill activation.

**Architecture:** Use a 3-layer approach: (1) install-time filtering (only install relevant skills/agents), (2) runtime complexity routing (easy/standard/complex with code-impact-first scoring), and (3) skill catalog consolidation (merge high-overlap skills, keep specialized skills optional). This keeps small tasks on a direct path and escalates only when change impact or ambiguity is high.

**Tech Stack:** Node.js (ESM), YAML manifest, template rendering pipeline, Vitest integration tests, Claude command/agent/skill templates.

---

## Brainstorming Decisions (Locked)

- Execution mode: **Balanced smart**
- Scope: **UKit templates** (apply to future installs)
- Main classification signal: **Code impact first** (then uncertainty/risk)

---

## Problem Evidence (Current State)

1. Manifest selection ignores `packs`, so enabled items are selected regardless of stack: `src/manifest/selectItems.js`.
2. Install plan auto-discovers all files under `templates/` even when not in manifest: `src/core/buildPlan.js`.
3. Frontend Vue skill is very large and always installable when frontend pack is present: `templates/.claude/skills/frontend-vue/SKILL.md`.
4. Orchestrator has simple/standard/complex labels but no weighted impact scorecard yet: `templates/.claude/agents/orchestrator.md`.
5. `/ukit` command routing exists but lacks explicit impact-risk matrix and fast-path gates: `templates/.claude/commands/ukit.md`.

---

### Task 1: Add failing tests for pack-aware manifest selection

**Files:**
- Modify: `tests/manifest/selectItems.test.js`
- Modify: `src/manifest/selectItems.js`

**Step 1: Write failing tests**

Add test cases proving:
- selecting with `detectedPacks: ['core']` excludes `frontend`/`postgres` items
- selecting with `detectedPacks: ['core', 'frontend']` includes frontend items only

```js
const result = selectManifestItems({
  items,
  detectedPacks: ['core'],
});
expect(result.map((i) => i.id)).toEqual(['core-item']);
```

**Step 2: Run test to verify failure**

Run: `yarn vitest run tests/manifest/selectItems.test.js`

Expected: FAIL because `selectManifestItems` currently ignores `packs`.

**Step 3: Write minimal implementation**

Implement pack filtering in `selectManifestItems` before dependency resolution:

```js
const packSet = new Set(detectedPacks ?? ['core']);
const selected = items.filter((item) => {
  if (item.enabledByDefault === false) return false;
  if (!Array.isArray(item.packs) || item.packs.length === 0) return true;
  return item.packs.some((pack) => packSet.has(pack));
});
```

**Step 4: Run test to verify pass**

Run: `yarn vitest run tests/manifest/selectItems.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add tests/manifest/selectItems.test.js src/manifest/selectItems.js
git commit -m "feat: filter manifest items by detected packs"
```

---

### Task 2: Wire pack filtering into install plan and lock with integration tests

**Files:**
- Modify: `src/core/buildPlan.js`
- Modify: `tests/integration/installPipeline.test.js`

**Step 1: Write failing integration tests**

Add tests proving a core-only project does **not** install frontend skills, while a frontend project does.

```js
expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'frontend', 'SKILL.md'))).toBe(false);
```

**Step 2: Run test to verify failure**

Run: `yarn vitest run tests/integration/installPipeline.test.js`

Expected: FAIL because build path currently selects all enabled items.

**Step 3: Implement minimal wiring**

Pass `stackContext.detectedPacks` into `selectManifestItems` call path in `buildInstallPlan`.

**Step 4: Run tests**

Run:
- `yarn vitest run tests/integration/installPipeline.test.js`
- `yarn vitest run tests/manifest/selectItems.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add src/core/buildPlan.js tests/integration/installPipeline.test.js
git commit -m "test: enforce pack-based install behavior"
```

---

### Task 3: Stop uncontrolled template auto-discovery by default

**Files:**
- Modify: `src/core/buildPlan.js`
- Modify: `manifests/platform.full.yaml`
- Modify: `tests/integration/installPipeline.test.js`

**Step 1: Write failing test**

Add a test that creates a non-manifest template artifact and verifies it is not installed when auto-discovery is disabled.

**Step 2: Run test to verify failure**

Run: `yarn vitest run tests/integration/installPipeline.test.js`

Expected: FAIL because auto-discovery currently installs all unmanaged template files.

**Step 3: Implement minimal change**

- Introduce manifest root flag (example):

```yaml
autoDiscoverTemplates: false
```

- In `buildInstallPlan`, only run `walkDirectory` auto-discovery when this flag is true.

**Step 4: Run tests**

Run: `yarn vitest run tests/integration/installPipeline.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add src/core/buildPlan.js manifests/platform.full.yaml tests/integration/installPipeline.test.js
git commit -m "fix: disable implicit template auto-discovery by default"
```

---

### Task 4: Add smart complexity scorecard to orchestrator and /ukit command

**Files:**
- Modify: `templates/.claude/agents/orchestrator.md`
- Modify: `templates/.claude/commands/ukit.md`
- Modify: `templates/.claude/skills/delivery/SKILL.md`
- Test (integration snapshot/assertion): `tests/integration/installPipeline.test.js`

**Step 1: Write failing assertion tests**

Add assertions that generated orchestrator/ukit files contain:
- weighted scorecard
- explicit direct fast path for low-impact tasks
- escalation rules for medium/high impact

**Step 2: Run tests to verify failure**

Run: `yarn vitest run tests/integration/installPipeline.test.js`

Expected: FAIL (content not yet present).

**Step 3: Implement minimal routing rubric**

Add score model (example):
- `Impact` (files/components/contracts touched): 0-4
- `Risk` (security/auth/schema/external APIs): 0-3
- `Ambiguity` (missing requirements or unknown behavior): 0-3

Routing thresholds:
- **0-2:** Direct execute (no specialist chain)
- **3-5:** One specialist + targeted verification
- **6-10:** Multi-step orchestration + review gate

**Step 4: Run tests**

Run: `yarn vitest run tests/integration/installPipeline.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add templates/.claude/agents/orchestrator.md templates/.claude/commands/ukit.md templates/.claude/skills/delivery/SKILL.md tests/integration/installPipeline.test.js
git commit -m "feat: add impact-aware smart routing scorecard"
```

---

### Task 5: Consolidate high-overlap skills and set core vs optional tiers

**Files:**
- Modify: `manifests/platform.full.yaml`
- Modify/Create in `templates/.claude/skills/`:
  - `debugging-toolkit/SKILL.md` (merge systematic-debugging + root-cause-tracing)
  - `testing-quality/SKILL.md` (merge test-driven-development + testing-anti-patterns)
  - `pdf-processing/SKILL.md` (merge pdf + pdf-processing-pro)
- Optional: keep legacy skills as compatibility aliases with short redirect note.

**Step 1: Write failing integration tests**

Add tests asserting:
- core install does not include optional heavy skills
- optional skills appear only when explicitly included by pack/profile

**Step 2: Run tests to verify failure**

Run: `yarn vitest run tests/integration/installPipeline.test.js`

Expected: FAIL.

**Step 3: Implement tiering**

- Keep default core set small (recommended 6-8 skills):
  - delivery, frontend-vue (or frontend-stack), backend-api, postgres, debugging-toolkit, testing-quality, verification-before-completion, research.
- Mark office/document/art/file-management skills as optional profile.

**Step 4: Run tests**

Run:
- `yarn vitest run tests/integration/installPipeline.test.js`
- `yarn test`

Expected: PASS.

**Step 5: Commit**

```bash
git add manifests/platform.full.yaml templates/.claude/skills tests/integration/installPipeline.test.js
git commit -m "refactor: tier and consolidate overlapping skills"
```

---

### Task 6: Add measurable performance KPIs and acceptance gate

**Files:**
- Modify/Create: `docs/PROJECT.md` (KPI section)
- Modify/Create: `docs/MEMORY.md` (latest baselines/decisions)
- Modify: `docs/WORKLOG.md`

**Step 1: Define KPIs and targets**

Track:
- input tokens for simple fix flow
- first meaningful response latency
- number of loaded skills per session
- agent chain length for simple vs complex requests

**Step 2: Define acceptance criteria**

- simple task path uses direct route in most cases
- no regression in tests
- core-only install keeps skill count bounded

**Step 3: Document instrumentation procedure**

Specify how to run baseline vs post-change measurements using fixed prompt scenarios.

**Step 4: Verify docs quality**

Run: `yarn test`

Expected: PASS (no behavior regressions from docs updates).

**Step 5: Commit**

```bash
git add docs/PROJECT.md docs/MEMORY.md docs/WORKLOG.md
git commit -m "docs: define smart-routing performance KPIs and acceptance gates"
```

---

## Skill Consolidation Decisions (Current Recommendation)

### Merge now (high overlap, low ambiguity)
1. `systematic-debugging` + `root-cause-tracing` → `debugging-toolkit`
2. `test-driven-development` + `testing-anti-patterns` → `testing-quality`
3. `pdf` + `pdf-processing-pro` → `pdf-processing`

### Keep separate (specialized domains)
- `backend-api`, `postgres`, `webapp-testing`, `docx`, `pptx`, `canvas-design`, `file-organizer`, `sharing-skills`, `research`

### Frontend strategy
- Keep `frontend-vue` as primary frontend implementation skill.
- Reduce overlap from generic `frontend` and `frontend-design` by either merging into a thin `frontend-stack` or converting one of them into short reference guidance.

---

## Final Definition of Done

1. Install pipeline only installs skills relevant to detected packs/profile.
2. No implicit installation of unregistered template files unless explicitly enabled.
3. Orchestrator and `/ukit` use impact-aware scoring with a true fast path for easy tasks.
4. Skill catalog is tiered: small core + optional specialized bundles.
5. KPIs and thresholds are documented; regression tests pass.
