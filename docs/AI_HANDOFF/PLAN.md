# PLAN — C57 ukit-memory W1: identity, eligibility, typed loader, policy parity

Cycle C57 · 2026-09-25 · Base: `main` @ `8bef6bde` · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W1 (M01-01..M01-05) · W0 evidence: `docs/AI_HANDOFF/inventory/`

## §1 Intent

Execute wave W1 of the queued ukit-memory blueprint: host-owned project
identity, a single deny-by-default eligibility policy shared by CLI and shipped
mirrors, a typed loader result, and callsite fixes on the read path. Shadow +
legacy compatibility preserved; **no write-path changes** (W2 scope). Success =
zero cross-repo/null-ID records admitted under default policy, rename/worktree
identity stability, corrupt store never falling back to legacy injection, and
source↔mirror policy parity proven by tests.

## §2 Scope

In scope: M01-01 (identity resolver), M01-02 (`resolveEffectiveScope` +
`eligible`), M01-03 (typed loader states), M01-04 (policy source-of-truth +
mirror packaging), M01-05 (callsite fixes: search/recall/expand/
getContextInjection/route-task/reinject).

Out of scope (queued remainder): W2 safe writes/schema/redaction/lifecycle,
W3 storage ADR, W4 migration branch, W5 evidence-aware recall, W6 rollout.
CONSTRAINT: same-wave tasks must not share files — waves below are disjoint by
file ownership; ≤2 tasks parallel per wave.

Phase 0 sweep: INDEX clean (C56 archived 5/5 done); no stale task files;
`git status` WIP = RUN.md cursor + planning docs of this cycle.

## §3 Approach

- Identity (TASK-001): new `src/core/memory/projectIdentity.js`. Registry at
  `~/.ukit/storage/projects/registry.json` — chosen because `uninstallUkit`
  recursively removes project `.ukit/` (uninstall.js:277), so project-local
  identity would be destroyed on uninstall; `~/.ukit` is user-layer data the
  install contract preserves. Resolution order: canonical realpath → git
  `commondir` binding (worktree sharing) → name alias (with ambiguity state) →
  mint (`prj_<sha256[:16]>`) when `mint:true`. Never throws; corrupt registry →
  `unverified` + `projectId:null`, bytes untouched. `detectProjectContext`
  gains `project.id`; `runtimePaths` gains `projectIdentityPath` (reserved
  hint path, not authority).
- Policy (TASK-002): new pure `src/core/memory/policy.js` —
  `POLICY_VERSION`, `resolveEffectiveScope`, `eligible`. Deny-by-default for
  unbound project scope, `project_id:null` (default `deny`, `compat` escape),
  non-active status, expired `valid_until`, candidate/observation provenance;
  `scope:'user'` only via `includeUser`.
- Loader (TASK-003): `readRecordStore` gains `state`
  (`ok|empty|missing|corrupt`); `storeV2.loadRecordsDetailed` adds
  `disabled|migrating`; `storeV2Loader.loadV2Records` returns `{state,records}`;
  `userMemory.loadUserRecordsDetailed`. Corrupt never writes, never masquerades
  as empty.
- Wiring (TASK-004): `retrieval.js` consumes `policy.js` + typed loader
  (fallback to legacy only on `missing`/`empty`); new self-contained mirror
  `template_project/.claude/ukit/runtime/memory-policy.mjs` (runtime dir ships
  via the `ukit-runtime-scripts` directory manifest item — no manifest edit);
  parity test pins `POLICY_VERSION` + behavior equivalence.
- Callsites (TASK-005): `memory.js` CLI resolves identity and passes
  `projectId` to `search`/`getContextInjection`; `route-task.mjs` and
  `reinject-context.mjs` import `memory-policy.mjs` for record-lane
  eligibility and read-only identity resolution; dedup v2/legacy; stale
  PreCompact snapshot excluded.
- Alternatives rejected: project-local identity file (destroyed by uninstall);
  `index/` mirror placement (requires manifest item, runtime dir does not);
  extending `records.js` schema (W2 scope); new feature flags (existing
  `memoryV2.enabled`/`memory.progressiveRetrieval` suffice for shadow mode).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | resolve → mint → re-resolve same root | stable `prj_*` id, `source:'registry'` |
| edge (rename) | resolve at path A, rename dir, resolve at path B | same projectId via git/alias binding |
| edge (worktree) | linked worktree sharing `commondir` | same projectId |
| edge (collision) | two repos same basename | `ambiguous:true`, `projectId:null` |
| edge (corrupt registry) | malformed registry.json | `unverified`, null id, bytes unchanged |
| happy | `eligible` active repo record, matching id | `{ok:true}` |
| edge (deny) | `project_id` mismatch / null / absent context id | `{ok:false, reason}` |
| edge (TTL/status) | expired `valid_until`, `status:'archived'`, candidate provenance | denied |
| edge (user scope) | `scope:'user'` without `includeUser` | denied |
| happy | `resolveEffectiveScope` repo request + host id | `{scope:'repo', projectId, denied:false}` |
| happy | `readRecordStore` valid doc | `state:'ok'` |
| edge (missing) | ENOENT | `state:'missing'` |
| edge (corrupt) | malformed JSON | `state:'corrupt'`, `records:[]`, file bytes unchanged |
| edge (disabled) | `memoryV2.enabled:false` | `loadV2Records` → `state:'disabled'` |
| happy | retrieval repo query with resolved id | only matching-project records |
| edge (null-id) | `project_id:null` record in repo query | excluded (default deny) |
| edge (corrupt fallback) | corrupt v2 + legacy items present | no legacy injection |
| happy | src `policy.js` vs `memory-policy.mjs` parity | same `POLICY_VERSION`, same verdicts on shared fixture matrix |
| happy | `ukit memory search` passes resolved id | cross-repo record absent from output |
| edge (route/reinject) | record lane with foreign `project_id` | excluded from snapshot/lines |
| edge (dedup) | same logical item in v2 + legacy | single result |

## §5 Verification

```bash
yarn vitest run tests/core/projectIdentity.test.js tests/context/detectProjectContext.test.js
yarn vitest run tests/core/memoryPolicy.test.js
yarn vitest run tests/core/memoryLoaderStates.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js
yarn vitest run tests/core/memoryRetrieval.test.js tests/consistency/memoryPolicyParity.test.js tests/index/routeTaskUserLayer.test.js
yarn vitest run tests/cli/memoryScopeBinding.test.js tests/cli/memoryCommand.test.js tests/hooks/reinjectContextHook.test.js
yarn test            # wave boundary regression net (RULES.md)
npm pack --dry-run --json
git diff --check
```

Lint/typecheck: **N/A** — `package.json` defines no lint/typecheck script
(verified 2026-09-25: scripts are test*/release:verify/docs:render*/index:*).

## §6 Acceptance

- [ ] All task test cases PASS (RED→GREEN per task).
- [ ] Zero cross-repo/null-ID records admitted under default policy on the
      negative fixtures; rename/worktree keep ID; corrupt store → `corrupt`
      state, no legacy fallback, bytes unchanged.
- [ ] `POLICY_VERSION` identical in `src/core/memory/policy.js` and
      `template_project/.claude/ukit/runtime/memory-policy.mjs`; parity test green.
- [ ] `npm pack --dry-run` passes; `memory-policy.mjs` ships via the runtime
      directory item (no manifest edit needed — verified).
- [ ] W0 invariants hold: `corruptStore` read-degrades-safely, no write on
      read path, `vitest-memory-set` green.
- [ ] `git diff --check` clean; INDEX all rows `done` at cycle end.

## §7 Global Constraints

- Node >=20; ESM only; vitest. No new runtime dependencies.
- Read-path only: no mutation envelope, tombstones, schema changes, purge.
- Mirrors are self-contained (no `src/` imports) and read-only — they never
  mint IDs or write the registry.
- Synthetic fixtures only; reuse `tests/fixtures/memory-baseline/`; no real
  secrets/prompts/user data.
- Multi-engine: claude-code, codex, omp all consume the same `.claude`
  mirrors — changes must not break `engineConformance` or mirror-sync tests.
- All new files marked `(new)` in task Target Files; ≤3 target files per task;
  same-wave file sets disjoint.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C56 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: identity moved from project `.ukit/storage/` to user-level
registry after verifying `uninstallUkit` removes `.ukit/` recursively
(uninstall.js:277) — project-local placement would violate the blueprint's
protected-path requirement; mirror placed under `runtime/` (directory manifest
item `ukit-runtime-scripts`) instead of `index/` (per-file items) to avoid a
manifest edit; M01-04/M01-05 split across TASK-004/005 by file ownership so no
wave shares `retrieval.js` or the two mirror files.
Known gaps: SMB/network-FS registry semantics unmeasured (W0 unknown —
degrades to `unverified`, recorded SPEC §14); `project_id=null` default set to
`deny` per blueprint with `compat` escape hatch (policy-definitions.md left
this to W1).

## Plan Review Log

(pending — P2.5 code-reviewer plan review)

## Plan Review

REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · Target: plan (C57 W1)

Status: Approved

Checked: completeness vs blueprint §W1 (M01-01..05 → TASK-001..005, all
covered); signature/default consistency across SPEC §8, PLAN §3, and task
Interfaces (resolveProjectIdentity, resolveEffectiveScope, eligible,
loadV2Records `{state,records}` all agree); deny-by-default + `compat`
escape consistent; no W2 write-path creep (tombstone/mutation/schema
explicitly excluded); YAGNI ok; every task has exact target files, real
signatures, ≥1 happy + ≥2 edge cases, verification commands; same-wave
file sets disjoint; Model-Tier Guard Override present.

Minor findings (non-blocking, executor awareness only):

1. INDEX wave map lists W3 `{004,005}` under "≤2 parallel" while
   Dependencies say `005→{001,004}` — run 004 before 005 sequentially
   within the wave; the file sets are disjoint so no conflict, just
   ordering.
2. TASK-004 acceptance requires adapting `codeintel/analogy.js` to the
   typed loader, but `analogy.js` is not in its Target Files — executor
   should treat it as a required callsite edit (or flag drift), per the
   task's own Discussion note.
3. Blueprint M01-02 lists "tombstone check" in `eligible`; plan defers
   tombstones to W2 — acceptable since `status ≠ 'active'` already denies
   any tombstoned record, but mirror parity test should include a
   non-active status case to pin this.
4. Blueprint M01-03 asks to preserve the old API via adapter; plan makes
   `loadV2Records` a deliberate breaking change — documented in TASK-003
   Discussion, all known callers enumerated (retrieval.js, analogy.js).
   Deviation is justified and recorded.
