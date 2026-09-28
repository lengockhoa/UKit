# SPEC — C91: fix confirmed bug-sweep findings (C90 report + C91 addendum)

## 1. Problem and context

Two read-only audit reports — `docs/AI_HANDOFF/REPORT-C90-bug-sweep.md` (20 bugs,
BUG-C90-01..20) and `docs/AI_HANDOFF/REPORT-C91-bug-sweep-addendum.md` (~65 bugs,
W2-*/W3-* IDs) — confirmed ~85 execution-path bugs with file:line evidence and
reproduction traces. Classes: fail-open deny gates (quote-splice, nested-key
salvage, dead regex), silent data loss (migration marker, promote read-error,
EACCES-as-absent diff, unlocked RMW), unbounded waits (response-body reads,
hook deadline parked by sync IO), path traversal (operationId, skillName), and
template-vs-installed drift (C90-18). Fixing is urgent: several bugs corrupt
user files or re-ship reverted fixes on the next `ukit install`.

## 2. Goals

- Every **high** and **medium** severity bug in both reports fixed with a
  regression test (or hook repro assertion where shell hooks are concerned).
- **Low** bugs fixed when they share a file already owned by a task; after
  grouping, all listed lows share a task file, so all are in scope.
- Direction-of-edit: fixes land in `template_project/` sources AND the
  installed `.claude/` mirror twin where one exists (identical copies today,
  except the C90-18 drift direction). `src/` canonical sources fixed where the
  report cites them.

## 3. Non-goals

- No redesign of the deny-gate architecture (e.g. no new parser framework);
  minimal surgical fixes to the confirmed bypasses.
- No audit of the unaudited files listed in the addendum coverage note
  (`route-task.mjs` bulk, `buildIndex.mjs`, `src/context/`, `src/bug/`,
  `bin/ukit`, `src/cli/{index,adapters,deadline}.js`) — queued for a future cycle.
- No release/ship work (npm publish chain) in this cycle.
- No new features; behavior changes limited to the cited bug fixes.

## 4. User journeys

- Claude Code/Codex/omp user runs a bash command → deny/auto-allow gates
  evaluate the *effective* executable and arguments, not spoofable raw text.
- `ukit install|update|uninstall` user → corrupt/missing metadata produces a
  clear error, never silent overwrite/delete of user files.
- `ukit memory migrate|promote` user → corrupt legacy content and unreadable
  MEMORY.md never silently discarded.
- Handoff run → model-tier guard, stale-spec check, worktree sweep, review
  verdicts behave per contract under modern task IDs and concurrent processes.
- Unhappy paths (EACCES/EIO, corrupt JSON, concurrent writers, truncated hook
  payloads, stalled HTTP bodies) fail closed or degrade with a message —
  never silently corrupt.

## 5. Functional requirements

Bug IDs reference the two reports. Each FR's fix must land in every copy the
report cites (template + installed mirror + `src/` twin).

- FR-001 (C90-04): `block-dangerous.mjs` detects `rm` even when the executable
  word uses quote-concatenation (`r''m`, `r""m`, `\rm`).
- FR-002 (C90-14): `hook-input.sh` `ukit_salvage_tool_field` finds the
  *top-level* field inside `tool_input`, not a same-named nested key.
- FR-003 (C90-01): `safe-patch.mjs` replacement treats `newString` literally —
  `$&`, `$'`, `$1`, `${x}` land verbatim.
- FR-004 (W2-D01/D02): `auto-allow-bash.sh` denylist checks the executable
  basename; wrapper executables (`eval`, `nice`, `timeout`, `xargs`, `ssh`,
  `su`, `chroot`, `docker`/`sudo` class) never mint wildcard allow rules.
- FR-005 (W2-D03): `sensitive-data-guard.mjs` detects quote-spliced and
  `$(…)`/loop-hidden references to protected files (`.env` class).
- FR-006 (C90-12 + W2-D07): `handoff-model-guard.sh` extracts `TASK-Cxx-NNN`
  IDs from INDEX.md; human-override blocks authored by the gated model itself
  do not self-authorize — override requires evidence outside the gated file
  (exact mechanism chosen by executor, documented in Discussion).
- FR-007 (C90-16 + W2-D04/D05): compact-pressure sessionless mutations write
  to a dedicated sessionless bucket, not the newest sibling; reset hook never
  runs the mutation unlocked on lock error/timeout and reads stdin via the
  staged/capped path.
- FR-008 (W2-D06): `session-episode.sh` / `verification-guard.sh` perform no
  blocking sync fs/`spawnSync`/`execFileSync` work inside deadline-armed
  sections such that the timeout can never fire.
- FR-009 (C90-05/06/07/19): runtime mirrors — output-compression recovery
  filename includes raw-content hash; `recordCompaction` uses `withFileLock`;
  `memory-freshness` adds lstat+realpath containment before hashing;
  `hook-telemetry` rotation writes tmp+rename under lock.
- FR-010 (C90-02/11 + W2-B1 + W3-F6): migration marker writes only when zero
  corrupt files remain; `memory promote` aborts on non-ENOENT read errors of
  `docs/MEMORY.md`; `projects` record RMW uses `withFileLock`;
  `patternCandidates` is pruned on write.
- FR-011 (W3-F1..F7 + C90-15 partial): learning lane — tuning `suggested`
  computed from effective overlay; `resolveApplyMode` honors user-level config;
  write failures surface; `DENIED_TARGET_RES` can't be bypassed by `./`/`..`/
  case; signature dedupe charset fixed; future `lastRunAt` clamped;
  per-call-entropy tmp names in tunedOverlay/tuning/selfImprove.
- FR-012 (C90-08 + W2-B2/B3 + C90-15 partial): supervisor aborts spawn when
  the `starting` journal append fails (`chainError` checked); eventStore
  validates `operationId` to `[A-Za-z0-9._-]`-class before `path.join`;
  `resolveRunArtifact` size-checks before full read; tmp entropy fix.
- FR-013 (C90-09 + W3-UD1..UD5 + W2-A01): decision client + `unic-decision.mjs`
  bound response-body reads by deadline, cumulative retry budget, per-request
  fingerprint computed on the sent bytes, multi-frame SSE handled or cleanly
  rejected, response body consumed; `decision.js` flag parser never consumes a
  next flag as a value.
- FR-014 (W3-SD1 + W3-UG1/UG2 + W3-UD6): `sidecar-decision.mjs` allowlist uses
  own-property check and its catch path never throws; `unic-gateway.mjs`
  matches the host exactly (no substring) and its outer catch does not set
  `aliasAvailable:false` contrary to contract; bounded stdin reads in
  sidecar-decision/review-verdict/unic-decision.
- FR-015 (W2-C1/C2/C4/C5/C6/C8): `ukit update` requires a UKit-specific marker
  (not bare `.claude/`/`CLAUDE.md`); corrupt `install.json` fails with a clear
  message; diffPlan treats only ENOENT as absent (EACCES/EIO → `conflict`/
  abort, never `create`+overwrite); uninstall legacy fallback uses
  `recursive` only for real directories; `wx` create respects the same
  error split; `chmod` failures in applyPlan are tolerated per existing
  error-tolerance policy.
- FR-016 (C90-03/17/20): gitHooks resolves hooks dir via
  `git rev-parse --git-path hooks` + `core.hooksPath`; generated hook block
  backgrounds the refresh and arms a deadline; hook file writes are atomic
  (tmp+rename) and serialized.
- FR-017 (C90-10 + W2-A03/A04 + W2-C7): telemetry ingest serializes
  load→emit→save under a lock; export-run `operationId` validated like FR-012;
  bare `telemetry`/`vm` subcommands exit non-zero with usage;
  `taskProgressGuard` treats future timestamps as stale-flaggable, not immune.
- FR-018 (W3-OB1/OB2/OB3 + W2-B4 + C90-15 partial): observability-emit denylist
  is case-insensitive; `_state.json` writes are atomic and a corrupt state
  keeps the cap closed (`disabled` default true on parse failure);
  `configInvalidReported` is per-process once; support-bundle import caps
  file size; crash.js tmp entropy.
- FR-019 (W3-01/06/02): worktree-sweep removes prunable entries via
  `git worktree prune` and excludes the main worktree by cwd identity;
  provision-worktree probes tracked files against the worktree index it
  copies into.
- FR-020 (W3-AGG1..3 + W3-RV1/RV2 + W3-VC1..3): panel-aggregate counts a
  single CHANGES-REQUESTED and treats zero parseable blocks as
  `changes_requested` (fail closed); review-verdict computes the verdict on
  the full finding set before truncation and never emits an inconsistent
  verdict pair; verify-context includes `autonomyLevel` in `buildRequestKey`,
  `--autonomy` space-form is a flag-with-value, and `readFlagValue` rejects a
  next flag as value.
- FR-021 (W3-03/04 + W3-W3-05 + W3-PB1/PB2): reset-auto-permissions fails
  closed on corrupt/JSONC `settings.local.json` (no wipe; atomic locked write);
  stale-spec-check honors `replace_all:true`; task-budget-validator estimates
  `yarn test` full-suite cost non-zero; playbook-registry accepts CRLF
  frontmatter and does no sync `readdirSync` on the hook path.
- FR-022 (W3-QI1..QI4 + C90-18): queryIndex tolerates null/non-string
  `filePath` and escapes control chars in the cache key; importResolution
  guards non-string edge endpoints; `query-index.mjs` flag parser rejects
  flag-like values; the C80 top-level-await guard is backported to
  `template_project/.claude/ukit/index/{query-index,triage,resolve-context,
  impact-context}.mjs` (source of truth), matching the installed copies.
- FR-023 (W3-RR1/RI1/LED1): resumable-run drains + removes the journal under
  the journal lock; reinject-context compares `sessionId` before adopting a
  fresh route state; execution-ledger continuation sidecar RMW is locked.
- FR-024 (W3-TR1..TR3 + W3-skill + C90-13 + W2-A04 partial): routeResolver
  mid-path `api/` dirs get the `public-contract` floor and fastPath suppression
  is consistent with the veto; taskRouting does not parse the whole
  `.cache/index` per routed prompt (bounded/cached probe); `skill:audit`
  sanitizes `skillName`; pptx `thumbnail.py` clamps `--cols` to the documented
  3–6 range.

- FR-025 (W2-C3 + W2-A02): `ukit doctor` must not crash on corrupt
  `config.json`/`settings.json` — each corrupt read is reported as a doctor
  finding; WORKLOG line counting handles the POSIX trailing newline (a
  600-line file ending in `\n` passes, 601 lines still fails).

## 6. Fullstack scope

### Backend
All fixes are in `src/**` (canonical), `template_project/.claude/**` (shipped
runtime/hooks), and installed `.claude/**` mirror twins. Per-file mapping is
in each TASK file.

### Database / schema / migrations
N/A — no schema changes; state-file write atomicity/locking fixes only.

### API contract
N/A — no external API changes; hook stdin/stdout contracts preserved.

### Frontend UI and state
N/A — CLI/hook-only surface.

### Integration
Mirror parity: every `template_project/.claude/**` change must keep the
installed `.claude/**` twin byte-identical after sync
(`tests/consistency/installedMirrorSync.test.js` +
`tests/consistency/templateParity.test.js`).

### Security and permissions
Fail-closed posture preserved: deny gates, path sanitization (operationId,
skillName), denylist case-insensitivity, non-forgeable model-guard override.

### Performance
Hook deadline budgets must stay enforced (no new unbounded waits; sync IO
moved off the deadline-armed path); taskRouting probe must be O(1)/cached.

### Observability / logging
Telemetry rows not lost under rotation/concurrency; observability denylist
prevents secret leakage into JSONL.

### Deployment and rollback
No flags. Rollback = git revert per wave commit.

## 7. Data model

N/A — existing JSON state documents unchanged in shape; only write paths
hardened (atomicity, locking, dedicated sessionless bucket for compact
pressure).

## 8. API contract

N/A — internal modules only; function signatures preserved.

## 9. UI behavior

N/A — CLI exit codes/messages only (usage exits non-zero; corrupt-metadata
errors are explicit).

## 10. Edge cases

- Two hook processes writing the same JSON state concurrently.
- Corrupt/truncated JSON at every read site (must not default-open).
- EACCES/EIO vs ENOENT distinction on every stat/read.
- Shell quote-splicing, backslash escapes, `$(…)`, loops, path-qualified
  binaries in command text.
- Nested `tool_input` objects carrying same-named keys before the real field.
- Stalled HTTP response bodies; retries exceeding caller budget.
- Linked git worktrees (`.git` file, not dir); `core.hooksPath`.
- Future timestamps; single-reviewer verdicts; CRLF frontmatter.

## 11. Test matrix

| Area | Cases | Test file convention |
|------|-------|----------------------|
| Hook gates (sh/mjs) | bypass payload → deny RC=2 + repro script check | tests/hooks/ + tests/handoff/cycle*/ |
| src/ cores | happy + corrupt/concurrent/boundary | tests/core/, tests/cli/, tests/agentRuntime/, tests/security/ |
| Index CLIs | fixture → spawnSync assertion | tests/index/ |
| Drift/parity | template↔installed↔src consistency | tests/consistency/ |
| Fallback | if no mapped file | yarn test:release-core |

## 12. Acceptance criteria

- [ ] Every FR-001..FR-025 maps to a `done` TASK-C91-* row in INDEX.md.
- [ ] Each task's Verification Commands pass fresh (per-task narrowed set).
- [ ] Wave-boundary full `yarn test` passes.
- [ ] `tests/consistency/installedMirrorSync.test.js` + `templateParity.test.js`
      green — no template/installed drift introduced or left.
- [ ] No fixed bug ID left unfixed without an explicit out-of-scope line.

## 13. Migration / upgrade steps

N/A — fixes apply to sources; existing installs pick them up on next
`ukit update` (which is itself hardened by FR-015/FR-016).

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Model-guard override trust anchor | Executor chooses mechanism (env var / file outside gated paths / signed marker); must not be plain text in a file the gated model writes | Report confirms self-authorizable plain text is the bug |
| C90-15 pid-tmp fixes spread across 9 files | Assign each file to the task that already owns it (per-file note) | Keeps wave-1 file ownership disjoint |
| `sessionless` compact-pressure bucket key | Dedicated reserved key (e.g. `_sessionless`), never a sibling's record | Report's stated root cause |
| Low-severity bugs | All in scope — every low shares a task file with a medium/high | Guidance rule |
| Installed-mirror edit direction | Edit `template_project/` AND apply the same diff to the installed twin (they are committed identical copies; tests exercise both trees) | C90 cross-cutting note + test convention |

## 15. Review checklist

- [x] Mọi FR testable (each bug ID has a repro/evidence in the reports).
- [x] Mọi layer cover hoặc N/A có lý do (§6).
- [x] Không instruction mơ hồ — mỗi FR chỉ rõ file + hành vi.
- [x] Dependencies ghi rõ (không có — task độc lập theo file).
- [x] Phase 0 sweep: INDEX all-done, queue empty, WIP = none besides RUN.md
      cursor itself.
