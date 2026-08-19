# Project Memory

## Protocol

- **Source code is ground truth.** If this file contradicts source → source wins, update this file.
- Update after: architecture decisions made, bug root causes found, new constraints discovered.
- Keep entries concise and actionable — future sessions must be able to act on this immediately.
- Do NOT record temporary session notes here. Only durable knowledge.

## Architecture Decisions

- [2026-08-19] Decision: Docs may point at a config key but must never restate its value; `tests/consistency/configDocsSync.test.js` enforces that plus `templates/.claude` ↔ `.claude` byte-parity (files without `{{ }}` are rendered-identical). Reason: `maxParallelAgents` drifted from docs twice — `3 → 10`, then `10 → 12` — because the number was hand-copied into prose, and nothing in `src/`, `scripts/` or `tests/` referenced the key. Note `vitest.config.js` excludes `tests/handoff/**`, so anything placed there collects 0 files under `yarn test`; continuous invariants belong in `tests/consistency/`. Do NOT change: deduplicating `handoff-fullstack.md` was considered and rejected — it copies 57% of the three standalone commands, but a slash command loads only the file invoked, so the duplication costs zero runtime tokens, and splitting it would fragment the maintainer's primary one-shot path for no measurable gain. Guard the divergence, keep the duplication.
- [2026-08-10] Decision: v2.0 plan's Task 1-13 prior-art check confirmed no net-new duplication — `hygiene.js` conflict/session logic reused instead of rebuilt (Task 10/11), `test-pressure-{1,2,3}.md` reused verbatim as skill-quality's worked example (Task 1) instead of authoring a new one. Reason: maintainer explicitly flagged risk of repeated-idea/repeated-source duplication across improvement rounds. Do NOT change: re-litigating this per future plan wastes tokens; check `docs/WORKLOG.md` Task 14 entry first. Separately found (not introduced by this plan): `src/core/router/{router,advisor}.js` and `src/core/validation/{validator,confidence}.js` shipped in v1.1.0 and are only ever imported by their own dedicated test files — legacy 3-Tier-Model-Routing/validation code never wired into a CLI path. Left in place (reads as scaffolded-but-unwired documented behavior, not accidental cruft) pending a maintainer decision to wire it in or remove it.
- [2026-05-10] Decision: Execute-first by default when one safe path is clear. Reason: user pain was repeated stop-and-explain on simple requests. Do NOT change: re-creates the 3-4 prompt micro-step failure mode.
- [2026-05-10] Decision: Quality-first execution-contract ladder (tiny-fix → review-release) via approach-selector. Reason: finer stop/verification control without forcing users to learn modes. Do NOT change: two hard modes makes misclassification harsher.
- [2026-05-05] Decision: `docs/STATUS.md` for compact living state, `MEMORY.md` for durable decisions, `WORKLOG.md` for session history. Reason: fast continuity for "continue" prompts without scanning repo. Do NOT change: making status source-of-truth violates one-command UX.
- [2026-04-23] Decision: Hidden `.ukit/` for shared runtime, not visible root or mixed into `.claude/ukit/`. Reason: clean separation between shipped code and mutable state. Do NOT change: merging blurs ownership.
- [2026-04-23] Decision: Scope `@ngockhoale/ukit` as clean patch release. Reason: blocker was npm ownership, not product behavior. Do NOT change: force-retagging creates unnecessary history drift.
- [2026-04-23] Decision: Recovery-safe output compaction extends existing output-history + prompt-cache lane. Reason: avoid duplicating orchestration. Do NOT change: parallel subsystem would violate lean design.
- [2026-04-22] Decision: Compaction is pressure-based and task-aware, not blind truncation. Reason: must preserve active task, rules, decisions, next step, code focus. Do NOT change: naive compression violates quality-first CoDev.
- [2026-04-22] Decision: Release verification stays local-first, avoids npmjs unless maintainer wants it. Reason: package-artifact smoke + dry-run already prove integrity. Do NOT change: registry access creates avoidable account risk.
- [2026-04-21] Decision: OpenCode support via one managed `opencode.json`, reusing `AGENTS.md` + `.claude/skills/`. Reason: OpenCode consumes Claude-compatible workspace already. Do NOT change: duplicate tree adds IO/maintenance without user value.
- [2026-04-15] Decision: `docs-quality` as default docs skill, `docs-manager` optional. Reason: core docs must stay project-local and index-first. Do NOT change: lighter default keeps maintainers powerful.
- [2026-04-15] Decision: Subagent usage automatic but narrow — delegate only when isolation/parallelism outweighs overhead. Reason: always-on delegation wastes tokens. Do NOT change: selective preserves one-command UX.
- [2026-04-15] Decision: Auto-activate matching project-local skills from prompt + file/tool evidence. Reason: users should not need to know skill names. Do NOT change: UKit absorbs orchestration behind natural language.
- [2026-04-15] Decision: Route-catalog drift guard — source and installed routing stay aligned. Reason: install-vs-router drift silently breaks UX. Do NOT change: one-command UX needs aligned defaults.
- [2026-04-16] Decision: Index freshness is source-aware, not age-only. Do NOT change: age-only can miss real changes immediately after build.
- [2026-04-17] Decision: Skip-strategy bootstrap files are user-owned after creation. Do NOT change: teammates edit them freely.
- [2026-04-17] Decision: Single-segment baseUrl imports must resolve. Do NOT change: real projects use this layout.
- [2026-04-17] Decision: Root `specs/`/`test/`/`__tests__/` dirs are test lanes. Do NOT change: half-fixed heuristics weaken index-first contract.

## Active Constraints

- Bugfix: run index triage first; escalate only after 2 failed 15-min loops or flaky/race signals.
- Subagent: stay direct for trivial/simple/1-3 file work; delegate for noisy lanes, bounded loops, or 3+ independent lanes.
- Delegation-hint: advisory memory on top of index-first steps; delegation must not outrank source-code index.
- Compaction: reinject must surface `delegate=<lane>` explicitly so AI doesn't lose planned lane.
- Route-consumer: print dedicated `delegate: <lane>` line when hint exists.
- Skill-routing: auto-activate from prompt + tool evidence; prefer stronger evidence over weaker.
- Context-routing: prefer `resolve-context` bundle over manual widening.
- Verification: prefer related tests first, widen only when scope/risk demands; ask before blanket broad runs.
- Verification-guard: enforced policy — don't bypass blindly; use indexed targeted lane first.
- Codex: prefer installed `route-task` helper for complex routing.
- Route-cache: reuse when prompt/tool/skills/adapter/index unchanged.
- Shared-state: compact form only — `routeSummary`, compact commands, minimal next action.
- Freshness: source-aware, single `generatedAt` read on fresh path.
- Helper caches: reuse across resolve-context/verify-context/route-task for same request.
- Index build: parallelize changed-file parse in bounded batches; preserve deterministic order.
- Alias cache: validate config-chain snapshot before reuse; skip loading for pure relative imports.
- Tests-map reuse: content-only edits OK; identity changes force rebuild.
- Hidden skills: DuraOne auto-installs from project markers; Docker auto-routes from signals.
- Handoff: folder-based at `docs/AI_HANDOFF/`; token budget 200 lines/request, 80 lines/file auto-compact.

## Known Bugs & Root Causes

- [2026-06-05] Bug: `ukit install` did not update version in installed `.ukit/storage/config.json`. Root cause: template had version hardcoded as `"1.5.7"` instead of `{{ukit.version}}`. Fix: use template variable `{{ukit.version}}` so install always writes the current package version. Watch for: template files must use `{{ukit.version}}` not hardcoded strings.
- [2026-04-17] Bug: prompt-only hybrid routes could skip indexed context. Root cause: `shouldUseIndexedContext()` treated standalone skill as fully standalone. Fix: keep index enabled when any skill is indexed. Watch for: standalone lanes coexisting with indexed code.
- [2026-04-17] Bug: stray install.json could make UKit delete user files. Root cause: pruning reused `files` without proving UKit ownership. Fix: trust only when `tool === 'ukit'`. Watch for: new reinstall paths must keep ownership proof.

## Open Risks

(None currently tracked.)

## Session Handoff

- Last worked on: v2.0.1 — patch shipped fixing the 2 Pattern Learning CLI gaps found during v2.0.0's signoff pass (Task 17 of the Superpowers Upgrade plan).
- Next step: publish `@ngockhoale/ukit@2.0.1` with OTP.

## Completed Milestones

- [2026-08-10] v2.0.1: Patch fixing 2 Project Pattern Learning CLI gaps found during v2.0.0 signoff — `approve`/`reject` now accept `--project <id>` (matches `list --pending`'s cross-project scan; previously current-project-only with no override); `ukit memory list` now shows a conventions count (previously approved conventions were invisible in the summary). See `docs/RELEASE_2_0_1.md` and `docs/RELEASE_2_0_0_SIGNOFF.md`. Verified: 812/812 tests, release:verify passed.
- [2026-08-10] v2.0.0: Superpowers Upgrade — `skill-quality` maintainer skill + `audit-skill.mjs`; sharper `executing-plans` (Preflight/Blocker Classifier) and `handoff-planner` (Scope Explosion/Right-Sizing); `code-reviewer` REVIEW_TARGET_TYPE branching; `ukit doctor --skills` word-count budget report; Project Pattern Learning (`ukit memory list --pending`/`approve`/`reject`, project-local, human-approval-required) + `project-learning` skill; `runHygiene()` wired into live memory flow; skill word count trimmed 31,227 → 25,900 (17%) via companion-file extraction + dedup, no behavior removed. See `docs/RELEASE_2_0_0.md`. Verified: 810/810 tests, release:verify passed.
- [2026-05-28] v1.5.3: Handoff folder restructure (ACTIVE/INDEX/PLAN/RULES/HISTORY/tasks/archive), per-task isolation, checkHandoffBudget(), token budget rules, $(pwd) bugfix. Verified: 707/707 tests, release:verify passed.
- [2026-05-28] v1.5.2: Handoff standardization — intentMode:handoff, hasHandoffSignal(), Safe Patch advisory for handoff, route mirrors synced. Verified: 707/707 tests, release:verify passed.
- [2026-05-11] v1.4.4: Fresh-install git-noise fix. Verified: release:verify passed, registry smoke passed.
- [2026-05-10] v1.4.3: Execute-first routing + route-audit patch. Verified: 700/700 tests, release:verify passed.
- [2026-05-05] v1.2.2: Config tuning, Vietnamese help, Codex budget. v1.2.1: TASKS.md queue, small-task subagent.
- [2026-04-25] v1.1.7: Impact-confidence routing for shared changes. v1.1.6: Hidden `.ukit/` runtime.
- [2026-04-23] v1.1.5: `@ngockhoale/ukit` npm scope. v1.1.4: Recovery-safe output compaction.
- [2026-04-22] v1.1.3: Vietnamese normalization + latency hardening. v1.1.8: Living-status workflow.
- [2026-04-17] v1.0.1: Uninstall/reinstall hardening, dry-run safety, baseUrl imports, skip-strategy ownership.
- [2026-04-16] v1.0.0: Public release — 1.5MB tarball, 309 files, 449 tests. Release verify helper added.
- [2026-04-15] v0.x: Index build optimization, auto-routing, helper caches, route/hook compacting, DuraOne, Docker skill.
