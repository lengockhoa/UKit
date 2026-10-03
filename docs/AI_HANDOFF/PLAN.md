# Handoff Plan — Cycle C94: advisor-plan planning-only skill

## §1 Intent

**Problem.** Advisor/reference documents (large external roadmaps) have no UKit lane. RED baseline
(P1, quoted): "handoff-create starts a handoff; it is not the lane for absorbing a 27-requirement advisor
roadmap mid-run." — the agent chose C, stop read-only. Create sessions are also not mechanically held to
planning-only, and queued blueprints cannot represent an intentional future backlog.

**Success.** A new separate skill `advisor-plan` turns an advisor doc into LEDGER (100% disposition
coverage, explicitly not implementation coverage) + ≤10 tasks + queued backlog; VN/EN intent auto-routes to
it; create sessions cannot edit source/config/hooks/executable-instruction files (enforced where the host
has pre-tool hooks, instruction-mediated on Codex, stated honestly); fullstack treats deliberate-future queue
as separate backlog; shipped as 3.4.14.

**Human's own words (verbatim, binding):**
- "/ukit:handoff-create NEVER implementation edits even hook pressure" — then relaxed: "CHO PHÉP edit docs và test nhé. Có thể viết thêm và update testing".
- "có thể nới lỏng ra chút, là update document, không được edit source code là được" → create may add/update documentation wherever appropriate + tests; must NOT edit source/config/hooks or escalate GREEN.
- "Don't overengineer hostile arbitrary-shell security sandbox"; "skill/command/agent markdown are executable instructions not ordinary docs"; "AGENTS executable policy source not ordinary doc, protect".
- "A new separate skill is explicitly requested, not only advisor mode in old skill."
- "Bounded queue contract use QUEUE metadata under docs vs changing core INDEX state vocabulary"; "Fullstack honors intentional future queue separate completion backlog."
- Model split: opus/smart decide+plan; haiku/lite bounded gather/search; sonnet/code draft/implement only in a separate phase; Codex honest (no fake switching); omp @roles.
- Release: git → GitHub release → npm; orchestrator handles creds/publish.

## §2 Scope

**In scope (8 tasks, ≤10 cap; split to satisfy the task-budget validator, max 3 target files each):**
C94-001 skill + REFERENCE (no manifest); C94-002 create-scope guard + host-matrix prose note; C94-003 queue
contract + command hooks; C94-004 VN/EN classifier + route-task/skill-router mirrors; C94-005 route catalog
entry (2 copies: src + template mjs) + manifest entry, landed together; C94-006 skill audit records (GREEN
pressure, trigger accuracy); C94-007 version 3.4.14 + CHANGELOG + consistency test + `yarn test:artifact`
owner; C94-008 WORKLOG/STATUS/CODE_MAP sync.

**Wave plan:** wave 1 = 001, 002, 003 | wave 2 = 004, 005, 006 | wave 3 = 008 | wave 4 = 007. Wave 1 and 2 are
3-wide; 008 needs 004's symbol name and 007 needs everything, so waves 3 and 4 are single tasks (real
dependencies, not ordering preference). The earlier 004→005 chain is gone: the route catalog is NOT inlined in
`skill-router.sh` (it imports `route-catalog.mjs`), so 005 no longer touches that file.

**Deferred (queued, Phase 0/review round 1):** planner-parity gap — the omp `handoff-planner` copy has a
`§7 Global Constraints` section while the Claude copy does not, and `tests/audit/payloadDocs.test.js`
("handoff-planner agent does not instruct a §7 section") pins the Claude copy to NO §7. Unifying the two is an
agent-markdown change with its own parity test surface and is not needed for advisor-plan; recorded as a queued
item `planner-parity` in INDEX Queued, not folded into this cycle.

**Scope policy reconciliation.** The "no source/config/hooks edits" rule binds CREATE sessions (what the guard
enforces). THIS cycle's tasks run later under implement/fullstack, where those edits are legitimate.

**Out of scope (recorded, Phase 0 sweep):**
- INDEX "Queued": SO-008 adaptive budgets/model routing, SO-009 prompt-cache/fork/semantic experiments
  (TASK-C89-007 evidence floor unmet 8<9, INCOMPARABLE); GO-criteria measurement (needs measurement
  infra first). Stay queued.
- Implementing the BAGuide AI Cowork exemplar (`advisor-plan.md`, sha256 00bdc928…93b1b) — external input.
- Hostile shell sandbox, shell parser, settings.json rewiring, new INDEX status values, new CLI commands.
- npm publish / GitHub release execution (orchestrator-only; creds).
- Phase 0 results: INDEX has no undone rows; no stale task files; no `docs/TASKS.md`; git status clean
  (orchestrator RUN only). No `-R` recovery pairs.

**Same-wave file constraint:** tasks in one wave never share a file. Wave 1 file sets are disjoint
(001: skill dir + its test; 002: guard + matrix + guard test; 003: commands + queued README + queueing test).
Wave 2: 004 (taskRouting, route-task.mjs, skill-router.sh, advisorIntentRouting test) vs 005 (manifest,
routeCatalog.js, route-catalog.mjs, routeCatalog test) vs 006 (audit dir, SKILL.md counter rows, and the
`tests/manifest/advisorPlanSkill.test.js` file it shares with 001 — 006 depends on 001, which is in an earlier
wave, so the shared file is never edited by two same-wave tasks). Wave 3: 008 (WORKLOG/STATUS/CODE_MAP).
Wave 4: 007 (package.json, CHANGELOG, release test; conditional artifact-ceiling constants).

**Advisor requirement LEDGER of THIS cycle (meta, FR → task):** FR-001 (skill) /002/010 → 001, FR-001 (manifest) + FR-005 → 005; FR-006/007/008/012 → 002;
FR-003/009 → 003; FR-004 → 004; FR-011 → 006; FR-013 → 007, 008. Dispositions: all feasible;
deferred: SO-008/009/GO-measure (queued). Blockers: none.

## §3 Approach

1. **Skill** `advisor-plan` with 4 phases: A gather (lite, 800-line chunks, research skill reuse), B decide
   + LEDGER + plan (smart), C independent review (smart, fresh context — existing Step 2.5), D draft/implement
   (code tier, separate phase, never in create). Rationalization counter table from the RED/GREEN/REFACTOR
   audit. `REFERENCE.md` carries ledger/queue/research templates so SKILL.md stays short.
2. **Guard** extends the already-wired `handoff-model-guard.sh` (Edit|Write + Bash chains) — no settings
   change. Key: `transcriptHandoffIntent` intent==='create' (only `create|fullstack` are recognized intents;
   `handoff-implement` is NOT one and `handoff-intent.mjs` is deliberately left unchanged — documented
   limitation, SPEC §14). Cost: the hook's fast-path is widened, so a BOUNDED bash pre-filter runs before any
   node work: transcript ≤ 32 MiB → `grep -q -F -m1 handoff-create` (no hit is conclusive → skip); larger → only
   the 32 MiB tail is grepped, and a tail no-hit is inconclusive and falls through to `transcriptHandoffIntent`
   (`known=false` → exit 0 + systemMessage on deny-class targets); no latency number is promised —
   the executor records p50/p95 for non-create / create+allowed / create+denied and adds a cache only if the
   denied path exceeds the chain budget. Path-class first (allowed docs/tests paths never need the transcript
   scan beyond the pre-filter hit). Conservative Bash regex, not a parser. Missing/unreadable transcript →
   exit 0 silently; scan that could not complete (`known=false`) → fail open with a systemMessage. Kill switch read like the existing `specRequired` toggle (JSON-parse
   `.ukit/storage/config.json`; `handoff.createScopeGuard === false` disables). `template_project/**`
   (including `template_project/docs/**`) is deny for create.
3. **Queue** via `HANDOFF.md` `QueueIntent: deliberate-future` metadata (+ README contract); fullstack lists
   it as `Backlog:` and does not fold it in.
4. **Intent**: deterministic regex classifier in three copies (`src/index/taskRouting.js`, `route-task.mjs`
   mirror, inline copy in `skill-router.sh` beside `isPlanOnlyRequest`) — task 004. The route CATALOG entry is
   TWO copies only (`src/index/routeCatalog.js` + byte-identical `route-catalog.mjs`); `skill-router.sh`
   imports the mjs — task 005, together with the manifest entry so `routeCatalog.test.js` never sees a
   default-installed skill that is not routed. Existing unic-decision routing stays the ranker; no new stage.
5. **Host matrix**: prose-only "Create write-scope guard (C94)" section in `docs/HOST_CAPABILITY_MATRIX.md`; no
   table row, no `hostCapabilities.yaml` change, because `hostCapabilityMatrix.test.js` pins 9 capabilities, the
   legend `tested|observed|unknown` ("enforced" is not a legal state) and the `writeScope` truth table.
6. **Release** docs last; 007 also owns `yarn test:artifact` (packageArtifact ceilings can trip).

**Alternatives rejected:** (a) advisor "mode" inside `docs-quality`/`next-step` — user explicitly wants a new
skill. (b) new `settings.json` PreToolUse matcher — duplicate wiring risk, settings-coverage tests; the
existing hook is already in both chains. (c) shell AST parser — overengineering per user. (d) new INDEX
status `queued_future` — touches core state machine/validators. (e) deny-list-only scope (allow unknown) —
fails open on new surfaces; allowlist chosen. (f) one mega task — fails task-budget validator.

**Per-host:** Claude Code enforced; omp enforced via bridge (`apply_patch`→`Edit`); Codex advisory only.

**Grounding notes:** worktrees lack `.cache/index` — executors run `node .claude/ukit/index/refresh-index.mjs`
in their checkout. No lint/typecheck script exists in `package.json`. `template_project/.omp/commands/` does not
exist (omp reads `.claude` commands) — nothing to add there.

## §4 Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| happy | skill ships with frontmatter name+description, phases A-D, counter table | `name: advisor-plan`, description starts "Use when", 4 phase headings |
| happy | manifest `advisor-plan-skill` entry lands with the catalog entry (005) | entry exists; `routeCatalog.test.js` default-skill coverage passes with no new manual exemption |
| happy | guard allows create+`docs/x.md` and `tests/a.test.js` | exit 0 |
| happy | classifier EN/VN positives (advisor, reference, replan) | exact kind per prompt |
| happy | create/fullstack commands contain advisor intake + future-queue rule | regex markers match |
| edge-boundary | guard: `docs/../src/a.js` | exit 2 |
| edge-permission | guard: create + `src/x.js`, `.claude/hooks/a.sh`, root `AGENTS.md`, `skills/*/SKILL.md` | exit 2 each |
| edge-malformed | guard: missing transcript path / nonexistent transcript file | exit 0 silently (empty stdout) |
| edge-boundary | guard: sparse transcript > 32 MiB, `handoff-create` only before the tail window (`known=false`) | exit 0 + exactly one systemMessage line, elapsed < 8000 ms; create entry inside the tail → exit 2 |
| edge-symlink | guard: `docs/link -> src` target | exit 2 |
| edge-ordering | guard: create then later fullstack intent | exit 0 (latest recognized intent wins) |
| edge-permission | guard: create + `template_project/docs/x.md` | exit 2 |
| edge-injection | guard: `tests/x.sh`, `docs/x.js` | exit 2 (runtime extension) |
| edge-duplicate | queue: blueprint without QueueIntent | still folded in (legacy) |
| edge-near-miss | classifier: `advisory lock`, `hang-advisory.sh`, `replan the SQL index` | null |
| edge-unicode | classifier: `tư vấn`/`tu van lap ke hoach` | non-null |
| regression | parity: src classifier == mjs mirror == inline sh | identical outputs on fixture list |
| regression | `routeCatalog` normalized list includes advisor-plan at 12.15, mirrors byte-identical | pass |
| regression | release docs: version 3.4.14 everywhere, repo-only policy absent from template CLAUDE/AGENTS | pass |

## §5 Verification

No lint or typecheck script exists in `package.json` (stated explicitly). Commands:
```bash
yarn test tests/manifest/advisorPlanSkill.test.js
yarn test tests/hooks/createScopeGuard.test.js tests/hooks/c91ModelGuard.test.js tests/consistency/hostCapabilityMatrix.test.js
node ./bin/ukit install >/dev/null && node --test --test-concurrency=1 tests/handoff/cycle4/model-guard-tier.test.mjs
yarn test tests/consistency/handoffCreateQueueing.test.js
yarn test tests/index/advisorIntentRouting.test.js tests/index/routeCatalog.test.js tests/index/taskRouting.test.js
yarn test tests/consistency/advisorReleaseDocs.test.js tests/consistency/advisorStatusDocs.test.js
yarn skill:audit status advisor-plan
yarn test:release-core
yarn test:artifact
yarn docs:render:check
```
`tests/handoff/**` is excluded from vitest, so handoff suites run via `node --test <file>` or `yarn test:handoff`
(never `yarn test <tests/handoff/...>`). The cycle4 suite needs the `ukit install` prefix: its test 14 asserts the
untracked live `.claude/hooks/handoff-model-guard.sh` is byte-identical to the template copy that TASK-C94-002 edits.
`yarn test:release-core` excludes `packageArtifact`; `yarn test:artifact`
covers it (task 007).
Pre-release (orchestrator): `yarn release:verify`, `npm publish --dry-run`.

## §6 Acceptance

- [ ] SPEC FR-001..013 each traced to a task (§2 ledger) — verified by task `Spec references`.
- [ ] `yarn test:release-core` green.
- [ ] Guard spawnSync tests prove deny/allow matrix; Codex cell documented advisory.
- [ ] `yarn test:artifact` green (ceilings minimally raised and recorded if the new files trip them).
- [ ] Conditional on host agent-spawn capability: `yarn skill:audit status advisor-plan` shows RED, GREEN, REFACTOR, trigger 3+/3 should-trigger and 3+ near-miss; otherwise the limitation is recorded verbatim and task 006 is `blocked` with that reason (no fabricated outcomes).
- [ ] Router emits advisor-plan for ≥3 EN + ≥3 VN positives; ≥3 near-misses null.
- [ ] Queue contract tested; fullstack backlog rule present; legacy folding unchanged.
- [ ] Version 3.4.14 consistent; `yarn release:verify` clean (orchestrator publishes).
- [ ] No source/config/hook file edited by any create session in this cycle (git diff of P1/P2 = docs only).

## Planner Report
PLANNER_MODEL: unic-opus

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: renamed queue metadata to HANDOFF.md header (not INDEX status); added release/status test files (`advisorReleaseDocs`, `advisorStatusDocs`) so release docs tasks carry testable deliverables; split 5 oversized tasks into 8 after task-budget-validator flagged target-file/test-case counts; made guard kill switch explicit.
Known gaps: Codex create-scope is advisory only (no host pre-tool hook) — stated, not hidden; `node -e` shell writes are an accepted residual of the conservative regex; trigger-accuracy and GREEN runs need live agents so are executor-performed in 001, not pre-recorded; hooks.jsonl logging is conditional on an existing mechanism.

## Plan Review Log

### Round 1
Reviewer: unic-opus (independent code-reviewer, REVIEW_TARGET_TYPE=plan) — Verdict: **Issues Found** (7 High, 7 Medium). Revised by planner unic-opus; docs only.

| # | Sev | Finding | Resolution |
|---|-----|---------|------------|
| 1 | High | `handoff-implement` is not a recognized intent (`handoff-intent.mjs` knows only create\|fullstack) | Dropped from SPEC FR-006/§9/§10, TASK-002 tests, message and PLAN §4. Ordering test is now create → later fullstack (latest recognized intent wins). Documented as a known limitation (SPEC §10/§14); `handoff-intent.mjs` untouched. |
| 2 | High | `yarn test tests/handoff/cycle4/...` matches nothing (vitest excludes `tests/handoff/**`) | PLAN §5 and TASK-002 use `node --test tests/handoff/cycle4/model-guard-tier.test.mjs` (or `yarn test:handoff`). |
| 3 | High | Route catalog is not inlined in `skill-router.sh` (imports `route-catalog.mjs`) | Catalog is 2 copies (src + template mjs). `skill-router.sh` removed from TASK-005 targets; 004→005 dependency removed; 005 depends only on 001. Waves restructured to 3/3/1/1. SPEC FR-005/§8 corrected. |
| 4 | High | 001's manifest entry fails `routeCatalog.test.js` until the catalog entry lands | Manifest entry moved from TASK-001 to TASK-005 (same task as the catalog entry). No exemption needed. SPEC FR-001/FR-005 updated. |
| 5 | High | `hostCapabilityMatrix.test.js` pins capabilities, legend (`enforced` illegal) and writeScope truth table | Prose-only "Create write-scope guard (C94)" section in `docs/HOST_CAPABILITY_MATRIX.md`; no table row, no `hostCapabilities.yaml` edit, no new state value; the matrix test is in TASK-002's verification. SPEC FR-012 and §14 record the decision. |
| 6 | High | TASK-003 tests 3 and 4 conflicted on the fullstack sweep section | Merged into one assertion block (test 3): the sweep keeps the legacy fold-in sentence and gains the deliberate-future branch; added test 6 (Backlog never counts toward ExitPredicate). |
| 7 | High | TASK-006 unconditional 3+/3 acceptance contradicted its honesty fallback | Acceptance conditional on agent-spawn capability; otherwise limitation recorded verbatim and task `blocked` with reason. PLAN §6 and SPEC §12 aligned. |
| 8 | Med | Wave-rule wording vs 006's shared test file | §2 same-wave paragraph rewritten: 006 shares the skill test file only with 001, an earlier wave via dependency. |
| 9 | Med | SPEC cited nonexistent `docs/research/2026-10-04_advisor-planning.md` | Removed; SPEC §1 cites the real sources (Spec Kit, OpenSpec URLs). |
| 10 | Med | Widened fast-path makes the ≤60 ms claim dishonest | Number dropped. Bash pre-filter before any node work; executor records p50/p95 for three cases; cache only if denied path exceeds the chain budget (SPEC §6, TASK-002 acceptance). |
| 11 | Med | `handoff.createScopeGuard` read path unspecified | Specified: JSON-parse `.ukit/storage/config.json` like the existing `specRequired` toggle; `=== false` disables (SPEC §6, TASK-002). |
| 12 | Med | `packageArtifact` ceilings may trip | TASK-007 owns `yarn test:artifact` (excluded from `test:release-core`); minimal ceiling raise allowed and recorded. PLAN §5/§6 updated. |
| 13 | Med | Claude-vs-omp handoff-planner parity gap (§7 Global Constraints) unrecorded | Decision: deferred to queue as `planner-parity` with reason (agent-markdown change, `payloadDocs.test.js` pins the Claude copy to no §7, unrelated to advisor-plan). Recorded in PLAN §2, SPEC §14 and INDEX Queued. |
| 14 | Med | SPEC §7.1 must deny `template_project/docs/**` for create | `deny-template-payload` row added (anything under `template_project/`); TASK-002 test 2 covers `template_project/docs/x.md`. |

### Round 2 — findings applied without re-review
Reviewer: independent code-reviewer (REVIEW_TARGET_TYPE=plan) — Verdict: **Issues Found** (1 High, 2 Medium, 3 Low, 1 Minor). Review loop cap reached: applied by planner unic-opus without a third review; docs only.

| # | Sev | Finding | Resolution |
|---|-----|---------|------------|
| 1 | High | Bare `node --test tests/handoff/cycle4/model-guard-tier.test.mjs` goes red after 002: its test 14 pins the untracked live hook mirror byte-identical to the template | TASK-002 Verification, PLAN §5 and SPEC §12 now use `node ./bin/ukit install >/dev/null && node --test --test-concurrency=1 tests/handoff/cycle4/model-guard-tier.test.mjs` (or `yarn test:handoff`); TASK-002 states the live mirror must be refreshed by `ukit install` first. |
| 2 | Med | Unbounded `grep -q -m1 handoff-create` over the whole transcript on every Edit/Write/Bash | Pre-filter bounded to the 32 MiB window of `handoff-intent.mjs`: ≤ window → whole-file grep, no hit conclusive; > window → tail-only grep, no hit INCONCLUSIVE → falls through to `transcriptHandoffIntent` → `known=false` → exit 0 + systemMessage. TASK-002 test 4 is now the >32 MiB sparse-fixture case (asserts the systemMessage AND elapsed < 8000 ms; tail hit → exit 2); runtime-ext paths folded into test 2 so the task stays at 8 test cases (validator cap); p50/p95 step kept. SPEC §6/§10/§11, PLAN §3/§4 updated. No new task; wave plan unchanged. |
| 3 | Med | SPEC §11 "skill ship" row listed "manifest entry" (owned by 005, asserted in `routeCatalog.test.js`) | Removed from that row; §12 unchanged. |
| 4 | Low | SPEC G6 said version ships in TASK-C94-005 | Changed to TASK-C94-007. |
| 5 | Low | SPEC §15 dependency line stale; TASK-008 Discussion claimed a shared wave with 005 | §15 lists 004→001; 005→001; 006→001; 008→001,002,004; 007→001,002,003,005,006,008. TASK-008 Discussion now says it runs alone in wave 3. |
| 6 | Low | PLAN §4 said unreadable/unknown transcript → exit 0 + systemMessage, contradicting TASK-002 test 6 / SPEC §10 | PLAN §4 (and §3 item 2): missing/nonexistent transcript → exit 0 silently; only `known=false` adds a systemMessage (new edge-boundary row). |
| 7 | Minor | SPEC §12 named `routeResolverParity` without a path | Now `tests/consistency/routeResolverParity.test.js` (and `tests/consistency/ompDocsSync.test.js`). |
