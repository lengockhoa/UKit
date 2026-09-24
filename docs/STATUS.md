# STATUS

## Freshness
- Last meaningful update: 2026-09-24
- Updated by: C54 finalize — data-foundation blueprint + unic-decision shipped; npm 3.0.8 published
- Status confidence: high
- Stale after: 72h

## Archive pointer

The full historical body of this file (previous work, shipped-version debug
threads, autonomy preferences, handoff notes) was moved **verbatim** — not
summarized — to `docs/archive/status/STATUS-2026-09-19.md` on 2026-09-19.
That archive is frozen history; the sections below are the only live state.

## Active work

**2026-09-24 — cycle-54 handoff run CLOSED: data-foundation blueprint (DF-00..13)
 unic-decision docs/code emphasis shipped.** 15/15 tasks approved after 1 fix
round; npm 3.0.8 published (3.0.7 staged-limbo re-released), tags + GitHub
releases created, pushed d152a38a to main; archived `archive/cycle-54/`.
Queued next: ukit-memory pack; decision-first-runtime excluded per user.

**2026-09-23 — cycle-49 handoff run CLOSED: v3 reshape leftovers shipped.**
Scope audit found C47/C48 had already shipped the four named milestones
(M01.2'/M01.3'/M01.4'/M05.1'); C49 closed the real leftovers: `limits=`
route-text segment behind `routing.rigor.stage` (src/index/taskRouting.js +
route-task.mjs mirror, stage-off byte-identical, 10-case suite), M05.1'
program-gate verdict recorded (suppressed 0→12, eligible 3, M04/M06 stay
deferred), superseded banners across six pstack tracking docs. 2/2 tasks
done (1 approved_minor, 1 approved), 0 fix rounds; pushed 3a7f57c1 to main;
archived `archive/cycle-49/`. Model-tier override reused per C46 precedent.
Queued next: stage promotion shadow→canary (needs measured-evidence gate),
decision table v2, cross-cutting mechanics #6/#7/#9/#10.

**2026-09-23 — cycle-46 handoff run: User-Level `.ukit` layer on main (not yet
versioned/published).** New `~/.ukit/` layer via `os.homedir()` (correct on
Windows/Linux/macOS), immutable on `ukit update` (`level: "user"` manifests +
`mergeStrategy: skip`), canonical API `src/core/userPaths.js`,
`src/core/memory/{recordStore,userMemory}.js`, `src/core/userPlaybooks.js`.
Merge-per-key precedence: project wins config keys, user wins personal data;
`loadRuntimeConfig(projectRoot, {homeDir})` deep-merges defaults←user←project
with invalid-user-only warn+fallback. Install seeds user layer
(`manifests/platform.user.yaml` + `template_user/`); router + route-task.mjs
mirror user-aware; `ukit playbook` CLI; `ukit memory --user`; doctor section.
10/10 tasks approved after 1 fix round; model-tier guard overridden per
human-approved PLAN.md override (single-model gateway devin/swe-2). Archived
`archive/cycle-46/`. Same session: v3 pstack-derived specs landed —
playbook policies, principle index (15 leaves), modelRoles, typed verdicts +
patch-id currency, decision log (`docs/pstack/SPEC-*.md`, `V3_RESHAPE.md`).
Next v3 candidates per V3_RESHAPE: M01.2' riskFloor, M01.3' Fast Path,
M01.4' escalation lite, M05.1' fixture corpus. Not shipped — no version bump,
no npm publish.

**2026-09-21 — cycle-42 handoff run shipped as 2.7.7: AI_REPORT findings
remediated; reports archived.**
All 12 findings from the three 2026-09-20 audit reports fixed and reviewed across
waves 1-3 (TASK-001..010): B1-B3 hook-chain bugs, C5/C7/C8 correctness, O1-O6
observability. Per FR-013 the remediated reports moved to
`docs/AI_REPORT/archive/` (`2026-09-20-AUDIT_SCAN_BUGS.md`,
`2026-09-20-CORRECTNESS.md`, `2026-09-20-OBSERVABILITY.md` — byte-identical
renames; cycle 42), clearing the live `docs/AI_REPORT/` directory. Also fixed
`tests/consistency/ompDocsSync.test.js` case 4, whose frozen-history guard read
the RULES §Clear Handoff step-2 archive rotation as tampering (red at HEAD and at
the `v2.7.2`/`v2.7.5` tags).

**2026-09-20 — cycle-41 handoff run (omp permission parity) shipped as 2.7.6.**
Root cause of over-prompting on omp: `rm -rf *` static catch-all outranking the
hook's safe-cleanup allowlist + `ompConfigMerge` coercing preserved `prompt`
patterns to `deny` + doctor never checking the `approvalMode` pin. Fixes:
static `rm -rf *` removed (CANONICAL_DENY 16→15, `block-dangerous` hook stays
fail-closed authority for generic `rm -rf <dir>`), preserved `prompt`→`allow`,
doctor FAIL `omp-approval-mode-not-pinned` under unattended, plus
`tests/manifest/c41OmpPosture.test.js` gate-inventory (59 tests: routine not
prompted, 16 destructive cmds denied). 4/4 tasks done, all approved first
round; archived `archive/cycle-41/`; `npm publish` ran same cycle.

**2026-09-20 — cycle-40 handoff run (hook performance) finalized as 2.7.5
release candidate.** `hook-chain-runner` runs `.mjs[:N]` module steps in-proc
(`runHook(ctx)`, per-step telemetry, deadline/abort→timeout); the three hot
hooks (`sensitive-data-guard`, `block-dangerous`, `record-execution`) ported
to dual-mode modules with byte-identical verdicts and fail-closed posture
preserved; `settings.json` + omp bridge wired to the `.mjs` steps; hook budget
guard enforces ≤8 steps/group and outer ≥ Σ:N+10s
(`UKIT_INTERNALS.md → Hook budget`). `npm publish` is orchestrator-run at
post-merge per Release Policy — version on npm must equal `package.json`.
Report `docs/AI_REPORT/2026-09-20-PERFORMANCE.md` → `docs/AI_REPORT/archive/2026-09-20-PERFORMANCE.md` at
Phase F; item mapping in `docs/AI_HANDOFF/archive/cycle-40/archive-note.md`.

**2026-09-19 — cycle-25 handoff run CLOSED: canonical-instructions slice
(DOC-101..DOC-107) shipped as 2.6.7** (npm parity verified, pushed to main,
7/7 tasks done + reviewed, state cleared — repo idle/clean). Delivered: rule-ID
manifest `manifests/instructionRules.yaml` (48 IDs + markers), deterministic
core/overlay renderer (`template_project/instructions/` + `yarn docs:render`/`:check`),
parity→semantic+mutation tests, root-contract shrink ≥25% (CLAUDE 288→214,
AGENTS 305→229) with internals extracted to shipped `template_project/docs/UKIT_INTERNALS.md`,
WORKLOG/MEMORY rotation, PI_SPEC archive, user-first README.
Archive: pruned — see `docs/AI_HANDOFF/HISTORY.md` row 025. DOC-201..206 (P2) shipped in
C28 (HISTORY row 028, 2.6.8); carried P3 follow-ups (DOC-301..305) shipped in C29 (row 029).

**2026-09-19 — cycle-24 handoff run CLOSED: documentation roadmap first slice
(DOC-001..DOC-006) shipped as 2.6.6** (npm parity verified, pushed to main).
Delivered: doc registry `manifests/documentation.yaml` (56 entries), benchmark
corpus `tests/fixtures/doc-benchmark/` (9 BMK kinds × 4 hosts), artifact
reference-integrity wired into `test:artifact`, owner-file preservation tests
(`.gitignore` → managed-block policy), this STATUS split (live ≤150 lines,
history in `docs/archive/status/`), version-neutral adapter READMEs.
Archive: pruned — see `docs/AI_HANDOFF/HISTORY.md` row 024.

**2026-09-19 — cycle-22 re-audit: 25 fixes → 2.6.4 shipped.** Second full-repo
audit (handoff-fullstack C22, 4 audit lanes) on the 2.6.3 base confirmed 25
hang/freeze/silent-idle/silent-hook bugs with root causes — all fixed
(one-bug-one-commit), all register rows `verified`. Headlines: completion-gate
crash-streak breaker, §8 announcements on missing-script/deadline-expiry silent
exits, self-deadlines for compact-threshold CLI / verify-release /
parallel-agents, `withFileLock` stat-error busy-spin bounded (both twins),
vision receipt lifecycle fixed both directions. Register:
`docs/AI_HANDOFF/HISTORY.md` row 022 (archive pruned).

**2026-09-18 — cycle-21 stability release 2.6.2.** Full-repo audit confirmed 17
hang/silent-idle/silent-hook bugs — all fixed and reviewed. Headline: every hook
announces on degraded/stalled input per §8; sync fs removed from
deadline-guarded node blocks; all registered hook timeouts cover
stage+deadline+margin. Register: `docs/AI_HANDOFF/HISTORY.md` row 021 (archive pruned).

## Next candidates

DOCUMENTATION_IMPROVEMENT_ROADMAP first slice (DOC-001..006) shipped as
2.6.6 in C24. Follow-up slice DOC-101..107 (canonical core, rule IDs,
parity→semantic tests, root shrink ≥25%, WORKLOG rotation, PI_SPEC archive,
README refactor) shipped as 2.6.7 in C25 — `docs/AI_HANDOFF/HISTORY.md` row 025.

1. **Pilot benchmark (PT-06/PT-09 + fixtures)** — still gated on a user-approved
   spending cap; no billable model call until then. Queue:
   `docs/AI_HANDOFF/archive/PROPOSAL-C18-benchmark-fixtures.md`.
2. **Runtime lifecycle (PT-07/PT-08)** — deferred unless the pilot returns
   GO-LIFECYCLE-EXPERIMENT or real drift evidence appears.
3. **Context-runtime layer (C17 queue)** —
   `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md`; revisit only when UNIC
   publishes a cache/usage/billing contract.

## Notes

- **Persist-before-compact discipline:** whenever a context-cap hook fires
  mid-task, write remaining/in-flight work into Active work / Next *before*
  doing anything else, so `/compact` or a fresh session can resume without
  re-deriving state. Read this file first at the start of any continuation.
- Priority for this repo's threads: quality first; speed via parallel agents,
  never by cutting quality/testing rigor.
- Active/template file pairs must stay byte-identical after edits (verify via
  `diff` after each change).
- Budget: this file is capped at 150 lines with `enforcement: error` in
  `manifests/documentation.yaml`. When it next grows past the cap, rotate the
  oldest live body into a new `docs/archive/status/STATUS-<date>.md` rather
  than deleting it.
