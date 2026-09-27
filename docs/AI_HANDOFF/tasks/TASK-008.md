# TASK-008 — Small-feature fast path end-to-end (BL-010)

- Status: `pending_review`
- Size: `M`
- Owner: `C84-E008 (devin/swe-2)`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-009, §4 journey 2, ARCH §Fast-Path Separation (cited)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

The most common request class gets its fast path: `template_user/playbooks/
small-feature.md` ships (body verbatim from DRAFTS §small-feature), `fastPath:
small-feature` + `direct` recorded on the route, the six escalation triggers
(multi-screen, public API, persistent data, auth, complex state, hard-to-reverse)
fire — and only them — and `verification-guard.sh` consumes the done-criteria receipt
classes (wired-into-usage + surface-check). `unnecessary-ceremony` = 0: no task files,
no worktree, no INDEX/RUN cursor on direct-lane small features.

## Target Files

- `template_user/playbooks/small-feature.md` (new) — body verbatim from
  `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` §small-feature (frontmatter
  `id: small-feature`, `lanes: [local-fix, local-build]`).
- `manifests/platform.user.yaml` — `user-playbook-small-feature` item (same commit).
- `template_project/.claude/hooks/verification-guard.sh` + `.claude/` mirror —
  consume the small-feature done-criteria receipt classes: on a `fastPath:
  small-feature` route, a component-create without a wiring receipt / surface-check
  receipt registers as a finding (advisory into exec-ledger, consistent with existing
  guard behavior — do NOT introduce a hard block that could false-block).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | route emits `direct` + `fastPath: small-feature` | "create a search-list component" resolves `playbookId: small-feature`, `fastPath: small-feature`, lane `local-fix|local-build`, path `direct` | fixture prompt via resolver+registry |
| 2 | unit (contract) | playbook file format | `id: small-feature`, `lanes: [local-fix, local-build]`, 5 steps, `Reply:` + `Ask the human` lines, ≤~800 words; body == DRAFTS verbatim | file on disk |
| 3 | edge (boundary/escalation) | each of the 6 escalation triggers | multi-screen/public-API/persistent-data/auth/complex-state/hard-to-reverse prompts do NOT route `fastPath: small-feature` (escalate to feature-implementation/full path) | 6 trigger prompts |
| 4 | edge (absence of ceremony) | direct-lane small-feature run | zero handoff artifacts: no `docs/AI_HANDOFF/tasks/*` created, no INDEX/RUN cursor write — `unnecessary-ceremony = 0` assertion on fixture run | fixture run artifact diff |
| 5 | edge (unwired component) | guard consumes done-criteria | new-component edit without callsite/wiring edit on a small-feature route → finding recorded in exec-ledger (`writeAttempted`/receipt class), not silently clean | staged diff fixture |
| 6 | regression | non-trigger small ask stays fast | "add a copy button to the toast" routes fast path with no escalation (would-be failure: heavy workflow) | E-01/F-01 fixture row |

## Test Files

- `tests/hooks/verificationGuardPlaybook.test.js` (new) — cases 3, 5.
- `tests/index/playbookRouting.test.js` — extend with cases 1, 4, 6 (TASK-007 owns
  file creation; same test file different wave is fine).
- `tests/consistency/` playbook-format check — extend the TASK-007 contract test for
  `small-feature.md` (case 2).

## Verification Commands

```bash
yarn test tests/hooks/verificationGuardPlaybook.test.js tests/index/playbookRouting.test.js tests/manifest/settingsHookCoverage.test.js
yarn test tests/integration/installPipeline.test.js
node bin/ukit playbook show small-feature
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED output pasted where applicable).
- [ ] `fastPath=small-feature` + `direct` recorded in route state/route-audit for the
      fixture prompts.
- [ ] Escalation fires only on the six listed triggers (fixture table covers each).
- [ ] `unnecessary-ceremony` = 0: no handoff/task-file artifacts on the fixture runs.
- [ ] Guard consumes the wired/surface receipt classes without false-blocking
      docs-only or non-feature edits.
- [ ] `sync-installed-mirror --check` clean.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-007 (registry resolves `small-feature` row + `playbookId` emission)

## Interfaces

- Consumes: TASK-007 `resolvePlaybookId` row for `small-feature` + route fields
  `playbookId`, `fastPath`, `escalationTriggers`.
- Produces: `user-playbook-small-feature` install item; guard receipt classes
  `wired-into-usage`/`surface-check` consumed by the E-01/E-02 eval fixtures.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
The routing table row + `playbookId` emission is TASK-007's — this task ships the file,
manifest item, fastPath value semantics, escalation-trigger enforcement, and guard
receipt classes. Guard findings are advisory receipts into exec-ledger (existing guard
behavior) — the false-block metric (P2 GO gate f) forbids a hard block on artifact
classes without receipts; `stop-coordinator.mjs` gating belongs to TASK-009's bug-fix
floor only, where the spec mandates it.


### 2026-09-27 · executor · devin/swe-2 — design decisions (in-worktree)

- **Field naming:** the ARCH Task Contract's `fastPath: none|small-feature|bug-fix`
  enum collides with the shipped FR-004 `routeSummary.fastPath = {eligible,
  suppressed, reasons, stage}` object (TASK-004 contract, test-pinned). Resolution:
  `resolvePlaybookId`/`resolvePlaybookRoute` emit `path` + `fastPath` verbatim per
  ARCH; route state/audit record them as `path` (`direct|handoff`) and
  `fastPathKind` (the enum) so the FR-004 object keeps its key untouched. `path`
  is 'direct' for every real prompt (all 15 work-group rows are direct-in-session),
  'handoff' only for the handoff-cycle escape row, null on empty/errored input.
- **Escalation triggers:** the small-feature discriminator gained `!s.escalated`
  (derived floor-raising risk codes) on top of `!contractSignal && !multiSurface`;
  `complex[- ]?state` added to `CONTRACT_SIGNAL_RE`. The six listed triggers map
  to: multi-screen → multiSurface/public-contract, public API → contractSignal,
  persistent data → contractSignal/schema-change, auth → contractSignal+
  security-sensitive, complex state → contractSignal, hard-to-reverse →
  contractSignal/destructive-action.
- **Guard receipts:** new ledger receipt kind `playbook-finding` (class +
  status + detail) with a latest-per-class `playbookFindings` map; finding
  observation is advisory only — identical-status repeats no-op so the receipt
  window is not flooded. Wired-into-usage detection uses
  `git status --porcelain -uall` (dir-summarized untracked entries would miss
  the component); git-unavailable → no wiring finding rather than a fabricated
  one. Guard requires `writeAttempted || newSourceFile` build evidence before
  observing, so docs-only/non-feature routes emit nothing.
- **`fastPath: 'bug-fix'` row value** ships here (ARCH verbatim); TASK-009
  owns the stop-coordinator completion floor.

---

## Progress

- 2026-09-27T18:32+07:00 · milestone: fast-path-end-to-end · last-green: 24 playbook-routing/guard tests + 193 manifest/install/parity/ledger tests, `ukit playbook show small-feature` ok, mirror check clean · files: template_user/playbooks/small-feature.md, manifests/platform.user.yaml, src/index/playbookRegistry.js, template_project/.claude/ukit/index/playbook-registry.mjs, src/index/taskRouting.js, template_project/.claude/ukit/index/route-task.mjs, template_project/.claude/hooks/skill-router.sh, template_project/.claude/hooks/verification-guard.sh, template_project/.claude/ukit/runtime/execution-ledger.mjs, tests/index/playbookRouting.test.js, tests/hooks/verificationGuardPlaybook.test.js, docs/AI_HANDOFF/tasks/TASK-008.md, docs/AI_HANDOFF/INDEX.md · drift: execution-ledger.mjs gains playbook-finding receipt kind (guard receipt channel the task's Target-Files note implies); INDEX.md status flip per protocol

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (C84-E008)
SUMMARY: template_user/playbooks/small-feature.md ships verbatim from DRAFTS;
  user-playbook-small-feature manifest item; resolver emits path=direct +
  fastPath enum (route state: path/fastPathKind on hook + helper + audit +
  compacted state); six escalation triggers stay off the fast path;
  verification-guard records wired-into-usage + surface-check playbook-finding
  receipts into the exec-ledger (advisory, deduped per class).
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 implemented.
FILES_CHANGED:
  - template_user/playbooks/small-feature.md: new (DRAFTS verbatim)
  - manifests/platform.user.yaml: user-playbook-small-feature item
  - src/index/playbookRegistry.js + template_project/.claude/ukit/index/
    playbook-registry.mjs: path/fastPath row values + returns, !s.escalated
    discriminator, complex-state contract signal
  - src/index/taskRouting.js + route-task.mjs + skill-router.sh: path +
    fastPathKind merge/compaction/audit emission
  - template_project/.claude/ukit/runtime/execution-ledger.mjs:
    playbook-finding receipt kind + playbookFindings map + re-key carry
  - template_project/.claude/hooks/verification-guard.sh: done-criteria
    observer block (git-diff wiring check + verification-receipt check)
  - tests/index/playbookRouting.test.js: cases 1, 2, 4, 6
  - tests/hooks/verificationGuardPlaybook.test.js: cases 3, 5
TESTS_ADDED:
  - tests/index/playbookRouting.test.js: 5 tests (resolver enum, regression
    fast path, hook ceremony=0, DRAFTS-verbatim contract, registry record)
  - tests/hooks/verificationGuardPlaybook.test.js: 10 tests (6 escalation
    triggers + control + 3 guard receipt fixtures)
VERIFICATION:
  command: ./node_modules/.bin/vitest run tests/hooks/verificationGuardPlaybook.test.js tests/index/playbookRouting.test.js tests/manifest/settingsHookCoverage.test.js tests/integration/installPipeline.test.js tests/consistency/registryParity.test.js tests/consistency/routeResolverParity.test.js tests/hooks/executionLedger.test.js; node bin/ukit playbook show small-feature; node scripts/install/sync-installed-mirror.mjs --check
  result: see output_excerpt
  output_excerpt: |
    Test Files  2 passed (2) — 24 passed (routing+guard playbook tests)
    ukit playbook show small-feature → source: builtin + verbatim body
    ukit mirror check: clean (267 scoped targets)
ISSUES: none — RED note: case 3/5 fail pre-change (no fastPath fields, no
  playbook-finding kind); bug-fix `lanes` was briefly dropped mid-edit and
  restored before green.
HANDOFF_TO_REVIEWER: yes — pending_review per handoff protocol.
NEXT: ready for review
```

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
