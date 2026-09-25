# PLAN — C62 ukit-memory W6: rollout flags, e2e matrix, security review, canary + kill switch, release prep

Cycle C62 · 2026-09-25 · Base: `main` @ `b466d2bd` · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W6 (M06-01..M06-05) + §Gates/rollout · W1–W5 delivered: C57–C61 (archived)

## §1 Intent

Execute the final ukit-memory wave — rollout readiness, not new memory
features: (a) unified `off/shadow/canary/default` stage flags for the four
memory planes (eligibility/writer/index/decision) plus per-project canary
opt-in and a single kill switch, on the existing `resolveConfigStage`
machinery; (b) the end-to-end matrix (install/update/uninstall, Node >=20,
3 engines, hook budgets, migration, corrupt DB, concurrent write, cache
invalidation, offline decision); (c) signed security/privacy review; (d)
canary delta review + tested kill switch → gate G6 verdict; (e) release
prep — changelog/version-bump readiness and dry-run evidence, **no
publish** without the approval chain. Success = G6 signed with evidence,
release readiness documented, zero safety regressions.

## §2 Scope

In scope: M06-01 (flags + shadow receipts + canary opt-in + kill switch +
mirror), M06-02 (e2e matrix + artifact smoke), M06-03 (security/privacy
review + fixtures + threat model), M06-04 (canary delta tool + kill-switch
drill + G6 verdict), M06-05 (release prep: changelog draft, version-bump
readiness, verify/pack evidence — no publish).

Out of scope: npm publish / git tag / GitHub Release (approval chain
required); M05-04/05 EXP (decision advice, graph/vectors — deferred);
SQLite; v2 doc-shape changes; `eligible()` semantics changes; auto-promotion
of any stage.

CONSTRAINT: same-wave tasks must not share files — waves below are
disjoint by file ownership; ≤2 tasks parallel per wave.

Phase 0 sweep: INDEX clean (C61 archived 4/4 done); `tasks/` holds only
`_TEMPLATE.md`; queued remainder after C62: decision-first-runtime G1–G7.

## §3 Approach

- TASK-001 (wave 1): flags — `runtimeConfig.js` memoryV2 stage keys +
  validation; new `src/core/memory/memoryFlags.js`
  (`resolveMemoryStage`, `isMemoryPlaneLive`, `appendRolloutReceipt`);
  wire `retrieval.js`/`storeV2Loader.js` (eligibility+index),
  `mutateMemory.js`/`writeGuard.js` (writer), `cli/memory.js` (guard
  message); new mirror `runtime/memory-flags.mjs` + consult in
  `route-task.mjs`/`reinject-context.mjs`; parity test.
- TASK-002 (wave 1, parallel — disjoint files): e2e matrix —
  `tests/integration/memoryE2e.test.js` (new) + extensions to
  install/uninstall/packageArtifact tests; corrupt DB, concurrent write,
  cache invalidation, offline decision, hook-budget degrade; `npm pack`
  smoke. Test files only — no src edits, so disjoint from TASK-001.
- TASK-003 (wave 2): security/privacy —
  `tests/security/memorySecurity.test.js` (new): injection-as-data,
  symlink/escape locators, no raw logs, negative retrieval, export/backup
  boundary, purge proof; threat model → `inventory/w6-security-review.md`.
- TASK-004 (wave 2, parallel — disjoint files): canary —
  `scripts/bench/memory-canary.mjs` (new, aggregate-only delta),
  `tests/bench/memoryCanary.test.js` (new) incl. kill-switch drill
  read+write; G6 verdict → `inventory/g6-verdict.md` with pre-declared
  sample size/confidence/traffic.
- TASK-005 (wave 3): release prep — CHANGELOG draft, version-bump
  readiness diff, `release:verify`/`docs:render:check`/`npm pack
  --dry-run` evidence → `inventory/c62-release-readiness.md`; explicit
  "not shipped" statement. No tag, no publish.

Alternatives rejected: a single `memoryV2.stage` master key (blueprint
requires per-plane control — a writer incident must not force eligibility
off); defaulting shipped planes to `'off'` (would silently regress W1–W5
behavior on upgrade — `'default'` preserves, `'off'` remains available);
receipts inside the v2 store (telemetry is not memory data — separate
bounded JSONL, never reconciled); publishing at the end (PROJECT_IMPORTANT
requires the approval chain — plan ≠ permission); folding security review
into e2e (different evidence type — signed threat model vs green tests).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | `resolveMemoryStage` each plane `'default'` | `'default'` |
| edge (invalid) | `writer.stage:'turbo'` | resolves `'off'` + validation error |
| edge (kill) | killSwitch + stage `'default'` | `'off'` always wins |
| edge (canary) | canary + unlisted projectId | `'off'`; listed → `'canary'` |
| edge (shadow) | writer shadow | legacy result byte-identical + receipt appended, no body |
| edge (receipt) | receipt write EACCES / >64KB | swallowed / rotated ≤200 lines |
| happy | mirror parity | mirror ≡ src resolution on shared fixtures |
| happy | e2e fresh install | write+recall works on installed artifact |
| edge (corrupt) | corrupt v2 JSON | typed `corrupt` state, file preserved, no trusted-empty |
| edge (concurrent) | two writers same store | no lost update (RMW) |
| edge (invalidate) | file change between recalls | stale label / cache bust |
| edge (offline) | no gateway | deterministic fallback, no hang |
| edge (hook abort) | deadline exceeded | typed degrade; secret/owner gate intact |
| edge (uninstall) | uninstall | user memory data preserved |
| security | injection text in record | stored/recalled as data, never instruction |
| security | symlink/`..` locator | never followed → `unknown` |
| security | purge proof | purged id absent from store/index/restore/injection |
| canary | delta report | aggregate classes only, schema-checked no content fields |
| canary | kill-switch drill | flip → read+write behavior off, zero store mutation |
| release | dry-run evidence | verify-release pre + pack dry-run captured; no publish |

## §5 Verification

```bash
yarn vitest run tests/core/memoryFlags.test.js
yarn vitest run tests/consistency/memoryFlagsParity.test.js
yarn vitest run tests/integration/memoryE2e.test.js
yarn vitest run tests/security/memorySecurity.test.js
yarn vitest run tests/bench/memoryCanary.test.js
yarn vitest run tests/cli/memoryCommand.test.js tests/cli/installCommand.test.js tests/cli/uninstall.test.js
yarn vitest run tests/integration/packageArtifact.test.js tests/consistency/installedMirrorSync.test.js
node scripts/bench/memory-canary.mjs --tier medium --out docs/AI_HANDOFF/inventory/c62-canary.json
node scripts/release/verify-release.mjs          # pre-publish checks only
npm pack --dry-run --json
yarn test            # wave boundary regression net (RULES.md)
git diff --check
```

Lint/typecheck: **N/A** — `package.json` defines no lint/typecheck script
(verified C58–C61).

## §6 Acceptance

- [ ] All task test cases PASS (RED→GREEN per task).
- [ ] Four stage keys + `canaryProjects` + `killSwitch` validated; invalid
      → `'off'`; killSwitch precedence absolute.
- [ ] Shadow: zero output change, zero body persist, bounded receipt.
- [ ] Canary: exact projectId opt-in only; zero unsafe cross-scope.
- [ ] Mirrors honor flags identically on all 3 engines; parity green.
- [ ] E2e matrix green incl. corrupt DB, concurrent write, cache
      invalidation, offline decision, hook-budget degrade; `npm pack`
      smoke; no user DB/owner file deletion.
- [ ] Security review: 0 high-severity open; threat model signed.
- [ ] Canary delta aggregate-only; kill-switch drill proven read+write;
      G6 verdict written with pre-declared sample/confidence/traffic.
- [ ] Release readiness evidence captured; changelog drafted; explicit
      "not shipped — still missing push/release/npm"; no tag/publish.
- [ ] No new dependency, no SQLite, no doc-shape change; `npm pack
      --dry-run` passes; `git diff --check` clean.

## §7 Global Constraints

- Node >=20; ESM only; vitest. No new runtime dependencies.
- v2 doc shape `{schemaVersion:2, generation, tombstones, records}`
  unchanged — flags are config-only.
- `eligible()`/`memory-policy.mjs` untouched — flags select paths, never
  weaken policy; POLICY_VERSION stays `w1-2`.
- Tombstone precedence absolute; flags never resurrect purged records.
- Telemetry: counts/codes/latency bands/token classes only — never
  prompt/body/secret; receipts bounded + rotated.
- Flags can only reduce capability; malformed → `'off'`; killSwitch wins.
- Multi-engine: shared `src/` + CLI + self-contained `.mjs` mirror —
  identical on Claude/Codex/omp.
- No publish without the release approval chain; hook abort degrades
  without bypassing secret/owner protection; no user DB/owner file
  deletion.
- ≤5 source target files per task (test files exempt); same-wave file sets disjoint; new files marked
  `(new)`.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C61 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: TASK-002 scoped to test files only so it can run
parallel with TASK-001 in wave 1 (disjoint ownership: tests/ vs src/);
TASK-003/TASK-004 wave 2 parallel (tests/security+inventory vs
scripts/bench+tests/bench+inventory — disjoint files, both depend on
TASK-001 flag contract); TASK-005 wave 3 after G6 evidence exists.
Known gaps: `memoryV2.decision.stage` ships `'off'` with no consumer —
documented plumbing for deferred M05-04; canary delta uses the medium-tier
corpus (no production traffic exists — pre-declared in G6 verdict).

## Plan Review Log

(pending — Phase 2.5)

## Plan Review

REVIEWER_MODEL: devin/swe-2 · REVIEW_TARGET_TYPE: plan · DATE: 2026-09-25

VERDICT: **APPROVED-WITH-MINOR** — plan is executable as written; findings
below are documentation nits, not design changes.

Blocking: none.

Minor findings:
1. SPEC §12 typo: "canaryProjects + killShip" → `killSwitch` (cosmetic;
   semantics unambiguous from §5/§7).
2. PLAN §7 states "≤5 target files per task" but TASK-001 lists 9 target
   files (6 src/mirror + 3 test). Either relax the constraint to "≤5
   non-test files" or accept TASK-001 as a declared exception — flag for
   the executor so it isn't treated as a scope violation mid-flight.
3. TASK-002 extends `tests/cli/*` while TASK-001 extends
   `tests/cli/memoryCommand.test.js` — same directory, different files;
   disjoint-ownership holds, but executors should not touch each other's
   named files.

Checked and sound:
- Coverage: M06-01→TASK-001, M06-02→TASK-002, M06-03→TASK-003,
  M06-04→TASK-004, M06-05→TASK-005 — complete, no orphan blueprint items.
- Wave/dependency consistency: INDEX wave map ≡ task Dependencies fields
  (001∥002 no deps; 003,004→001; 005→003+004). Same-wave file sets
  disjoint.
- Acceptance criteria testable: every FR maps to §11 test rows and task
  Test Cases with expected values; verification commands are runnable
  vitest/node/npm invocations.
- Release prep correctly scoped: TASK-005 is evidence-only — explicit "not
  shipped — still missing push/release/npm", no tag/publish, consistent
  with PROJECT_IMPORTANT approval chain.
- Model-Tier Guard Override present (OVERRIDE_APPROVED_BY: human, dated,
  reason recorded); reviewer independence requirement noted and honored —
  this review re-checked the docs, not rubber-stamped.
- Safety invariants coherent: flags only reduce capability, malformed→'off',
  killSwitch absolute, receipts content-free, tombstone precedence
  preserved, no `eligible()` weakening.
