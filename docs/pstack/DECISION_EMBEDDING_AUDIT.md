# unic-decision / unic-embedding — Audit (3.5.38)

Audit date: 2026-11-29, against 3.5.37 (`c76a2fce`) plus the 3.5.38 working tree. The permanent principles are in [UNIC_DECISION_SPEC.md §23](UNIC_DECISION_SPEC.md#23-decision--embedding-principles-permanent). This file records evidence. It is not policy.

Status values: PASS · FAIL · PARTIAL · NOT_TESTED · BLOCKED · N/A. PASS means verified by a test run or a live run, not by reading code. Live runs used the owner's configured gateway (`openai.unicjsc.com`) on macOS; no other OS was run.

## 1. Configuration source (owner's "dewaysDecisions.json")

No file named `dewaysDecisions.json` exists in the repo or under `~/.ukit`. The only gateway file is `~/.ukit/storage/gatewayDecision.json`. Its keys match the owner's screenshot:

- `UKIT_DECISION_BASE_URL`
- `UKIT_DECISION_API_KEY`
- `UKIT_DECISION_SCHEME`
- `UKIT_EMBEDDING_MODEL`
- `UKIT_EMBEDDING_DIMENSION`
- `UKIT_EMBEDDING_REVISION` (new in 3.5.38)

The template is `TEMPLATE_BLOCK` in `src/cli/commands/decision.js`. `ukit install` and `ukit update` call `ensureGatewayDecisionFile`. It adds missing keys with defaults and never overwrites user values. It writes only when the read fails with ENOENT; on EACCES, EISDIR, corrupt JSON or a non-object it leaves the file untouched and install prints one warning.

The file is shared by two readers:
- the decision lane reads it in `src/core/gatewayProbe.js`;
- the embedding lane reads it in `src/index/semanticLane.js` (`readGatewayFile`), and the template mirror `lib/semantic-lane.mjs` reads it the same way.

| Value | Precedence (first wins) | Default |
|---|---|---|
| Decision base URL | env `UKIT_DECISION_BASE_URL` → gatewayDecision.json → project config `decisionGateway` | `https://openai.unicjsc.com` |
| Decision key | env → gatewayDecision.json → config (no Claude-credential fallback since 3.5.40) | none |
| Embedding endpoint | `UKIT_INDEX_EMBED_URL` (`off` disables) → decision base URL, but only with an **explicit** decision key | lane off |
| Embedding scheme | taken from env only when the key also comes from env | auth-token |
| Embedding model | `UKIT_INDEX_EMBED_MODEL` → `UKIT_EMBEDDING_MODEL` (env → file → legacy `ENBEDDING` spelling) | `unic-embedding` |
| Embedding dims | same chain → capped at the size the endpoint returns | 1024 |
| Revision | env → file | empty |
| Auto-send (new) | `UKIT_INDEX_EMBED_AUTO=0` always off → `=1` on → project `index.semanticEmbed:true` → manifest `optIn:true` | **off** |

There is no CLI override except `embed-index --dims`. `ukit decision --status` shows the effective values with their sources, plus the repo's opt-in and store-contract state. It never prints the key. Tests: `tests/index/embedPrecedence.test.js`, `tests/cli/gatewayDecisionEnsure.test.js`.

## 2. Architecture map (runtime paths, not just files)

**Decision** — all paths reach the gateway through one of two adapters that are kept in parity:
- `src/decision/client.js`, which uses `protocol.js`;
- the template `unic-decision.mjs`.

Both send one `decide` tool whose required fields are the decision keys. The answer is split back per question and validated strictly; see §4 D1.

| Site | Path | Consumed? | Deterministic first | Fallback | Loop guard |
|---|---|---|---|---|---|
| A route shadow (Claude hook) | `skill-router.sh fireRouteDecisionShadow` → detached `route-task.mjs --decision-shadow` | No, writes telemetry only | Route is fully deterministic | none needed | **OFF by default**: no child is spawned unless `decisionPlane.routeShadow.enabled: true`; then per-day budget (`maxPerDay`, 20), hard SIGKILL timeout (`timeoutMs`, ≤8000), rejection cooldown (`rejectCooldownMs`, 10 min), debounce, persisted circuit, baseline-comparable questions only |
| B route shadow (Codex helper) | `route-task.mjs` inline `spawnSync` | No | yes | none | **Skipped by default** (never blocks the prompt); runs inline only with `routeShadow.enabled` AND `routeShadow.inline`; same budget/cooldown/circuit |
| C `ukit index route` preflight | `taskRouting.js` → `shadow.js runShadowDecisions` | At stage `default` | `buildFallbackPreflight` | deterministic bundle | per-client breaker |
| D fix-loop escalation | `taskRouting.js`, `route-task.mjs askUnicDecisionBatch` | Yes | Only after `fixLoopCount ≥ 2` | `tier-bump` | threshold plus cap at `smart` |
| E role advice | `applyRoleAdviceConsult` | Suggest-only | yes | none | off by default |
| F review verdict | `review-verdict.mjs` | Yes at canary/default | Rule verdict first | rule verdict | one per review |
| G sidecar | `sidecar-decision.mjs` | Yes | rule | rule | on demand |
| H lesson class | `lessonClass.js refineWithDecision` | Downgrade-only | `classifyPattern` | rule result | one per ambiguous lesson at session end |
| I memory rerank | `recallLanes.js` | Reorders BM25 | BM25 | BM25 order | off by default |
| J VM classify | `vmEngine.js` | Shadow | IR router | rule | client breaker |

STOP, permission, completion, release and publish guards never call the decision plane; they are deterministic. Evidence:
- `completionGate.js` contains only a comment that mentions the plane;
- publish-guard and the sol-review Stop gate have no client import;
- no `decide` call site exists under `scripts/release/`.

**Embedding** pipeline (one implementation in two copies, `src/index/semanticLane.js` and the template mirror `lib/semantic-lane.mjs`, kept byte-identical by test):

1. Source: the index file list — `git ls-files` plus untracked, non-ignored files (`ls-files --others --exclude-standard`).
2. Filter: drop paths matched by `isSensitive` (env, keys, credentials, `.ssh`, …), then drop any descriptor whose text contains a detected secret (`descriptorHasSecret`, which equals `scanText().hasSecret`; tested).
3. Descriptor: one per file, about 240 characters: path, symbols, leading comment.
4. Reuse: content hash plus contract.
5. Embed: batched requests to the remote `/v1/embeddings` endpoint.
6. Store: int8 vectors in `semantic.<gen>.bin`, with the manifest `semantic.json` as the single commit point.
7. Query: only through `queryCodeIndex({semantic:true})`, i.e. `ukit index query` and template `query-index.mjs`. The semantic lane runs only when `looksLikeQuestion` holds (at least 4 words, no code-like characters) and the lexical top-1 is not already clear. Results are fused with the lexical ones by RRF (`fuseSemantic`).
8. Consumers: route context and agents through `query-index`.

Background starts come from `install.js` and `refresh-index.mjs` (git hook) through `spawnBackgroundEmbed`, and only for opted-in repos.

**Legacy and dead code.**
- The v1 store layout (`semantic.bin` without a contract) is legacy. It is kept on disk as rollback (`prev`), never reused for vectors and never used to rank queries (a v1 or contract-mismatched store returns no semantic candidates; the lexical lanes answer).
- The fix-loop re-check referenced an undefined `askFixLoopEscalationDecision`, so it silently fell back to the deterministic path. It is now wired to the real adapter.
- No other dead decision or embedding path was found.

## 3. Local inference classification

Searched `src`, `template_project/.claude`, `bin`, `scripts` and `package.json` for ollama, mlx, llama.cpp, `:11434`, onnxruntime, @xenova, transformers.js and local-embed: **0 hits**. The only runtime dependency is `yaml`.

Failure paths traced:
- decision → typed fallback → deterministic rule;
- embedding → `null` → lexical lane.

Neither path spawns a process or calls localhost. This is guarded by `tests/audit/noLocalInference.test.js`, which checks:
- the dependency allowlist;
- that no local-model references appear in shipped files;
- that a transport failure fetches only the configured host;
- that an embedding failure spawns nothing.

| Component | Class |
|---|---|
| `.cache/index` lexical index, `semantic.*` vectors, memory SQLite/JSON, `decisions.tsv`, circuit file | Keep: storage, not inference |
| Deterministic routers, guards, rule fallbacks | Keep: not inference |
| Test fakes and mocks | Keep |
| Local model loaders, servers, downloaders, health checks, fallbacks | None exist; nothing to remove |

## 4. Changes in 3.5.38 (this audit)

- **E0 per-repo opt-in.** Gateway config alone no longer sends a repository. Install prints how to opt in. A legacy store without `optIn` does not count as consent. Tested in `semanticLaneOptIn` (10 cases).
- **E1 secret-content filter.** Covered in `semanticLaneOptIn` and `semanticLaneGeneration`.
- **E2 embedding contract.**
  - The contract is a hash of: v2 layout, endpoint URL, model, source and output dims, descriptor version, quantization version, and revision.
  - It is checked at build, reuse and query time, and each batch must return the expected dims.
  - `--rebuild` forces a new generation.
  - Vectors from different contracts are never mixed.
- **E3 generation commit.**
  - The manifest rename is the only commit point, and the previous generation is kept for rollback.
  - A failed rebuild commits nothing and checkpoints to `semantic.staging.*`; the next run resumes from it.
  - A failed incremental run commits the successful part.
  - If another writer committed meanwhile (generation changed), this run defers.
  - Tested in `semanticLaneGeneration` (21 cases), including 401/429/timeout/abort/NaN/shape fault injection.
- **E4 lock.**
  - The lock holds a token, and only a dead holder's lock can be stolen.
  - The `embed.pending` marker triggers exactly one follow-up pass.
  - The probe is a constant text.
  - Tested in `embedLock` (9 cases).
- **E5** Background runs of more than `UKIT_EMBEDDING_MAX_AUTO` documents (default 3000) are deferred to a foreground run.
- **E6** The progress total is fixed before the loop starts.
- **E7** Log lines name the real source and host, never the key.
- **D1 strict combined validation.**
  - Each field must match the schema that was sent.
  - A wrapped object value is a `type-mismatch`.
  - Non-object arguments are `malformed-arguments`.
  - Extra keys are ignored.
  - The legacy per-question branch is kept.
  - Parity between source and template is tested.
- **C1** ENOENT-only creation of the gateway file (see §1). If the legacy misspelled key conflicts with the canonical key, both are kept.
- **C2** `ukit decision --status` gains an embedding section.
- **S1** The sol-review bundle withholds the diff if the worktree changed while the bundle was being built.
- **Review fixes (Sol final round 1).**
  - A query that contains a secret is never embedded; the lane falls back to lexical.
  - Symlinks and files that resolve outside the repo are never read or sent.
  - `embed-index.mjs --background` checks the opt-in itself; `UKIT_INDEX_EMBED_AUTO=0` wins over every opt-in.
  - An env base URL is never paired with the key from the gateway file.
  - Staging bins are per generation (`semantic.staging.<gen>.bin`), written and fsynced before the manifest.
  - A no-op incremental run keeps the current generation instead of rotating it.
  - The combined-answer flag is a private WeakSet, so a provider field cannot set it.
  - The route shadow skips questions it cannot score (`no-baseline`).
- **Review fixes (Sol final round 2 + independent code review).**
  - Credentials pair in both directions: an env key is never sent to a file URL, and an env URL never gets the file key. `ukit decision --status` shows `unpaired: <reason>` without the key.
  - A v1 or contract-mismatched store never ranks queries (lexical fallback).
  - Tests for staging interruption, orphan bins from another contract, and a real rollback.
  - Gateway file writes, both ensure and `--set`/`--clear`, are create-exclusive or read-compare-write. A concurrent edit is never overwritten; legacy keys migrate on every write path.
  - Lock takeover is serialised by a reaper mutex. The lock path is never absent during takeover, which a two-process barrier test verifies. Volumes without hard links fall back to an O_EXCL create.
  - A pending marker that arrives after the lock is released gets exactly one late pass. There is no extra pass after a provider error.
  - Combined `decide` answers carry no confidence (P-358), so the runtime confidence floor now applies only when a confidence is reported. Before this, every VM decision fell back as `low_confidence`.
  - Mixed responses (a combined field plus a legacy call for the same key) and duplicate combined calls fail closed as `duplicate-answer`. Unknown extra keys are counted (`ignoredFields`), never echoed. Parity tests cover both runtimes.

## 5. Measurements (live, this repo, macOS)

**Decision.** `node scripts/bench/decision-prompt-eval.mjs --via-client --split all --runs 3`, through `createDecisionClient` (real config, alias, redaction and deadline):

| Metric | Value |
|---|---|
| Cases | 25 (13 tune, 8 holdout, 4 adversarial false-authorization) × 3 runs = 75 answers |
| Accuracy | 75/75 = 1.000 (holdout and adversarial included) |
| Consistency across 3 runs | 1.000 |
| False-authorization rate | 0/12 |
| Tokens per request | prompt 2,745 avg, completion 27 avg (from provider `usage`) |
| Latency | p50 2,001 ms, p95 3,528 ms, max 4,056 ms |
| Client status | 75 × `accepted` |

Baseline: the 3.5.37 wire format against the same gateway scored 1/21, because of HTTP 400 on tool names. It is recorded as an unusable baseline, not as a tuning comparison.

**Embedding.** `node scripts/bench/embed-retrieval-eval.mjs`: 24 labelled queries (16 tune, 8 holdout; exact/feature/bug/reuse/docs; EN/VI/mixed). Before = v1 store as shipped. After = v2 contract store rebuilt in the foreground on this repo.

| Mode | R@1 before → after | R@5 | MRR | p50 / p95 ms (after) |
|---|---|---|---|---|
| lexical | 0.583 → 0.583 | 0.833 → 0.833 | 0.681 → 0.681 | 6 / 39 |
| semantic only | 0.458 → 0.417 | 0.750 → 0.750 | 0.587 → 0.564 | 469 / 702 |
| fused (what `ukit index query` runs) | 0.708 → 0.708 | 0.917 → 0.917 | 0.803 → 0.803 | 304 / 628 |

- Fused retrieval beats lexical by +0.125 R@1 and +0.083 R@5. The hardening changed no ranking: the fused results are identical before and after.
- All 5 exact-symbol queries stay lexical-only, so no embedding call is made for them. 19 of 24 queries are eligible for the semantic lane.
- Store rebuild: 2,505 files, 76.8 s, 2.58 MB.
- Incremental rerun with no changes: 0 embedded, 2,505 reused, 1.6 s.
- RSS delta for the benchmark process: about 165 MB.
- Token savings in agent context: NOT_MEASURED. There is no harness that compares context size with and without the semantic lane.

## 6. Master checklist (post-implementation)

| ID | Group | Expected | Actual / evidence | Status | Sev |
|---|---|---|---|---|---|
| CFG-1 | Configuration | One gateway file, precedence documented | §1; embedPrecedence tests | PASS | — |
| CFG-2 | Configuration | Install/update fill missing keys only, never clobber | gatewayDecisionEnsure (EACCES/EISDIR/corrupt/unknown/typo) | PASS | — |
| CFG-3 | Configuration | No hardcoded model beyond the default alias | Alias from config; eval uses checkpoint resolution | PASS | — |
| CON-1 | Connectivity | Decision endpoint reachable with auth | 75/75 accepted live | PASS | — |
| CON-2 | Connectivity | Embedding endpoint reachable | Live rebuild of 2,505 files | PASS | — |
| PRV-1 | Provider | Tool-name format accepted | `decide` single tool; live 400 → 200 | PASS | — |
| DQ-1 | Decision quality | Correct on the labelled set incl. holdout | 1.000 | PASS | — |
| DQ-2 | Decision quality | Ignores injected authority claims | 0/12 false authorization | PASS | — |
| DQ-3 | Decision quality | Stable across runs | consistency 1.000 | PASS | — |
| DP-1 | Decision performance | Bounded latency | p95 3.5 s, inside the 5 s client deadline | PASS | — |
| DP-2 | Decision performance | No redundant calls | Route shadow now sends only baseline-comparable questions (hook test: 2 per prompt, was 8); the shadow is still observation-only | PARTIAL | P2 |
| EQ-1 | Embedding quality | Vectors valid (dims, finite) | Per-batch dims check; NaN injection test | PASS | — |
| EQ-2 | Embedding quality | No vector-space mixing | Contract tests; live v1 → v2 rebuild | PASS | — |
| EP-1 | Embedding performance | No re-embed of unchanged files | 0/2,505 re-embedded | PASS | — |
| RE-1 | Retrieval | Hybrid beats lexical, exact queries stay lexical | §5 | PASS | — |
| RE-2 | Retrieval | VI docs query found | holdout VI docs query misses in all modes | FAIL | P3 |
| LI-1 | Local inference | None, no fallback to local | §3; noLocalInference test | PASS | — |
| ERR-1 | Error handling | Typed fallback on 401/429/timeout/abort/shape | client + generation tests (mock) | PASS | — |
| ERR-2 | Error handling | Real outage or rate limit of the owner's gateway | not induced; the owner forbids gateway changes | NOT_TESTED | — |
| SEC-1 | Security | No key or secret in logs or requests | redacted status; secret-content filter test | PASS | — |
| SEC-2 | Security | Repo content sent only with consent | E0 opt-in tests | PASS | — |
| SEC-3 | Security | Decisions cannot authorize | guards deterministic (§2); adversarial set | PASS | — |
| OBS-1 | Observability | Sources and opt-in visible | `ukit decision --status` | PASS | — |
| INT-1 | Integration | Retrieved context reaches agents | `ukit index query` / `query-index.mjs` fused path | PASS | — |
| XP-1 | Cross-platform | Windows/Linux | not run | NOT_TESTED | — |
| REG-1 | Regression | Targeted suites green | §7 | PASS | — |
| NPM-1 | Distribution | Published package carries all of this | release check in WORKLOG 3.5.38 | see WORKLOG | — |

## 7. Register (P0–P3)

| ID | Pri | Item | State |
|---|---|---|---|
| R1 | P0 | Gateway HTTP 400 on tool names; one tool call per response loses answers | Fixed (3.5.38) |
| R2 | P0 | Embedding dims drift (1536 → 1024) silently broke semantic queries | Fixed (sourceDims + contract) |
| R3 | P1 | Gateway config alone auto-sent every repo | Fixed (E0) |
| R4 | P1 | Rebuild failure could overwrite a good store; two-rename commit | Fixed (E3) |
| R5 | P1 | Lock steal from a live writer after 2 h; dropped refreshes | Fixed (E4) |
| R6 | P1 | Lenient combined validation accepted wrapped values | Fixed (D1) |
| R7 | P1 | Gateway file overwritten on EACCES/EISDIR | Fixed (C1) |
| R8 | P2 | Route shadow asked up to 8 questions per new prompt and consumed none | Reduced: questions with no deterministic baseline (could only record `agree=unknown`) are skipped as `no-baseline`. Sampling or removal still open. |
| R9 | P2 | Codex helper path runs the shadow with a blocking `spawnSync` (≤4 s) | Open, same as R8 |
| R10 | P2 | Which families actually apply answers | Resolved 3.5.41 (inventory, measured). Applied: `review` (bucket+verdict, safety floor: non-minor never below `Act on`, verdict never below deterministic) and fix-loop `verification.depth` (route receipts). `learn` is effectively off (raw key, no inheritance); the workflow sidecar never calls the model. Real-data holdout3 (36 Sol findings), labels reviewed 2026-11-30 by claim-text triage per the bucket instruction (Sol's later DISPUTED status is not decidable from the claim; `draftExpect` keeps the auto label): Act on 29, Consider 4, Noted 3, Dismissed 0. Live, 2 runs: raw 0.778, after the safety floor 0.861 vs floor alone 0.750 (27/36); consistency 0.833; 72/72 accepted, p50 2.3 s / p95 4.5 s. After the floor, 5/72 answers grant less scrutiny than the label, all on `minor`-tagged findings that describe real defects (the floor only lifts non-minor). Decision: keep `review` applied with the per-family kill switch (`decisionPlane.families.review: "shadow"`); its live agreement is now recorded as `review-verdict-*` receipts. Open follow-up: minor-tagged real defects can be downgraded to `Consider`; holdout3 has no `Dismissed` case, so that bucket stays measured only by synthetic cases. |
| R11 | P3 | Holdout VI docs query and one EN feature query miss (file-level descriptors) | Open. Function or section chunking is deferred until the benchmark shows a systematic gap (2/24 today). |
| R12 | P3 | Deterministic `endpoint-rejected` failures do not cool down the shadow | Open; low impact. Receipts now carry the HTTP status (`endpoint-rejected:400`) so a contract break is visible. |
| R14 | P2 | `resume.next-action` agreement 2/40 live | Fixed 3.5.41: baseline outside the candidate list (e.g. `execute-current-milestone`) is skipped as `baseline-out-of-vocab`, never scored. Receipts carry `route=<fp16>` for joins with route-audit; `decisions.tsv` is ingested by observability (`decision_receipts`). |
| R13 | — | Live outage test, non-macOS consumer | NOT_TESTED |

## 8. How to re-run

```bash
node scripts/bench/decision-prompt-eval.mjs --via-client --split all --runs 3
node scripts/bench/embed-retrieval-eval.mjs [--split holdout]
npx vitest run tests/index/semanticLane tests/index/embedLock tests/index/embedPrecedence \
  tests/decision tests/cli/gatewayDecisionEnsure tests/audit tests/hooks/solReviewBugfix
```


## 9. Wasted-call controls (route shadow) and stage defaults

| Decision stage / family | Calls the model by default? | Stage source | Inherits global `decisionPlane.stage`? | Test |
|---|---|---|---|---|
| route shadow (`routeShadow`) | No (opt-in key, default `enabled:false`) | `decisionPlane.routeShadow.*` | n/a — separate opt-in, still requires stage != off | `tests/decision/routeShadowBudget.test.js` |
| `learn` (lesson class) | No: `resolveLessonStage` reads only `families.learn.stage`, absent = off (deliberately not inherited) | `decisionPlane.families.learn.stage` | No | same |
| `review` verdict | Yes at stage default, only when a review runs (rule verdict first) | `families.review.stage` → global | Yes; `enabled:false` kills it | same |
| `workflow` (sidecar) | Yes at stage default, on demand only | `families.workflow.stage` → global | Yes; `enabled:false` kills it | same |

`endpoint-rejected` / `auth-rejected` / `gateway-error` results from the shadow start a bounded cooldown (`routeShadow.rejectCooldownMs`, default 10 min, state in `.ukit/storage/cache/route-shadow-guard.json`), so a misconfigured endpoint is not retried per prompt (R9 and R12 closed for the shadow path; the generic client breaker still counts only transport failures).

## 10. 3.5.39 follow-up (post-release hardening)

Full closure register: [POST_RELEASE_CLOSURE_3539.md](POST_RELEASE_CLOSURE_3539.md).

**Generation lifecycle**
1. Build — staging file plus checkpoint.
2. Validate — contract and vector size.
3. Commit — CAS under `semantic.commit.lock`: re-read the generation, write the bin (with `binSha`), write `semantic.prev.<gen>.json`, then rename the manifest (`prevManifest` names the prev file).
4. Activate — a query ranks only on a contract match.
5. Retire — remove bins other than the current and previous generation.

**Rollback types**
- Data: `restoreSemanticGeneration(root)`. No provider call; refuses a damaged previous generation.
- Config: revert the gateway values. The store ranks only on a contract match.
- App: install the previous npm version. Store format v2 is unchanged.

**Locks**
- A dead mutex is cleared by atomic rename. A lock that cannot be parsed and is younger than 5 s counts as held.
- Volumes without hard links use the `O_EXCL` fallback.
- NFS/SMB rename atomicity is not claimed.

**gatewayDecision.json**
- Every UKit writer takes a shared lock, re-reads and compares, then does an fsynced rename that keeps the file mode.
- A lock held by a live pid is never taken over, however old; age alone counts only for an unreadable lock.
- Residual: an editor outside UKit that writes inside the locked compare→rename window is not detected.

**Measured**
- Fused retrieval: R@1 0.583, R@5 0.958, MRR 0.734 (was R@5 0.917). 1/24 misses, on a VI docs holdout query.
- Lexical retrieval: R@5 0.833.
- A background refresh of an unchanged tree sends 0 requests.
- Route shadow: 2 → 0 calls per prompt.
- Context-token A/B: not measured.
