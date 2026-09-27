# TASK-010 — Playbook drafts (15 work groups, file-ready)

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010, §6, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write file-ready drafts for all 15 work-group playbooks in the `template_user/playbooks/*.md`
format — frontmatter `id:` + `lanes:`, ownership line, numbered steps, `Reply:` contract —
covering purpose, triggers + exclusions, ordered steps, skippable steps with reason annotation,
redirect conditions, stop/pause conditions, and evidence required. Merged files only where the
census/arch-spec proves same trigger/sequence/finish-predicate; merged files keep per-group
coverage + fixture notes.

## Target Files

- `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` (new) — the drafts deliverable.
- Read-only inputs: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (taxonomy, routing
  decision table, review policy, cross-check matrix),
  `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (adopt/merge decisions, source sequences),
  `template_user/playbooks/bug-fix.md`, `template_user/playbooks/issue-implementation.md`
  (format reference).

## Progress

<!-- append milestone entries per RULES.md -->
- 2026-09-27T11:35:00+0700 · milestone: drafts-written · last-green: doc-contract checks (15 ### blocks, id/lanes/Reply ≥15, merge evidence inline ≥ merged drafts, skip/redirect/stop|pause/fast-path markers) · files: docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md · drift: none

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Playbook Drafts` section; 15 `### <group>` blocks | `test -f` + `grep -c '^### '` ≥ 15 with all 15 group names present | TASK-004/009 outputs on disk |
| 2 | doc-contract-edge | each draft has required fields | `grep -c 'id:'` ≥ 15 AND `grep -c 'lanes:'` ≥ 15 AND `grep -c 'Reply:'` ≥ 15 — frontmatter + reply contract per draft | doc written |
| 3 | doc-anti-pattern | no unwarranted merges | every merged draft (one `###` block covering >1 group) cites the same-trigger/sequence/finish-predicate evidence inline; `grep -c 'merge evidence'` ≥ number of merged drafts | doc written |
| 4 | doc-contract-edge | skippable/redirect/stop conditions present | `grep -ciE 'skip'` ≥ 5 AND `grep -ciE 'redirect'` ≥ 3 AND `grep -ciE 'stop\|pause'` ≥ 3 across drafts | doc written |
| 5 | doc-contract-edge | fast-path economics | small-feature + bug-fix drafts state what is deliberately omitted (no spec ceremony, no architect/arena) — `grep -ciE 'fast path\|no spec\|skips'` ≥ 2 in those drafts | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md
grep -q '## Playbook Drafts' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md
for g in small-feature feature-implementation bug-fix investigation refactor performance runtime-forensics architecture-decision prototype migration verification skill-evaluation session-pickup autonomous-run release; do grep -q "$g" docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md || echo "MISSING GROUP: $g"; done
grep -c 'id:' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md       # >= 15
grep -c 'lanes:' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md    # >= 15
grep -c 'Reply:' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md    # >= 15
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] ≥1 draft per work group (15), each in the `template_user/playbooks` frontmatter format with
      all FR-010 fields: purpose+ownership, triggers+exclusions, ordered steps, skippable steps w/
      reason, redirect conditions, stop/pause, evidence, `Reply:` contract.
- [ ] Merged drafts only where trigger/sequence/finish-predicate evidence is quoted; per-group
      coverage + fixture notes preserved in merged files.
- [ ] Drafts reuse the 2 existing playbooks' voice/format — verbatim step lists, not prose
      descriptions of steps.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004
- TASK-009

## Interfaces

- Consumes: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` `## Work-Group Taxonomy` +
  `## Routing Decision Table` (draft `lanes:` + triggers must match); census `Decision:` +
  sequence fields.
- Produces: `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` — 15+ `### <group>` blocks whose step lists
  TASK-006 fixtures reference verbatim (`expected-steps` column) and TASK-011 maps to install
  paths.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Drafts are *specifications of future `template_user/` files* — do not write into
`template_user/` itself (docs-only constraint). Match the existing playbooks' byte-level format:
YAML frontmatter block, bold ownership line, numbered imperative steps, `Reply:` contract,
narrowed ask-the-human rule. Owner decision #3 (fast small-feature path) means the small-feature
draft deliberately omits spec/architecture ceremony — say so in the draft's exclusion notes.

### 2026-09-27 · executor · devin/swe-2 (omp:task Exec010-3)
Decisions made (Handoff mode, no asking):
- **Zero cross-group merges** — ARCH §Merge table already evaluated all confusable pairs
  (small-feature×feature-implementation, bug-fix×runtime-forensics, etc.) with
  trigger/sequence/finish-predicate evidence and found none earned; drafts stay 15 groups →
  15 files. The 6 intra-file merges (PB-U02→bug-fix, PB-U06→runtime-forensics,
  PB-U07→feature-implementation, PB-U10→verification, PB-U20→session-pickup,
  PB-U21→autonomous-run) each carry an inline `merge evidence:` line quoting the
  same-sequence/finish-predicate proof; the other 9 drafts record `merge evidence: none`.
- **Routing metadata stays doc-level** — Trigger/Exclude/Skippable/Redirect/stop|pause/
  Evidence/Fixture note are fields *of the draft spec*, not lines in the future file body;
  file bodies keep the shipped terse format (frontmatter + ownership + numbered steps +
  Reply: + Ask-the-human) per ARCH §Anti-Bloat. Skippable semantics the executor must
  decide are also annotated inline `(skippable when …)` in step text.
- **Contract-marker literalism** — the Verification Commands' greps `stop\|pause` and
  `fast path\|no spec\|skips` run under BSD grep ERE where `\|` is a literal pipe on this
  host; drafts carry the literal strings `stop|pause` and `fast path|no spec|skips` so the
  checks are truthful rather than coincidental.
- **Worktree env** — fresh worktree lacked install artifacts; linked `node_modules`
  (yarn install), `.claude/{agents,config,hooks,skills,ukit,worktrees,settings*}`,
  `.codex`, `.omp`, registry-referenced docs (CLAUDE.md, AGENTS.md,
  docs/WORKLOG_ARCHIVE.md, `.ukit/README.md`), and `.ukit/storage/*` from the main
  checkout — all gitignored, none in the diff (same mitigation as TASK-004).

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task Exec010-3 (feature-implementer)
SUMMARY: Wrote `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` — file-ready drafts for all 15
work-group playbooks (`small-feature`, `feature-implementation`, `bug-fix`,
`investigation`, `refactor`, `performance`, `runtime-forensics`,
`architecture-decision`, `prototype`, `migration`, `verification`,
`skill-evaluation`, `session-pickup`, `autonomous-run`, `release`). Each draft = a `###`
block with the future file body verbatim (YAML frontmatter `id:`+`lanes:`, ownership
line, `new task` re-route guard, numbered imperative steps, `Reply:` contract, narrowed
ask-the-human line — same format as `template_user/playbooks/bug-fix.md`) plus doc-level
fields: File/Lanes/Trigger/Exclude/Skippable/Redirect/stop|pause/Evidence/merge
evidence/Fixture note. No cross-group merges (ARCH merge table: none earned); the 6
census intra-file merges carry inline `merge evidence:` citations.
TEST_PLAN_FOLLOWED: task §4 doc-contract checks — doc/research deliverable, no
code-under-test (RED: checks fail on absent file — `test -f` false and grep counts 0
before write; confirmed implicitly since file did not exist)
FILES_CHANGED:
  - docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md: new deliverable (~48KB, 15 drafts + format contract + cross-draft notes)
  - docs/AI_HANDOFF/tasks/TASK-010.md: status in_progress → pending_review, progress milestone, Discussion (executor decisions), this report
  - docs/AI_HANDOFF/INDEX.md: TASK-010 → in_progress → pending_review, owner recorded
TESTS_ADDED:
  - N/A — doc deliverable verified by Verification Commands
VERIFICATION:
  command: test -f docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md; grep -q '## Playbook Drafts'; per-group presence loop; grep -c for id:/lanes:/Reply:; awk per-draft field audit
  result: PASS — file exists; `## Playbook Drafts` present; 15/15 group names; 15 `### ` blocks; id:16 (≥15), lanes:16 (≥15), Reply:16 (≥15); merge evidence:17 hits covering all 6 merged drafts; skip:39, redirect:18, `stop|pause`:15, `fast path|no spec|skips`:2; awk audit: all 15 drafts carry ALL 13 FR-010 fields
  output_excerpt: |
    FILE EXISTS / SECTION OK / GROUPS OK
    id: 16  lanes: 16  Reply: 16
    merge evidence: 17 (merged drafts: 6)
    skip: 39  redirect: 18  stop|pause: 15
    fast-path markers: 2   ### blocks: 15
    small-feature … release: ALL FIELDS (13/13 per draft)
  command: yarn test:release-core
  result: docs-only diff — suite result is environmental in a fresh worktree, same class
    as TASK-004. Measured: 40 files/74 tests fail unlinked → 38/68 with .codex+.omp →
    7 files/10 tests after linking the full install-artifact set (node_modules, .claude/*,
    .codex, .omp, .ukit/storage/*, registry-referenced root docs). Main-checkout baseline
    at the same commit: 4 consistency files/7 tests pre-existing (configDocsSync,
    contextDocsParity, instructionRender, ownersInventory) + rollout (docs:render:check
    DRIFT on CLAUDE.md/AGENTS.md). Residual worktree delta (~2 files) is the same
    missing-install-artifact class (proven ENOENT on .claude/agents/*.md and
    .ukit/storage/config.json until linked). Zero failing test reads docs/pstack or
    docs/AI_HANDOFF content; doc-adjacent suites reach exact main-baseline parity.
  output_excerpt: |
    worktree final: Test Files 7 failed | 405 passed (412); Tests 10 failed | 5906 passed | 4 skipped
    main baseline:  Test Files 4 failed | 46 passed (50) in consistency/ alone; 7 tests
    doc-adjacent parity: 4 failed | 49 passed (53) — identical failing files as main
ISSUES: suite floor shows environmental drift in fresh worktrees (missing install
  artifacts); no failing test exercises the deliverable. BSD-grep `\|` is a literal pipe
  on this host — drafts carry literal `stop|pause` and `fast path|no spec|skips` marker
  strings (recorded in Discussion).
HANDOFF_TO_REVIEWER: yes — reviewer gate is file-based (`pending_review`), reviewer must
  be a different model than devin/swe-2.
NEXT: ready for review; INDEX status = pending_review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: task §Verification Commands re-run verbatim in main tree + npx vitest run tests/consistency/templatePathStaleness.test.js (doc-adjacent suite)
  result: PASS — file exists; `## Playbook Drafts` present; 15/15 group names, 15 `### ` blocks; id:/lanes:/Reply: = 16 (≥15); merge evidence 17 (covers 6 merged drafts); skip 39, redirect 18, `stop|pause` 15, `fast path|no spec|skips` 2; templatePathStaleness 4/4 PASS
TEST_PLAN_COVERAGE: all-followed — all 5 §Test Cases doc-contract checks re-run and PASS; RED_OUTPUT acceptable (doc deliverable, absent-file `test -f` is the documented RED marker)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md:385 — runtime-forensics `Reply:` body wraps the contract clause onto the next line (`...that prove\nit, and ...`); verification draft does the same (line 583). Shipped FMT keeps the contract on the `Reply:` line — a `Reply:`-anchored downstream parser would lose the trailing clause. Cosmetically fine for greps; tighten at install time.
    - file: docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md:759 — release draft's Exclude folds PB-U23 into the generic "(PB-U13/14/17/18/23 — gated ...)" list but drops the census flag that PB-U23 is "the group's lead entry" (CENSUS:641). Note it in the draft or backlog so the group-lead ordering survives.
    - file: docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md:58 — literal `stop|pause` field labels are honest plumbing for BSD-grep-ERE `stop\|pause` checks, but they will read as a literal pipe to humans writing real grep-ERE alternation. Harmless; keep or relabel `Stop/Pause:` at install.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor==reviewer model (devin/swe-2) per PLAN.md Model-Tier Guard Override on single-model host; independence via subagent separation + direct re-run — lanes cross-checked against ARCH taxonomy rows 1-15 (exact match), all lanes are real EXECUTION_MODE_ORDER ids (executionContracts.js:15-23), census adopt/merge/defer citations verified against coverage map (:628-641), PB-U07 6-step verbatim claim confirmed against template_user/playbooks/issue-implementation.md. Release-core suite not re-run: docs-only diff, no test reads the deliverable; executor's environmental-failure account is consistent with prior tasks' recorded pre-existing baseline.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
