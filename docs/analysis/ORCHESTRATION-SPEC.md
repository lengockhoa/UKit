# ORCHESTRATION — Behavior Spec (3.4.30 candidate)

Separation of decisions: **permissions** come only from an explicit Handoff command (authoritative); **completion target** from the goal (`goalScope`); **complexity** only changes strategy, never permissions; **domain capabilities** from deterministic signals. No LLM call on any deterministic path.

## 1. Routing
- Pure greeting (EN/VN token allowlist, ≤6 tokens, no command/target) → `informational`, no skills, `playbookId:null, reason:'greeting'`, no index refresh, no decision-shadow spawn. `hi, fix the login bug` is not a greeting; `/ukit:handoff-*` beats `hello`.
- Negated/read-only (`đừng sửa code`, `do not change anything`) → informational, non-mutating.
- Signals stamped on the route summary: `referenceTargets`, `cloneIntent`, `sqlIntent`, `reuseFirst`, `goalScope:'run-all'`. `run-all` never changes execution mode/permissions (`run task 3`, `implement TASK-003` never match).
## 2. Playbooks
Selected by `playbook-registry` table + discriminators. Reference/clone/reuse → `feature-implementation`; SQL schema change → `migration`; defects → `bug-fix`. `ledger.playbookTrace {playbookId, reason, loaded, requiredSteps, stepsDone[{id,at,evidence}], stepsSkipped[{id,justification}], outputs, verification}`; simple/trivial tasks auto-skip non-essential pre-work with `proportionate: simple task`. bug-fix hard gate unchanged; others advisory at Stop only after a write with missing steps. Evidence from another session is ignored.
## 3. Source discovery
`query-index --symbol <name>`: exact(100) > normalized(90) > token/compact subsequence(70/65) > Damerau ≤2 (len≥6). Candidates are never auto-substituted: `needsConfirmation` on fuzzy-only or >1 candidate within margin 5. Global symbols (`window.X`, `globalProperties.$X`, `Vue.prototype.$X`, `app.provide/component`, `methods:{}`) indexed. Impact: a caller needs proof (import edge / `.sql` reference / changed global symbol); name-only matches are reported as `unverifiedImpact`; `truncated` counts exposed. Index build failure → bounded source search (`source: fallback-search`, rg else bounded walk), exit 0; deleted-file entries dropped. Dynamic references are never claimed exhaustive.
## 4. SQL
Symbols: tables, views, functions, procedures, columns (CREATE TABLE + view `AS alias`) with parent+schema; references (FROM/JOIN/EXEC/calls) so dependents surface. Same name in different schemas stays distinct. DB metadata only via already-authorized read-only queries; otherwise conclusions are source-only. No DDL/data change during discovery.
## 5. Reference / clone / reuse
Playbook sections: Reference reuse (reference defines the done predicate, each reference mapped to its aspect, source unchanged), Reuse-first (candidate must be confirmed by signature+behavior in source), Clone (discover layers, list identical/rename/reuse/adapt, unique identifiers).
## 6. Goal vs cycle
`deriveGoalStatus` → RUNNING | PAUSED | BLOCKED | COMPLETED. COMPLETED only when: cursor `done`, no unresolved in-scope task (current snapshot, incl. review repairs/new tasks), no running agent/claim, dependencies consistent, verification evidence present. Absent evidence is unmet, never COMPLETED. `done` without ExitPredicate defaults to `all(index:all-done)` (legacy release kept when no INDEX.md). New predicate terms `agents:none-running`, `verify:pass`. No-progress: task-snapshot hash in stall signature + `maxAttemptsPerFailure` (default 2). Quota/rate-limit signature → release + `Paused: yes`, never COMPLETED (`stream_disconnected` excluded). Per-task claim (owner, heartbeat, TTL 15 min) prevents duplicate execution on resume. `handoff-create` + run-all stays planning-only.
## 7. Performance constraints
Greeting route ≈ 5 ms vs ≈ 56 ms for a task prompt (same run). No new model calls. Index cold build 446 ms / 1972 files (baseline 1155 ms, run-variance); warm queries 1.5–33 ms.
