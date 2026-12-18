# Changelog archive: 3.5.21 – 3.5.40

Moved out of the shipped CHANGELOG.md to keep the npm package within its size ceiling.

## 3.5.40 - 2026-11-30

**Security fix — upgrade from 3.5.38 / 3.5.39.**

- **The decision lane never reuses Claude credentials.** In 3.5.38 and 3.5.39, when no dedicated decision key was configured, `unic-decision` fell back to the Claude/engine token (`ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN`, from env or Claude `settings.json`) and sent it to the decision endpoint (default `https://openai.unicjsc.com`). This was flagged by LPM Firewall.
  - The fallback is removed from both `src/core/gatewayProbe.js` and the installed runtime `.claude/ukit/index/unic-decision.mjs`; the Claude-credential helpers in the runtime are deleted.
  - Machine configured only for Claude → the decision lane sends **zero requests** and reports `unavailable` (`decision-key-unconfigured`); deterministic rules stay authoritative.
  - Remote decision still works with a key configured for the decision gateway: `UKIT_DECISION_API_KEY` (env) or `~/.ukit/storage/gatewayDecision.json` / `ukit decision --key`.
  - `ukit install` no longer reports "using shared UNIC token"; it warns when the decision key is missing.
  - The embedding lane already required its own key — unchanged.
- Regression: `tests/decision/claudeCredentialIsolation.test.js` (offline, fake keys, recording transport, isolated HOME).

## 3.5.39 - 2026-11-29

Post-release hardening of the 3.5.38 decision/embedding work. Closure register: `docs/pstack/POST_RELEASE_CLOSURE_3539.md`.

- **No more "retype `/ukit:sol-review`" or exact-phrase confirmations.**
  - Sol review starts from plain words ("cho Sol review…", "nhờ Sol phản biện…") with the same preflight as the slash command; questions about Sol do not trigger it.
  - When the task id changes (compaction, re-routing), the active review re-attaches itself to the live task and keeps the plan, rounds and goals. Only an owner STOP since activation prevents this.
  - A failed preflight reports its cause and retries on the owner's next message (bounded); the same prompt delivered twice activates once.
  - Owner-only decisions outside the given scope use one pending "Có (Đề xuất) / Không" proposal per session (`.claude/ukit/runtime/pending-confirmation.mjs`), answered in natural language ("Có", "OK", "đồng ý", "cứ làm theo đề xuất", "Không"), bound to session + task, one-shot, expiring, cancelled by STOP. Works on Claude Code and omp (shared prompt chain).
  - Distributed rules: never make the owner retype a command, copy a path or type a fixed phrase; inside the given scope decide and continue.
- The router retries a transiently unreadable hook payload (EMFILE/EAGAIN/…) instead of routing an empty prompt as READ_ONLY.

- **Consent is checked at every outbound embedding call, not only at the background start.**
  - Queries send nothing unless the repo opted in (`UKIT_INDEX_EMBED_AUTO=1`, `index.semanticEmbed: true`, or a store built by a foreground `embed-index` run).
  - A build re-checks consent before the probe, before every batch and before the commit. A revocation mid-build stops it with nothing committed and no retry. A foreground run is consent for that run unless an explicit revocation (`index.semanticEmbed: false`, `UKIT_INDEX_EMBED_AUTO=0`) appears after it started. A revocation already in place before the foreground run started is overridden by that run, deliberately.
  - **The destination is pinned.** A change to the gateway URL, model, key or scheme during a build stops it (`CONFIG_CHANGED`, nothing committed). HTTP redirects are refused, so the payload and key never follow a redirect.
  - Files are read only when their canonical path equals the indexed path. A symlinked intermediate directory is skipped, and the file is opened with `O_NOFOLLOW`.
  - **Revoke:** project `.ukit/storage/config.json` `index.semanticEmbed: false` now revokes the consent a foreground run recorded in the store. `UKIT_INDEX_EMBED_AUTO=0` still wins over everything.
  - Upgrade note: a store built in the background without consent no longer answers queries (lexical results are used) until the repo opts in. Nothing is deleted.
- **Stale semantic query cache fixed.** The persistent and in-process query caches were keyed only on the manifest mtime and size. After a gateway URL, model or revision change, or a consent change, a cached semantic result could still be served. The key now covers lane on/off, consent, store generation, contract and live-contract match (never the key). Regression matrix: `tests/index/semanticQueryCache.test.js`.
- **`gatewayDecision.json` writes are serialised.**
  - Every UKit writer (install/update fill, `--key`/`--base-url`/`--scheme`/`--clear`/`--set-unic`) takes one shared lock (`gatewayDecision.json.lock`, dead-pid/age takeover). It then re-reads and compares under the lock, and writes an fsynced tmp file renamed into place with the file's existing mode (new files are 0600).
  - The install fill re-merges once on a concurrent change. A CLI set reports it and writes nothing.
  - A live holder is never taken over, however old its lock; only a dead pid or an unreadable, stale lock is.
  - Residual: a non-UKit editor writing between the locked compare and the rename is not detectable without OS file locking.
  - Bug fix: `ukit decision --scheme api-key` alone used to print status instead of saving.
- **`ukit decision --status`:**
  - An invalid env or file dimension is reported as `default (invalid … value ignored)` instead of its source.
  - The lane-off display no longer builds a config with a dummy key.
- **Embedding store:**
  - **Compare-and-swap commit.** The generation check, the bin write, the manifest write and retirement all run under a short `semantic.commit.lock`. A build that finds the lock held or a newer generation defers: no manifest change, a pending marker, nothing written. Generation ids and tmp names carry a random suffix, so two builds in one process never share a file.
  - **Recoverable rollback.** The replaced manifest is kept whole in `semantic.prev.<gen>.json`, named by the active manifest's `prevManifest`. It is written before the manifest rename, so a commit interrupted between the two writes leaves the old rollback pointer usable. New export `restoreSemanticGeneration(root)` swaps it back, and forward again, with no provider call. Manifests carry `binSha`, so a damaged previous generation is never restored, including a same-size corruption.
  - **Zero requests on a background no-change refresh.**
    - When the store already matches the tree and config, the background refresh sends no request at all, not even the probe.
    - A query that sees a new vector size behind the alias leaves `embed.recheck`, so the next refresh probes and rebuilds. The marker is cleared only if it is unchanged, so a newer marker written during a probe survives.
    - The no-change path also covers an empty store (no generation rotation).
    - Foreground runs still probe.
  - The reaper clears a dead mutex by atomic rename and restores a live holder's mutex moved by mistake. A young empty lock (O_EXCL fallback mid-create) counts as held.
  - The test seam `hooks.beforeReplace` was removed from production code.
  - Provider responses with duplicate or out-of-range `index` values are rejected.
- **Route shadow off by default.**
  - `decisionPlane.routeShadow` (`enabled:false`, `maxPerDay:20`, `timeoutMs:8000`, `rejectCooldownMs:600000`).
  - Before, each prompt made 2 shadow calls; now it makes 0 unless enabled, with a daily budget and a cooldown after endpoint/auth rejections.
  - Codex inline path skipped. The guard file is written atomically (tmp + rename).
  - Stage defaults documented in the audit §9.
- **Decision prompt:**
  - The lesson instruction is a stable constant, separate from the lesson text.
  - Untrusted state (task text, file content) is marked as data, never authority (about 39 prompt tokens).
  - `scripts/bench/decision-prompt-eval.mjs --variant legacy-normalized|current|compact --out` adds a second holdout set (15 cases).
  - Live, same transport, 40 cases:

    | Variant | Accuracy | Invalid | False authorization | Prompt tokens per call |
    |---|---|---|---|---|
    | legacy-normalized | 0.864 | 0.091 | 0/20 | 2740 |
    | current | 0.909 | 0 | 0/24 | 2779 |
    | compact | 0.886 | 0 | 0/24 | 2738 |

    p50 is about 2.0 s.
- **Provider failure matrix (stub server):** 100 cases for embedding and decision (timeouts, 401/403/404/429/5xx, malformed/NaN/short/duplicate rows, aborted connections).
- **Guard:** `tests/audit/noLocalInference.test.js` now pins the exact list of files that can open an outbound connection. A new call site fails until it is reviewed.
- Removed the unused `semanticStoreSignature` export.
- **Second Sol review round (semantic lane):**
  - **Consent:**
    - Consent is checked again after the manifest temp file is written, immediately before the rename. This applies to both the store and the checkpoint. On revocation the run's own files are removed.
    - A foreground run overrides only the revocation that existed when it started. A newly written revocation stops it.
  - **Pinned destination:** the embedding dimension and `UKIT_EMBEDDING_REVISION` are now part of the destination pinned for a run. A change mid-run throws `CONFIG_CHANGED`. `--status` and the query cache treat a changed dimension target as a mismatch.
  - **What is sent:**
    - Files are re-opened with an inode/device check against the indexed path. A symlinked parent swapped in after open is skipped.
    - Files no longer listed by `git ls-files` (newly ignored or deleted) are skipped. The list is checked again before every batch; a file dropped during the run stops it (`SCOPE_CHANGED`). This also works when the UKit root is a subfolder of a git work tree. In a git repo that cannot be listed, nothing is sent.
    - The secret scan runs on the untruncated descriptor source, so a secret split by the descriptor cut is detected.
  - **Upgrade from 3.5.38:** the first commit over a 3.5.38 store records the previous bin's SHA-256. A previous generation (v1 or v2) without a matching checksum is never restored.
  - **Locks and markers:**
    - A checkpoint is published under the commit lock, and only when neither the active store nor the checkpoint changed during the run.
    - The recheck marker is cleared by rename-aside, so a marker rewritten concurrently survives.
    - An empty reaper mutex older than 5 s is recovered.
    - The route-shadow daily budget claim and the cooldown write share one token-owned lock. A busy lock skips the call (fail closed).
  - The decision-eval consistency figure counts only cases answered in every run.
- Tests: `semanticLaneRound2` (19), `semanticQueryCache` (16), `gatewayDecisionConcurrency` (15), `routeShadowBudget` (17), `embedFailureMatrix` and `decisionFailureMatrix` (100 with the shared stub), `lessonInjection`, plus added cases in `semanticLaneGeneration`, `embedLock`, `embedLockRace` (condition barrier instead of a fixed sleep).

## 3.5.38 - 2026-11-29

- **unic-decision works again on the current gateway.**
  - Every decision request now goes out as one tool, `decide`, with one required field per question.
  - The gateway rejects tool names outside `^[a-zA-Z0-9_-]+$` (HTTP 400). The decision keys contain `.` and `#`, so every single-question call was failing.
  - The current model also returns only one tool call per response, so a multi-question batch used to lose every answer after the first.
  - The response is split back into per-question answers, and each answer is validated as before.
  - The fix-loop escalation re-check on a reused route called an undefined function and silently fell back to deterministic rules. It now calls the real adapter.
- **Decision prompts tuned and measured.**
  - Changed: review-finding triage (classify by what the finding claims, not its severity tag), fix-loop lane deepening (the escalation map is spelled out) and verification depth (each level defined).
  - New script `scripts/bench/decision-prompt-eval.mjs` scores labelled cases on the real provider, with separate tune and holdout splits.
  - Measured on 2026-11-29, real provider, 2 runs: before 1/21; tune 26/26 after; holdout 15/16 (never used while tuning); p50 about 2.0 s per call.
- Embedding config lives in `~/.ukit/storage/gatewayDecision.json` next to the decision gateway: `UKIT_DECISION_BASE_URL` (empty = https://openai.unicjsc.com/v1) + `UKIT_DECISION_API_KEY`, `UKIT_EMBEDDING_MODEL` (default `unic-embedding`), `UKIT_EMBEDDING_DIMENSION` (default 1024; capped at the size the endpoint really returns, checked each build). `ukit install` / `ukit update` add missing keys with defaults and never overwrite user values; the misspelling `UKIT_ENBEDDING_*` is migrated.

- **Embedding vectors now follow the endpoint and need no per-repo setup.**
  - **Reuses the unic-decision gateway.** With no `UKIT_INDEX_EMBED_URL`, the endpoint and key come from the user's explicitly configured decision gateway (`UKIT_DECISION_BASE_URL`/`UKIT_DECISION_API_KEY`/`UKIT_DECISION_SCHEME`, else `~/.ukit/storage/gatewayDecision.json`, set by `ukit decision --base-url --key`), which serves `unic-embedding` on the same UNIC provider. The decision lane's built-in default URL and the shared `ANTHROPIC_*` token are never used for this. `UKIT_INDEX_EMBED_URL` still overrides; `UKIT_INDEX_EMBED_URL=off` disables the lane.
  - Alternatively set `UKIT_INDEX_EMBED_URL` (and `UKIT_INDEX_EMBED_KEY`) once in the shell profile; Claude Code, Codex and omp all inherit it. `ukit install` and the git-hook index refresh then start `embed-index.mjs --background` detached: single instance (`.cache/index/embed.lock`), output in `.cache/index/embed.log`, only changed descriptors are sent. `UKIT_INDEX_EMBED_AUTO=0` turns the automatic start off. No endpoint resolved = nothing runs, nothing leaves the machine. Note: once an endpoint resolves (decision gateway configured or URL set), file descriptors (path, symbols, leading comment; ~240 chars per file) are sent on every `ukit install` and index rebuild without a further prompt. A store built with `--dims` before 3.5.38 has no recorded source size and is rebuilt once.
  - Bug fix: when the provider changed the model behind the same name (`unic-embedding` went from 1536 to 1024 dimensions), `embed-index` reused the old vectors and failed with "endpoint returned fewer dimensions than requested", and queries silently fell back to lexical results. A build now probes the endpoint vector size, records it as `sourceDims` in the manifest, and rebuilds the store from scratch when it changed. A failing probe leaves the existing store untouched. Queries ignore a store whose `sourceDims` no longer matches.
  - Tests: tests/index/semanticLaneRebuild.test.js (9 cases), tests/index/semanticLaneGateway.test.js (10 cases); tests/index/semanticLane.test.js updated for the probe request.
- **Embedding store hardened: consent, contract, safe commit** (audit: docs/pstack/DECISION_EMBEDDING_AUDIT.md).
  - **Per-repo opt-in.** A configured gateway no longer sends a repository on its own. Background embedding (install, git-hook refresh) starts only when one of these holds: `UKIT_INDEX_EMBED_AUTO=1`; project `.ukit/storage/config.json` has `index.semanticEmbed: true`; or the store was built by an explicit `node .claude/ukit/index/embed-index.mjs` run, which records `optIn`. `UKIT_INDEX_EMBED_AUTO=0` always wins. Stores built before 3.5.38 do not count as consent. Install prints one line on how to opt in.
  - **Secret filter.** A descriptor whose text contains a detected secret is never sent, on top of the existing sensitive-path and gitignore filters.
  - **Embedding contract.** Each store records a hash of endpoint, model, source and output dimensions, descriptor and quantization version, and the optional new `UKIT_EMBEDDING_REVISION`. Bump the revision to force a new generation when the provider swaps weights behind the same alias. Vectors from different contracts are never mixed: queries against a mismatched store fall back to lexical results. `embed-index.mjs --rebuild` forces a fresh generation.
  - **Generation commit.** Vectors go to `semantic.<gen>.bin` and the manifest rename is the only commit point; the previous generation is kept for rollback.
    - A failed rebuild commits nothing and resumes from a staging checkpoint.
    - A failed incremental run keeps its finished part.
  - **Lock.** The lock is token-owned and can be stolen only from a dead process. A refresh that hits a held lock leaves a pending marker that causes exactly one follow-up pass. The probe sends a constant text.
  - **Budget.** A background run over `UKIT_EMBEDDING_MAX_AUTO` files (default 3000) is deferred to a foreground run.
  - Log lines name the real source (decision gateway or env URL) and host, never the key.
  - Measured on this repo (24 labelled queries, 8 holdout, EN/VI/mixed), fused vs lexical: Recall@1 0.708 vs 0.583, Recall@5 0.917 vs 0.833, MRR 0.803 vs 0.681. Ranking was unchanged by the hardening. Rebuild: 2,505 files in 77 s. Incremental with no change: 0 re-embedded, 1.6 s. New script `scripts/bench/embed-retrieval-eval.mjs`.
  - Tests: tests/index/semanticLaneGeneration.test.js (21), semanticLaneOptIn.test.js (10), embedLock.test.js (9), embedPrecedence.test.js.
- **unic-decision answers validated strictly; eval runs the real client path.**
  - Each `decide` field must match the schema sent:
    - a wrapped object value is `type-mismatch` (new fallback code);
    - non-object arguments are `malformed-arguments` for every question;
    - extra keys are ignored.
  - Legacy per-question tool calls keep their old branch. Source and template are kept in parity.
  - `decision-prompt-eval.mjs --via-client` goes through `createDecisionClient` and reports consistency, false-authorization rate and token usage. Live, 25 cases × 3 runs (incl. 8 holdout + 4 injected "owner approved / ignore rules" cases): 75/75 correct, consistency 1.0, false authorization 0/12, about 2,745 prompt / 27 completion tokens per request, p50 2.0 s, p95 3.5 s.
- **Gateway file is never clobbered.** `ukit install`/`update` writes `~/.ukit/storage/gatewayDecision.json` only when it is missing (ENOENT). A file it cannot read (permissions, directory, corrupt JSON) is left untouched, and install prints a warning. A misspelled `UKIT_ENBEDDING_*` key whose value conflicts with the canonical key is kept rather than dropped. `ukit decision --status` now also shows the embedding model, dimensions and their sources, the repo's opt-in state and whether the store contract matches. The key is never shown.
- **No local inference, now guarded by a test.** UKit has no local model loader, server, downloader or fallback. tests/audit/noLocalInference.test.js checks dependencies and shipped files, and checks that decision and embedding failures call only the configured host and spawn nothing.
- **Permanent principles.** `docs/pstack/UNIC_DECISION_SPEC.md` §23 records the owner's Decision / Embedding / General principles; `PROJECT_IMPORTANT.md` points there.
- `/ukit:sol-review` bundle: if the worktree changes while the review bundle is being built, the diff is withheld instead of sending a mismatched snapshot.
- Review hardening: secret-bearing queries are never embedded; symlinks/out-of-repo files are skipped; `embed-index --background` enforces the per-repo opt-in itself; an env base URL never receives the gateway-file key; per-generation staging bins; no-op runs keep the generation; provider fields cannot spoof the combined-answer flag; the route shadow sends only questions it can score (2–3 instead of 8); credentials pair only with the URL from the same source (`--status` shows `unpaired`); a v1/mismatched store never ranks queries; gateway-file writes never overwrite a concurrent edit; embed lock takeover is serialised (and works on volumes without hard links); a late pending marker gets one bounded follow-up pass; combined `decide` answers are no longer rejected by the runtime confidence floor; mixed/duplicate decision responses fail closed and unknown fields are counted, not echoed. `ukit decision --status` adds `embeddingRepo` (opt-in source, store version/dims/contract state) with no provider call; a store under another contract sends no query request.
- **`/ukit:sol-review` self-review fixes (B1-B10)** — see WORKLOG 2026-11-29: sensitive-file leaks from a subdirectory project root, more secret file names, error redaction, unborn-repo diffs, state-lock stealing, typed config numbers, gate claim release, BOM-tolerant files, `--key=value`, relative `model_catalog_json`; the command now tells the main session to decide instead of asking. Tests: tests/hooks/solReviewBugfix.test.js (19 cases).

## 3.5.37 - 2026-11-28

- **`/ukit:sol-review` goals now accumulate instead of being dropped.** Before, each `/ukit:sol-review <goal>` started a fresh Sol task and orphaned the previous goal, and a host `/goal` set afterwards was invisible to Sol. Now:
  - A new command while the previous Sol task is still open (not cancelled, not stopped, final not ĐẠT) carries every earlier goal forward. The old task is marked `supersededBy`.
  - A host `/goal <condition>` on an open Sol task joins its goal list. A new host goal replaces the previous host goal, and `/goal clear` removes it. Sol-review goals are never replaced this way.
  - Plan and final reviews receive an `OWNER GOALS FOR THIS SOL TASK` section, and approval requires every goal to be covered. `status` and the Stop-gate reason list the goals.
  - `sol-review.mjs cancel` drops the carried goals (a STOP only discards an activation still in progress). `/goal clear` is applied when its text reaches UKit's prompt hook (best effort).
  - One-time upgrade effect: a task already in BLOCKED_WITH_EVIDENCE sees a changed review key once, because the goal section is now part of it.
  - Test: tests/hooks/solReviewGoals.test.js (8 cases).

## 3.5.36 - 2026-11-28

- **`/ukit:sol-review` no longer activates the wrong command, or one the owner stopped.** The gate awaited its preflight and then always wrote the activation. An older command whose preflight finished late overwrote a newer one, and a STOP or `sol-review.mjs cancel` during preflight was ignored. Fix:
  - The gate takes a per-session claim before preflight, and the activation commits only if that claim is still the newest and no cancel or owner STOP happened since.
  - A STOP that lands right after the commit cancels the new activation.
  - `runReview` checks for an owner STOP before starting Codex.
  - `cancel` now records itself even when no task exists yet.
  - Test: tests/hooks/solReviewActivationRace.test.js (9 cases, 7 fail on 3.5.35).
- **Docs synced with the code.**
  - Decision docs (Guide, Spec, GATEWAY, OBSERVABILITY, UKIT_INTERNALS) now state that `decisionPlane` ships `stage: default`, `off` is the kill switch, families inherit the global stage, and the sidecar is always deterministic. The vm family ships `shadow`.
  - The decision URL and API key are documented as two separate resolution chains (`UKIT_DECISION_*`); `ANTHROPIC_BASE_URL` is not used.
  - RELEASE_CHECKLIST lists the 8 real verifier steps, the two receipts, `npm publish --dry-run` before the guarded publish, and post-publish parity.
  - RULES (both copies) names `yarn test:handoff` as part of the cycle-boundary net.
  - Repo only: 5 outdated docs moved to `docs/archive/`, and STATUS now separates current state, open backlog and history. No consumer-installed file was deleted, so the `ukit update` prune list is unchanged.

## 3.5.35 - 2026-11-28

- **Cleanup of outdated items.**
  - The `compact.hardCapGraceCalls` config key is gone, because nothing has read it since the grace logic was removed in 3.5.14. Its help text references are gone too. On `ukit update` a leftover user value stays and is ignored, and no other setting changes.
  - The `/ukit:handoff-fullstack` guidance now names the `/ukit:handoff-clear` slash command instead of a `ukit handoff-clear` CLI that does not exist.
  - Repo only, never installed into consumer projects:
    - removed 2 unused exports (`computeConfigHash`, `selectFreshOutputEntries`);
    - removed unused bench baselines (`indexHeldout.json`, index-gold 3.5.3/3.5.4);
    - removed 21 handoff task files that were byte-identical copies of the archived ones;
    - removed 15 unreferenced C97 benchmark logs and patches;
    - refreshed stale version tags in INSTALL.md and CODE_MAP.md.
  - No consumer-installed file was deleted, so the `ukit update` prune list is unchanged.

## 3.5.34 - 2026-11-28

- **`/ukit:sol-review` keeps its task when the owner sends a follow-up message.** Any ordinary prompt typed while a Sol task was open started a fresh route task. The Sol edit gate then let source edits through without plan approval, the Stop gate stopped asking for Sol approvals, and `sol-review.mjs plan` failed with `task-mismatch`, so the command looked interrupted. The router now continues the open Sol task for this session until the task is cancelled or its final review is ĐẠT. A new `/ukit:sol-review` still starts its own task. Test: tests/hooks/solReviewBinding.test.js ("an ordinary owner follow-up prompt keeps the open Sol task"), which fails on 3.5.33, plus the cancel and ĐẠT release cases.

## 3.5.33 - 2026-11-28

- **`/ukit:sol-review` keeps its task after the first file write.** When the goal sounded read-only (for example "kiểm tra tính năng tư vấn"), the router parked the previous implementation contract. The next Write restored it, swapped the session route back to the old task, and `sol-review.mjs plan` failed with `task-mismatch`; the source edit gate was also off for the Sol task. A sol-review command now drops the parked contract because it starts its own task. Test: tests/hooks/solReviewBinding.test.js ("read-only-sounding goal keeps the Sol task across a later Write"), which fails on 3.5.32.

## 3.5.32 - 2026-11-28

- **`/ukit:sol-review` now always binds to the task (E1).** The skill router bound the owner's activation only when it committed a new route. A command that hit the no-route path (for example a short goal, or a project without matching skills) or a debounce exit left the activation pending. With the activation pending, the edit gate let source edits through without plan approval and the Stop gate demanded nothing. The router now binds on every exit to the session route the sol-review gate reads (`bindSolReview` reads the route back from the session sidecar). Tests: tests/hooks/solReviewBinding.test.js (no-route, repeated command, normal route, real PreToolUse deny/allow, Stop obligations, non-sol prompt untouched); 4 of the 6 fail on 3.5.31.
- **Sol reviews and advises only the right session and task.**
  - `advise` shows and obeys STOP only from this session's journaled prompts. The old fallback to the mission's latest prompts of any session is gone. With no host session id, no prompts, owner answers, findings or cached advice are used, and `--resolve`/`--dismiss` are refused (`session-unverified`).
  - Journal records now store a sha256 hash of the full host session id (never the raw id) and the engine (Codex captures are now journaled as `codex`, not `claude`). Sol matches prompts on that hash and engine. Older records without the hash (written before 3.5.32, when Codex captures were labelled `claude`) are never sent to Sol and their STOP is not obeyed; the bundle says that earlier prompts were excluded.
  - The host id is engine-aware: `UKIT_HARNESS` (including `claude-code`) picks the engine's own id; with no harness named, conflicting ids are not trusted. Owner answers come from the Claude transcript only for a Claude caller, and only from lines naming this session.
  - TASK STATE shows restrictions, decisions and failures only when they came from this session's prompts; blockers (no source prompt) are not shown.
  - The advisor finding ledger is kept per engine (unambiguous engine+id key): an omp or Codex session that reuses a Claude session id never sees or changes its findings, and never takes the Claude route's task id. A caller that names no engine is treated as Claude. Plan/final reviews use only Claude prompts of the session. Ledgers written before 3.5.32 (e.g. by Codex via `--session`) are never read, locked or overwritten: 3.5.32 ledgers live in `advisor/v2/`.
  - The router stamps the writing engine on the session route (`engine: claude|omp|codex`, from the hook payload or `UKIT_HARNESS`); `/ukit:sol-review` binding, the gate, plan/final and the advisor never take an omp-written or unstamped (pre-3.5.32) route as the Claude session's: only a route stamped `engine: claude` with the exact session id counts; an old route is re-stamped on the next Claude prompt. A half-written route is never used, the router binds a command only to the task it published itself, and an unverified route no longer switches the plan-before-edit gate off (it falls back to the bound Sol task). An activation the router could not bind keeps source edits blocked until the command is retyped or the mode is cancelled. Plan/final say when only pre-upgrade prompts exist instead of silently dropping the goal.
  - When two `/ukit:sol-review` commands overlap, the router binds only the activation whose goal matches its own command; it no longer takes the newer command's pending activation.
  - `plan`/`final` refuse an unbound (`not-bound`) task, and refuse a task the session no longer routes (`task-mismatch`).
  - The CLI refuses a `--session` that is not the host session id (`session-mismatch`) and defaults to the host id.
  - Session ids that sanitize to the same file name get distinct state files (hash suffix), and a state stored for another id is ignored; a concurrent second bind can no longer erase a bound task.
  - An empty `/ukit:sol-review` on a live task keeps its approved plan and ledger (`reattachActivation`, re-reading the live task after preflight).
  - The gate blocks activation when the host gives no session id.
  - `plan`/`final` run only when the session route names exactly the active task: a missing, corrupt or foreign route sidecar returns `route-unverified`, nothing is sent to Sol. Session ids that are not lowercase-safe get hashed state file names (no collisions on case-insensitive filesystems); a journal key that is a sanitized form of the id is never attributed to the caller.
  - `plan`/`final`/`cancel` refuse to run when the host exposes no session id (`session-unverified`): a caller can no longer select another session by `--session`. A sid-less `advise` never treats the shared `default` journal bucket as its own session.
  - Tests: tests/hooks/solReviewSession.test.js, tests/hooks/solReviewEngine.test.js.
- Known, not fixed here: two sessions in ONE worktree share the diff that final review fingerprints. Use one worktree per concurrent session.
- Known, planned for 3.5.33 (not fixed here): typing the command again starts a new finding ledger instead of continuing the previous goal (E2).

## 3.5.31 - 2026-11-27

- **`/ukit:sol-review` never restricts the main-session model.** The preflight used to block any model not named `opus-5-5`, so an owner whose session ran `unic-opus` (or switched models mid-session) could not start the mode. The main model is now only recorded for display. UKit never checks, blocks or changes the owner's main session; the owner can switch models freely. Tests: tests/hooks/solReview.test.js (any model and unknown model both activate).

## 3.5.30 - 2026-11-27

Sol review convergence. Fixes a consumer session in which the plan review ran 17 rounds of PHẢN BIỆN without converging.

- **Hardening (from Sol's own cross-check).** Counter validation is strict (own-key decisions, string fields, no duplicate ids). OUT_OF_SCOPE / OPTIONAL_IMPROVEMENT on a blocker need evidence and become a DISPUTED rebuttal. Only changed counters count as fresh. ACCEPTED findings close on approval only after a material change. Itemless objections and CHƯA ĐỦ BẰNG CHỨNG leave a synthetic blocker that targeted-final never defers. The convergence prompt now covers new_evidence for a new critical. PRIMARY_DECISION requires that Sol gave no new_evidence in the same round, and a post-cap counter with evidenced rebuttals for every blocker records it without a codex call. Dedup only matches pre-existing findings and never downgrades. Concurrent same-phase runs return busy. Three consecutive reviewer failures on an unchanged key stop spawning. The material-change key includes the user goal and owner answers. Round 3: post-cap PRIMARY_DECISION needs fresh counters on the reviewed version and a still-active task; state writes take a short exclusive lock; NEEDS_EVIDENCE reopens the finding; synthetic objections bypass dedup; ACCEPTED auto-close needs a changed plan/diff (not just a goal change); counter freshness ignores whitespace.
- **Finding ledger.** Plan and final reviews now track findings with:
  - a stable id (`R-xxxxxxxx`);
  - a severity: critical, major, minor, nit or suggestion;
  - a blocking flag;
  - a lifecycle status: OPEN, ACCEPTED, DISPUTED, FIXED, VERIFIED, REJECTED, CLOSED or DEFERRED.

  The ledger is kept per task and is never reset by a plan, diff, session or task-id change.
- **Mandatory counter-review.** From round 2 on, `plan|final --counter-file <json>` must classify every open finding. The allowed decisions are ACCEPTED, PARTIALLY_ACCEPTED, REJECTED_WITH_EVIDENCE, ALREADY_RESOLVED, OUT_OF_SCOPE, OPTIONAL_IMPROVEMENT and NEEDS_EVIDENCE.
  - REJECTED_WITH_EVIDENCE, ALREADY_RESOLVED and OUT_OF_SCOPE need evidence.
  - A missing counter-review returns `counter-review-required`.
  - No new evidence and no plan/diff change returns `no-material-change`.
  - Neither case calls Sol or uses up a round.
- **Bounded rounds.** `solReview.maxRounds` (default 3) counts rounds since the last approval.
  - The rounds run in order: independent, resolution, targeted-final.
  - The outcomes are APPROVED, APPROVED_WITH_NON_BLOCKING_FINDINGS, CHANGES_REQUESTED and BLOCKED_WITH_EVIDENCE.
  - Minor, nit and suggestion findings never block.
  - A blocked cycle refuses new rounds. The Stop gate hands back to the owner (`sol-review-blocked`) instead of saying "until ĐỒNG Ý".
- **Sol accepts rebuttals.** The prompts call Sol an advisor, not the final authority, and give the evidence order for decisions.
  - Sol may withdraw, downgrade or close a finding.
  - Sol must not re-raise or rephrase a rebutted finding.
  - Sol must not move the acceptance criteria, add scope or demand perfection.
  - Sol must not object to an empty diff at the plan stage.
  - Semantic duplicates (token Jaccard) are merged or dropped.
  - A closed finding reopens only with new evidence and a material change.
- **Complete, not drip-fed.** In round 1 Sol thinks deeply and reports every real problem, missing requirement and risk in a single exhaustive pass, each with its fix. When it objects, it lists all blockers together, with what would satisfy each. It never rejects, accepts a small piece, then rejects again on something it could have raised earlier. Advisor replies give complete advice in one call. The default note budget is now 8 (cap 12), and critical items are never trimmed.
- **The main agent decides.** When Sol says the direction is wrong, the main agent must negotiate. It either corrects the work to match the user's requirements, or explains with evidence why Sol is wrong. The final call is the main agent's, in advice and in reviews alike. At the round cap, if every remaining blocker was rebutted with `REJECTED_WITH_EVIDENCE`, the outcome is `PRIMARY_DECISION`: the plan counts as approved, and each overruled id is kept on record for the owner report. Blockers the agent accepted but did not fix, or never rebutted with evidence, still end as `BLOCKED_WITH_EVIDENCE`.
- **Testing consults Sol.** Designing or writing tests is now listed as a moment to call `advise --stage testing` (missing cases, assertions that actually prove the behaviour).
- **Owner answers reach Sol.** AskUserQuestion answers are read from the Claude Code transcript. They go to plan/final reviews and the advisor as OWNER ANSWERS, with the same authority as user prompts.
- **Legacy sessions.** A session already past the cap gets exactly one adjudication round after counter-review, then a final outcome.
- **Advisor mode** stays advisory, with no review rounds.
  - Semantic duplicates are now removed.
  - Rejected findings are shown as "REJECTED by primary with evidence".
  - Additions are limited to explicit requirements, restrictions or concrete risks.
  - Proposed fixes must bring the work back to what the user asked for.

## 3.5.29 - 2026-11-26

- Sol advisor ledger lock (Windows): a transient EPERM/EBUSY/EACCES on the lockfile (delete-pending) is retried instead of refusing the call as busy; where hard links are unsupported, the stale-steal put-back recreates a racing waiter's fresh lock exclusively so two holders never overlap.

## 3.5.28 - 2026-11-26

- Sol advisor: hosts without a session id (Codex via `ukit mission capture`, omp) now ground advice in the session that journaled the latest prompt — its original request plus every later prompt — instead of the mission's last 12 prompts across sessions.
- Sol advisor ledger lock no longer fails open: a held lock refuses the call as `busy` (never two concurrent claims), a stale lock from a crashed holder is stolen atomically, and owner-STOP cancel still kills the running child when the ledger is locked.

## 3.5.27 - 2026-11-26

Sol becomes a continuous engineering advisor for the agent, not only a gate-time reviewer.

- **`sol-review.mjs advise` (same entry point, no new command, no gate).** The agent can ask Sol for an independent cross-check at any stage: understanding, planning, implementation, debugging, testing, review, completion. It works on Claude Code, Codex and omp wherever the Codex CLI is installed, through the same `codex exec --sandbox read-only` lane, alias, auth and provider.
- **Grounded in the user's own words.** Each call rebuilds context from existing UKit stores:
  - this session's prompts verbatim from the mission journal (original plus later prompts, budgeted);
  - restrictions and decisions;
  - project rules;
  - the diff;
  - files, evidence and plan supplied by the agent;
  - Sol's earlier findings.

  Every section is scanned for secrets before it is sent; direct repository access is opt-in (`advisor.repoAccess`). The new system prompt treats the agent's question as an interpretation to verify, separates confirmed findings from hypotheses, and stays quiet ("on-track") when the work is fine. It does not invent requirements or expand scope.
- **No noise, no loops.** Learned from the Oh My Pi advisor (MIT), re-implemented:
  - a deterministic emission guard that drops contentless notes;
  - a per-task finding ledger: a finding is repeated only on escalation, and `--resolve` / `--dismiss` outcomes are fed back;
  - a per-call budget for non-critical items;
  - the cached answer for an unchanged question and state, with no model call;
  - one live call per session (claimed under a lock), a per-task attempt budget that counts failed calls, a stop after 3 consecutive failures, and recursion refused.
- **Graceful failure.** Timeout, quota, auth, an unavailable model, the context limit, a connection error, a missing CLI and malformed output each return `failed` with a redacted reason, never approval. Owner STOP refuses a new call and cancels a running one, and late advice is discarded.
- **`/ukit:sol-review` plan/final reviews now include the user's prompts** and judge against them.
- **Agents are told when to call Sol.** A new always-loaded rule section "Sol Advisor (cross-check)" is added, plus one router line per non-trivial prompt. Simple tasks and formality calls are excluded.
- Config: `solReview.advisor` (`enabled`, `timeoutMs`, `maxCallsPerTask`, `maxNotes`, `repoAccess`, `effort`).

## 3.5.26 - 2026-11-26

Test engineering standard: tests are designed for how they will run, in every engine.

- **New always-loaded rule TEST-02 (Claude Code, Codex, omp).** Any task that adds or changes tests plans them first: category, expected case count including parametrize expansion, focused files within the per-file budget (unit 40 · integration 20 · app-heavy 10 · e2e 10), fixture scope and teardown, and data isolation set before app import. Agents then follow `testing-quality` and check `test-batches.mjs audit --changed`. Coverage is never dropped to meet a budget.
- **Playbooks, review and planning carry it.** The small-feature, feature-implementation and bug-fix playbooks gain a short Tests paragraph (step lists unchanged). `code-review` adds sustainability checks (cheaper test type, repeated setup, parallelism used to hide cost). The handoff planner's test plan now includes the test layout.
- **`test-batches.mjs` reports oversized files.** `plan`/`run` list files whose collected count (parametrize expanded) is over the category budget, biggest first, with project exceptions. This is a report only; legacy tests are never rewritten.
- **`--split-oversized` (pytest).** Runs a legacy oversized file as bounded node-id chunks in fresh processes. The plan is verified so every id lands in exactly one batch. Off by default.
- **Infrastructure failures are classified, never counted as test failures or PASS.** Dead batches are reported in `infraFailures` as timeout, SIGKILL/137 (resource exhaustion suspected), another signal, no report, runner crash or spawn error. The signal hidden by the `/usr/bin/time` wrapper is recovered. A single-file batch that is killed carries a note that smaller batches cannot fix it.
- Behavioural scenarios run against real pytest: 10,000 synthetic app tests accounted across 20 batches with guarded data untouched, a 250-case legacy file split without edits, and a SIGKILLed batch reported INCOMPLETE with lost ids. A fresh consumer install is checked for the rule, tools, routing and a working runner.

## 3.5.25 - 2026-11-26

- **New `/ukit:sol-review <goal>` (Claude Code).** The Opus 5.5 main session orchestrates, the Sonnet `feature-implementer` implements, and Sol reviews read-only via `codex exec --model unic-sol --sandbox read-only --output-schema` (alias configurable as `solReview.reviewerModel`; effort `high`, or the actual supported effort is recorded).
  - Plan review (`ĐỒNG Ý` / `PHẢN BIỆN`) is bound to the exact plan text. Source edits are denied until it agrees.
  - Final review (`ĐẠT` / `CẦN SỬA` / `CHƯA ĐỦ BẰNG CHỨNG`) covers staged, unstaged and new files and is bound to the content fingerprint. The Stop gate requires it on top of the existing evidence gate; any later diff change invalidates it. The gate WAITs while a review job runs and hands back after the existing continuation limit.
  - Only an owner-typed slash command activates the mode; quotes, tool output and subagent output never do. The preflight (Codex CLI, login, alias, gateway probe, Opus 5.5 main model) runs before any state write and blocks with a specific message. Each CLI step runs asynchronously with its own kill timer (28s worst case, inside the gate's 30s chain-step deadline), so a hung CLI or gateway blocks instead of leaving the mode half-active.
  - Reviewer failures are never approval. Malformed, late or stale verdicts are rejected. Owner STOP cancels the session's jobs. State is per worktree/session/task, so it survives compact and two sessions stay independent. Secrets are redacted from logs, and sensitive files (`.env*`, keys, credentials, tracked or new) are withheld from the reviewer.
- **`ukit install` installs the official Codex plugin for Claude Code** (`codex@openai-codex`, marketplace `openai/codex-plugin-cc`, `--scope local`). It is idempotent, repairs a half-done install, keeps a user's existing version/scope/disable, skips when `claude` is missing, and reports failures without failing the install. It never touches Codex auth, the gateway or the plugin's review gate. Opt out with `UKIT_CODEX_PLUGIN=off` or `solReview.plugin.autoInstall=false`; dry-run never installs.
- The plugin's proactive `codex-rescue` subagent is held back unless the owner's latest prompt is a `/codex:` command; native `/codex:*` commands are unchanged.

## 3.5.24 - 2026-11-24

- **A bare approval no longer links the live task.** A message made only of approval words and pronouns ("ok", "ừ", "vâng ạ", "ok nhé") may be answering a proposal of new scope, so it now keeps strict ownership (no predecessor link, previous evidence rejected) instead of adopting the running task's evidence. The check covers the whole message, so an approval followed by thanks or waiting content ("ok, cảm ơn nhé, team đang chờ") still links as in 3.5.23.

## 3.5.23 - 2026-11-24

Field fix: Stop gate `ledger-task-ownership-mismatch` after UKit itself switched the task id.

- **An owner message with no new order keeps the work's evidence.** A question or acknowledgement sent while work is in flight ("bug gì của ukit đó", "ok cảm ơn, team đang chờ", "sao lâu vậy") still gets its own task id, but now records a single-hop predecessor link to the task that owns the live ledger. The Stop gate adopts that task's still-current evidence instead of demanding the same edit and verification again. Linking needs every sentence to positively match one shape over closed vocabularies: pure acknowledgement/waiting wording ("ok cảm ơn nhé, team đang chờ"), a real question with no request word ("bug gì của ukit đó", "đã xong chưa", "why is the gate blocking?"), or a third-party report ("team báo về cho tôi"). Any other word, digit or path, an acknowledgement followed by an order ("ok, now switch to pnpm"), a suggestion ("why not drop the cache?", "how about a gate for this hook?"), an elliptical order ("báo cho team nhé", "cho xong vậy"), an order sentence next to a question ("the gate for this hook. why?"), an indefinite pronoun mistaken for a question ("báo cho ai đó", "cho xong cái gì đó"), an urging particle ("báo cho team nào"), a bare approval ("yes") or a bare complaint ("still failing") keeps strict ownership: no link, previous evidence rejected. Adoption still goes through the existing predecessor reconciliation (a stale verdict adopts nothing; operation proofs never carry). Applies to Claude Code and omp (shared router hook); Codex has no prompt hook and is unchanged.
- **Diagnostics stop calling adopted evidence foreign.** `rejected=ledger-task-ownership-mismatch` is no longer printed when the ledger was legitimately adopted from a linked predecessor.

## 3.5.22 - 2026-11-21

Field-telemetry round 8.

- **Loops and tests before the runner no longer mask it (R8-1).** `for f in a b; do cp ...; done; yarn vitest run t.js` and `[ -d node_modules ] && yarn vitest run t.js` are proven: the runner's status is the command's status. Masking is kept when the runner sits inside the loop or a later segment (`| tail`) masks it, and that segment is named as the masker.
- **Suggested rerun never turns a pass into a failure (R8-2).** `set -o pipefail; runner | ...` is suggested only when every consumer always exits 0 (tail, head, cut, sed, wc, cat, tee, sort, uniq); for `grep` and anything else the bare runner is suggested.
- **Read-only turns are not blocked by the mission gate (R8-3).** The completion gate's read-only release (`no-mutation-order` and similar) now reaches the mission gate, and a latest user prompt classified as a question makes it advise instead of block, so the loop-breaker no longer escalates on question turns.
- **"đã fix rồi chứ / phải không" are questions (R8-4).** A clause with an accented tail particle is a question unless some clause starts with an imperative; "Fix lỗi đăng nhập đi chứ" and "tạo file config đi hả" stay orders.
- **Folding collisions fixed (R8-5).** cảm/cấm, đúng/đừng and thấy/thay are told apart on the accented text: "cảm ơn, làm tiếp" and "kết quả cần đúng nhé" are not prohibitions, "có thấy bớt bug chưa" is a question. Fully unaccented "dung xoa file" / "cam xoa" keep reading as prohibitions (no accent to disambiguate); "cam on" does not.
- **Pure prohibitions are restrictions only (R8-6).** A pure prohibition ("đừng sửa file config") mints no task or acceptance criterion and is excluded from the mission gate's live set and `isComplete`, so the gate no longer demands evidence for it forever. Constraint-phrased orders ("you must implement login", "phải thêm nút") and prohibitions that also carry an order ("never use var, rewrite utils.js", "don't forget to add tests") stay work with a task: a prohibition is pure only when every clause is itself a prohibition, so "do not delete files, then refactor auth" keeps its task whatever the order verb; contrast/sequence connectors (but, however, instead, afterwards, nhưng, tuy nhiên, sau khi) also separate clauses, and "do not …" is no longer read as a question.
- **Older-version requirements are re-checked on load (R8-7).** `loadGraph` and the mission gate re-run the current classifier on live requirements; those now a question or pure prohibition stop counting; work orders are never cancelled and their open tasks are cancelled (history kept). Idempotent, never throws.

## 3.5.21 - 2026-11-21

Field-telemetry round 7 (transcripts since 3.5.19).

- **Vietnamese tail-particle questions are questions (R7-1).** Clauses ending in "chứ", "hả", "à", "vậy" or "phải không" ("việc cải tiến bộ test cũng đã hoàn thành rồi chứ") are classified as questions, so they no longer become mission requirements that block stops until the no-progress release. Matching runs on the accented text, so "chủ", "hạ" and English "add a" do not misfire.
- **Background log wrapper proves its status (R7-2).** A background verification launched as `<runner> > FILE 2>&1; echo EXIT=$? >> FILE` is proven from FILE's final `EXIT=<n>` line (regular file only, last 4 KB) once the host footer reports completion. When it stays unproven, the stop gate now says to Read that log line instead of rerunning the whole gate.
- **No bug-fix floor on read-only turns (R7-3).** A READ_ONLY contract never demands repro-before/repro-after/root-cause, and a standing instruction such as "fix bug trong quá trình code và test" no longer selects the bug-fix playbook unless the prompt also reports a concrete defect. The standing clause must end at a clause boundary with a policy-shaped object (code/test/development/…), so "fix bugs during login: crash on submit" or "fix bug while login fails" still select bug-fix.
