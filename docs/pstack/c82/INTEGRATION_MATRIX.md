# C82 INTEGRATION_MATRIX — playbook × engine × runtime-edge integration matrix

Cycle: C83 wave 5 / TASK-011 · Base: `main` @ `456b037b` · Written 2026-09-27.
Docs-only deliverable: nothing below is an implementation claim about future behavior;
`TO BUILD` cells name the `BL-` entry in `UKIT_PLAYBOOK_TASKS.md` that would build it.

Abbreviations: `GTA` = GROUND_TRUTH_AUDIT.md, `CENSUS` = PSTACK_PLAYBOOK_CENSUS.md
(corpus line cites are `docs/pstack/uKit_pstack_Master_v6.md` §551), `DRAFTS` =
UKIT_PLAYBOOK_DRAFTS.md, `ARCH` = UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md, `BL-xxx` =
UKIT_PLAYBOOK_TASKS.md. Engines: `CC` = Claude Code, `omp` = Oh My Pi, `CX` = Codex.

## Status Enum

Exactly six values; every matrix row carries one in the `status` column:

- `PROVEN LIVE` — the full chain (route → load → execute → verify → ledger) was
  observed running in production on that engine, with the runtime trace/evidence cell
  naming where. GTA `running-real` with an observed trace is the evidence floor.
- `SOURCE ONLY` — the playbook content exists (shipped file or file-ready draft in
  DRAFTS) but no production route selects it and nothing installs it yet.
- `CONFIG ONLY` — only a manifest/config/flag entry exists; no code path consumes it.
- `SHADOW` — a real, reachable code path can load/route the playbook (e.g. the
  instruction-mediated `route-task.mjs` workflowPolicy resolution or `ukit playbook
  show`), but it is not exercised on the automatic production path and no end-to-end
  recipe run is recorded.
- `UNSUPPORTED` — the engine lacks the surface the playbook's enforcement edge needs
  (e.g. Codex has no PreToolUse/Stop hook surface).
- `INCONCLUSIVE` — evidence exists but is insufficient to place the cell on either
  side; the cell states what would resolve it (never a guessed capability).

GTA-vocabulary mapping used in the runtime-edge table: `running-real` → `PROVEN LIVE`,
`coded-not-wired` → `SOURCE ONLY`, `config-only` → `CONFIG ONLY`, `docs-only` /
absent-surface → `UNSUPPORTED`, `unverified`/`partial` → `INCONCLUSIVE`.

## Matrix

Fixed columns (SPEC FR-012), one row per playbook × engine — 15 playbooks × 3 engines
= 45 rows. No engine cell is left blank; cells state `UNSUPPORTED`/`INCONCLUSIVE`
where honest. Per-engine shorthand used inside cells: **CC caller** =
`template_project/.claude/settings.json` hook chains → `skill-router.sh`;
**omp caller** = `template_project/.omp/hooks/pre/ukit-bridge.js` `before_agent_start`/
`tool_call` (:39-72) → same scripts; **CX caller** = `template_project/.codex/README.md:59`
instruction → `node .codex/ukit/index/route-task.mjs` (instruction-mediated only).

| playbook_id | source path | manifest/install item | installed path | registry/route key | trigger example | lane IDs | consumer/caller | engine capability/fallback | runtime trace/evidence | verification command | status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| small-feature | `no-source` — owner-mandated (CENSUS §Work-Group Coverage); draft `DRAFTS §small-feature` | TO BUILD: `user-playbook-*` item in `manifests/platform.user.yaml` (BL-009, BL-010) | `~/.ukit/playbooks/small-feature.md` (new); seed `template_user/playbooks/small-feature.md` (new) | TO BUILD: `playbookId=small-feature` + `fastPath=small-feature` emission (BL-009, BL-010) | "create a search-list component" | local-fix, local-build | CC caller `settings.json` → `skill-router.sh`; load step TO BUILD | CC: full hook surface (GTA `hostCapabilities.yaml:10-19` all `tested`) | route-audit + exec-ledger live (GTA §2/§4); no `playbookId` field emitted today | `node bin/ukit playbook show small-feature` (post-BL-009); fixture → wired slice + surface-observation receipt (BL-010) | SOURCE ONLY |
| small-feature | `no-source`; `DRAFTS §small-feature` | TO BUILD: same manifest item (BL-010) | `~/.ukit/playbooks/small-feature.md` (new) | TO BUILD: same emission via bridge path (BL-009, BL-010) | "create a search-list component" | local-fix, local-build | omp caller `ukit-bridge.js` → `skill-router.sh` | omp: bridge parity, `hostCapabilities.yaml:30-39` tested | same ledger + `UKIT_HARNESS=omp` stamp (bridge :37); no `playbookId` today | same as CC row; receipts stamped `UKIT_HARNESS=omp` | SOURCE ONLY |
| small-feature | `no-source`; `DRAFTS §small-feature` | TO BUILD: same manifest item (BL-010) | `~/.ukit/playbooks/small-feature.md` (new) | TO BUILD (BL-009); emission only if route-task invoked | "create a search-list component" | local-fix, local-build | CX caller `.codex/README.md:59` → `route-task.mjs` (instruction-mediated) | CX: no hook surface (`engineConformance.yaml:19,25`); enforcement UNSUPPORTED — ceiling is advisory `SHADOW` per BL-008 | ledger rows only when route-task runs (`recordLedgerEvent` route-task.mjs:2257); no PostToolUse receipts | `node .codex/ukit/index/route-task.mjs "create …"` → advisory read of playbook file; `enforcement: advisory` receipt (BL-008) | SOURCE ONLY |
| feature-implementation | `PB-U07` merge (corpus 15124–15144); `DRAFTS §feature-implementation`; shipped `template_user/playbooks/issue-implementation.md` | `user-playbook-issue` (`manifests/platform.user.yaml:55-58`); successor item TO BUILD (BL-020) | `~/.ukit/playbooks/issue-implementation.md` (installed predecessor); `feature-implementation.md` (new, BL-020) | `workflowPolicy=issue-implementation` via `WORKFLOW_POLICY_BY_MODE` `{local-build,shared-edit,map-impact}` (`src/index/taskRouting.js:61-63`); `playbookId=feature-implementation` TO BUILD (BL-020) | "implement OAuth login flow" | local-build, shared-edit, map-impact | `route-task.mjs` instruction path resolves policy body into route summary (taskRouting.js:774-776); hook router does not | CC: hook surface tested; playbook resolved only on instruction path | `resolvePlaybook` reachable (taskRouting.js:776); no recorded end-to-end recipe run — wiring exists, execution unexercised | `node .claude/ukit/index/route-task.mjs "implement …"` → route summary carries policy body; predicate evidence post-BL-020 | SHADOW |
| feature-implementation | as above | as above | as above | as above | "implement OAuth login flow" | local-build, shared-edit, map-impact | omp bridge → same `route-task.mjs` instruction path | omp: bridge parity tested | same instruction-path reachability; `UKIT_HARNESS=omp` receipts | same as CC row | SHADOW |
| feature-implementation | as above | as above | as above | as above | "implement OAuth login flow" | local-build, shared-edit, map-impact | CX `.codex/README.md:59` → `route-task.mjs` | CX: instruction path works when invoked; enforcement UNSUPPORTED (no hooks); advisory ceiling per BL-008 | emission exists only per invocation; no automatic route | `node .codex/ukit/index/route-task.mjs "implement …"` → policy body in output (advisory) | SHADOW |
| bug-fix | `PB-U02` merge (corpus 14968–14990); shipped `template_user/playbooks/bug-fix.md` | `user-playbook-bugfix` (`manifests/platform.user.yaml:33-36`) | `~/.ukit/playbooks/bug-fix.md` (installed) | `workflowPolicy=bug-fix` via `WORKFLOW_POLICY_BY_MODE` `{find-cause}` (`taskRouting.js:60`); `playbookId=bug-fix` emission TO BUILD (BL-009, BL-011) | "fix the Save button" | find-cause | `route-task.mjs` resolves policy on `find-cause` routes; hook router never selects it | CC: hook surface tested; auto-route TO BUILD | `resolvePlaybook` reachable via instruction path; no recorded repro→fix→re-verify recipe run | `node bin/ukit playbook show bug-fix`; fixture "fix X" → repro-before/after receipts + named root cause in exec-ledger (BL-011) | SHADOW |
| bug-fix | as above | as above | as above | as above | "fix the Save button" | find-cause | omp bridge → same instruction path | omp: tested | same; `UKIT_HARNESS=omp` | same as CC row | SHADOW |
| bug-fix | as above | as above | as above | as above | "fix the Save button" | find-cause | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated emissions only | `node .codex/ukit/index/route-task.mjs "fix …"` → advisory | SHADOW |
| investigation | `PB-U01` adopt (corpus 14937–14966); `DRAFTS §investigation` | TO BUILD: manifest item (BL-012) | `~/.ukit/playbooks/investigation.md` (new); seed `template_user/playbooks/investigation.md` (new) | TO BUILD: `playbookId=investigation` (BL-012) | "how does routing pick a lane" | find-cause, map-impact | CC caller; load step TO BUILD | CC: read-only group — cheapest wiring; hooks tested | no `playbookId` today; ledger live | fixture "how does X" → cited `path:symbol` answer, `git status` clean (BL-012) | SOURCE ONLY |
| investigation | as above | as above | as above | as above | "how does routing pick a lane" | find-cause, map-impact | omp caller | omp: tested | same | same as CC row | SOURCE ONLY |
| investigation | as above | as above | as above | as above | "how does routing pick a lane" | find-cause, map-impact | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated only | `node .codex/ukit/index/route-task.mjs "how does …"` → advisory | SOURCE ONLY |
| refactor | `PB-U08` adopt (corpus 15147–15172); `DRAFTS §refactor` | TO BUILD: manifest item (BL-021) | `~/.ukit/playbooks/refactor.md` (new); seed `template_user/playbooks/refactor.md` (new) | TO BUILD: `playbookId=refactor` (BL-021) | "extract/rename X" | shared-edit, map-impact | CC caller; load TO BUILD | CC: tested | no `playbookId` today | fixture → pin green before+after + zero legacy callers (BL-021) | SOURCE ONLY |
| refactor | as above | as above | as above | as above | "extract/rename X" | shared-edit, map-impact | omp caller | omp: tested | same | same | SOURCE ONLY |
| refactor | as above | as above | as above | as above | "extract/rename X" | shared-edit, map-impact | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated only | `route-task.mjs` advisory read | SOURCE ONLY |
| performance | `PB-U03` adopt (corpus 14993–15016); PB-U04 hillclimb defer (CENSUS); `DRAFTS §performance` | TO BUILD: manifest item (BL-022) | `~/.ukit/playbooks/performance.md` (new); seed `template_user/playbooks/performance.md` (new) | TO BUILD: `playbookId=performance` (BL-022) | "the list page is slow" | local-build, find-cause | CC caller; load TO BUILD | CC: tested | no `playbookId` today | seeded perf fixture → before/after numbers + commands in ledger (BL-022) | SOURCE ONLY |
| performance | as above | as above | as above | as above | "the list page is slow" | local-build, find-cause | omp caller | omp: tested | same | same | SOURCE ONLY |
| performance | as above | as above | as above | as above | "the list page is slow" | local-build, find-cause | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated only | `route-task.mjs` advisory read | SOURCE ONLY |
| runtime-forensics | `PB-U05` adopt (15058–15088) + `PB-U06` merge (15091–15122) input-branch; `DRAFTS §runtime-forensics` | TO BUILD: manifest item (BL-023) | `~/.ukit/playbooks/runtime-forensics.md` (new); seed `template_user/playbooks/runtime-forensics.md` (new) | TO BUILD: `playbookId=runtime-forensics` (BL-023); registered fix-loop escalation destination (BL-018) | "app hangs after ~10 min"; dropped `.cpuprofile` | find-cause | CC caller; load TO BUILD | CC: tested; instrumentation via `sample`/`node --inspect` | no `playbookId` today | live/captured fixture → named mechanism + capture artifacts (BL-023) | SOURCE ONLY |
| runtime-forensics | as above | as above | as above | as above | "app hangs after ~10 min" | find-cause | omp caller | omp: tested | same | same | SOURCE ONLY |
| runtime-forensics | as above | as above | as above | as above | "app hangs after ~10 min" | find-cause | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated only | `route-task.mjs` advisory read | SOURCE ONLY |
| architecture-decision | `no-source` (PB-U09 adjacent only — the decision *tool*); `DRAFTS §architecture-decision` | TO BUILD: manifest item (BL-028) | `~/.ukit/playbooks/architecture-decision.md` (new); seed `template_user/playbooks/architecture-decision.md` (new) | TO BUILD: `playbookId=architecture-decision` (BL-028) | "should we use A or B" | map-impact, shared-edit | CC caller; load TO BUILD | CC: tested | no `playbookId` today | decision fixture → recorded decision + alternatives + falsifiable rationale (BL-028) | SOURCE ONLY |
| architecture-decision | as above | as above | as above | as above | "should we use A or B" | map-impact, shared-edit | omp caller | omp: tested | same | same | SOURCE ONLY |
| architecture-decision | as above | as above | as above | as above | "should we use A or B" | map-impact, shared-edit | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated only | `route-task.mjs` advisory read | SOURCE ONLY |
| prototype | `PB-U09` adopt (corpus 15175–15199); `DRAFTS §prototype` | TO BUILD: manifest item (BL-009) | `~/.ukit/playbooks/prototype.md` (new); seed `template_user/playbooks/prototype.md` (new) | TO BUILD: `playbookId=prototype` (BL-009; **no dedicated BL for this group — flagged gap**, see Notes) | "spike whether X works" | local-build | CC caller; load TO BUILD | CC: tested | no `playbookId` today | spike fixture → artifact + verdict + disposable/promoted flag | SOURCE ONLY |
| prototype | as above | as above | as above | as above | "spike whether X works" | local-build | omp caller | omp: tested | same | same | SOURCE ONLY |
| prototype | as above | as above | as above | as above | "spike whether X works" | local-build | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated only | `route-task.mjs` advisory read | SOURCE ONLY |
| migration | `no-source` (PB-U08 discipline adjacent); `DRAFTS §migration` | TO BUILD: manifest item (BL-029) | `~/.ukit/playbooks/migration.md` (new); seed `template_user/playbooks/migration.md` (new) | TO BUILD: `playbookId=migration` (BL-029) | "move data to the new schema" | shared-edit, map-impact | CC caller; load TO BUILD | CC: tested | no `playbookId` today | fixture → target-verify + rollback receipts (BL-029) | SOURCE ONLY |
| migration | as above | as above | as above | as above | "move data to the new schema" | shared-edit, map-impact | omp caller | omp: tested | same | same | SOURCE ONLY |
| migration | as above | as above | as above | as above | "move data to the new schema" | shared-edit, map-impact | CX instruction path | CX: advisory ceiling (BL-008); enforcement UNSUPPORTED | invocation-gated only | `route-task.mjs` advisory read | SOURCE ONLY |
| verification | `PB-U10` merge (corpus 15202–15230, visual channel); core owner-side (review policy); `DRAFTS §verification` | TO BUILD: manifest item (BL-025) | `~/.ukit/playbooks/verification.md` (new); seed `template_user/playbooks/verification.md` (new) | TO BUILD: `playbookId=verification` (BL-025) | "verify the fix holds"; visual parity ask | review-release, local-fix | CC caller; verification-map consumer TO BUILD (BL-014) | CC: `verification-guard.sh` + `stop-coordinator.mjs` running-real | guard+gate live; per-playbook recipe lookup absent (GAP M04) | fixture → verbatim check output + recorded pass/fail/inconclusive verdict (BL-025) | SOURCE ONLY |
| verification | as above | as above | as above | as above | "verify the fix holds" | review-release, local-fix | omp caller → same guard/gate | omp: bridge `tool_call.Bash` → `verification-guard.sh` tested | same | same | SOURCE ONLY |
| verification | as above | as above | as above | as above | "verify the fix holds" | review-release, local-fix | CX instruction path | CX: no PreToolUse/Stop — guard+gate edges UNSUPPORTED; advisory text only (BL-008) | none — `enforcement: advisory` receipt planned | advisory verdict text; honest `Inconclusive` where check can't run | SOURCE ONLY |
| skill-evaluation | `PB-U11` adopt (15233–15259, authoring) + `PB-U12` adopt (15262–15292, measurement); `DRAFTS §skill-evaluation` | TO BUILD: manifest item (BL-026) | `~/.ukit/playbooks/skill-evaluation.md` (new); seed `template_user/playbooks/skill-evaluation.md` (new) | TO BUILD: `playbookId=skill-evaluation` (BL-026) | "make this a skill"; "did this change help" | local-build, review-release | CC caller; measurement spine = `yarn skill:audit` (`src/skill/auditSkill.js`) + fixture harness TO BUILD | CC: tested; audit lane engine-agnostic | `audit-skill.mjs` running-real (GTA §Skill audit); playbook unselected | audit output / fixture IDs + scores recorded (BL-026) | SOURCE ONLY |
| skill-evaluation | as above | as above | as above | as above | "make this a skill" | local-build, review-release | omp caller | omp: tested | same | same | SOURCE ONLY |
| skill-evaluation | as above | as above | as above | as above | "make this a skill" | local-build, review-release | CX instruction path; `yarn skill:audit` maintainer lane works engine-agnostically | CX: maintainer lane real; session advisory only | audit lane live; playbook advisory | `yarn skill:audit` + advisory playbook read | SOURCE ONLY |
| session-pickup | `PB-U19` adopt (15469–15497) + `PB-U20` merge (15500–15520, suspend half); `DRAFTS §session-pickup` | TO BUILD: manifest item (BL-024) | `~/.ukit/playbooks/session-pickup.md` (new); seed `template_user/playbooks/session-pickup.md` (new) | TO BUILD: `playbookId=session-pickup` (BL-024); resumable machinery `resumable-run.mjs` + `reinject-context.mjs` running-real | "làm tiếp" | local-fix, local-build | CC caller; consume resumable records (emit only inside route-task — GTA §Resumable) | CC: PreCompact reinject live | resumable emit is instruction-path-gated; reinject running-real | resume fixture → state-verify vs worktree, no re-done steps (BL-024) | SOURCE ONLY |
| session-pickup | as above | as above | as above | as above | "làm tiếp" | local-fix, local-build | omp caller; `session.compacting` bridge path (:65) | omp: tested | same instruction-path gate for emit | same | SOURCE ONLY |
| session-pickup | as above | as above | as above | as above | "làm tiếp" | local-fix, local-build | CX instruction path — BL-024 is *the* Codex resumable-coverage fix (GAP M07a) | CX: no auto-reinject surface; instruction-mediated resume is the designed fallback | emit only if route-task ran; no session-end hook | `route-task.mjs` advisory resume; resumable record consumed by instruction | SOURCE ONLY |
| autonomous-run | `PB-U15` adopt (15357–15380) + `PB-U21` merge (15523–15545, phase = checkpoint); `DRAFTS §autonomous-run` | TO BUILD: manifest item (BL-027) | `~/.ukit/playbooks/autonomous-run.md` (new); seed `template_user/playbooks/autonomous-run.md` (new) | TO BUILD: `playbookId=autonomous-run` (BL-027); handoff pipeline is running-real chassis (GTA §11); Agent-VM live lane TO BUILD (BL-031) | "finish this backlog" | shared-edit, map-impact | CC caller; `stop-coordinator.mjs` single stop authority; vm shadow via self-improve | CC: handoff pipeline running-real (this run is evidence) | doc pipeline live; `agentRuntime/*` live caller absent (`coded-not-wired`, GTA §10) | bounded-goal fixture → finish verified or escape hatch + named blocker (BL-027) | SOURCE ONLY |
| autonomous-run | as above | as above | as above | as above | "finish this backlog" | shared-edit, map-impact | omp caller; bridge session events drive same stop lane | omp: handoff parity via bridge observed | same chassis; vm live absent | same | SOURCE ONLY |
| autonomous-run | as above | as above | as above | as above | "finish this backlog" | shared-edit, map-impact | CX instruction path; task files readable, enforcement absent | CX: handoff docs-only (GTA §11); enforcement UNSUPPORTED | task files consumable; no gate | advisory resume of task files; `enforcement: advisory` | SOURCE ONLY |
| release | `no-source` PB cluster deferred — PB-U13/14/17/18/23 `defer` (unblock design BL-032); maintainer lane reuse (GAP M08); `DRAFTS §release` | TO BUILD: manifest item (BL-030) | `~/.ukit/playbooks/release.md` (new); seed `template_user/playbooks/release.md` (new) | TO BUILD: `playbookId=release` routed `direct` — must NOT trigger handoff-fullstack (BL-030) | "publish 3.3.4" | review-release | CC caller; chain = `scripts/release/verify-release.mjs` + push/tag/gh/npm probes | CC: ship chain running-real maintainer lane (GTA M08 `reuse`) | verify-release machinery exists and runs; playbook file absent | 3 version probes equal (`npm view`/`gh release list`/`git tag`) else "not shipped" verbatim (BL-030) | SOURCE ONLY |
| release | as above | as above | as above | as above | "publish 3.3.4" | review-release | omp caller | omp: maintainer lane engine-agnostic | same machinery | same | SOURCE ONLY |
| release | as above | as above | as above | as above | "publish 3.3.4" | review-release | CX instruction path; `gh`/git over Bash fallback contract TO BUILD (BL-032) | CX: maintainer lane works; session advisory; deferred-cluster steps gated on BL-032 contract | release scripts runnable via Bash; playbook advisory | probes via Bash; advisory playbook read | SOURCE ONLY |

### Cross-cutting runtime edges (not per-playbook)

These are the shared edges every row above depends on; the per-engine `capability` and
`trace` cells compress to these statuses. One row per edge × engine.

| runtime edge | engine | path | status | evidence / gap | build entry |
|---|---|---|---|---|---|
| install/adapter | CC | `src/cli/adapters.js:1-58`, `manifests/platform.full.yaml`, `src/core/runInstallPipeline.js:483` + `manifests/platform.user.yaml` user pass | PROVEN LIVE | GTA §1 `running-real`; installed `.claude/` + `~/.ukit/` observed | playbook items: BL-009 + per-group BLs |
| install/adapter | omp | same + `multi-omp-*` manifest items | PROVEN LIVE | GTA §1 `running-real` | same |
| install/adapter | CX | same + `.codex/{skills,ukit,agents}` symlinks (`platform.full.yaml:2031-2094`, `adapters.js:3-21`) | PROVEN LIVE | GTA §1 `running-real` at install layer | same |
| hook bus | CC | `template_project/.claude/settings.json:60-180`, `hook-chain-runner.mjs` | PROVEN LIVE | 7 events × chains observed (GTA §3) | — |
| hook bus | omp | `.omp/hooks/pre/ukit-bridge.js` `HOOK_EVENT_MAP` :39-72, :1151 | PROVEN LIVE | pi.on × 7 mapped to same scripts | — |
| hook bus | CX | hook scripts ship under `.codex/ukit` symlink, nothing invokes them | UNSUPPORTED | `hostCapabilities.yaml:23` hooks `unknown`, `engineConformance.yaml:19` degraded | BL-008 advisory contract |
| route (auto path) | CC | `.claude/hooks/skill-router.sh` (UserPromptSubmit + PreToolUse, `settings.json:77,130`) | PROVEN LIVE | route-audit writes `:137,:2810`; **no `playbookId`/`rigor`/`fastPath` fields** | BL-006 shared resolver + BL-009 emission |
| route (auto path) | omp | `ukit-bridge.js` `before_agent_start`/`tool_call` → `skill-router.sh` | PROVEN LIVE | same router, same field gap | BL-006 + BL-009 |
| route (auto path) | CX | none — no prompt hook | UNSUPPORTED | `hostCapabilities.yaml:23`; `engineConformance.yaml:12` `routeParity: shared-mirror` claim is stale for auto path (GTA §CX findings) | BL-008 instruction fallback |
| route (helper) | CC | `route-task.mjs` emission schema :80-123 | SHADOW | instruction-mediated (`AGENTS.md:61`); hook router never calls it (`grep -c route-task skill-router.sh` → 0) | BL-006 merges paths |
| route (helper) | omp | same file via instructions | SHADOW | same | BL-006 |
| route (helper) | CX | `.codex/ukit/index/route-task.mjs` via `.codex/README.md:59` | SHADOW | instruction-mediated; the *only* route path on CX | BL-006 + BL-008 |
| playbook registry/read | CC | `src/core/userPlaybooks.js` resolve order project `.ukit/playbooks` > `~/.ukit/playbooks` > builtin | SHADOW | loader + `ukit playbook list|show` running-real; no router caller (GTA §12, gap #4); `resolvePlaybook` reached only via route-task `WORKFLOW_POLICY_BY_MODE` | BL-009 registry + emission |
| playbook registry/read | omp | same module | SHADOW | same | BL-009 |
| playbook registry/read | CX | same module via `.codex` symlinks | SHADOW | readable when helpers run | BL-009 + BL-008 |
| execute (lanes/subagents) | CC | `.claude/agents/*.md`, `taskRouting.js` modes | PROVEN LIVE | `hostCapabilities.yaml:12` claude subagents `tested` | — |
| execute (lanes/subagents) | omp | `.omp/agents/*.md` | PROVEN LIVE | `hostCapabilities.yaml:32` `tested` (ompAgentParity) | — |
| execute (lanes/subagents) | CX | `.codex/agents` symlink | INCONCLUSIVE | `hostCapabilities.yaml:22` subagents `unknown` — no consumer/wiring test exists | BL-001 probe, BL-002 review-lane probe |
| verify (guard + stop gate) | CC | `verification-guard.sh` (`settings.json:87`), `completion-gate.sh` → `stop-coordinator.mjs` :94-121 | PROVEN LIVE | GTA §5 running-real; per-playbook recipe consumer absent | BL-014 verification map |
| verify (guard + stop gate) | omp | bridge `tool_call.Bash` → guard; in-proc `runSessionStop` :994-1144 | PROVEN LIVE | same evaluators reused in-proc | BL-014 |
| verify (guard + stop gate) | CX | no PreToolUse/Stop | UNSUPPORTED | `engineConformance.yaml:19,25` | BL-008 advisory marker |
| ledger | CC | `record-execution.mjs` PostToolUse → `exec-ledger`; `decisions.tsv` | PROVEN LIVE | GTA §4; `outcome.observed` = 1/3934 records (TM §2) — join gaps | BL-003, BL-004, BL-005, BL-007 |
| ledger | omp | `tool_result` → `record-execution.mjs`, `UKIT_HARNESS=omp` | PROVEN LIVE | same ledger | same BLs |
| ledger | CX | only `recordLedgerEvent` when route-task runs (:2257) | INCONCLUSIVE | partial events; coverage depends on model compliance — measurement absent | BL-008 |
| metrics/joins | CC | `ukit telemetry collect` ingest; self-improve step 6 | SHADOW | ingest running-real; live `startLifecycle` emit has zero production callers (`emit/lifecycle.js:199`, GTA §Observability); join 25.7% | BL-005 caller, BL-003/BL-004 schema+ring |
| metrics/joins | omp | same collect lane + episode in released `session_stop` (:991,1122) | SHADOW | same join defects | same BLs |
| metrics/joins | CX | collect lane shared; episodes via self-improve backfill gated on route-task | INCONCLUSIVE | no session-end hook; coverage unknown | BL-008 |
| decision shadow | CC | `route-task.mjs runRouteDecisionShadow` :2019 → `unic-decision.mjs` → `decisions.tsv` | SHADOW | `decisionPlane.enabled:true` but reachable only via helper path (GTA §9) | BL-017 batched hook-path emission |
| decision shadow | omp | same | SHADOW | same | BL-017 |
| decision shadow | CX | same via instruction path | SHADOW | same + invocation caveat | BL-017 + BL-008 |
| review verdict/panel | CC | `index/review-verdict.mjs`, `review-panel-aggregate.mjs` via agent docs | PROVEN LIVE | invoked by `code-reviewer.md:63`, `handoff-review.md:148`; this run is evidence | BL-015 policy trigger (fires, doesn't replace) |
| review verdict/panel | omp | `.omp/agents/*.md` same docs | PROVEN LIVE | real agent files, same invocation docs | BL-015 |
| review verdict/panel | CX | `.codex/agents` symlink | INCONCLUSIVE | consumption unverified (`hostCapabilities.yaml:22`) | BL-002 probe |
| fix-loop escalation | CC | `debugLoopThreshold` consumers (`runtimeConfig.js:377-382`, `feedbackEvents.js:150-158`, `route-task.mjs:1614-1643`) | SHADOW | counters exist; no deeper-lane wiring / `unic-decision` laneDeepening question | BL-018 |
| fix-loop escalation | omp | same via bridge counters | SHADOW | same | BL-018 |
| fix-loop escalation | CX | none automatic | UNSUPPORTED | no PostToolUse → no automatic attempt counting | BL-008 |
| session-history features | CC | `transcript_path` hook payload (`ukit-bridge.js:210-236` carries equivalent; Claude payload native) | SOURCE ONLY | payload available; no bounded extractor | BL-013 extractor |
| session-history features | omp | bridge `transcript_path` :210-236 | SOURCE ONLY | same | BL-013 |
| session-history features | CX | no hook payload | UNSUPPORTED | no transcript delivery surface; instruction-mediated summaries only | BL-008 |
| agent-VM live supervision | CC | `src/core/agentRuntime/*` | SHADOW | shadow lane running-real via self-improve `runShadowPlan`; live entry `coded-not-wired` (GTA §10) | BL-031 evidence-gated promotion |
| agent-VM live supervision | omp | same | SHADOW | same | BL-031 |
| agent-VM live supervision | CX | same module, no hooks | SOURCE ONLY | even shadow lane is session-gated; live promotion not CX-relevant until BL-001/002 resolve | BL-031 gated on BL-008 |
| compaction/context staging | CX | `codexContext`/`compact.*` config keys | CONFIG ONLY | GTA §Compaction: keys exist, no Codex-side process reads them — advisory only | BL-008 |

## File Change Map

All paths verified present in this worktree at `456b037b` unless marked `(new)`.
New-module names shown are the BL entry's proposed location, not yet real files.

Path convention: `template_project/` and `template_user/` prefixes are the
repo-verifiable source locations; `~/.ukit/playbooks/` cells in the matrix are
installed targets produced by the user-layer install pass. New-module paths under
`template_project/.claude/ukit/index/` correspond to the installed `.claude/ukit/index/`
surface, parity-locked with their `src/` twins.

### Existing files to modify

| Path | Change | Build entry |
|---|---|---|
| `template_project/.claude/hooks/skill-router.sh` | call shared route resolver; emit `playbookId`/`rigor`/`fastPath`/`resumable` + decision-shadow fields on the hook path | BL-006, BL-009, BL-010, BL-017 |
| `template_project/.claude/ukit/index/route-task.mjs` | consume extracted shared resolver; playbook-registry read; routing-table rows for all 15 groups; `WORKFLOW_POLICY_BY_MODE` mirror extended | BL-006, BL-009, per-group BLs |
| `src/index/taskRouting.js` | canonical twin of the resolver change (parity-locked); `WORKFLOW_POLICY_BY_MODE` (:59-64) extended to all lane→playbookId mappings | BL-006, BL-009 |
| `src/core/userPlaybooks.js` | registry requirements (`id:` + `lanes:` frontmatter, malformed-file skip + doctor warning per ARCH §Failure Modes) | BL-009 |
| `manifests/platform.user.yaml` | +13 `user-playbook-*` items shipping the new seeds to `~/.ukit/playbooks/` | BL-009 + BL-010..BL-030 |
| `manifests/hostCapabilities.yaml` | CX `subagents: unknown` → tested value with evidence line | BL-001 |
| `manifests/engineConformance.yaml` | stale `routeParity: shared-mirror` claim corrected; CX advisory-fallback contract recorded | BL-008 |
| `template_project/.codex/README.md` | playbook-load advisory instructions + `enforcement: advisory` wording | BL-008 |
| `template_project/.claude/ukit/runtime/stop-coordinator.mjs` | completion-predicate consumer for bug-fix floor + verification-map lookups; stays single stop authority | BL-011, BL-014, BL-027 |
| `template_project/.claude/hooks/verification-guard.sh` | verification-map recipe consumer | BL-014 |
| `template_project/.claude/ukit/runtime/resumable-run.mjs` + `template_project/.claude/ukit/runtime/reinject-context.mjs` | session-pickup record consumers; pause-half writer | BL-024 |
| `template_project/.claude/hooks/record-execution.mjs` | `outcome.observed` terminal emitters | BL-007 |
| `src/core/observability/emit/lifecycle.js` | production caller wired (session-start hook chain / CLI boot) | BL-005 |
| `src/diagnostics/skillAccuracy.js` | consume `skillIds`/`routeFingerprint` on audit rows | BL-003 |
| `src/diagnostics/routeOutcomes.js` | route-audit ring spill / cap parity with ledger | BL-004 |
| `src/core/runtimeConfig.js` + `src/diagnostics/feedbackEvents.js` | `debugLoopThreshold` consumers → deeper-lane escalation | BL-018 |
| `template_project/.claude/hooks/handoff-model-guard.sh` | `modelRoles` boundary for measured tier selection | BL-019 |
| `src/cli/commands/vm.js` + `src/core/agentRuntime/` promotion path | `ukit vm run` live entry behind `off→shadow→canary→default` | BL-031 |
| `scripts/release/verify-release.mjs` | consumed by release playbook; probe-parity contract referenced verbatim | BL-030 |
| `src/cli/commands/doctor.js` | playbook-presence check + recipe-vs-`package.json` capability check | BL-009, BL-014 |
| `src/skill/auditSkill.js` + `scripts/skill/audit-skill.mjs` | fixture-harness scoring surface for skill-evaluation measurement half | BL-026 |
| `template_user/playbooks/issue-implementation.md` | evolves into `feature-implementation.md` (keep/alias decision per BL-020) | BL-020 |

### New files

| Path (all `(new)`) | Build entry |
|---|---|
| `template_user/playbooks/small-feature.md` (new) | BL-010 (content ready in DRAFTS §small-feature) |
| `template_user/playbooks/feature-implementation.md` (new; evolves `issue-implementation.md`) | BL-020 |
| `template_user/playbooks/investigation.md` (new) | BL-012 |
| `template_user/playbooks/refactor.md` (new) | BL-021 |
| `template_user/playbooks/performance.md` (new) | BL-022 |
| `template_user/playbooks/runtime-forensics.md` (new) | BL-023 |
| `template_user/playbooks/architecture-decision.md` (new) | BL-028 |
| `template_user/playbooks/prototype.md` (new) | BL-009 (route side; **file-wire BL not yet defined — gap**) |
| `template_user/playbooks/migration.md` (new) | BL-029 |
| `template_user/playbooks/verification.md` (new) | BL-025 |
| `template_user/playbooks/skill-evaluation.md` (new) | BL-026 |
| `template_user/playbooks/session-pickup.md` (new) | BL-024 |
| `template_user/playbooks/autonomous-run.md` (new) | BL-027 |
| `template_user/playbooks/release.md` (new) | BL-030 |
| `template_project/.claude/ukit/index/route-resolver.mjs` + `src/index/` canonical twin (new; proposed name — BL-006 owns the final path) | BL-006 |
| session-history extractor module `template_project/.claude/ukit/index/` + `src/` twin (new; path per BL-013) | BL-013 |
| verification-map data table beside `template_user/playbooks/` (new; path per BL-014) | BL-014 |
| review decision-policy evaluator module (new; path per BL-015) + depth-matrix/config schema (BL-016) | BL-015, BL-016 |
| release-cluster design contract doc under `docs/` (new) | BL-032 |

### Deletable files

| Path | Condition |
|---|---|
| `template_user/playbooks/issue-implementation.md` | deletable ONLY after BL-020 lands `feature-implementation.md` and `WORKFLOW_POLICY_BY_MODE` + `platform.user.yaml` `user-playbook-issue` callers are migrated; keep/alias otherwise (BL-020 acceptance) |

No other deletions are in scope: deferred PB-U sources (U04, U13, U14, U16–U18, U22,
U23) produce no files this cycle; everything else in the map is modify-or-create.

## Notes

- **No `PROVEN LIVE` playbook rows exist today** — honest parity: even the two shipped
  playbooks are only reachable through the instruction-mediated helper path or manual
  CLI (`SHADOW`), never auto-routed. First `PROVEN LIVE` cells are the phase-gate
  targets TASK-007's roadmap moves toward (per ARCH §Verification Map: a cell goes
  `PROVEN LIVE` only after that playbook's recipe has been executed on that engine).
- **`prototype` coverage gap:** the group is adopted (CENSUS PB-U09) and drafted
  (DRAFTS §prototype) but has no dedicated `BL-` file-wire entry — TASK-005's backlog
  covers it only through shared entries (BL-009). The TO BUILD cells above cite
  BL-009 as the closest resolvable ID and flag the gap for a later backlog pass.
- **Codex ceiling:** per TASK-005's honesty rule, no CX cell may claim `PROVEN LIVE`
  while resting on the BL-008 advisory contract — instruction-mediated is `SHADOW`
  class at best, and edges needing a hook surface are `UNSUPPORTED` outright.
- **CX `INCONCLUSIVE` cells** (subagent consumption, ledger coverage, review-lane
  reachability) resolve via BL-001/BL-002 probes, not by assumption.
- Status enum enforcement in this doc: only the six values in `## Status Enum` appear
  in `status` columns; `TO BUILD` always pairs with a `BL-` ID.
