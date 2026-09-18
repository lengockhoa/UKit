# SPEC — Cycle C21: hang/idle/silent-block audit + fix, release 2.6.2

## 1. Problem and context

User report (verbatim, vi): UKit still occasionally "đứng im" — sits idle, hangs, does nothing, and some hooks block silently with no message. Request: debug and fix ALL freeze/idle/silent-block defects; any hook that must block MUST announce it; ≥10 bugs with concrete root cause; no fix without a root cause; fixes must be precise (no fix-one-break-another); ship 2.6.2 as the least-buggy release possible.

Context: C19 (TASK-013–035) already hardened hook stdin staging, process-tree kills, async I/O invariants, index deadlines, lock waits, Stop coordination, and telemetry. C18 closed the gateway freeze lane. This cycle must hunt REMAINING defects — not redo C19/C18. Re-verifying a C19 fix as still-clean is a valid audit result; re-opening one requires NEW evidence the fix regressed or was incomplete.

Planner recon (2026-09-18) seeded these suspect surfaces — audits must confirm or clear each:

- `src/core/update.js` — three `spawnSync` calls (`npm root -g`, `npm install -g`, reinstall) with NO `timeout` option; a wedged npm/git registry hangs `ukit update`/`ukit install` forever.
- `.ukit/storage/cache/tee/` — 3,618 preserved output files; no pruner found in `output-compression.mjs` or any hook; unbounded growth degrades every PostToolUse on slow/external volumes.
- `docs/AI_HANDOFF/RUN.md` — a stale live cursor (`Phase:` ≠ done/blocked) makes the Stop gate reject every stop in every later session: a self-inflicted permanent "does nothing" loop. No staleness/expiry mechanism found.
- `.claude/ukit/index/provision-worktree.mjs` — `spawnSync('git', ...)` calls with no timeout.
- `src/cli/commands/install.js` `promptYesNo` — readline loop; verify EOF/stream-end terminates instead of looping forever on `[UKit] Please answer y/yes or n/no.`
- Every `exit 0` silent-degrade path across 22 `.claude/hooks/*.sh` — blocking/degrading exits without a user-visible `systemMessage`/decision reason are the exact "silent choke" class the user named.
- Staged-stdin race in hook wrappers: `head -c` reader killed at `UKIT_HOOK_STAGE_MS` while a slow producer still streams → truncated payload → silent degrade; verify truncation is announced or harmless.
- `.claude/ukit/index/route-task.mjs`, `src/index/*.js` — audit all `spawnSync`/`execFileSync` call sites for missing/excessive timeouts.
- `.claude/ukit/.ukit/` nested dir verified CONVENTION (install.json + backups root, consistent across `src/core/paths.js:10-11`, install/uninstall/status) — NOT a bug; audits must not re-flag it.

## 2. Goals

- G1: ≥10 confirmed bugs, each with documented root cause (repro evidence OR code-level proof citing file:line + mechanism), consolidated in `docs/AI_HANDOFF/BUGS-2.6.2.md`.
- G2: Every confirmed bug fixed with a RED→GREEN regression test; no fix lands without its root-cause entry.
- G3: Announcement contract enforced: any hook path that blocks a tool call, blocks a Stop, or silently skips work it was configured to do emits a user-visible reason (`systemMessage`, `permissionDecisionReason`, or `decision.reason`).
- G4: Zero regression: `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` all green at the gate.
- G5: Release 2.6.2 published atomically in-cycle (bump + publish + registry parity).

## 3. Non-goals

- PT-06/PT-09 benchmark fixtures (deferred — needs spending cap).
- Redesign of C19 liveness architecture (bounded staging, stop coordinator, async-lock) — fix within the design.
- Weakening security invariants: sensitive-data gate stays fail-closed default-ON; no secret values in any output; allowlist stays user-owned.
- New user-facing commands; `ukit install` remains the whole surface.
- Provider-side gateway availability (C18 lane; hooks must not be blamed for it).
- Performance re-tuning unrelated to hang/idle/silent-block (no latency work that isn't a freeze/stall class).

## 4. User journeys

- J1 (primary): user submits a prompt / tool call → a UKit hook or helper wedges → session sits idle with no message. After this cycle: the wedge either cannot happen (bounded path) or the user sees exactly which component stalled and why.
- J2: a hook must legitimately block (dangerous command, protected file, hard cap, fail-closed stop) → user ALWAYS sees the reason in-session; never a silent swallow.
- J3: `ukit install`/`ukit update`/`ukit uninstall` on a slow network, dead npm, or non-TTY → terminates with a message inside a bounded time; never spins forever.
- J4: stale handoff state (old RUN.md, dead lock, wedged cache) → system recovers or announces; never blocks all future sessions.
- J5: maintainer reads `BUGS-2.6.2.md` → each bug traces evidence → root cause → fix → regression test → commit.

## 5. Functional requirements

- FR-001 (audit coverage): every file family in §6 audited for hang/idle/silent-block classes: unbounded waits, missing timeouts on spawn/exec, sync I/O on hot paths, lock waits, retry/while loops without exit, unbounded growth, stdin reads, dead-letter paths, silent exit-0 on configured work.
- FR-002 (root-cause gate): a bug enters `BUGS-2.6.2.md` as CONFIRMED only with (a) repro output, or (b) code-level proof: file:line + mechanism + why it produces hang/idle/silence. Suspects without proof are recorded as `suspect — not fixable` and MUST NOT be fixed.
- FR-003 (announcement contract): for every hook exit path that (i) blocks a tool/Stop decision, or (ii) abandons configured work due to error/timeout/degrade, the emitted stdout JSON MUST carry a user-visible reason. Early exits for irrelevant `hook_event_name`/tool matchers and pure no-op advisory passes MAY stay silent. Fixes add the missing emission; tests assert the JSON shape.
- FR-004 (block-loop termination): any mechanism that can block repeatedly (Stop gate, RUN.md cursor, watchdog hard-block, continuation cap) MUST reach a loud terminal state within its configured cap — release-with-notice or block-with-instructions — never an unbounded silent loop.
- FR-005 (bounded spawns): every `spawnSync`/`execSync`/`execFileSync` in shipped code carries an explicit `timeout` (or a documented outer deadline that provably kills the tree). Fixes set timeouts consistent with the caller's budget (hook-internal ≤ remaining hook deadline; CLI ≤ documented per-operation budget).
- FR-006 (bounded growth): `.ukit/storage/cache/**` (tee, exec-ledger, history JSONs, telemetry) has an enforced bound — prune/rotate at write time or on a bounded sweep; the bound and its owner are documented.
- FR-007 (fix precision): each fix changes only the documented mechanism; surrounding contracts (decision JSON shapes, exit codes, manifest items, settings schema, env-var names) are preserved unless the bug IS the contract, in which case the spec deviation is recorded in the register.
- FR-008 (mirror parity): template ↔ installed dev-mirror byte-parity (`templates/.claude/**` ↔ `.claude/**`, `templates/.omp/**` ↔ `.omp/**`) is preserved by every fix; parity tests stay green.
- FR-009 (register): `BUGS-2.6.2.md` is the single ledger; schema per §7. Status transitions: suspect → confirmed → fixed → verified. A bug may be `confirmed → deferred` only with a written reason; deferred bugs do not count toward the ≥10 fixed quota.
- FR-010 (release): `package.json` + `.ukit/storage/config.json` bumped to `2.6.2`; CHANGELOG entry lists every fixed BUG-ID; `release:verify` + publish + `--post-publish` parity per repo release policy.

## 6. Fullstack scope

Lane map below is the WRITE-ownership map for fix lanes. Wave-1 audits are read-only-shared-read: audit read surfaces may overlap (e.g. `.claude/settings.json` read by lanes A+D, `hook-input.mjs` by lanes A+B); only writes must be disjoint within a wave.

### Hook boundary (lane A)
`.claude/hooks/*.sh` + `templates/.claude/hooks/*.sh` (22 scripts), `.claude/ukit/runtime/hook-input.sh|mjs` staging, `.claude/settings.json` + `templates/.claude/settings.json` registration/timeout table (read by lane A, WRITTEN only by lane D).

### Installed runtime + adapters (lane B)
`.claude/ukit/runtime/*.mjs` (except `hook-input.*` — lane A), `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**` (except `runtime/hook-input.*`), `templates/.omp/**` EXCEPT `config.yml` (lane D), `.omp/hooks/**`, `.ukit/storage/cache/**` behavior (tee, ledger, locks, payload store).

### CLI / source core (lane C)
`bin/ukit`, `src/cli/**`, `src/core/**` (update, install pipeline, uninstall, gatewayProbe, runtimePaths, migrateLegacy, repairBrokenHooks, detectProjectContext/Providers), `src/index/**`, `src/diagnostics/classifyHang.js`, `src/bug/**`.

### Wiring / state / handoff machinery (lane D)
`.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml` + `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/**` state semantics (RUN.md cursor, stale-detection), `.ukit/storage/config.json` defaults drift.

### Lane-assignment rules (enforced at TASK-053 consolidation)
- `tests/liveness/classifyHang.test.js` is lane C's; all other `tests/liveness/**` is lane B's.
- `tests/handoff/**` is lane D's even when the bug's code lives in lane A — lane A documents the needed assertion in its register row instead of editing there.
- `docs/AI_HANDOFF/RUN.md` semantics fixes are lane D's regardless of which hook reads it.
- `templates/.omp/config.yml` is lane D's (mirroring the `.omp/config.yml` installed-side ownership).
- A confirmed bug whose `Surface:` sits outside its reporting lane's set is reassigned to the owning lane before wave 3.
- **Cross-lane-spanning fix**: a confirmed bug whose fix needs files in two lanes' sets is assigned WHOLLY to the lane owning the majority of the fix's files; that lane gains explicit cycle-scoped ownership of the foreign file(s), recorded in the register row's `Cross-lane files:` field in `BUGS-2.6.2.md`. Never two lanes editing one file.

### Database / schema / migrations
N/A — no database; state is JSON files under `.ukit/storage/` and `.claude/ukit/`.

### API contract
N/A — no endpoints. Hook stdout decision shapes covered in §8.

### Frontend UI and state
N/A — no frontend.

### Integration
Hook↔harness contract (settings registration, stdout JSON, exit codes); CLI↔npm/git subprocess contract; runtime↔`.ukit/storage` file contract; template↔mirror parity contract.

### Security and permissions
Sensitive-data gate stays fail-closed; announcements must never echo secrets or protected-file contents; allowlist file stays user-owned (read-only for all tasks).

### Performance
Hook-internal deadlines ≤ registered host timeouts; CLI subprocess timeouts bounded per operation; bounded cache sweeps amortized (never a full-dir scan on the hot path beyond a documented cap).

### Observability / logging
Announcement contract (FR-003); hook telemetry stays redacted; register records evidence verbatim.

### Deployment and rollback
Single release 2.6.2; every fix is independently revertible (one bug ↔ one commit slice); rollback = `ukit install` after revert.

## 7. Data model

`docs/AI_HANDOFF/BUGS-2.6.2.md` register — one entry per bug:

```
### BUG-C21-NN · <short title>
- Status: suspect | confirmed | fixed | verified | deferred
- Severity: critical | high | medium | low
- Lane: A | B | C | D        (fix owner per §6 file-ownership map)
- Cross-lane files: <paths>   (required when the fix spans lane sets — §6 lane-assignment rules)
- Surface: <file:line>
- Symptom: hang | idle-loop | silent-block | silent-skip | unbounded-growth
- Root cause: <mechanism — the WHY, not the WHAT>
- Evidence: <repro output OR code-level proof with file:line>
- Fix spec: <exact change; contract preserved or deviation recorded>
- Regression test: <test file + test name>
- Fix commit: <sha>
```

Invariants: no `confirmed` without Root cause + Evidence; no `fixed` without Regression test + commit; ≥10 `verified` before release task runs; any fix spanning two lanes' file sets carries `Cross-lane files:` naming the foreign paths granted to the assigned lane for this cycle.

## 8. API contract

Hook stdout decision shapes (normative — fixes must emit these, not invent new keys):

| Event | Shape | When |
|---|---|---|
| PreToolUse allow/block | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"|"ask"|"deny","permissionDecisionReason":"<user-visible>"}}` | decision-emitting hooks |
| Stop block | `{"decision":"block","reason":"<user-visible>"}` | stop coordinator / completion gate |
| Advisory | `{"systemMessage":"<user-visible>"}` | non-blocking notices incl. degrade notices |
| Silent | no output, exit 0 | ONLY: irrelevant event/matcher, pure no-op pass |

Subprocess contract: every spawned helper has an explicit timeout AND a tree-kill on expiry (C19 `hook-process.mjs` posture); CLI spawns document their per-call budget.

## 9. UI behavior

N/A as screens. Notification state machine per blocking path: `deciding → (allow: silent | ask/deny: reason shown) | (degrade: systemMessage shown) | (stop-block: reason + next action shown)`. "Shown" = emitted on stdout JSON per §8; stderr-only output does NOT satisfy the contract (hosts may not surface it).

## 10. Edge cases

- Slow producer streams stdin past `UKIT_HOOK_STAGE_MS` → truncated payload; verify degrade is announced/harmless.
- External-volume stall mid-read (this repo lives on one) → async-I/O invariant holds; deadline still fires.
- Non-TTY stdin on interactive prompt → terminates with message, no infinite re-prompt.
- Dead npm/git (network partition, hung credential helper) → spawn timeout + tree kill + message.
- Stale RUN.md / dead async-lock / corrupt state JSON → loud recovery, not a permanent block.
- Cache dirs with 10k+ entries → bounded sweep; no O(n) scan on every hot-path call beyond cap.
- Duplicate hook registration across matchers → no double decision/double side-effect per event.
- Template↔mirror edit of only one side → parity test fails RED (guard, not bug).
- Bug fixed in source but shipped template still old → release task verifies packed artifact carries the fix.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Hook announcements | blocking/degrade paths emit §8 shapes; silent only for irrelevant events | `tests/hooks/*` (per bug) |
| Stdin staging | slow-producer truncation → degrade path bounded + announced | `tests/hooks/hookInputBounds.test.js` (extend or per-bug file) |
| CLI spawns | wedged fake npm/git → timeout + message, no hang | `tests/cli/*`, `tests/core/*` |
| Cache growth | tee/ledger pruner bounds at cap; sweep bounded | `tests/core/*` or `tests/liveness/*` per bug |
| Stop machinery | stale cursor/dead lock → loud terminal state | `tests/handoff/*`, `tests/liveness/*` |
| Runtime helpers | spawn timeouts, lock aborts, payload lifecycle | `tests/liveness/*` |
| Regression net | every fixed bug's repro test is permanent; full suite green | all of the above + `yarn test` |

## 12. Acceptance criteria

- [ ] `BUGS-2.6.2.md` lists ≥10 `verified` bugs; each has root cause + evidence + fix + regression test + commit.
- [ ] Zero `confirmed` bugs left unfixed without a `deferred` reason on record.
- [ ] Announcement contract: an automated sweep asserts every blocking/degrade exit path in shipped hooks emits a §8 reason.
- [ ] `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` green at the regression gate.
- [ ] Template↔mirror parity suites green; packed artifact contains every fixed file.
- [ ] `package.json` + runtime config = `2.6.2`; CHANGELOG enumerates fixed BUG-IDs; publish + registry parity done.

## 13. Migration / upgrade steps

Existing installs self-repair on `ukit install` (templates overwrite managed files). No data migration; cache dirs gain a pruner that tolerates pre-existing large dirs (first sweep bounded and amortized). If a fix changes settings.json registration, the manifest/settings coverage tests and reinstall path carry it — no manual user step.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| How are the ≥10 bugs split? | However they fall by lane; a lane with <2 confirmed bugs merges its fix work into the nearest lane's task via Discussion note | Can't know bug distribution pre-audit |
| What if audits find <10 real bugs? | Gate task reports honestly; planner may add a second audit round on deprioritized surfaces before fixing — never fabricate bugs | "No fix without root cause" is absolute |
| Re-verifying C19 items | Audit may mark `verified-clean` with evidence; that does NOT count toward the 10 | Cycle hunts remaining defects |
| Silent `exit 0` that is intentional | Documented in the hook's header AND left silent only if it matches §8 "Silent" row | Contract defines the boundary |
| Fix tasks' exact file list | Executors bind to the register's `Surface:` + §6 lane map; Target Files lists families, not final paths | Bugs aren't enumerable at plan time |
| Version 2.6.1 vs 2.6.2 | 2.6.2 per user request | User named the target |

## 15. Review checklist

- [ ] Every FR testable (command, JSON assertion, or register check).
- [ ] All four lanes have explicit audit scope + file-ownership map (§6) — no same-wave WRITE shared; wave-1 audit reads are declared shared-read and may overlap.
- [ ] No vague instruction: "audit" is bounded by the seed list + defect-class list (FR-001); "fix" is bound by register entries.
- [ ] Dependencies: audits → consolidate → fixes → regression → release; no cycle.
- [ ] C19/C18 work respected: re-verification allowed, re-doing forbidden without new evidence.
- [ ] PT-06/PT-09 excluded; security invariants restated; single-command install preserved.
