# SPEC — Cycle C22: hang/idle/silent-block re-audit + fix, release 2.6.4

## 1. Problem and context

User report (verbatim, vi): "làm lại. giờ ở patch này. tôi muốn review lại toàn bộ ukit. hãy debug và fix toàn bộ những lỗi liên quan tới đứng im hệ thống, treo lại và không làm gì. để ý mấy cái hook gây nghẽn mà im lặng không nói gì, nếu có thì phải thông báo ra để tôi biết và fix. tìm cho tôi ít nhất 10 lỗi với root cause cụ thể. phải có root cause mới fix. fix phải thật chính xác. không được fix chỗ này thì hư chỗ khác. tôi muốn lên patch mới là bản ít bug nhất có thể. đặc biệt phải fix được lỗi đứng im và không làm gì tiếp."

Translation/intent: re-audit ALL of UKit on the 2.6.3 base for freeze/hang/idle/silent-block defects — the same mandate as cycle-21, run again on the new patch. Hooks that block or degrade MUST announce (§8 contract). ≥10 bugs with concrete root cause; no fix without root cause; precise fixes with no regressions; ship the next patch (2.6.4) as the least-buggy release possible.

Context: C21 (archive/cycle-21/, shipped 2.6.2 + 2.6.3) fixed 17 confirmed bugs — §8 announcements on all 18 gated hooks, sync fs in context-window-guard/context-hardcap-gate node blocks, internal-vs-registered timeout budgets, SIGKILL spawnSync timeouts, promptYesNo EOF, bounded caches/ledgers, `Phase:blocked` terminal in 4 RUN.md consumers, manifest/wiring/config parity. C22 is a SECOND full pass, not a re-do: it hunts defects C21 missed, defects C21's own fixes may have introduced (post-fix regression surface), the two recorded residuals, and the seven C21 suspects that sat below the proof bar. Re-verifying a C21 fix as still-clean is a valid audit result; re-opening one requires NEW evidence it regressed or was incomplete.

Planner recon (2026-09-18, verified live) seeded these suspect surfaces — audits must confirm or clear each:

- **BUG-C21-R1 (carried residual, fix-track)**: `templates/.claude/ukit/runtime/compact-threshold.mjs:465` — `buildCompactThresholds()` (sync) → `readContextCapacityRecord` does `fsSync.readFileSync` on `.ukit/storage/cache/context-capacity.json` INSIDE `context-hardcap-gate.sh:200`'s deadline window; `execution-ledger.mjs:1685` runs `realpathSync` at module bottom via `await import`. Stalled `.ukit` mount → unref'd deadline cannot fire (same mechanism as fixed C21-04, surviving one call-frame past the grant). Confirmed present in live tree.
- **BUG-C21-R2 (carried residual, fix-track)**: `.claude/hooks/handoff-resume.sh:93` `fs.readFileSync(INPUT_FILE)` + `:109` `fs.existsSync(runtimePath)` — sync fs inside the hook's own 3000ms deadline-guarded node block (line numbers drifted from the recorded :81/:97; mechanism verified present). Convert to `fsp` async like the C21-04 fix.
- **`.ukit/storage/backups/` — 945 live files.** `pre-edit-backup.mjs:36-42` prunes same-day dirs only; `post-edit-verify.mjs` reads manifests but does not prune. Cross-day accumulation is unbounded; every PostToolUse pre-edit path may `readdir` the parent.
- **`.claude/ukit/.ukit/backups/` — 239 stale `.bak` files**, no pruner found. Beyond unbounded growth, stale `.bak` copies of PRE-FIX source pollute source-tree greps (observed in recon: backups matched `spawnSync`-without-timeout scans) → audit false-positive hazard and stale-code confusion.
- **`.ukit/storage/cache/tee/` still 3,383 live files** despite the C21-07 bound (`TEE_MAX_FILES=500`, probabilistic sweep, `TEE_SWEEP_MAX_ENTRIES=128`/`TEE_SWEEP_MAX_REMOVALS=64` per pass). Verify the sweep actually converges: if `teeSweepProbabilityFromEnv()` is low, removals-per-pass is small relative to backlog, or sweeps only trigger on PostToolUse writes (idle sessions never drain), the bound is asymptotic, not enforced.
- **C21 suspects re-trial (proof bar re-run, 7 items)**: SUS-01 `reset-compact-pressure.sh` swallow-all (`.catch(()=>{})` + `exit 0` leaves pressure record intact silently; 8s deadline races 8s host timeout); SUS-02 `compress-output.sh` `cat ""` misfire — executor noted a degrade notice was added during C21-01, VERIFY it landed in both template+installed and covers the empty-INPUT path; SUS-03 `auto-prune-bash.sh` prune failure invisible (`.catch(()=>{})` + `|| true` + /dev/null); SUS-04 `extract-image.mjs` 24h marker-dir sweep deletes `analyzed-*` receipts → pending re-arms → vision gate re-fires (idle-loop); SUS-05 `token-utils.mjs:178-183` `catch { continue }` bypasses maxWait check/backoff → busy-spin window; SUS-06 legacy top-level `vision/analyzed-*.json` orphans match neither pruner (live: 40 files); SUS-07 `completion-gate.sh:72-78` persistent coordinator crash → loud `decision:block` on every Stop forever, no streak breaker (unlike `stopGateMaxStalledBlocks`).
- **Post-C21-04 regression class**: 51 `await fsp.*`/`fs.promises` call sites now exist in `.claude/hooks/*.sh` node blocks. Audit must verify each converted await sits inside a live deadline window (a converted read that escapes the deadline, or a `setTimeout` never armed, recreates the hang class the fix removed). Also verify every deadline timer still fires when only fsp work is pending (unref'd timer + pending threadpool op keeps loop alive → fires; but a `setTimeout` that was left ref'd delays exit, and a missing `process.exit` after deadline lets work continue).
- **`setTimeout` sweep**: `task-watchdog.sh:154`, `vision-router.sh:251`, `sensitive-data-guard.sh:98` and siblings — classify each timer: deadline-killer (must exist + fire + exit), ref'd sleep (delays exit, mild), missing unref where intent was deadline.
- **`buildCompactThresholds` API change blast radius (R1 fix constraint)**: `resolveCompactCapacity`/`buildCompactThresholds` callers across hooks + runtime must be enumerated BEFORE the sync→async conversion — an API change that misses a caller breaks the hardcap gate (fix-one-break-another class the user banned).
- **`Phase:`/cursor consumers re-verify**: C21-15 fixed `Phase: blocked` handling in 4 RUN.md consumers; verify no 5th consumer exists (grep for `Phase:` readers across hooks/runtime/index).
- **`.claude/ukit/.ukit/` nested dir** remains a verified CONVENTION (install.json + backups root, consistent across `src/core/paths.js:10-11`) — NOT a bug; audits must not re-flag the dir itself. The *unbounded growth of files under it* IS in scope (backups seed above).

## 2. Goals

- G1: ≥10 confirmed bugs, each with documented root cause (repro evidence OR code-level proof citing file:line + mechanism), consolidated in `docs/AI_HANDOFF/BUGS-2.6.4.md`.
- G2: Every confirmed bug fixed with a RED→GREEN regression test; no fix lands without its root-cause entry. The two carried residuals (R1, R2) enter the register already confirmed and proceed straight to fix-track.
- G3: Announcement contract enforced: any hook path that blocks a tool call, blocks a Stop, or silently abandons work it was configured to do emits a user-visible reason (`systemMessage`, `permissionDecisionReason`, or `decision.reason`).
- G4: Zero regression: `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` all green at the gate; template↔mirror parity green.
- G5: Release 2.6.4 published atomically in-cycle (bump + publish + registry parity). Publish is pre-approved — never ask.

## 3. Non-goals

- Re-auditing mechanisms C21 already fixed and verified — EXCEPT (a) regression-checking that C21 fixes still hold, and (b) the named carried residuals/suspects. New findings must be new mechanisms or new surfaces.
- PT-06/PT-09 benchmark fixtures (deferred — needs spending cap).
- Redesign of the C19 liveness architecture or the C21 announcement layer — fix within the design.
- Weakening security invariants: sensitive-data gate stays fail-closed default-ON; no secret values in any output; allowlist stays user-owned.
- New user-facing commands; `ukit install` remains the whole surface.
- Provider-side gateway availability.
- Performance re-tuning unrelated to hang/idle/silent-block/unbounded-growth.

## 4. User journeys

- J1 (primary): user submits a prompt / tool call → a UKit hook or helper wedges → session sits idle with no message. After this cycle: the wedge either cannot happen (bounded path) or the user sees exactly which component stalled and why.
- J2: a hook must legitimately block (dangerous command, protected file, hard cap, fail-closed stop) → user ALWAYS sees the reason in-session; never a silent swallow.
- J3: `ukit install`/`ukit update`/`ukit uninstall` on a slow network, dead npm, or non-TTY → terminates with a message inside a bounded time; never spins forever.
- J4: stale handoff state (old RUN.md, dead lock, wedged cache) → system recovers or announces; never blocks all future sessions.
- J5: maintainer reads `BUGS-2.6.4.md` → each bug traces evidence → root cause → fix → regression test → commit; carried-over items show C21 lineage.

## 5. Functional requirements

- FR-001 (audit coverage): every file family in §6 audited for hang/idle/silent-block classes: unbounded waits, missing timeouts on spawn/exec, sync I/O on hot paths (incl. sync module-bottom side effects reached via `await import` inside a deadline window), lock waits, retry/while loops without exit, unbounded growth (files AND count), stdin reads, dead-letter paths, silent exit-0 on configured work, and post-C21-fix regression surface (async conversions that escaped their deadline window; announce-shims that missed a path).
- FR-002 (root-cause gate): a bug enters `BUGS-2.6.4.md` as `confirmed` only with (a) repro output, or (b) code-level proof: file:line + mechanism + why it produces hang/idle/silence. Suspects without proof are recorded `suspect — not fixable` and MUST NOT be fixed. The carried residuals R1/R2 enter as `confirmed` with `Source: carried C21 residual` — their C21 evidence stands, audits re-verify presence only (file:line still live).
- FR-003 (announcement contract): for every hook exit path that (i) blocks a tool/Stop decision, or (ii) abandons configured work due to error/timeout/degrade, the emitted stdout JSON MUST carry a user-visible reason. Early exits for irrelevant `hook_event_name`/tool matchers and pure no-op advisory passes MAY stay silent. Fixes add the missing emission; tests assert the JSON shape. §8 shapes only — no invented keys.
- FR-004 (block-loop termination): any mechanism that can block repeatedly (Stop gate, RUN.md cursor, watchdog hard-block, continuation cap, streak counters) MUST reach a loud terminal state within its configured cap — release-with-notice or block-with-instructions — never an unbounded loop, silent or loud-without-exit.
- FR-005 (bounded spawns): every `spawnSync`/`execSync`/`execFileSync` in shipped code carries an explicit `timeout` (or a documented outer deadline that provably kills the tree). Fixes set timeouts consistent with the caller's budget (hook-internal ≤ remaining hook deadline; CLI ≤ documented per-operation budget).
- FR-006 (bounded growth): `.ukit/storage/**` (tee, backups date-dirs, exec-ledger, latency, payloads, vision, memory/sessions, history JSONs) and `.claude/ukit/.ukit/backups/` have an enforced bound — prune/rotate at write time or on a bounded sweep; the bound, its owner, and its convergence property are documented. A bound that only converges probabilistically MUST state expected drain time and degrade gracefully.
- FR-007 (fix precision): each fix changes only the documented mechanism; surrounding contracts (decision JSON shapes, exit codes, manifest items, settings schema, env-var names, exported signatures used by other callers) are preserved unless the bug IS the contract, in which case the deviation is recorded in the register. An exported-signature change (e.g. sync→async) MUST enumerate and update every caller — a missed caller is a fix-one-break-another violation.
- FR-008 (mirror parity): template ↔ installed dev-mirror byte-parity (`templates/.claude/**` ↔ `.claude/**`, `templates/.omp/**` ↔ `.omp/**`) is preserved by every fix; parity tests stay green.
- FR-009 (register): `BUGS-2.6.4.md` is the single ledger; schema per §7. Status transitions: `suspect → confirmed → fixed → verified`. `confirmed → deferred` only with written reason; deferred bugs do not count toward the ≥10 quota.
- FR-010 (release): `package.json` + `.ukit/storage/config.json` bumped to `2.6.4`; CHANGELOG entry lists every fixed BUG-ID; `release:verify` + publish + `--post-publish` parity per repo release policy.

## 6. Fullstack scope

Lane map below is the WRITE-ownership map for fix lanes. Wave-1 audits are read-only-shared-read: audit read surfaces may overlap (e.g. `.claude/settings.json` read by lanes A+D; `compact-threshold.mjs` read by lanes B+D; `handoff-resume.sh` read by lanes A+D); only writes must be disjoint within a wave.

### Hook boundary (lane A)
`.claude/hooks/*.sh` + `templates/.claude/hooks/*.sh` (22 scripts — includes `handoff-resume.sh`, the R2 residual fix file), `.claude/ukit/runtime/hook-input.sh|mjs` staging, `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` + `templates/.claude/settings.json` registration/timeout table (read by lane A, WRITTEN only by lane D), `tests/hooks/**`.

### Installed runtime + adapters (lane B)
`.claude/ukit/runtime/*.mjs` (except `hook-input.*` — lane A; includes `compact-threshold.mjs` + `execution-ledger.mjs`, the R1 fix files), `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**` (except `runtime/hook-input.*`), `templates/.omp/**` EXCEPT `config.yml` (lane D), `.omp/**` EXCEPT `config.yml` (installed adapters incl. `AGENTS.md`/`RULES.md`/`agents/**` — parity pairs stay symmetric), `.ukit/storage/**` EXCEPT `config.json` (lane D owns defaults drift) — behavior: tee, backups date-dirs, ledger, locks, payload store, vision, memory/sessions, `.claude/ukit/*.json` top-level state (incl. `*.lock`), `tests/liveness/**` except `classifyHang.test.js`.

### CLI / source core (lane C)
`bin/ukit`, `src/cli/**`, `src/core/**` (install pipeline incl. `.claude/ukit/.ukit/backups/` write path, update, uninstall, gatewayProbe, runtimePaths, migrateLegacy, repairBrokenHooks, detectProjectContext/Providers), `src/index/**`, `src/diagnostics/classifyHang.js`, `src/bug/**`, `scripts/**`, `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js`.

### Wiring / state / handoff machinery (lane D)
`.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml` + `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/**` state semantics (RUN.md cursor consumers — re-verify C21-15 coverage), `.ukit/storage/config.json` defaults drift, `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**`.

### Lane-assignment rules (enforced at TASK-064 consolidation)
- `tests/liveness/classifyHang.test.js` is lane C's; all other `tests/liveness/**` is lane B's.
- `tests/handoff/**` is lane D's even when the bug's code lives in lane A — lane A documents the needed assertion in its register row instead of editing there.
- `docs/AI_HANDOFF/RUN.md` semantics fixes are lane D's regardless of which hook reads it.
- `templates/.omp/config.yml` is lane D's (mirroring the `.omp/config.yml` installed-side ownership).
- A confirmed bug whose `Surface:` sits outside its reporting lane's set is reassigned to the owning lane before wave 3.
- **Cross-lane-spanning fix**: a confirmed bug whose fix needs files in two lanes' sets is assigned WHOLLY to the lane owning the majority of the fix's files; that lane gains explicit cycle-scoped ownership of the foreign file(s), recorded in the register row's `Cross-lane files:` field in `BUGS-2.6.4.md`. Never two lanes editing one file.
- **Two-rows-one-file arbitration**: when one file serves two confirmed rows (e.g. `context-hardcap-gate.sh` as both a lane-A audit find and the R1 caller-update target), the file is granted WHOLLY to ONE lane; that lane implements BOTH rows' edits in that file, recorded in both rows' `Cross-lane files:`/`Surface:` fields.
- **Register shared-write protocol**: `docs/AI_HANDOFF/BUGS-2.6.4.md` is the single sanctioned shared write in wave 3 — row-scoped + append-only: a fix lane may update ONLY the `Status:`/`Fix commit:`/`Regression test:` fields of rows assigned to it, never another lane's rows, never the header. If two lanes must update the same row, orchestrator serializes.
- `tests/{benchmarks,fixtures,integration,helpers.js}` and any other unlisted test path resolve via majority-ownership of the bug's source surface at TASK-064 consolidation.
- Residual fixes are pre-assigned: R1 → lane B (both fix files are `.mjs` runtime), R2 → lane A (`.sh` hook file). Consolidation records them as rows `Lane: B` / `Lane: A` with `Source: carried C21 residual`.

### Database / schema / migrations
N/A — no database; state is JSON files under `.ukit/storage/` and `.claude/ukit/`.

### API contract
N/A — no endpoints. Hook stdout decision shapes covered in §8; exported `.mjs` signatures covered by FR-007 caller-enumeration rule.

### Frontend UI and state
N/A — no frontend.

### Integration
Hook↔harness contract (settings registration, stdout JSON, exit codes); CLI↔npm/git subprocess contract; runtime↔`.ukit/storage` file contract; template↔mirror parity contract; module-import contract (dynamic `await import` executing module-bottom sync side effects inside a consumer's deadline window — the R1 mechanism).

### Security and permissions
Sensitive-data gate stays fail-closed; announcements must never echo secrets or protected-file contents; allowlist file stays user-owned (read-only for all tasks); `.claude/ukit/.ukit/backups/` may contain copies of user files — prune/deletion fixes must never exfiltrate contents, only remove aged entries.

### Performance
Hook-internal deadlines ≤ registered host timeouts; CLI subprocess timeouts bounded per operation; bounded cache sweeps amortized (never a full-dir scan on the hot path beyond a documented cap); the R1 async conversion must not add a serial network/fs round-trip to every prompt's hot path beyond the read it replaces.

### Observability / logging
Announcement contract (FR-003); hook telemetry stays redacted; register records evidence verbatim; prune/sweep actions that delete user-adjacent files emit a bounded log line (never silent mass deletion).

### Deployment and rollback
Single release 2.6.4; every fix is independently revertible (one bug ↔ one commit slice); rollback = `ukit install` after revert.

## 7. Data model

`docs/AI_HANDOFF/BUGS-2.6.4.md` register — one entry per bug:

```
### BUG-C22-NN · <short title>
- Status: suspect | confirmed | fixed | verified | deferred
- Severity: critical | high | medium | low
- Lane: A | B | C | D        (fix owner per §6 file-ownership map)
- Source: new | C21-suspect SUS-0N | carried C21 residual R1|R2   (lineage)
- Cross-lane files: <paths>   (required when the fix spans lane sets — §6 lane-assignment rules)
- Surface: <file:line>
- Symptom: hang | idle-loop | silent-block | silent-skip | unbounded-growth
- Root cause: <mechanism — the WHY, not the WHAT>
- Evidence: <repro output OR code-level proof with file:line>
- Fix spec: <exact change; contract preserved or deviation recorded>
- Regression test: <test file + test name>
- Fix commit: <sha>
```

Invariants: no `confirmed` without Root cause + Evidence; no `fixed` without Regression test + commit; ≥10 `verified` before release task runs; any fix spanning two lanes' file sets carries `Cross-lane files:` naming the foreign paths granted to the assigned lane for this cycle; carried residuals keep their C21 IDs in `Source:` and are numbered into the C22 sequence like any row.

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

- Stalled `.ukit` mount mid-read inside a deadline window (this repo lives on an external volume) → deadline must still fire; sync fs anywhere in the call chain (incl. module-bottom `realpathSync` via `await import`) defeats it.
- `await fsp.*` converted reads that hang → deadline fires only if the timer was armed AND the loop stays alive (pending threadpool op keeps it alive); a converted read placed BEFORE the timer arms, or a missing `process.exit` after the deadline handler, recreates the hang.
- Slow producer streams stdin past `UKIT_HOOK_STAGE_MS` → truncated payload; degrade path must announce (C21-01 covered consumer wiring; C22 verifies no hook still parses-and-silent-passes on `UKIT_INPUT_TRUNCATED`).
- External-volume `readdir` on a 900+-entry backups dir on every pre-edit hot path → bounded parent listing, amortized pruning.
- Dead npm/git (network partition, hung credential helper) → spawn timeout + tree kill + message.
- Stale RUN.md / dead async-lock / corrupt state JSON / stale `.bak` mirrors of fixed code → loud recovery, not permanent block or audit false-positive.
- Probabilistic sweep + large backlog → expected drain time stated; idle sessions (no PostToolUse) never drain — bound must not depend on writes happening.
- Duplicate hook registration across matchers → no double decision/double side-effect per event.
- Template↔mirror edit of only one side → parity test fails RED (guard, not bug).
- Bug fixed in source but shipped template still old → release task verifies packed artifact carries the fix.
- Backups/tee/pruner deletes a file a concurrent process is mid-reading → `fs.rm({force:true})` posture documented; no crash on ENOENT.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Residual R1 | stalled-fs capacity read → hardcap deadline still fires; async `buildCompactThresholds` callers all updated | `tests/liveness/*` (per-bug file) |
| Residual R2 | stalled-fs RUN.md/INPUT_FILE read → handoff-resume deadline fires | `tests/hooks/*` (per-bug file) |
| Hook announcements | blocking/degrade paths emit §8 shapes; silent only for irrelevant events; C21 announce-shims regression-checked | `tests/hooks/*` |
| Post-fix async audit | each converted `await fsp.*` sits inside an armed deadline | `tests/hooks/*` static/dynamic |
| Storage growth | tee sweep converges to `TEE_MAX_FILES`; backups date-dirs pruned cross-day; `.claude/ukit/.ukit/backups/` bound | `tests/liveness/*`, `tests/core/*` |
| Vision/orphans | marker sweep doesn't re-arm pending; legacy orphans pruned | `tests/liveness/*` |
| Stop machinery | stale cursor/dead lock/coordinator-crash streak → loud terminal state | `tests/handoff/*`, `tests/liveness/*` |
| CLI/scripts spawns | wedged fake npm/git/helper → timeout + message | `tests/cli/*`, `tests/core/*`, `tests/scripts/*` |
| Regression net | every fixed bug's repro test is permanent; full suite green | all of the above + `yarn test` |

## 12. Acceptance criteria

- [ ] `BUGS-2.6.4.md` lists ≥10 `verified` bugs; each has root cause + evidence + fix + regression test + commit; R1/R2 carried rows verified.
- [ ] Zero `confirmed` bugs left unfixed without a `deferred` reason on record.
- [ ] Announcement contract: an automated sweep asserts every blocking/degrade exit path in shipped hooks emits a §8 reason.
- [ ] `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` green at the regression gate.
- [ ] Template↔mirror parity suites green; packed artifact contains every fixed file.
- [ ] `package.json` + runtime config = `2.6.4`; CHANGELOG enumerates fixed BUG-IDs; publish + registry parity done (`npm view` == 2.6.4).

## 13. Migration / upgrade steps

Existing installs self-repair on `ukit install` (templates overwrite managed files). No data migration; new pruners tolerate pre-existing large dirs (first sweep bounded and amortized). If `buildCompactThresholds` goes async, every shipped caller is updated in the same fix — no half-migrated release. If a fix changes settings.json registration, the manifest/settings coverage tests and reinstall path carry it — no manual user step.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| How are the ≥10 bugs split? | However they fall by lane; a lane with 0 confirmed rows → its fix task is `cancelled_superseded` (Discussion note); a lane with ≥1 keeps its own fix task — no merging | Can't know bug distribution pre-audit; residuals guarantee lanes A+B non-empty |
| What if audits find <10 real bugs? | TASK-064 executor runs the second audit round INLINE on deprioritized surfaces (benchmarks helpers, adapter-presets, docs/tooling scripts — NOT `src/stack/**`, already lane C wave-1) before gating; outcome + count recorded in register header; if still <10, wave 3 opens short and the shortfall is stated honestly — never fabricate | "No fix without root cause" is absolute; ≥10 is the user's ask |
| R1 fix approach | Async `readContextCapacityRecord`/`buildCompactThresholds` preferred; pre-read-before-arming acceptable if caller enumeration shows async is too invasive — decision recorded in the row | Both kill the sync-fs-in-deadline mechanism; executor picks per blast radius |
| Re-verifying C21 items | `verified-clean` with evidence — does NOT count toward the 10 | Cycle hunts remaining defects |
| C21 suspects re-tried and still unproven | Stay `suspect`, recorded with the new attempt's evidence | Proof bar doesn't lower |
| Silent `exit 0` that is intentional | Documented in the hook's header AND left silent only if it matches §8 "Silent" row | Contract defines the boundary |
| Fix tasks' exact file list | Executors bind to the register's `Surface:` + §6 lane map; Target Files lists families, not final paths | Bugs aren't enumerable at plan time |
| `.claude/ukit/.ukit/backups/` stale-grep noise | Audit greps MUST exclude `**/.ukit/backups/**` and `**/*.bak`; the prune fix is a separate row | Recon already showed false-positive hits |
| Version target | 2.6.4 (next patch after shipped 2.6.3) | "patch mới" = next patch |

## 15. Review checklist

- [ ] Every FR testable (command, JSON assertion, or register check).
- [ ] All four lanes have explicit audit scope + file-ownership map (§6) — no same-wave WRITE shared; wave-1 audit reads are declared shared-read and may overlap.
- [ ] No vague instruction: "audit" is bounded by the seed list + defect-class list (FR-001); "fix" is bound by register entries.
- [ ] Dependencies: audits → consolidate → fixes → regression → release; no cycle.
- [ ] C21 work respected: re-verification allowed, re-doing forbidden without new evidence; R1/R2 carried as fix-track rows; C21 suspects re-tried under the same proof bar.
- [ ] R1 caller-enumeration requirement (FR-007) stated before any sync→async conversion.
- [ ] PT-06/PT-09 excluded; security invariants restated; single-command install preserved.
