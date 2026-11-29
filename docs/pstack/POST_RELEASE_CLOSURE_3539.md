# Post-release closure register — 3.5.39

Scope: hardening after 3.5.38 (unic-decision / unic-embedding). Base: `3d265913` (v3.5.38, untouched).

Companion records:
- Audit: `docs/pstack/DECISION_EMBEDDING_AUDIT.md`
- Decision eval: `.ukit/storage/sol-review/decision-eval-3539.json`
- Retrieval eval: `/tmp/ukit-retrieval-3539.txt` (summary below)

## Status vocabulary

Allowed statuses:
- RESOLVED_AND_VERIFIED
- DISPROVEN_WITH_EVIDENCE
- DUPLICATE_OF_RESOLVED_FINDING
- BLOCKED_EXTERNAL
- OWNER_DECISION_REQUIRED
- OPEN

"Tests passed", "primary disagrees" and "release already published" are never a closure reason on their own.

## A. Sol findings (16 disputed after the 3.5.38 round)

Each row: finding → actual problem / root cause → resolution → test evidence → status.

| Finding | Problem and root cause | Resolution in 3.5.39 | Test evidence | Status |
|---|---|---|---|---|
| R-6927ea9c checkpoint / rollback | The manifest kept only `prev` (a bin name), so a rollback needed a hand-written manifest. Root cause: the replaced manifest was discarded at commit. | The whole replaced manifest is kept in `semantic.prev.<gen>.json` next to its bin, named by `prevManifest`, so an interrupted commit keeps the old pointer. The bin carries a `binSha` content check. `restoreSemanticGeneration()` swaps it back or forward under the commit lock, with no provider call. A damaged previous generation is refused. 3.5.38 already had immutable generation bins and staging checkpoints. | `semanticLaneGeneration`: restore round-trip, damaged and same-size-corrupted previous generations never restored, interrupted commit keeps rollback, plus the existing staging/same-size-orphan cases | RESOLVED_AND_VERIFIED |
| R-3f2c3f2b secret query / out-of-root read | Fixed in 3.5.38: a query secret gate runs before fetch, and the build skips symlinks and anything outside the root. Re-checked here. | The no-consent query gate now also runs before fetch. | `semanticLaneOptIn` (asserts on URL and body), `semanticLaneGeneration` symlink case, `embedFailureMatrix` | RESOLVED_AND_VERIFIED |
| R-2a8dd70c consent at the runner | Consent was checked only at the background start. Query and builder still sent data for a non-consented repo. Root cause: no check at the dispatch boundary. | `semanticCandidates` and `buildSemanticVectors` check `embedOptedIn` before any request, and the builder re-checks before every batch. A revocation throws `CONSENT_REVOKED`: nothing committed, no retry. `index.semanticEmbed:false` revokes the store marker. | `semanticQueryCache` builder-consent cases: no consent → 0 requests; config false revokes; revocation mid-build → 1 request then throw, no manifest | RESOLVED_AND_VERIFIED |
| R-59a6b5a3 credential pairing | Fixed in 3.5.38: env/file credentials are paired, and an unpaired config sends nothing. | No change. | `embedPrecedence`, `gatewayDecisionEnsure` unpaired status | RESOLVED_AND_VERIFIED |
| R-c70b462d static contract check | Fixed in 3.5.38: a contract check runs before fetch, and v1 stores are never ranked. Gap: the query cache ignored the contract (see §5). | Cache key = `semanticCacheSignature` (lane, consent, generation, contract, live match). | `semanticQueryCache` 16-case matrix: URL/model/revision change, AUTO=0, no consent, new generation, failed query not cached — 9 of these failed before the fix | RESOLVED_AND_VERIFIED |
| R-4d652212 lock and commit atomicity | Root causes: (1) the reaper unlinked a dead mutex (unlink-after-check race); (2) the two-step `wx` fallback exposed an empty lock that a peer judged stale; (3) the generation check and the manifest write were not atomic. | (1) A dead mutex is cleared by atomic rename, and a live holder's mutex moved by mistake is restored. (2) An unparseable lock younger than 5 s counts as held. (3) The CAS commit runs under `semantic.commit.lock` (check gen → write prev → write manifest → retire bins), and a held lock defers. The test seam `hooks.beforeReplace` was removed from production code. | `embedLock` (young lock, dead/live reaper), `embedLockRace` (2 real processes, condition barrier), `semanticLaneGeneration` "commit fencing" | RESOLVED_AND_VERIFIED |
| R-0833431d lost follow-up | Fixed in 3.5.38: one follow-up pass plus at most one late pass, never after an error. | The test now runs in the foreground so every pass is observable (3 requests, then stop). | `embedLockRace` late-pending pair, `embedLock` follow-up | RESOLVED_AND_VERIFIED |
| R-af9672d0 budget vs incremental, no-op generation | No-op generation rotation was fixed in 3.5.38. Remaining gap: a background no-change refresh still sent one probe request. | Background no-change runs send 0 requests. A query that sees a new vector size leaves `embed.recheck`, so the next refresh probes and rebuilds. Foreground runs always probe. The budget (`UKIT_EMBEDDING_MAX_AUTO`, 3000) applies to background runs only, and foreground runs are unbounded by design. | `semanticLaneGeneration`: unchanged tree → `calls == []`; recheck → rebuild → zero again; revision change never skipped | RESOLVED_AND_VERIFIED |
| R-02a8482a gatewayDecision TOCTOU | Read-compare-write ran without a lock: two UKit writers could interleave between compare and rename. | A shared `gatewayDecision.json.lock` (wx, dead-pid/age takeover) wraps the re-read, compare and fsynced write. The file mode is preserved (new files 0600), and the tmp file is removed on failure. The install fill re-merges exactly once. Residual: a non-UKit editor inside the locked compare→rename window is not detectable without OS locks (documented). | `gatewayDecisionConcurrency` (15): concurrent installs and migrations, live/dead lock, external edit, crash before commit, 0640 kept, read-only dir, invalid JSON | RESOLVED_AND_VERIFIED |
| R-569bb00e status completeness | `--status` reported an invalid dimension as its source, and the lane-off display built a config with a dummy key. Also found: `--scheme` alone fell through to status. | `fieldSource` validity check; probe URL `http://status.invalid` with no key; `--scheme` alone now saves. | `gatewayDecisionConcurrency` status cases and the `--scheme` case | RESOLVED_AND_VERIFIED |
| R-62e89dda prompt authority / missing facts | Lesson instruction and data were mixed in one string. No rule said that state is data, not authority. | `LESSON_INSTRUCTION` is a constant, separate from lesson items. An untrusted-state rule (≈ +39 tokens) is in protocol and its mirror. STOP, authorization and release stay deterministic: no gate imports the decision client. | `lessonInjection`, `runtimeDecide` P-358 cases; live eval: false authorization 0/24 | RESOLVED_AND_VERIFIED |
| R-3a0212a5 wasted route-shadow calls | Every prompt made 2 shadow calls by default. | `routeShadow.enabled:false` by default, with a daily budget, SIGKILL timeout, reject cooldown, and the Codex inline path skipped. Stage defaults are in the audit §9. | `routeShadowBudget` (15); measured 2 → 0 calls per prompt | RESOLVED_AND_VERIFIED |
| R-07e2db6d prompt A/B on the same transport | The 3.5.37 prompt could not run on the current transport: its per-question tool names `a.b#c` failed the gateway regex `^[a-zA-Z0-9_-]+$`. That is the root cause of the legacy 400, inferred from code; the live 400 was not re-sent. | `--variant legacy-normalized` runs the old prompt text with normalized names on the same live transport. 40 cases (tune 13, holdout 8, adversarial 4, holdout2 15). | `decision-eval-3539.json`: legacy 0.864 / invalid 0.091; current 0.909 / 0; compact 0.886 / 0; prompt tokens per call 2740 / 2779 / 2738, about 2.38–2.42k per question; p50 ≈ 2.0 s | RESOLVED_AND_VERIFIED |
| R-6458503b retrieval and context measurement | The before/after corpus, request counts and store/RAM were done in 3.5.38. The agent-context token A/B had no harness. | Live re-run on the current store (24 queries, 8 holdout): fused R@1 0.583, R@5 0.958, MRR 0.734; lexical 0.500 / 0.833 / 0.626. Fused misses dropped from 2/24 to 1/24; the remaining miss is a VI docs query on a holdout case, left as is (no tuning on holdout). A no-change refresh sends 0 requests (test). The agent-context token A/B is NOT_MEASURED (no with/without harness). | `/tmp/ukit-retrieval-3539.txt`, `semanticLaneGeneration` zero-request test | OPEN (context-token A/B not measured; everything else verified) |
| R-5e088aa2 bundle snapshot | Fixed in 3.5.38: every `diff --git` header is validated, and a failed diff is distinct from an empty one. | No change. Re-verified by the full gate. | `solReviewBugfix` | RESOLVED_AND_VERIFIED |
| R-100adae7 audit traceability / isolated install | Checklist and register existed. Missing: an outbound allowlist guard and isolated-HOME install evidence. | `noLocalInference` now pins the exact set of outbound-capable files (9, each with a reason). Isolated-HOME install/upgrade from the registry is recorded in §E after publish. | `tests/audit/noLocalInference.test.js`, §E | RESOLVED_AND_VERIFIED only with §E consumer evidence; until then OPEN |

Fixed earlier and kept: R-d0fb2b84 (CLOSED), R-b91fd858 (VERIFIED), R-b747d4f9 (VERIFIED; release order).

## B. Prompt sections → resolution

| § | Item | Result |
|---|---|---|
| 3 | Consent at every outbound path; revoke = stop, no retry, no commit; legacy store is not consent; no cross-project consent (manifest and config are per repo); never auto-enabled | Done (R-2a8dd70c) |
| 4 | gatewayDecision.json TOCTOU, preservation, mode, tmp cleanup, controlled-timing tests | Done (R-02a8482a) |
| 5 | Stale semantic cache root cause + matrix (output, attribution, request count) | Done (R-c70b462d) |
| 6 | Atomic reaper, `wx` fallback, test seams out of production, lifecycle and rollback | Done (R-4d652212, R-6927ea9c). Lifecycle: Build → Validate (contract and size) → Commit (CAS) → Publish (manifest rename) → Activate (query contract match) → Retire (bins other than current and previous). Rollback types: data = `restoreSemanticGeneration`; generation = prev manifest; config = revert the gateway values (the store ranks only on contract match); app = install the previous npm version (store format v2 unchanged). NAS: hard-link-less volumes use the O_EXCL fallback with the 5 s grace. SMB/NFS rename atomicity is not claimed. |
| 7 | Decision consumer chain, legacy 400, normalized benchmark, denominator, holdout, no hardcoded model | Done (R-07e2db6d, R-62e89dda). The model comes from config aliases only. |
| 8 | Route shadow, stage defaults, counters | Done (R-3a0212a5) |
| 9 | Retrieval misses and expanded eval | Fused misses 2 → 1. The decision eval gained holdout2. The context A/B is not measured. |
| 10 | Measurement | No-change refresh: 0 requests (test). Retrieval p50/p95: fused 64/1273 ms, lexical 6/41 ms. Embedding cost: rebuild 2,505 files / 77 s / 2.58 MB (3.5.38). Decision tokens: see R-07e2db6d. RSS during rebuild ≈ 165 MB (3.5.38). Context-token A/B: NOT_MEASURED. |
| 12 | Cleanup | Removed the `semanticStoreSignature` export and the `hooks.beforeReplace` / global `gatewayHooks` test seams (a per-call `beforeWrite` parameter remains, not reachable from the CLI). Replaced the fixed 400 ms sleep barrier. No local-inference packages (guard test). |
| 13 | Provider failure matrix via stub | Done: 100 cases (`tests/helpers/failureStub.js`) |
| 14 | Cross-platform | NOT RUN. `cross-platform-ci.yml` is owner-invoked only (`/ukit:ci-check`, header policy), so macOS is the only actual platform. Windows and Linux are unavailable. |
| 15 | Tests | Sleep barrier replaced with a condition barrier. The full gate is recorded in the release report. |
| 17 | Zero-local-inference allowlist | Done |
| 18 | Owner host (read-only) | Global CLI 3.5.37. `~/.ukit/storage/gatewayDecision.json` is 0600, 657 B, and has base URL, key set (value not read), scheme auth-token, model unic-embedding and dimension 1024; `UKIT_EMBEDDING_REVISION` is missing and is added on the next `ukit update`. No stale lock. Repo store: v2, opted in (foreground), 2,514 files, 1024 dims, contract match. Nothing was changed on the host. |

## C. Requirements without a task (§11)

| Req | Text (verbatim) | Reconciliation | Status |
|---|---|---|---|
| R-80 | "Do not implement it as a one-time recommendation or temporary memory entry" | The test-design policy is a permanent rule: TEST-02 in root/template CLAUDE.md and AGENTS.md, plus `testing-quality` § Writing Memory-Safe Tests and the `test-batches.mjs audit` check. It is not a memory note. | RESOLVED_AND_VERIFIED (CLAUDE.md:107) |
| R-132 | "Do not depend exclusively on semantic memory recall" | The rule is loaded deterministically (always-loaded CLAUDE.md and the skill) and is not left to recall. Retrieval is fused lexical + semantic, and lexical still answers when semantic is off or not consented. | RESOLVED_AND_VERIFIED (`semanticQueryCache`, `noLocalInference`) |
| R-134 | "Do not fill every agent prompt with large testing documentation" | TEST-02 is one line. Detail lives in the skill and the `memory-safe-tests.md` reference, loaded on demand. | RESOLVED_AND_VERIFIED |
| R-67…R-76, R-140…R-153, R-185…R-198, R-213 | P-108 test-design questions | Covered by TEST-02 and the `testing-quality` sections (category, case count, budget per file, fixtures and teardown, isolation, batches). This cycle followed them: new tests are split into focused files under 40 cases each (16/15/15/32…), use tmp HOME/repo with no owner data, have no fixed sleeps, and the full suite runs through batches. R-152 is marked "conflict" in the journal, but it agrees with R-153: meaningful coverage without dropping required coverage. | RESOLVED_AND_VERIFIED |
| R-255…R-261, R-270, R-286 | P-145 Sol/primary negotiation rules | Followed: every Sol finding has a counter or fix with evidence (this register), no scope widened for the reviewer, real bugs fixed. R-257/R-260/R-261 are marked "conflict" in the journal; they are consistent with each other and were applied together. | RESOLVED_AND_VERIFIED |
| R-1, R-2, R-3, R-16, R-17, R-30, R-32, R-232, R-242, R-345, R-353, R-355 | Status questions ("xong chưa", "còn lỗi không"…) | These are questions, not requirements. The answer is this register plus the final report. | NOT_APPLICABLE (question) |
| R-318, R-322, R-324, R-344, R-365, R-390 | Sol speed / parallel plan / advisory-mode wishes (earlier cycles) | Shipped in 3.5.27–3.5.37 (CHANGELOG). Not touched in this cycle. | RESOLVED earlier (CHANGELOG 3.5.27–3.5.37) |
| R-395 | Global vs per-project settings | `~/.ukit/storage/gatewayDecision.json` is global. Per-repo consent is the only per-project embedding setting, by design (§3). | RESOLVED_AND_VERIFIED |

## D. Sol completion round (new task, 3.5.39) — counter-review

Ran `sol-review advise --stage completion` (new run, not the 3.5.38 approval). It raised 5 CRITICAL, 4 CONCERN and 2 MINOR findings. Each was checked against the code.

| Sol id | Claim | Verdict | Action and evidence |
|---|---|---|---|
| F-4d88cb34 | No consent check before the probe or before the commit; `optIn` ignored a later revocation | ACCEPTED | `guard()` runs before the probe, every batch and the commit. A foreground grant yields to an explicit revocation made after the start. Tests: "revocation during the probe…", "revocation during the last batch…". The guard just before the probe covers the file-scan window after the start check; deleting it turns no test red (no seam inside the scan, by design), so it is defense-in-depth. |
| F-0dc53859 | Consent not bound to the destination; redirect follows | ACCEPTED | url/model/key/scheme are pinned (`CONFIG_CHANGED`), and `redirect:'error'` is set. Tests: "gateway/model change mid-run", "redirecting endpoint is refused" (red without the fix) |
| F-b2ad9951 | Intermediate symlink not covered; check and read not atomic | ACCEPTED | The canonical path must equal the indexed path, and the file is opened with `O_NOFOLLOW` plus an `isFile` check. Test: "intermediate directory replaced by a symlink" (red without the fix) |
| F-db3b5f60 | A crash between the prev write and the manifest write loses the rollback | ACCEPTED | Per-generation `semantic.prev.<gen>.json` named by the manifest; the old file is untouched until retirement. Test: "a commit interrupted after writing its previous-manifest file…" |
| F-525c1520 | Same-process builds share gen/tmp names; a deferred build could delete the winner's bin | ACCEPTED | Random suffix on gen and tmp; the bin is written only after the CAS check, under the lock. Deferral writes nothing. |
| F-fd1e3e6a | Retire may remove an uncommitted bin; same-size corruption not detected | ACCEPTED | The bin is written under the lock (retirement never sees an uncommitted bin); `binSha` check. Test: "same-size corrupted previous bin is refused" |
| F-1b16b983 | Age takeover steals a live writer's gateway lock | ACCEPTED | A live pid is never taken over; age applies only to an unreadable lock. Test: "a live holder whose lock is older than the stale age…" (red without the fix) |
| F-4983b1bc | `UKIT_INDEX_EMBED_AUTO=1` in a shell profile applies to every repo | PARTIALLY_ACCEPTED | By design and documented (CHANGELOG, `--status` names the source "env UKIT_INDEX_EMBED_AUTO=1"). The variable is an owner-set global consent; nothing sets it automatically. Per-repo consent is `index.semanticEmbed` or a foreground run. No code change. |
| F-287f7938 | A refresh deletes a newer recheck marker | ACCEPTED | Compare-content removal. Test: "a recheck marker rewritten while the probe runs…" (red without the fix) |
| F-ffa0c847 | Register traceability | ACCEPTED | R-100adae7 is no longer closed without §E consumer evidence; acceptance = the test named per row. |
| F-9f116ea7 | Empty unchanged store rotates the generation | ACCEPTED | The no-change path covers `docs.length === 0`. Test: "an empty store with no change…" (red without the fix) |
| F-ba4d26d1 | "Test seams removed" overstated | ACCEPTED (wording) | `hooks.beforeReplace` and the global `gatewayHooks` were removed. A per-call `beforeWrite` parameter remains on `ensureGatewayDecisionFile`; it is not reachable from the CLI or install. |

Code-reviewer agent (unic-opus): APPROVED-WITH-MINOR.
- Important: a torn-read flake in the gateway "held lock" test. Fixed with an atomic holder write; 5/5 consecutive passes.
- Minor: route-shadow guard file not written atomically. Fixed with tmp + rename.
- Minor: the commit lock has no age ceiling on pid reuse. Accepted residual; the lock is held for milliseconds and the reaper handles dead pids.
- Minor: document the foreground-overrides-earlier-revocation rule. Done in CHANGELOG.

### D2. Sol round 2 — counter-review

A second completion round found 4 CRITICAL, 5 CONCERN and 2 MINOR findings. All were checked against the code.

| Sol id | Severity | Verdict | Fix and evidence |
|---|---|---|---|
| F-1a6c30f9 | CRITICAL | ACCEPTED | The consent snapshot is AUTO plus the raw repo config. The guard runs after the bin/prev writes and before the manifest rename, and cleans up on failure. Tests: `semanticLaneRound2` "revocation after the last request", "NEW revocation stops a foreground run", "unchanged revocation + foreground completes" |
| F-07532b4e | CRITICAL | ACCEPTED | Post-open realpath plus an ino/dev match with the opened handle. The existing `semanticLaneGeneration` symlink/parent cases pass |
| F-0d52ca7c | CRITICAL | ACCEPTED | Live `git ls-files` filter; the secret scan runs on the untruncated source. Tests: "file ignored after the last build", "secret split by the descriptor cut" |
| F-e6a0c5dc | CRITICAL | ACCEPTED | The prev bin is hashed under the commit lock. Without a verifiable checksum there is no rollback target. Test: "pre-3.5.39 store: checksum recorded, same-size corruption refused" |
| F-b2d7d737 | CONCERN | ACCEPTED | The checkpoint is published under the commit lock, with active and staging gen checks. Tests: "checkpoint not saved while lock held", "every manifest names an existing bin" |
| F-3167783d | CONCERN | ACCEPTED | Unique marker content; rename-aside clear with restore. Test: "marker rewritten … survives" |
| F-4d85ba1b | CONCERN | ACCEPTED | An empty `.reap` older than 5 s counts as dead. Test: "empty reaper mutex older than the grace period" |
| F-f693c521 | CONCERN | ACCEPTED | dims and revision are pinned (`CONFIG_CHANGED`); status and cache use the dimension target. Tests: revision/dimension mid-run, `--status` mismatch |
| F-6d7e9623 | CONCERN | ACCEPTED | Locked budget claim that fails closed. Test: `routeShadowBudget` "held budget lock fails closed; stale lock taken over" |
| F-64c194a9 | CONCERN | PARTIALLY_ACCEPTED | Consumer verification is in §E after publish. The context-token A/B stays OPEN (NOT_MEASURED; no harness) and is not claimed |
| F-753478a1 | MINOR | ACCEPTED | Bench consistency counts only keys answered in all runs |
| F-247a0e14 | MINOR | ALREADY_RESOLVED | WORKLOG wording fixed. The C85/C87 entries were rotated to `docs/WORKLOG_ARCHIVE.md` (lines 4 and 16), not deleted |

Targeted run after round 2: 14 files, 240/240; `routeShadowBudget` 16/16.

### D3. Sol round 3 (final, max 3 rounds)

| Sol id | Severity | Verdict | Fix and evidence |
|---|---|---|---|
| F-ad77121a | CRITICAL | ACCEPTED | `atomicWrite(file, data, beforeRename)`: the consent/destination guard runs after the tmp write+fsync+close, immediately before the rename, for both the active manifest and the checkpoint manifest. On a stop, this run's bin/prev/tmp files are removed. Test: "revocation after the manifest tmp is written but before its rename" (red without the fix) |
| F-8a161878 | CRITICAL | ACCEPTED | `rescope(batch)` re-reads the live git file set before every batch (`SCOPE_CHANGED`). A git repo that cannot be listed sends nothing (`SCOPE_UNVERIFIED`). Tests: "file ignored while an earlier batch is in flight" (red without the fix), "git repo whose file list cannot be read" |
| F-cc0738de | CRITICAL | ACCEPTED | `loadStore` requires a matching `binSha` for every `semantic.prev.*` target, v1 included. Test: "v1 previous generation … refused after same-size corruption" (red without the fix) |
| F-660c318a | CONCERN | ACCEPTED | The checkpoint CAS reference is taken from the same snapshot whose vectors are reused (`staging.manifest.gen`) |

Round-2 outcomes recorded with Sol (`--resolve` ×10, `--dismiss F-247a0e14`). Targeted run after round 3: 15 files, 261/261.
The round limit (3) is reached, and no further Sol round is run. These findings are closed by tests, not by Sol approval.

### D4. Code-reviewer (unic-opus) on rounds 2–3: CHANGES-REQUESTED → fixed

| Finding | Verdict | Fix and evidence |
|---|---|---|
| Important: a root inside a git work tree (monorepo package, no own `.git`) skipped the live ignore check | ACCEPTED | `git rev-parse --is-inside-work-tree` decides. Outside a work tree → files.json as is. A `.git` that cannot be read, or any other git error → `SCOPE_UNVERIFIED`. Test: "root nested inside a git work tree…" |
| Minor: route-shadow stale takeover non-atomic; the unlock removed another process's lock | ACCEPTED | Token-owned lock. The takeover re-checks staleness after the rename and puts a fresh lock back. Unlock only on a token match. Test: 20 concurrent claims ≤ maxPerDay, and another owner's lock survives |
| Minor: `recordRouteShadowOutcome` wrote without the lock | ACCEPTED | Runs under the same lock |
| Minor: checkpoint staging-gen check untested | ACCEPTED | Test: "checkpoint replaced by another build during the run is not overwritten" |
| Minor: recheck marker briefly absent during rename-aside | ACCEPTED as residual | Worst case is one background refresh skipping a probe. The next query size check re-creates the marker. No data is sent or lost |

The failure-matrix spawn spy now records the command. The build may run local `git` (file listing, no network). Query paths stay spawn-free.
