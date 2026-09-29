# Handoff Task Index

<!--
Status values: ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C91 — active — fix confirmed bug-sweep findings (C90 report + C91 addendum); C89/C88 archived (all done)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-C88-001 | hillclimb sub-playbook (performance) | - | S | done | C88E001 | devin/swe-2 | archive/cycle-88/TASK-C88-001.md |
|TASK-C88-002 | babysit sub-playbook (release) | - | S | done | C88E002 | devin/swe-2 | archive/cycle-88/TASK-C88-002.md |
|TASK-C88-003 | shipping sub-playbook (release) | - | S | done | C88E003 | devin/swe-2 | archive/cycle-88/TASK-C88-003.md |
|TASK-C88-004 | orchestrate sub-playbook (autonomous-run) | - | S | done | C88E004 | devin/swe-2 | archive/cycle-88/TASK-C88-004.md |
|TASK-C88-005 | autopilot-full sub-playbook (release) | - | S | done | C88E005 | devin/swe-2 | archive/cycle-88/TASK-C88-005.md |
|TASK-C88-006 | autopilot-stack sub-playbook (release) | - | S | done | C88E006 | devin/swe-2 | archive/cycle-88/TASK-C88-006.md |
|TASK-C88-007 | worktree-cleanup playbook + gated sweep script | - | M | done | C88E007 | devin/swe-2 | archive/cycle-88/TASK-C88-007.md |
|TASK-C88-008 | open-pr playbook + seeds/registry-map/dispatch | - | L | done | C88E008 | devin/swe-2 | archive/cycle-88/TASK-C88-008.md |
|TASK-C89-001 | baseline + owner/capability freeze (SO-001) | C89E001 | M | done | - | devin/swe-2 | archive/cycle-89/TASK-C89-001.md |
|TASK-C89-002 | token + child-run provenance telemetry (SO-002) | C89E002 | M | done | - | devin/swe-2 | archive/cycle-89/TASK-C89-002.md |
|TASK-C89-003 | task contract + bounded result refs (SO-003) | - | L | done | C89E003 | devin/swe-2 | archive/cycle-89/TASK-C89-003.md |
|TASK-C89-004 | host capability matrix + safe disclosure (SO-004) | - | M | done | C89E004 | devin/swe-2 | archive/cycle-89/TASK-C89-004.md |
|TASK-C89-005 | typed delegation advice in shadow (SO-005) | - | M | done | C89E005 | devin/swe-2 | archive/cycle-89/TASK-C89-005.md |
|TASK-C89-006 | context manifest + isolated/curated modes (SO-006) | - | L | done | C89E006 | devin/swe-2 | archive/cycle-89/TASK-C89-006.md |
|TASK-C89-007 | golden eval + rollout verdict (SO-007) | - | L | done | C89E007 | devin/swe-2 | archive/cycle-89/TASK-C89-007.md |
|TASK-C89-008 | stop-gate write-evidence demand on advisory/no-change turns (hotfix) | - | M | done | devin/swe-2 | devin/swe-2 | archive/cycle-89/TASK-C89-008.md |
|TASK-C91-001 | deny-gate input hardening (block-dangerous, hook-input, safe-patch) | - | M | pending_review | Exec-C91-001 | - | tasks/TASK-C91-001.md |
|TASK-C91-002 | auto-allow-bash wrapper + basename denylist | - | M | pending_review | Exec-C91-002 | - | tasks/TASK-C91-002.md |
|TASK-C91-003 | sensitive-data-guard quote-splice bypass | - | M | pending_review | Exec-C91-003 | - | tasks/TASK-C91-003.md |
|TASK-C91-004 | handoff-model-guard: Cxx task ids + non-forgeable override | - | M | pending_review | Exec-C91-004 | - | tasks/TASK-C91-004.md |
|TASK-C91-005 | compact-pressure sessionless bucket + reset gate + sync-IO hooks | - | M | pending_review | Exec-C91-005 | - | tasks/TASK-C91-005.md |
|TASK-C91-006 | runtime mirror hardening (compression/token-utils/freshness/telemetry) | - | M | pending_review | Exec-C91-006 | - | tasks/TASK-C91-006.md |
|TASK-C91-007 | index git hooks: worktree dir, deadline, atomic writes | - | M | pending_review | Exec-C91-007 | - | tasks/TASK-C91-007.md |
|TASK-C91-008 | memory data-loss: migrate marker, promote read-err, store lock | - | M | pending_review | Exec-C91-008 | - | tasks/TASK-C91-008.md |
|TASK-C91-009 | learning lane: ratchet, apply-mode, denied-target, tmp entropy | - | M | pending_review | - | - | tasks/TASK-C91-009.md |
|TASK-C91-010 | agentRuntime: journal-fail spawn gate + opId traversal | - | M | pending_review | - | - | tasks/TASK-C91-010.md |
|TASK-C91-011 | decision client + unic-decision: body deadline, retry budget | - | M | pending_review | - | - | tasks/TASK-C91-011.md |
|TASK-C91-012 | install/update/uninstall data-loss fixes | - | L | pending_review | - | - | tasks/TASK-C91-012.md |
|TASK-C91-013 | doctor robustness: corrupt-config crash + WORKLOG off-by-one | - | S | pending_review | - | - | tasks/TASK-C91-013.md |
|TASK-C91-014 | telemetry ingest lock + export traversal + progress-guard | - | M | pending_review | - | - | tasks/TASK-C91-014.md |
|TASK-C91-015 | observability emit: case denylist, atomic state, stdin cap | - | M | changes_requested | - | unic/bao-opus | tasks/TASK-C91-015.md |
|TASK-C91-016 | worktree tooling: prune, cwd identity, worktree index | - | M | pending_review | - | - | tasks/TASK-C91-016.md |
|TASK-C91-017 | review/verdict chain fail-closed + verify-context autonomy | - | M | pending_review | - | - | tasks/TASK-C91-017.md |
|TASK-C91-018 | spec/settings guards: reset-auto-permissions, stale-spec, registry | - | M | pending_review | - | - | tasks/TASK-C91-018.md |
|TASK-C91-019 | index src robustness: null filePath, edge endpoints, cache key | - | S | pending_review | - | - | tasks/TASK-C91-019.md |
|TASK-C91-020 | index CLI mirrors: C80 await-guard backport + flag parse | - | M | pending_review | - | - | tasks/TASK-C91-020.md |
|TASK-C91-021 | decision-plane CLIs: sidecar proto-pollution, gateway host | - | M | pending_review | - | - | tasks/TASK-C91-021.md |
|TASK-C91-022 | routing: api/ floor, fastPath veto, probe cache, skill:audit | - | M | pending_review | - | - | tasks/TASK-C91-022.md |
|TASK-C91-023 | runtime CLIs: journal-drain race, reinject sessionId, ledger lock | - | M | pending_review | - | - | tasks/TASK-C91-023.md |
|TASK-C91-024 | diffPlan/uninstall/applyPlan data-loss fixes | - | M | pending_review | - | - | tasks/TASK-C91-024.md |
|TASK-C91-025 | diagnostics tmp entropy + progress-guard future ts | - | S | pending_review | - | - | tasks/TASK-C91-025.md |
|TASK-C91-026 | vm bare-exit + thumbnail --cols clamp | - | S | pending_review | - | - | tasks/TASK-C91-026.md |
|TASK-C92-001 | agentRuntime supervisor: pgid kill target, spawn race | - | M | approved_minor | - | unic/bao-opus | tasks/TASK-C92-001.md |
|TASK-C92-002 | install pipeline data loss: adapter-deselect prune + repair | - | L | approved | - | unic/bao-opus | tasks/TASK-C92-002.md |
|TASK-C92-003 | compact advisory never fires: threshold clamp | - | M | approved | - | unic/bao-opus | tasks/TASK-C92-003.md |
|TASK-C92-004 | codeintel freshness: non-git manifest cap | - | M | pending_review | - | - | tasks/TASK-C92-004.md |
|TASK-C92-005 | codeintel compiler: unguarded out-of-tree reads | - | M | pending_review | - | - | tasks/TASK-C92-005.md |
|TASK-C92-006 | codeintel retrieval: path gate disabled by half-stale index | - | L | approved_minor | unic/bao-opus | 2026-09-29 | tasks/TASK-C92-006.md |
|TASK-C92-007 | index artifact integrity: one-sided build lock | - | M | pending_review | - | - | tasks/TASK-C92-007.md |
|TASK-C92-008 | fix-loop escalation fails open: persisted report | - | M | pending_review | - | - | tasks/TASK-C92-008.md |
|TASK-C92-009 | worktree sweep: stalled git status aborts sweep | - | M | pending_review | - | - | tasks/TASK-C92-009.md |
|TASK-C92-010 | read-only commands mint project identity | - | M | pending_review | - | - | tasks/TASK-C92-010.md |
|TASK-C92-011 | Safe Patch post-edit gate diffs against new file | - | M | pending_review | - | - | tasks/TASK-C92-011.md |
|TASK-C92-012 | telemetry durability: corrupt history.json | - | M | pending_review | - | - | tasks/TASK-C92-012.md |
|TASK-C92-013 | ukit code: --flag=value silently re-parsed | - | M | pending_review | ExecC92013 | - | tasks/TASK-C92-013.md |

## Queued (next cycle)

- C92 sweep complete — REPORT-C92 filed, 13 fix tasks folded into this cycle (2026-09-28).
- SO-008 adaptive budgets/model routing + SO-009 prompt-cache/fork/semantic
  experiments — deferred; open only after TASK-C89-007 supplies evidence.
- Measure roadmap GO criteria on live usage.

Updated: 2026-09-29 (C91+C92 — all 39 tasks executed PASS; review phase next. C92-013 still in flight).

