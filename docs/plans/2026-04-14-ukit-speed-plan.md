# Implementation Plan — UKit Adaptive Context + Analog Retrieval

**Date:** 2026-04-14
**PRD:** docs/plans/2026-04-14-ukit-speed-prd.md

---

## Priority 1: Index V2 + Related Context Resolver

### 1.1 Archetype Classification

**File:** `src/index/buildIndex.js`
**New artifact:** `archetypes.json`

Add `classifyArchetype()` function that infers file archetype from:
- Path patterns (pages/, components/, composables/, utils/, api/, etc.)
- Name patterns (List*.vue, Detail*.vue, Form*.vue, Modal*.vue, etc.)
- Content hints (export default defines a page component, etc.)

Archetypes: `page`, `list-page`, `detail-page`, `form-page`, `component`, `modal`, `grid`, `table`, `composable`, `util`, `api`, `service`, `store`, `middleware`, `layout`, `config`, `migration`, `schema`, `test`

Schema:
```json
{
  "schemaVersion": 3,
  "generatedAt": "...",
  "items": [
    { "filePath": "src/pages/customer/List.vue", "archetype": "list-page" },
    { "filePath": "src/components/ControlInput.vue", "archetype": "component" }
  ]
}
```

Bump `INDEX_SCHEMA_VERSION` from 2 → 3.

### 1.2 Feature Relations

**File:** `src/index/buildIndex.js`
**New artifact:** `relations.json`

Build relation map from imports + archetype data:
- `page → component`: page imports component
- `page → composable`: page imports composable
- `source → test`: from tests-map (already exists)
- `page → api/service`: page/service imports API module
- `sibling`: files in same feature directory

Schema:
```json
{
  "schemaVersion": 3,
  "generatedAt": "...",
  "items": [
    {
      "filePath": "src/pages/customer/List.vue",
      "relations": {
        "components": ["src/components/CustomerGrid.vue"],
        "composables": ["src/composables/useCustomer.js"],
        "services": ["src/services/customerService.js"],
        "tests": ["tests/customer/List.test.js"],
        "siblings": ["src/pages/customer/Detail.vue"]
      }
    }
  ]
}
```

### 1.3 Analog Candidates

**File:** `src/index/buildIndex.js`
**New artifact:** `analogs.json`

For each file, find top-N analog candidates based on:
- Same archetype
- Shared imports (composables, components, services)
- Similar directory structure (same feature slice)
- Similar naming pattern

Schema:
```json
{
  "schemaVersion": 3,
  "generatedAt": "...",
  "items": [
    {
      "filePath": "src/pages/customer/List.vue",
      "analogs": [
        { "filePath": "src/pages/product/List.vue", "score": 0.85, "reason": "same archetype, shared imports: useGrid, ControlSearch" }
      ]
    }
  ]
}
```

### 1.4 Related Context Resolver

**New file:** `src/index/resolveContext.js`
**New CLI:** `templates/.claude/ukit/index/resolve-context.mjs`

Function: `resolveContext({ rootDir, intent, taskType, targetFile? })`

Returns:
```json
{
  "primaryTargets": ["src/pages/customer/List.vue"],
  "analogFiles": ["src/pages/product/List.vue"],
  "sharedAbstractions": ["src/composables/useGrid.js"],
  "relatedTests": ["tests/customer/List.test.js"],
  "contextBudget": { "maxFiles": 5, "taskType": "simple" }
}
```

Task type context budgets:
- trivial: 1-2 files
- simple: 2-5 files
- non-trivial: 4-8 files

### 1.5 Query Enhancements

**File:** `src/index/queryIndex.js`

Add `queryAnalog({ rootDir, filePath, limit })`:
- Find files with same archetype
- Score by shared imports + directory similarity
- Return ranked analog candidates

### 1.6 Sync Template

**File:** `templates/.claude/ukit/index/lib/index-core.mjs`

Sync all new logic from src/ to shipped template:
- Add archetypes, relations, analogs artifacts
- Add resolveContext function
- Add queryAnalog function
- Add CLI entry points

### 1.7 Update paths.js

**File:** `src/index/paths.js`

Add new artifact names:
```js
archetypes: 'archetypes.json',
relations: 'relations.json',
analogs: 'analogs.json',
```

---

## Priority 2: Adaptive Task Policy + Scope Verification

### 2.1 Update CLAUDE.md

Add sections:
- **Task Classification Rules** (trivial/simple/non-trivial with examples)
- **Mandatory Related-File Reading** with context resolver usage
- **Context Budget by Task Type**
- **Scope-Based Verification Rules**
- **Clone/Follow-Pattern Flow** with analog retrieval

### 2.2 Update AGENTS.md

Same sections as CLAUDE.md, adapted for agent context.

### 2.3 Update Antigravity rules

Same adaptive policy, adapted format.

### 2.4 Update Codex settings

Add:
- `analogRetrieval` section
- `contextBudget` by risk tier
- `scopeVerification` rules

---

## Priority 3: DuraOne Conditional Activation

### 3.1 Template Conditionals

In CLAUDE.md and AGENTS.md, wrap DuraOne section in conditional:
- Detect if `.claude/skills/duraone/SKILL.md` exists
- Only show DuraOne directives when pack is installed

### 3.2 Lighter Default Baseline

When DuraOne is not active:
- No mandatory style-guide reading
- Shorter default context
- Simpler verification

---

## Priority 4: Hook Overhead Optimization

### 4.1 Optimize auto-allow-bash.sh

- Add fast-path: check if rule already exists in allow list via simple grep before calling Node.js
- Only invoke Node.js when rule needs to be added
- Skip usage tracking entirely if rule was already seen recently (use a shell-level cache)

### 4.2 Optimize reinject-context.sh

- Add minimal context based on index availability
- Include resolver hint when index is fresh

---

## Implementation Order

Batch 1 (P1 core): 1.1 → 1.2 → 1.3 → 1.5 → paths.js updates
Batch 2 (P1 resolver): 1.4 → 1.6 → 1.7
Batch 3 (P2): 2.1 → 2.2 → 2.3 → 2.4
Batch 4 (P3): 3.1 → 3.2
Batch 5 (P4): 4.1 → 4.2

---

## Files Changed

### Source (src/)
- `src/index/paths.js` — add new artifact names
- `src/index/buildIndex.js` — add archetype, relations, analogs
- `src/index/queryIndex.js` — add queryAnalog
- `src/index/resolveContext.js` — NEW: context resolver
- `src/bug/triageBug.js` — integrate analog retrieval

### Templates
- `templates/.claude/ukit/index/lib/index-core.mjs` — sync all index changes
- `templates/.claude/ukit/index/resolve-context.mjs` — NEW: CLI entry
- `templates/.claude/ukit/index/query-index.mjs` — add analog query CLI
- `templates/CLAUDE.md` — adaptive policy
- `templates/AGENTS.md` — adaptive policy
- `templates/.antigravity/rules/rules.md` — adaptive policy
- `templates/.codex/settings.json` — adaptive policy
- `templates/.claude/hooks/auto-allow-bash.sh` — optimize
- `templates/.claude/hooks/reinject-context.sh` — optimize
