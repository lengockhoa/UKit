# Changelog

All notable changes to UKit are documented here.

## 3.4.82 - 2026-11-10

Completion-gate fixes from a field-telemetry audit of the projects running UKit (Stop/gate logs, hook latency, route state, session transcripts).

- Fix: **a stale legacy handoff cursor no longer marks every stop BLOCKED.** A `docs/AI_HANDOFF/RUN.md` written before `RunId` existed has no authority record, so nobody can own it until `/ukit:handoff-fullstack --adopt-legacy-run=<RunId>`. A session whose published route holds no handoff binding is now `NOT_OWNED` (an ordinary session beside an old cursor) instead of `UNKNOWN`; telemetry showed ~2,500 "handoff ownership UNKNOWN … report BLOCKED" advisories, 2,000 of them in one project in one month. A route that carries a `handoffRunId`, a duplicated `RunId`, or a missing/foreign/incomplete route still fails closed as `UNKNOWN`; the cursor is never touched and adoption is unchanged.
- Fix: **questions and acknowledgements are no longer routed as change orders.** Tone-folding turned "cái" into the verb *cài* (install) — likewise chính/chỉnh, Việt/viết, đợi·đối·đội/đổi, cháy·chảy/chạy, sữa/sửa, thèm/thêm — so "Cái này là gì, tại sao có chế độ này" owed write + verification evidence. Also released: "chưa được cấp quyền cập nhật …" / "no permission to update" (a read-only banner, not an order), "còn cần làm gì thêm nữa không" / "có thêm test nữa không" ("anything else", not "add") — only in the closed "còn/có … gì thêm [nữa] [không]" / clause-final "thêm nữa không" shape, so "thêm gì vào README.md" stays an order, a what-is question followed by punctuation, a leading "giải thích …" / "explain …", and bare acknowledgements after a task ("ok", "có", "được", "ừ", "được rồi") which now park the previous contract instead of re-arming it. Every release keeps its order control: "Cái này là gì, sửa giúp tôi", "thêm test nữa đi", "ok sửa đi", "giải thích rồi sửa luôn", "cấp quyền cập nhật cho user admin trong file roles.js" still block an empty stop. A bare "yes / ok / có / được / ừ / đồng ý" that answers a question the agent itself just asked (the last assistant text in the host transcript ends with a question, with no other owner turn in between) is the go-ahead for that same task and keeps its contract armed; "đóng nhé" (close it) is no longer read as "đồng ý". The homograph / banner / question rules are applied to `src/index/taskRouting.js`, `route-task.mjs` and the `skill-router.sh` hook; the acknowledgement rules live in `route-task.mjs` and the hook (the `src/index` copy has no greeting lane).
- Improved: **an unproven verification now names the command that proves it.** Most verification-evidence blocks were a runner piped into `tail`/`grep`/`tee` or followed by `; echo exit=$?`, and sessions repeated the same masked shape. The PostToolUse notice and the gate instruction now add "Run exactly this once: …" (`set -o pipefail; <same command>` for a pipe, the command up to and including the runner for a status echo, keeping a leading `cd`/env prefix) — only when the same classifier accepts that command and no second runner would be dropped. Guidance only: what counts as proof is unchanged, and loop/background shapes keep the generic wording.
- Fix: **"semantic contract invariant violation … contradictory contracts" no longer blocks a healthy session.** Telemetry: 172 such Stop blocks. The router re-scores the execution mode on every tool event while the contract stays the task's own, and both the router and the gate re-derived the contract from the *current* mode — so a contract built under `find-cause`/`map-impact` compared unequal to itself once the mode moved to `local-fix`. The comparison now accepts a stored contract that any execution mode reproduces for the same prompt and engine; a contract no mode reproduces (foreign evidence tag, different task kind) still blocks. Two feeders are closed as well: a new task no longer inherits the previous task's evidence tags, operation goals or state targets (a read-only review's `impact-evidence` leaking into the next change order), and a system-injected turn (compact summary, `/loop` wakeup) after an answer-only turn no longer mints a contract bound to the owner's prompt.
- Fix: **a slow Stop evaluation is no longer reported as a broken install.** One evaluation repeated the same git probes (16 spawns → 10; about 950ms → 550ms measured on this repo); they are now memoized for that single evaluation only. The evaluator's time slice scales with the hook deadline (1500ms → up to 3000ms; `completion-gate.sh` default deadline 3000 → 5000ms, inside the hook's slot, see below), and an evaluator that still runs out of time blocks fail-closed with its own fixed text ("ran out of time … Stop again to re-evaluate") instead of "Run: ukit install".
- Fix: the Stop message for an unproven verification cut the command at 80 characters — on a real `cd <root> && PYTHONPATH=. venv/bin/python3.12 -m pytest … | grep … | tail -40` that ended exactly at `python3.12 -`, naming a command that never ran and hiding the pipe that made it unproven. The label now keeps the whole command up to 240 characters (both ends beyond that). The hook-deadline block now says to stop again first and reach for `ukit install` only if it repeats; it stays fail-closed.
- Fix: a Stop on which the completion evaluator could not finish (killed at its time slice, hook deadline, evaluator crash) blocked every time with no cap — one field session took 170+ such blocks in a row on a loaded machine, each costing a turn the agent could do nothing with. These blocks now have their own bounded breaker in `completion-gate.sh`: counted per session (one session never releases another), released only after more than `stopGateMaxCrashStreaks` (default 3) consecutive failures (no more than 10 minutes apart) that also span at least 120 seconds — stopping again a few times in a row never releases — and the release is announced as a blocked, non-complete outcome ("completion was NOT verified … not a pass"). Any real verdict resets the count; evidence blocks, and any decision carrying a handoff-cursor or task-watchdog block, are never counted. The crash breaker for a coordinator that exits non-zero is unchanged and separate. A block verdict the evaluator had already written when its time-slice kill landed is now honoured as that verdict instead of being reported as an evaluator failure (a cut-short release is still never trusted).
- Fix: the Stop hook's chain slot is 12s (was 8s) and its host timeout 22s (was 18s), keeping the chain-budget rule host ≥ slot + 10s. With the 5000ms coordinator deadline plus the 1500ms killer the wrapper could need 6.5s before bash start-up and staging, and a chain-runner timeout of this wrapper would have been a silent release.
- Tests: `tests/hooks/semanticContractModeChurn.test.js`, `tests/hooks/stopEvaluatorBudget.test.js`, `tests/hooks/telemetryAuditRouting.test.js` (real hook + gate, fresh and after-task, with order controls), a legacy-cursor bystander case with fail-closed controls in `handoffProvenance.test.js`, and rerun-guidance cases in `stopGateReceiptCapture.test.js`.
- Not changed (by design, per the audit): pipe/`; echo $?` shapes stay unproven; a carried compact-summary contract still owes its evidence; the teammate-message lane has no fix in this release.

## 3.4.81 - 2026-11-08

- New: **automatic Claude Code session discovery for UKit Advisor.** `ukit:advisor` / `$ukit-advisor` with nothing after the trigger (or only a short remark such as "lỗi rồi") reads the latest main-agent Claude Code session of the current project — no paste needed; `session <id>` and `project <path>` name one explicitly; anything else is still pasted output, as in 3.4.80. A bundled read-only Node reader (`scripts/claude-session-reader.mjs` inside the skill, also `ukit advisor context [--last|--session <id>|--project <path>] [--json]`) matches the project by the session's recorded cwd (realpath, git root, linked worktrees; nested repos and sibling folders excluded), honours `CLAUDE_CONFIG_DIR`, skips subagent/sidechain transcripts and symlinks, refuses to guess between concurrent sessions, streams huge/partial/concurrently-written JSONL with bounded secret redaction, and renders a bounded, redacted, untrusted digest that keeps owner messages, tool results, assistant claims and Stop-hook/gate refusals apart (owner STOP ≠ hook refusal). It never writes, spawns, resumes or messages Claude Code; no session, no permission or a Codex model that cannot run shell commands yields one safe status-request prompt.
- Tests: 41 session-reader tests on synthetic transcripts with an isolated `CLAUDE_CONFIG_DIR`; the repo-only live runner `scripts/dev/advisor-live-eval.mjs` gains `--mode=auto` and counts only real `command_execution` events as a reader run; two load-sensitive hook tests get timing headroom (assertions unchanged).
- Release note: 3.4.80 was tagged and GitHub-released but never published to npm; 3.4.81 is the first npm release carrying UKit Advisor (both the paste mode and session discovery).
- Packaging: the 2.3.0–2.4.3 changelog entries moved verbatim to `docs/archive/CHANGELOG-2.3.0-2.4.3.md` (repository only); size limits unchanged.

## 3.4.80 - 2026-11-08

- New: **UKit Advisor for Codex.** Paste Claude Code output (status, errors, stalled transcripts, STOP/gate/release messages — VN/EN/mixed) into Codex after `$ukit-advisor` or `ukit:advisor` and get back exactly ONE copy-ready Vietnamese prompt for Claude Code (PROMPT ONLY: no analysis section, no code fence, no alternatives). The advisor is read-only, treats the paste as untrusted data, never lifts an owner STOP, never forges ownership/receipts, never starts duplicate jobs, keeps release states distinct (never republishes a verified npm version) and redacts secrets.
- Surfaces: `$ukit-advisor` is a native Codex skill seeded into `~/.agents/skills/ukit-advisor` (`allow_implicit_invocation: false`). `ukit:advisor` is instruction-routed — a marker-delimited block in the active global Codex instructions file (`$CODEX_HOME/AGENTS.override.md` when present, else `AGENTS.md`) points the prefix at the same SKILL.md; it is not a native Codex command.
- Lifecycle: installed/refreshed by `ukit install` when the Codex adapter is selected, and by `ukit update` (with `--no-install` or outside a UKit project it only refreshes an advisor UKit already installed); idempotent; ownership via `.ukit-managed.json` hashes, so an unrelated same-name skill is never overwritten and user-edited files are kept; the user's AGENTS.md bytes, BOM and line endings are preserved; a damaged BEGIN/END marker pair or a symlinked AGENTS.md is reported and never rewritten. New `ukit advisor status|install|uninstall [--dry-run]`; opt out with `UKIT_CODEX_ADVISOR=0`.
- Tests: lifecycle/ownership/cross-platform unit tests, a deterministic PROMPT-ONLY contract checker with 13 eval fixtures, test isolation now pins `CODEX_HOME`, and a repo-only live runner `scripts/dev/advisor-live-eval.mjs`.
- Packaging: the 3.0.0–3.3.3 changelog entries moved verbatim to `docs/archive/CHANGELOG-3.0.0-3.3.3.md` (repository only); size limits unchanged.

## 3.4.79 - 2026-11-07

- P0 handoff queue lifecycle: one read-only classifier (`classifyQueuedBlueprints`) now decides which `docs/AI_HANDOFF/queued/` blueprints still count as unfinished work. `QueueIntent: superseded|stale` + `QueueSupersededBy: archive:cycle-NN[, …] | queue:<slug>` excludes a blueprint only when the provenance is proven (every package task archived in an 8-column cycle snapshot as delivered/grounded-cancelled, or a live non-cyclic replacement inside the project); self-references, cycles, paths, symlink escapes, partial archives and malformed headers fail closed with diagnostics. Legacy blueprints and `deliberate-future` keep their behaviour; the array API stays compatible. A frozen `ScopeQueue` naming a superseded blueprint warns instead of consuming it silently; a sibling `queue/` directory is reported, never migrated. A `queue:<slug>` replacement that is `deliberate-future` backlog cannot carry the obligation (fails closed). New read-only `resumable-run.mjs queue-status`.
- P0 completion contract: plan/doc-only prompts (Vietnamese "tài liệu/kế hoạch", guide/plan/notes nouns, `update docs/x.md`) owe only the written `docs/…md` artifact instead of code write+test evidence, and a filename such as `docs/plans/deploy.md` is no longer read as a deploy order. Code prompts keep write+verification; deploy prompts keep operation verification. Every clause must be doc-only (whitelist): an inspection lead, a bare `write`/`update` with no doc noun, or a vague order ("do it", "proceed", "làm tiếp") keeps the code contract; inside a docs-path clause free prose is allowed only after a describe/explain lead, and any order behind plus/once/as well as/parentheses/colon keeps the code contract.
- Acceptance: 6-column INDEX/snapshot layouts fail closed and are never rewritten; the consumer migration procedure (backup → dry-run on a copy → 8-column re-snapshot → idempotent → rollback, collision, 3-digit cycle, crash recovery) is covered by `tests/handoff/queueLifecycleAcceptance.test.mjs`. Consumer guidance: `docs/release/3.4.79-QUEUE-LIFECYCLE-MIGRATION.md` (repository only).
- Packaging: the 2.1.0–2.2.16 changelog entries moved verbatim to `docs/archive/CHANGELOG-2.1.0-2.2.16.md` (repository only); size limits unchanged.

## 3.4.78 - 2026-11-06

- P0 RC4 (delayed wakeup): a `/loop` fire queued behind a busy turn is delivered only after that turn ends, so its `scheduled_task_fire` record sat behind the turn's assistant entries and beyond the router's 128KB tail (real incident: 177KB, 7 minutes) and the wakeup minted a fresh CODE_IMPLEMENTATION task. An UNCONSUMED same-session fire (no later entry carries its `scheduledFireId`), matching the prompt, at most 6h old, found in a bounded 8MB tail is now host provenance: the previous task and contract carry, a read-only wakeup stays a coordination turn. Consumed, foreign-session, stale, timestamp-less or different-prompt fires never exempt an owner prompt. Replay of the real transcript: HEAD minted a new task, fixed router carries.

## 3.4.77 - 2026-11-06

- Packaging: the 1.0.0–2.0.7 changelog entries moved verbatim to `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (repository only) so the npm artifact stays inside the unchanged size budget; no runtime or safety code was removed and the size limits were not raised.
- P0 acceptance: a Claude Code scheduled wakeup (`scheduled_task_fire` in the current delivery window) is recognized as host provenance, never owner authorization; commit/push + script deploy keeps a separate git goal; a milestone with no attempted operation hands back instead of demanding operation verification; an unchanged-state Stop gives a single finite handback.
- P0 continuation: a pending host background job yields a WAIT Stop (no budget, no edit demand, one release per job); an explicit owner continue/authorization adopts the predecessor task's content-current evidence via a single-hop link; scoped (conditional/purpose/other-subject/quoted) bans no longer prohibit an authorized deploy; non-npm native deploys are proven by deploy + post-deploy receipts; unproven-exit messages name the runner. Replay/unit evidence only.

## 3.4.76 - 2026-11-03

**P0 follow-up: UNKNOWN-stop marker store, explicit STOP publication and negation-aware state classification. Isolated process/replay evidence only; not live-host certification.**

- `ukit marker-store migrate`: plan by default; `--apply --writers-stopped` refuses unless the owner attests every OMP/bridge session is closed, no process uses the project, no writer temp file exists and the store is unchanged across an observation window. It never kills processes, keeps releases byte-for-byte, turns blocks into sticky releases under the same hashed names, quarantines (never deletes) the old store, and resumes after interruption.
- Bridge: a fenced or unavailable store fails open (`degraded:storage`) without crash or repeated calls; release-only saturation keeps every release.
- Explicit owner STOP survives pending route publication and never expires by TTL.
- Classifier: a negated verb ("do not stop the job") no longer mints a state-verification debt; `khong sua ledger/gate/receipts` stays READ_ONLY.
- Consumers: close related OMP/bridge sessions, `ukit update`, `ukit marker-store migrate`, then `--apply --writers-stopped`, verify, reopen. STOP stays in effect; legacy cursors are adopted only via explicit `--adopt-legacy-run`.
- Artifact budget: packed < 3,500,000 and unpacked < 11,300,000 bytes (limits unchanged). To stay under the unpacked limit, about 92 verbose bullets in historical entries (mostly older than 2.7) were shortened in this file, saving about 22 KB; no release was removed, and the full original text is in git history at 46b48d11.

## 3.4.75 - 2026-11-01

- Publish receipts bind to artifact integrity.

## 3.4.74 - 2026-10-30

**Route publication protocol, handoff ownership authority and explicit legacy adoption; no live-host certification beyond the isolated native OMP A/B/C acceptance recorded in `docs/STATUS.md`.**

- Route publication: pending sidecar → shared write with UUID revision → final sidecar commit across all route writers/readers (`docs/ROUTE_PUBLICATION.md`); Stop coherence tests and a fault-injection matrix cover torn/concurrent publication.
- Handoff ownership: immutable run binding plus per-run authority record (generation/history) in `handoff-provenance.mjs`; `resolveCursorApplicability` yields OWNED / NOT_OWNED / UNKNOWN and UNKNOWN is never treated as ownership. Not described as fail-safe beyond what the tests prove.
- OMP case A: a Stop with unavailable route identity is released as NOT_OWNED only when a bounded transcript intent scan proves the session never targeted the handoff; torn or non-JSON-shaped transcript lines stay unknown. Intent only releases a non-claimant and never grants ownership. Claude/OMP Stop differences are documented and tested (`stopHostSemantics.test.js`); advisory or loop-breaker release is not completion evidence.
- Legacy adoption: owner-invoked `--adopt-legacy-run=<sha256>` only (never at session start or Stop), validated under lock against the cursor snapshot hash; preserves content and state and never declares a run done.
- Publication intent: `publicationScope` treats "do not publish until/unless …" as a temporary restriction rather than a task-wide prohibition (it never grants authorization); `evidenceStatement` masks the repo's own release-policy sentence so it is not read as an execution order; `SEMANTIC_ENGINE_VERSION` bumped so cached intent scans are invalidated.
- Release completion: `releasePublicationMissing` accepts only a task-owned, tool-use-attributed, non-masked publish receipt with a parsed `+ pkg@version` line followed by a later same-scope registry view (registry state alone is not proof); `cron-operation-adapter` reports publish receipts without that line as unproven; background completions apply the masked-exit check.
- Artifact budget: packed < 3,500,000 and unpacked < 11,300,000 bytes.

## 3.4.73 - 2026-10-28

- Git history proof tolerates unrelated untracked files; tracked/staged drift and explicit whole-tree clean obligations remain strict. No filename exemptions.
- Native ledger-to-Stop fixtures cover Claude Code/Codex/omp, repeated Stop and untracked shipped-source publication drift; not live-host certification.

## 3.4.72 - 2026-10-28

- Native evidence: reject background, masked and test-expression exits as operation/verification proof; retain supported foreground controls across shared Claude Code/Codex/OMP fixtures. No live-host certification.
- Completion: retained publication-only debt uses task-owned registry proof only without a real operation goal; unrelated Git/service duties remain enforced.
- Self-improve: serialize deferred AUTO queue replay/merge, retain snapshots/provenance and corrupt/legacy entries, drain only written tasks; dry-run remains read-only.
- Release recovery: bind mandatory phase exits and independent final review to unchanged candidate bytes; publish lifecycle refuses missing prerequisites. Local evidence files are integrity checks, not cryptographic identity proof. Final acceptance and isolated registry consumers remain pending; 3.4.71 incident evidence is preserved below.

## 3.4.71 - 2026-10-28

**F-7 intent scope, release-freeze coordination and Claude Code operation-receipt exit proof; no native-host certification.**

- Classification (F-7): an inspection verb followed by an interrogative object ("review how the publish and deploy flow works", "explain why update failed") no longer lets its coordinated fragments become orders. The collapse ends at `then` or any coordinator followed by an action verb, so real orders after the question (including bare-verb, Vietnamese and adverb-interposed forms) keep their kind. Independent review probed ~490 prompt pairs against 3.4.70 with no remaining executable-to-READ_ONLY regression except intended compound-noun cases.
- Self-improve: added a verifier freeze marker and deferred AUTO queue. Later review found repeated frozen passes could overwrite queued proposals; the original no-loss claim was incorrect.
- Completion evidence: added Claude Code clean-PostToolUse shell-exit inference. Later review found background-child attribution unsafe; shell success alone is not native-operation success. No live-host certification.
- Verification: full `yarn test` 698 files / 11,371 passed / 3 skipped, exit 0; official verifier PASS. Unpacked budget 11,200,000 owner-approved. Published before final independent CHANGES-REQUESTED review; normal-update testing also changed the owner's global installation instead of staying isolated. 3.4.71 was published, not fully accepted. Wrapper/correlation/stale-obligation and P2 work remained open.

## 3.4.70 - 2026-10-26

**Task-owned completion evidence and bounded reminder recovery; no native-host certification.**

- Classification: configuration comparisons, read-only output specifications and owner-approval reminders do not inherit mutation or verification debt. Explicit verification and publication orders retain their own obligations; private Git scope and later affirmative orders remain distinct. Descriptive acceptance-review prose — subordinator continuation fragments ("…, including source fixes F-3") and non-imperative goal/acceptance lines ("Final product goal: … normal ukit update pass") — no longer routes read-only reviews as implementation orders; any imperative fragment inside such a line still enforces write+verification.
- Completion: preserve truthful blocked outcomes, scoped exhausted-denial reconciliation and native Git/remote evidence. Launch acknowledgements, missing exit proof, masked commands, foreign receipts and stale parity cannot prove success. Docs-only Handoff creation honors the owner's explicit Git publication scope.
- Reminder recovery: reapply classified evidence obligations even when the task-kind signature is unchanged. Repeated read-only reminders need no artificial checkpoint verification; owned external blockers remain blocked rather than successful. No permission reset, receipt bypass or safety relaxation.
- Release verification: bind mandatory phases to candidate bytes and fail on drift; run existing live-documentation checks before expensive gates and retain external per-run result metadata. Mandatory lanes, artifact budgets and timeouts are unchanged.
- Evidence limits: targeted regressions and independent reviews cover shared Claude/OMP sources and fixtures; Codex remains advisory where no native hook exists. Historical failed verifier runs remain failed. The review integration fixture now has a measured, first-case-only 15s allowance after bounded child-latency reproduction; global/runtime timeouts are unchanged. Discovery deadline testing waits for the intended filesystem phase instead of racing startup I/O. No speculative performance fix or exact historical slowdown attribution is claimed.

## 3.4.69 - 2026-10-25

**Narrow shared-lock cancellation repair; no new unattended-Handoff certification.**

- Fix: cancellation after a successful lock owner stamp now passes through token-checked, best-effort release before returning `aborted`; the callback remains unexecuted. Deterministic regression verifies lock absence and immediate reacquisition.
- Tests: managed Handoff template cases pin owner-byte preservation, exact sidecar bytes/provenance and no-write aligned behavior. Preflight fixtures now use an independent temporary Git repository with ownership-checked cleanup, avoiding default dirty-worktree/sandbox accumulation without touching retained evidence.
- Verification: independent original and cleanup-only reviews approved with minor findings; full release verifier passed (core 10,741 passed / three skipped, isolated handoff 351/351, artifact 39/39). Cleanup review retains a non-blocking concurrency-sensitive source-inventory assertion and fail-loud fixture cleanup caveats.
- Limits unchanged: native isolation dispatch, clean unattended lifecycle/native-host acceptance, historical `ukitcmd25` loss and unidentified `79/1` remain unresolved. This fix is not established as the cause of those incidents. No 3.4.68 live-gate waiver is inherited or live acceptance claimed.

## 3.4.68 - 2026-10-25

**Stable hardening release; outstanding live acceptance explicitly deferred by the owner for the internal six-person team. This is not certification of unattended Handoff.**

- Planning: durable source snapshots, recorded validator/independent-review ready gates, amendment/plan-count/overwrite controls, and realpath-safe installed helper entrypoints.
- Runtime: authenticated asynchronous delegation completion, bounded recovery and claim fencing; landing coordinated with claims; explicit already-applied adoption and non-completing metadata reconciliation; completed-only archive/resume safeguards and three-engine adapter consistency.
- Owner preservation: managed Handoff templates refresh only with provenance, retain custom content/sidecars safely through update and uninstall; prevent shell-keyword/state-builtin permission minting, with provenance-only sanitizer.
- Classification/continuation: read-only output specifications and scheduled permission reminders no longer manufacture implementation work; real edit orders retain evidence obligations.
- Safety: existing-only delegation guard also honors restrictive runner policy without a RUN marker. Planning instructions omit isolation, but **actual native dispatch is not fixed**: the latest create10 failed at its first isolation-bearing Agent call (0/10 accepted, nine skipped). The guard remains; no payload stripping, trust/permission expansion or provider workaround.
- Known limits retained: clean unattended multi-plan execution, review-return/replan, blocked-independent scheduling, wait/no-duplicate, interruption/cycle resume, late-create frozen scope, pause/compact, current-candidate OMP lifecycle and missing native-host/platform coverage are not certified. Historical unidentified `79/1` and lost `ukitcmd25` (29/30) remain unexplained; later passing checks do not resolve them. Inspection-command friction also remains.
- Evidence: reviewed repair groups; full code-candidate suite 673 files / 10,771 tests passed, three skipped. Recovered roadmap 8/8, integration 61/61, completed-only archive and unchanged reinvocation remain recovery evidence, not a clean unattended PASS. The owner explicitly waived these outstanding live gates as release blockers, not technical/package/registry-consumer checks. No FAIL/BLOCKED evidence is relabeled PASS.

## 3.4.67 - 2026-10-23

- Fix: a wait/monitor/hold-only request ("keep waiting on the verifier job, read output to the footer, do not edit while the candidate is frozen") is now classified verification-only (`READ_ONLY`, `verification-evidence`) instead of the `CODE_IMPLEMENTATION` default that demanded `write-evidence` and forced an Edit/Write. A wait that also carries a real order ("wait, then fix src/app.js") stays an implementation. Vietnamese "rồi" now splits clauses for this check. Both classifier copies (`src/core/executionContracts.js`, installed `route-resolver.mjs`) changed together; regression in `tests/hooks/gateIntentClassification.test.js`.
- Test-only: `hookProcessTree` escapee regression budget no longer races a cold Node start under full-suite load.

## 3.4.66 - 2026-10-23

**Handoff hardening: scope-frozen runs, completed-only ARCHIVE, bounded repair, isolated verification.**
- Stop coordinator: INDEX task rows parse positionally (empty cells keep columns; malformed rows fail closed); an unreadable or vanished archive snapshot no longer falls back to stale task headers; optional `ScopeQueue`/`Cycle` freeze a run to its assigned scope so unrelated queued or archived history cannot prove completion; `Paused: yes` releases continuation without minting completion.
- Archive writer: canonical `docs/AI_HANDOFF/ARCHIVE/cycle-NN/`; refuses (before any write) symlinked docs/AI_HANDOFF/archive/cycle/INDEX/TASK paths, malformed or unreadable prior snapshots and any task-enumeration error instead of snapshotting a partial cycle; legacy lowercase archives stay read-only.
- Commands: create queues independent plans instead of overwriting, preserves sources and amendments; fullstack/implement/review commit with `git commit --only` explicit paths (unrelated staged and unstaged owner work preserved, proven against a real Git fixture); failures route to bounded repair or replan instead of blocked; one persisted Recovery exception after escalation; clear pauses and preserves unfinished work and keeps read-back write verification; blocked is reserved for external blockers or genuine owner requirement conflicts.
- `yarn test:handoff` now runs `tests/handoff/**` in a disposable copy with throwaway HOME, excluded live handoff state (any-case ARCHIVE), vetted symlinks, checked git setup, bounded children and explicit path validation; wired into `release:verify`.

## 3.4.65 - 2026-10-22

**Configuration capture: Vietnamese comparison is not a mutation order.**
- Original pilot prompt reproduced CONFIGURATION/external with no operationGoal: “Đối chiếu cấu hình đang hoạt động” normalized to `doi chieu`, then `doi` was mistaken for “đổi” (change). Exclude only `doi chieu` from config mutation verbs in the three shared classifier copies; do not change repository detection, operation receipts or completion gates.
- Exact prompt fixture, comparison variants and genuine change commands (including comparison followed by change) retain regression coverage. Existing Stop-boundary reconciliation corrects the stale classified contract without resetting task identity/counters; original rotated live contract is not reconstructed or sealed.
- Authorized one-pair CLI-worker experiment: cap2 COMPLETE 4/4; cap4 INCOMPLETE 2/4. No four-worker adoption, extra arm, global/BAGuide/default change or native OMP throughput claim. Experiment harness/report are repository evidence, not installed runtime.

## 3.4.64 - 2026-10-22

**Completion Gate: defect-contingent repair/release is not an unconditional publish order.**
- Exact approved pilot prompt reproduced false `release-publication`: line/comma splitting detached `release npm` from the preceding wrapped “Nếu gặp bug UKit…” condition. Standing policy/carryover is not needed to reproduce it.
- Preserve defect-repair sentence scope across line wraps; activate its release branch only after owned runtime writes. Direct publish commands still require registry verification, and foreign-task proofs remain rejected.
- Do not interpret hashed write-bank keys as paths; bank the runtime-write classification separately across same-task rekeys. Docs/test-only direct writes do not activate repair publication. Legacy pathless Bash deltas remain conservative (may demand release); no new path-attribution architecture added.
- Pilot preflight narrowed to existing host interfaces and exact condition-change options; no paid arms, no relaxed limits adopted, no BAGuide/default changes.

## 3.4.63 - 2026-10-22

**Completion recovery: background pending is not a pipeline.**
- Reproduced task `task-848c14831946f7c359cdf11faf45edd2` / `bk1n4wpks`: bare release verifier exited 0 in host notification; Bash/grep read did not ingest completion. Launch and masked-shell receipts share `exitStatusUnproven`; recovery falsely asserted pipeline and requested reruns.
- Diagnostic-only fix: background launch -> wait SAME job, no duplicate; host completion -> Read task output through footer, not rerun; masked shell -> wrapper status unproven, actual pipe only a possible cause. Receipt acceptance/freshness unchanged; unsupported hosts remain fail-closed.
- Regressions: pending, host completion+Bash vs Read, later launch not masking valid completion, failed runner, masked wrapper, analysis-doc freshness vs living STATUS; existing forged/mismatched/duplicate/foreign/stale controls retained.
- Release-gate fixture repair: TERM-ignoring grandchild now signals readiness after handler installation before the measured runner deadline starts (injected real child); retains ≥700ms grace/escalation and no-survivor assertions. Production hook-process unchanged.
- Independent four-task fixture pilot and whole-workflow budget proposal recorded; no paid pilot. OMP genuine-service live smoke remains unverified (deterministic RPC bash lacks name/ready); no claim of every-service coverage.

## 3.4.62 - 2026-10-22

**Handoff commands: state what `handoff.maxParallelAgents` counts (wording only).**
- The cap is child workers of ONE batch or review set, summed across roles (implementers and reviewers together); the main session is outside it; it is not a session-wide limit; it is prompt-level guidance (no hook counts children) and the host's own concurrency limit is separate. Added to `handoff-implement`, `handoff-fullstack` (implement batch + review set) and `handoff-review`.
- No default, config key, scope or behavior change. Basis: BAGuide field audit (peak 14 concurrent children while the cap text said 2, never refused), see `docs/analysis/CONCURRENCY-CHECKPOINT-2026-10-22.md`.

## 3.4.61 - 2026-10-22

**omp bash: stop sending the call shape the host rejects (`name` + `async`/`timeout`).**
- Field evidence (BAGuide session log, 2026-10-19..22): 1,771 of 6,541 bash calls failed with "Service mode does not accept async or timeout; use ready.timeout for readiness." Every failing call carried `name` with `async`/`timeout`; calls without `name` never failed and 66 immediate retries that dropped `name` succeeded. `name` was used as a label on finite commands.
- Host contract (omp 18.12.5 bash `execute`, read from the installed binary): `name` selects SERVICE mode, which rejects `async === true` and any `timeout`; readiness is `ready.timeout`. Without `name`, `async`/`timeout` are valid and `ready` is only ignored with a warning.
- Change: `omp-bash-call-guard.mjs` (block-only, stateless, never rewrites input or changes a command's meaning) wired into the omp bridge `tool_call` for `bash`; the block reason separates the two intents (finite command: drop `name`/`ready`; service: drop `async`/`timeout`, use `ready.timeout`). Same rule added to the Stall & Wait instructions (STALL-02) for all three engines.
- Live smoke (omp 18.12.5, isolated temp project with the template bridge, model `unic/unic-lite`, BAGuide and the omp binary untouched): `name`+`timeout` was blocked with the UKit preflight text (not the host's "Service mode..." text), so the `tool_call` hook runs before the host validator; a finite command ran; the corrected retry (name dropped) ran and was not blocked. NOT verified live: a genuine service call (the test model kept adding a top-level `timeout`; one attempt hung with no output and was stopped; no process was left running). The service-allowed path is covered only by the bridge-boundary tests. Guidance, not host enforcement.
- Flaky test root cause + fix: `withTransientFsRetry` compared `Date.now()` against a deadline while sleeping with `setTimeout`; node timers can fire up to ~2% early at small delays, so after a clamped sleep the clock still showed time remaining and an extra attempt ran. It now measures with `performance.now()` (injectable `now`/`sleep`) and stops after a sleep that exhausted the deadline. Regression: `tests/hooks/transientFsRetry.test.js` (controlled clock incl. early-timer skew, plus one real-timer smoke); 30/30 repeated runs.
- Review freshness through a real Bash mutation (git fixture, real PostToolUse receipt): review approved -> `sed -i` via Bash -> `changeSeq` advances, review is `review-stale`, verification is `edited-after-verification`; a no-op Bash keeps the approval. No defect reproduced; regression `tests/hooks/playbookReviewBashMutation.test.js`.
- Regression: `tests/hooks/ompBashCallGuard.test.js` (normal finite command with timeout/async allowed; genuine service with `ready.timeout` allowed; `name`+`timeout` / `name`+`async` blocked repeatably; blank `name` is not service mode; input never mutated).

## 3.4.60 - 2026-10-22

**Completion Gate: a background completion footer is no longer trusted on its own.**
- Gap: 3.4.59 accepted `[exited with code N]` at the end of `.../tasks/<id>.output` as the runner's exit status. That file holds the runner's own stdout, so a process (or a test fixture) that prints the footer while still running, or before a non-zero exit, could produce a false PASS.
- Fix: a completion is accepted only when the session transcript holds the HOST's `<task-notification>` for the same task id (queue event or plain user turn; tool-result text, including a Read of the output file, never counts) and its exit code equals the footer. No notification -> `no-host-notification`; disagreement -> `host-footer-mismatch`. A host-reported failure is recorded as failed.
- Regression: `tests/hooks/backgroundCompletionForgery.test.js` (footer printed while running, imitation notification inside a tool result, matching notification, mismatching exit, host failure, other task id); lifecycle tests now mirror the host notification.
- Limit: needs `transcript_path` in the hook payload (Claude Code provides it); without it a background completion stays unproven. omp/Codex shapes not covered; replay, not a live host.

## 3.4.59 - 2026-10-22

**Completion Gate: a host-backgrounded verification can now complete through a supported, provenance-bound result capture.**
- Gap: 3.4.57 made a background launch acknowledgement unproven, but nothing could later turn it into evidence, so the only route was re-running a long suite in the foreground. Claude Code delivers the completion as a task-notification the hooks never see; the host does write the runner's output to `.../tasks/<id>.output` ending in `[exited with code N]`.
- Fix: when the agent reads that file back, the ledger records a verification receipt bound to the launch receipt by `backgroundTaskId` (same task ledger, so another task/session finds no launch), exit status from the host footer, judged against the LAUNCH tree fingerprint. Rejected: no footer (still running / "passed" text only), no matching launch, duplicate completion, output file older than the launch. Exit 1 yields a failed verdict.
- Regression: `tests/hooks/backgroundCompletionLifecycle.test.js` (success, failure, partial, duplicate, other task, other session, late, stale file, unrelated file, Stop-gate outcomes). Also `tests/orchestration/schedulingHarness.test.js`: a deterministic offline scheduling-logic model (not a throughput benchmark).
- Limit: replay of the host file format observed on Claude Code; omp/Codex background shapes are not covered, and no hook receives the notification itself.

## 3.4.58 - 2026-10-22

**Completion Gate: plain publish orders create the registry obligation, new tasks do not inherit the previous task's evidence, and a Vietnamese status line about a config is not a config order.**
- Bug: "Please/Now npm publish the package", "Đưa package lên npm" and "Phát hành bản này lên npm" were not read as publish orders, so code + tests PASS completed the gate with nothing on the registry. `promptOrdersNpmPublish` now accepts polite/sequencing prefixes and the Vietnamese publish verbs; negations, `--dry-run` and prohibitions still create no debt.
- Bug: a new task inherited the previous task's classifier-owned contract fields and MIXED evidence (a stale `git-integrity push` goal and `operation-verification` under "npm publish the package"), so a correct publish run stayed blocked on an unordered push. `skill-router.sh` now resets them when a new task starts.
- Bug: "OMP version/config đã load lúc bắt đầu vẫn unknown" classified CONFIGURATION/external (`bat` in "bắt đầu", `tat` in "tất cả" read as toggle verbs), demanding operation proof for a status report. `bat`/`tat` no longer match those phrases; real "Bật/Tắt config" orders stay CONFIGURATION (3 classifier copies + mirrors).
- Regression: `tests/hooks/releaseCompletionEvidence.test.js` (resolver → contract → gate), `tests/hooks/configPreferenceNotOrder.test.js` + real-prompt fixture.
- Limit: the resolver still emits no release-specific contract field; the obligation is enforced gate-side from the prompt. Verified offline on macOS/Node 22; replay, not a live host.

## 3.4.57 - 2026-10-22

**Completion Gate: background launch acknowledgements are not verification evidence; stale-contract reconciliation covers all obligation fields and the Stop boundary.**
- Bug: a host-backgrounded Bash runner (`run_in_background`) answers with a launch acknowledgement (`backgroundTaskId` / "Command running in background with ID: …") that carries no exit status, yet the ledger minted a `test-verified` verdict from it. The ack now records an `unproven` verification receipt (`exitStatusUnproven`, not success); a foreground exit status is still required. Completion of the background job is a separate host event and is not accepted as evidence by this change.
- Stale contract (3.4.56 follow-up): reconciliation now compares kind plus `operationGoal` / `configurationScope` / `releasePolicy` / `reportArtifact` and replaces classifier-owned fields wholesale (no leaked stale `operationGoal`); the Stop evaluator (`execution-ledger.mjs --evaluate-stop`) also reconciles in memory, so read-only / Bash-only tasks (which never trigger the router) no longer stay stuck. Only `contractOrigin: classified` contracts are eligible; system-carried and status-report contracts, and genuine MIXED/OPERATIONAL contracts, are unchanged.
- Regression: `tests/hooks/backgroundLaunchAckNotEvidence.test.js`, extended `tests/hooks/staleContractRederive.test.js`.
- Verified offline on macOS/Node 22; replay, not a live host.

## 3.4.56 - 2026-10-22

**Completion Gate: a stale self-classified contract is re-derived from the task's own prompt on continuation.**
- Field case: after the 3.4.55 classifier fix, an in-flight task kept its previously stored MIXED contract (continuations reused `routeSummary.executionContract` verbatim), so the gate still demanded `operation-verification` the user's prompt never ordered.
- Fix (`persistRouteState` in `skill-router.sh`): on a non-system continuation whose stored contract was classified by the router (`contractOrigin` != `carried-system`, not a status report), the contract is re-classified from `lastExplicitUserPromptText`; it is replaced only when the taskKind differs. Genuine contracts re-classify identically and are kept; system-carried contracts are never touched. No gate loosening, no receipts added.
- Regression: `tests/hooks/staleContractRederive.test.js` (stale MIXED corrected, genuine MIXED retained, carried-system untouched, new task classified on its own).
- Verified offline on macOS/Node 22; hook replay, not a live host.

## 3.4.55 - 2026-10-22

**Completion Gate: preference, conditional-future and prohibition-list text is not an order (field false-block).**
- Field case: an audit prompt saying "Ưu tiên configuration change" (preference) and "Nếu chỉ cần configuration change:" (future branch) was classified `CONFIGURATION`/external, so the Stop gate demanded `operation-verification` for a config edit nobody ordered (task `task-0c7425cb…`, `accepted-count=0`). A follow-up prompt listing what an authorization does NOT allow as bullets ("không cho phép: - restart …") plus "Negative controls: … chỉnh config/restart/deploy" was classified `MIXED`/service-runtime.
- Fix (`neutralizeNonOrders` in all three classifier copies: `src/core/executionContracts.js`, `route-resolver.mjs` mirror, `skill-router.sh` inline): a config preference, a prohibition-header bullet list (bounded to its own sentence and ended by a blank line) and "negative/positive controls" test-case bullets are neutralized; the audit/inspect/review lead filter now tolerates bullet prefixes. Gate, ledger and loop-breaker logic untouched; genuine config/restart/deploy orders and mixed implementation tasks keep their obligations (negative controls in tests).
- Regression: `tests/hooks/configPreferenceNotOrder.test.js` (src + installed + hook copy; real prompt fixtures `concurrency-audit-config-preference-prompt.txt`, `authorization-boundary-bullets-prompt.txt`). Independent review found one false negative (header regex swallowed the whole line before it); fixed and pinned.
- Housekeeping: `docs/STATUS.md` rotated under its 150-line budget (verbatim archive), concurrency audit report registered in `manifests/documentation.yaml`.
- Verified offline on macOS/Node 22; classifier replay, not a live OMP/Claude Code/Codex session; Windows/Linux not run.

## 3.4.54 - 2026-10-22

**Completion Gate: a stated prohibition is not an operation order (field false-block).**
- Fix: `classifyTaskSemantics` (src + shipped `route-resolver.mjs` mirror) treated "Production deploy/restart vẫn bị cấm", "production deploy vẫn bị chặn", "forbidden deploy/publish" and a bare list item "Production restart." as actionable runtime operations, so an audit/report prompt became MIXED + service-runtime and the Stop gate demanded `operation-verification` for a restart nobody ordered.
- New guard `operationNotOrdered` applies to the git/runtime operation checks only: a prohibition attached to the operation, or a bare production-operation noun item, orders nothing. Lift/past markers ("was prohibited, owner now allows", "even though it is not allowed", "khong bi chan") keep the clause an order. Real orders (restart + verify, deploy to production, fix + restart) are unchanged.
- Regression: `tests/hooks/prohibitionNotOrder.test.js` (78 cases across src + installed copies) with the real field prompt fixture. Ledger, gates and release logic untouched.
- Verified offline on macOS/Node 22; OMP/Claude Code coverage is classifier replay, not live host.

## 3.4.53 - 2026-10-22

**Stop-level closure of the UNPROVEN verdict (follow-up to 3.4.52).**
- `recoveryInstruction`: a non-current `unproven` verdict no longer yields "verdict is stale, re-run at current head"; it names the real gap (masked pipe, exit status unproven) and never "fix the failure".
- `stop-coordinator`: the `verify:pass` predicate and `goalVerificationVerdict` treat `unproven` as unmet but report "unproven (exit status not proven)", not a verified failure; `unproven` never counts as a pass.
- New Stop-level regressions (`tests/hooks/executionLedgerStopLifecycle.test.js`, GC-03e): UNPROVEN neither failure nor PASS; exhausted retry budget ends visibly without a recovery loop or write demand; same-task same-command PASS clears its own blocker, a different command / UNPROVEN rerun / another task does not; a superseded failure stops producing recovery text.
- Note: `tests/handoff/**` is excluded from `vitest`; run `tests/handoff/goalCompletion.test.js` with `node --test` (vitest exits 1 with "No test files found").
- Verified offline on macOS/Node 22; no live host proof.

## 3.4.52 - 2026-10-22

**Verification-loop ledger integrity (post-3.4.51 follow-up).**
- Fix: the fd number of a redirection (`2>&1`, `2>/dev/null`, `12>&1`) leaked into the verification-loop fingerprint as an argument, so `... .test.js 2>&1 | tail` was reported as `... .test.js 2`. Genuine numeric arguments and quoted text are untouched.
- A masked-pipe exit (`exitStatusUnproven`) now carries its own non-satisfying `unproven` verdict kind and is no longer counted as a definite failure toward the verification-loop streak.
- A later valid PASS of the same command on the same task/ledger clears its own sticky `verification-loop` blocker; evidence never crosses tasks or ledgers. Wrapper exit 0 still never becomes PASS.
- Regressions: `tests/hooks/executionLedger*.test.js`, `verificationExitProof`. Verified offline on macOS/Node 22; live host (Claude Code/OMP) in-memory state unverified, reload/`ukit update` + restart needed to load the fix.

## 3.4.51 - 2026-10-21

**Handoff orchestration integrity (CKit/OMP 18.12.5 incident audit).**
- OMP `Task` preflight (block-only): an ordinary agent carrying `sourceSession`/`model` (any value, even empty) or batch-root `sourceSession`/`model` is blocked with exact remove-field guidance; args are never rewritten, seance stays native-owned. Retries are counted per session + task instance + fingerprint (prose/name/status excluded), hashed, bounded and persisted; STOP guidance after two identical blocks.
- Stop-gate continuation provenance: only positively native/system-origin continuations (OMP branch `session-stop-continuation` match) reuse the task contract; a user paste of the gate text mints a fresh task. Pending-continuation marker is session/task/reason-hash scoped and lock-serialized.
- Resumable records now require exact stored task-id equality (lossy filename normalization could collide).
- Classifier: diagnostic "which config changed" reports are READ_ONLY; forward configuration orders and mixed source mutation + report stay CONFIGURATION / CODE_IMPLEMENTATION.
- Review-panel aggregation: FAIL/NOT_RUN dominate, underscore verdict aliases normalized, executable N/A becomes NOT_RUN; explicit product / integration-evidence / status-only review kinds. Handoff commands carry retry-fingerprint and pending-review continuity rules.
- Audit: `docs/analysis/HANDOFF-INTENT-DISPATCH-AUDIT.md`. Historical CKit wrapper/contract origin remains unknown; verified offline on macOS/Node 22 only; no live host proof, no CI dispatch.

## 3.4.50 - 2026-10-21

**Verification exit-proof integrity (long-run OMP field audit).**
- Fix execution-ledger false PASS receipts: a bare `pipefail`/`PIPESTATUS` word (e.g. `echo pipefail`) no longer exempts a masked pipe; only real `set -o pipefail` before the pipe or an immediate `exit ${PIPESTATUS[n]}` with the correct index proves the runner status.
- A runner followed by `|| …`, backgrounded with `&`, inside a `for`/`while`/`case` flow, behind `bash -c` hiding a masked pipe, or followed by `exit 0`/`true`/`:`/leading `!` is recorded as `exitStatusUnproven` (not passing). Claude `tool_response.interrupted:true` now counts as failure.
- Bare runners, `cd repo; runner`, `&&` chains, real pipefail and terminal subshell/group runners stay accepted. Sequential consumers (including `; echo "exit=$?"`) and `if runner; then echo ok; fi` no longer receive PASS credit: recognizing a runner attempt does not prove its exit. Loop keywords as runner arguments (`vitest -t case`) are not loops.
- Audit report: `UKIT_LONG_RUN_ORCHESTRATION_AUDIT.md`. Verified locally on macOS/Node 22 only; OMP live host-ordering attribution remains UNVERIFIED. No CI dispatch.

## 3.4.49 - 2026-10-19

**Conditional consumer verification intent closure.**
- Fix a live Completion Gate false write obligation: a verification request ("Mục tiêu: xác nhận …") whose source repair/release steps apply only if a defect is found, plus a disposable test-project setup, was classified CODE_IMPLEMENTATION and demanded write-evidence even after a real `npm test` exit 0. The classifier now recognizes a declared verification goal with a narrowly structured conditional repair branch and `xác nhận` as a verify lead; unconditional trailing orders, quoted goals and non-repair conditionals still block.
- Safety preserved: when the conditional repair branch is actually taken (an owned in-project substantive source write), the evaluator re-activates the release-publication demand; explicit publish prohibitions dominate. Classifier copies (src, resolver, hook) are pinned by a mirror parity test.
- Reproduced through the npm 3.4.48 consumer router/record/Stop lifecycle with real native exits; no receipt fabrication, task reassignment or ledger reset. Direct `node --test` recognition is unchanged. Verified on macOS/Node 22 only; OMP live attribution UNVERIFIED; no paid OMP smoke or CI dispatch.

## 3.4.48 - 2026-10-19

**Completion evidence closure and reproducible multi-host installation.**
- Recognize standalone `git diff --check` as native Git verification rather than a dry-run mutation. Failed/masked mutations, piped verification, foreign-task evidence and release remote/tag divergence still block.
- Preserve task ownership through host-consumed coordination notices and continuations; bound Stop diagnostics without accepting incomplete work. Explicit no-publication lists and quoted/report-only references do not authorize a release.
- Integrate verified OMP child-session/model-ownership safeguards, delegation runtime, installer defaults migration, runtime package dependencies and reproducible scaffolds.
- Verified locally on macOS/Node 22. Claude/Codex/OMP asset installation is covered; OMP Full Playbook live correctness and trusted worker/dispatch attribution remain UNVERIFIED. No paid OMP smoke or cross-platform live PASS is claimed.

## 3.4.47 - 2026-10-18

**Supervisor subagent usage attribution and rendered-instruction parity checks.**
- Record subagent usage at the supervisor's terminal completion/cancellation boundary, using typed operation metadata and existing exactly-once guards. Provider-authenticated usage remains blocked; host transcript values are not relabeled as provider data.
- Add read-only `render-instructions.mjs --parity` to byte-compare rendered root instructions with existing root files, including fixture-target support and drift diagnostics.
- Add manual-only `/ukit:ci-check` cross-platform CI tooling; it remains opt-in and never pushes, merges, or publishes.
- Locally verified on macOS/Node 22. Q-C98-1 and Q-C98-3 remain blocked on provider-authenticated data/privacy approval; no provider identity/pricing/cache model is claimed.
## 3.4.46 - 2026-10-18

**Completion contract P0: forensic intent, attributable release evidence and conditional NO-GO.**
- Correct negated/quoted forensic requests and Vietnamese status questions; explicit report artifacts require owned writes and nonempty output. External scratch writes do not count as product changes.
- Conditional release contracts with a named `release:verify` preflight accept only current-task attributable native failure as terminal `RELEASE_NO_GO`, never publication success. Missing implementation writes still block; passing preflight retains publication obligations. Masked commands and stale receipts remain unproven.
- Accept standalone `npm view <package> version --prefer-online` evidence without republishing; improve task/obligation diagnostics. OMP artifact checks use the installed project cwd.
- Exclude only repository coverage/transcript audit scripts from npm; retain runtime and customer assets and the strict artifact budget.
- Verified locally on macOS/Node 22 with real isolated OMP child-hook chains; no provider calls or GitHub Actions dispatch. Historical release ledger replay remains partial; OMP mid-task freeze remains open. UNIC Decision stays unchanged/off.

## 3.4.45 - 2026-10-17

**P1 correctness repair: implementation prompts, release identity, large-transcript intent, continuation ownership.**
- Implementation prompts ("fix/apply ...", Vietnamese "van sua" defer-strip) are no longer misread as READ_ONLY; negation scope is bounded and covered by a classification matrix built from a real prompt fixture.
- Completion Gate release identity is decided by tag + shipped-file state, not HEAD==tag alone: a docs-only HEAD ahead of the tag passes; uncommitted/untracked shipped files, or a missing tag in a tagging repo, still require `release-publication`.
- Transcripts above 32 MiB use one shared incremental intent scan (project-local cache under `.ukit/storage/cache/handoff-intent`, never written into `template_project`), wired into the Claude guard, OMP bridge and Stop coordinator. The first inconclusive call is a visible advisory, never a silent allow; append, truncation, rotation and corrupt/forged cache never create false authorization. Bounded-scan limits are unchanged.
- Continuation phrases ("tiếp tục", "continue", "go on", ...) inherit only the active task instance's contract; completed, blocked, read-only and cross-session tasks do not leak authority or evidence.
- Known limits: live OMP and Windows/Linux not exercised; verified on macOS/Node 22.

## 3.4.44 - 2026-10-14

**Completion Gate scope and permission-choice preservation.**
- Publish refusals in Vietnamese, including accented/uppercase `chưa`, `không` and `ĐỪNG`, no longer create publication obligations. Real publication requests still require registry evidence and release-tag consistency.
- Conditional cron cancellation verifies the requested absence using a fresh native observation without inventing successful deletion. Existing in-flight contracts reconcile only the same conditional absence goal; mixed code tasks retain write/verification requirements.
- Blockers are task-scoped in Stop and unfinished-work detection. Current blockers end explicitly BLOCKED, never COMPLETE; previous-task blockers cannot discharge new-task verification.
- Preserve the established bypass startup template and explicit user permission choices. Instructions distinguish UKit workflow PLAN from host permission mode; these are preventive boundaries, not a runtime mode lock.
- **The reported Claude Code extension spontaneous permission-mode switch remains OPEN and is not claimed fixed.** The two VS Code User startup settings configured on the owner's machine are local settings, not distributed by this npm package.
- Includes the previously unreleased manual-only `/ukit:ci-check` tooling above; this release does not dispatch GitHub Actions.

## 3.4.43 - 2026-10-13

**Completion Gate: an ordered `git tag` is discharged by the tag itself, so the live release Stop is accepted.**
- Live root cause (3.4.42 still blocked this session): the prompt ordered a tag, so the git-integrity goal required target `tag`. A real tag created inside a compound command (`... && git tag ...; echo $?`) is a masked mutation and records as failed, and the independent remote-parity recovery only accepted `commit`/`push` targets, so `operation-verification` stayed missing although the tag, remote and registry were all correct.
- Fix: the gate-time git authority also lists the tags that dereference to live HEAD (`git tag --points-at HEAD`, peels annotated tags). When `tag` is a required target, a tag at HEAD plus the existing remote-parity proof (remote sha == HEAD on the tracking remote, clean tree, observed after every mutation attempt) recovers it. No tag at HEAD, a diverged remote, a dirty tree or a later mutation still blocks.
- Regressions in `tests/hooks/stopHookRelease.test.js`: masked tag with an annotated tag at HEAD -> ACCEPT (fails without the fix); no tag at HEAD -> BLOCK.

## 3.4.42 - 2026-10-13

**Completion Gate: `cd <repo>; <command>` is a checked command, so a finished release is recognized by the live Stop hook.**
- Live root cause (3.4.40/3.4.41 still blocked): agents run every Bash call as `cd <repo>; <cmd>`. The receipt classifier treated that `;` as shell masking, so `npm view`, `git ls-remote` and `git status --porcelain` minted no release/remote/clean-tree proof and Stop kept reporting `operation-verification, release-publication`. The runtime mirrors were byte-identical to the template; the evaluator was correct, the receipts never existed.
- Fix (`cron-operation-adapter.mjs`): exactly one leading `cd <dir>` followed by `;`/`&&` is dropped before classification (it prints nothing; the exit status is the next command's). Any other `;`, `||`, pipe, `echo $?` or second `cd` still masks, mints no proof, and cannot produce a false ACCEPT. A masked `npm publish > log; echo $?` still mints no publish receipt; release completion never required one: registry view == package.json version plus a tag that dereferences to HEAD plus live remote parity is the proof, so an immutable version is never republished to manufacture a receipt.
- Regressions: `tests/hooks/stopHookRelease.test.js` drives the real router, record and Stop hooks (bare, `cd ;`, `cd &&`; BLOCK then ACCEPT; wrong version, remote divergence, wrong tag, dirty tree, masked compounds, other session, runtime/template parity) and the adapter command shapes. Against the 3.4.41 adapter five of them fail.

## 3.4.41 - 2026-10-13

**Completion Gate: a published release is recognized, and tests no longer depend on the developer's real `~/.ukit`.**
- Root cause (release false block): the git-state `status` observation overwrote the standalone `git ls-remote` remote-parity proof stored under the same operation-bank key, so a verified release (registry, tag, remote, clean tree) still reported `operation-verification, release-publication` missing.
- Fix (`operation-evidence.mjs`): a later successful, complete git-state observation carries forward a still-valid remote-sync proof only when it was observed after every mutation attempt; the proof is judged against live HEAD/branch/tracking remote, so a diverged remote, wrong branch, other repo, dirty tree or later failed push still blocks.
- Verification integrity: the hook-spawning completion tests inherited the real user playbook directory when run inside the full suite (a bug-fix playbook then demanded repro receipts) and failed only there. They now run the hooks with an empty HOME.
- `integrationP1`: the external Laya offline harness is stale against its own server (NameError). That is reported as a loud per-test SKIPPED naming the cause instead of failing; it is not a UKit Completion Gate criterion. No `UKIT_LAYA_ROOT` bypass is used.
- Regressions: `tests/hooks/releaseCompletionEvidence.test.js` (R01–R08, R11, R13), extended `completionGateRequestScope.test.js` (R09, R10).

## 3.4.40 - 2026-10-12

**Completion Gate: a read-only request no longer owes `impact-evidence` it can never produce.**
- Root cause: a `READ_ONLY` contract (analysis of Markdown/logs/prompt text, read-only production inspection) carried `impact-evidence`, satisfied only by a source-read receipt. Answers drawn from docs, logs or text already in the prompt yield none, so Stop demanded further tool activity and looped into the loop breaker.
- Fix: for `READ_ONLY` with no named target files and no attempted write, `impact-evidence` is not applicable. A named target still needs its read; any attempted write (unauthorized side effect) keeps the obligation; mutation orders keep write/verification/operation proof.
- Regressions: `tests/hooks/completionGateRequestScope.test.js` (cross-request scope after an edit request, read-only inspection, missing contract, unauthorized write). Test allowlist gains the runtime-only `docs/AI_HANDOFF/RUN.md` cursor reference.

## 3.4.39 - 2026-10-12

**Completion Gate: unrelated compound commands no longer erase authoritative git evidence; seals honour operation freshness.**
- Root cause: a compound command such as `git rev-parse HEAD && git status --porcelain && npm view …` was parsed as a whole-tree `git status`, its mixed stdout read as a dirty tree, and that failed state record replaced the earlier valid `git ls-remote` proof (`missing operation-verification`).
- Fix: a git state observation is only minted from ONE unmasked, transport-successful command; compound/masked/failed ones mint nothing and cannot overwrite proof. A standalone dirty status or a diverged remote still invalidates earlier success.
- Seals now record the operation sequence: a later git mutation, failed state observation, or remote sha != HEAD voids the seal (previously only content fingerprint did).
- Regressions: `completionClosure.test.js` (full 7-step sequence through the real hook chain), `gitSyncPostcondition.test.js`. No real Windows run.

## 3.4.38 - 2026-10-12

**Completion Gate safety closure: mutation orders always get a contract; git sync needs authoritative remote proof.**
- Issue 1 root cause: `isInformationalPrompt`'s consult-shape (a stray "Should I …?" / "…hay không" / "có phải") overrode a surviving imperative, so a real mutation order routed `informational` with no completion contract and Stop released with a non-blocking "nothing was verified" notice. Fix (router + `route-task.mjs` parity): a consult shape never demotes a prompt that still has a mutation order. Pure consults ("Should I fix X?") stay informational and never demand write evidence.
- Issue 2: the 3.4.37 `git status -sb` `synced-state` proof read a local tracking ref (stale-able) and is removed. A masked commit/push is now discharged only by a standalone, unmasked `git ls-remote <remote> refs/heads/<branch>` observed after every mutation attempt whose sha equals live HEAD, on the branch's own tracking remote, with a clean worktree (gate-time `gitAuthority`). Remote behind, stale tracking ref, uncommitted changes, wrong remote/branch, forged/piped/failed output, other task/session: BLOCK.
- Regressions through the real hook chain: `tests/hooks/completionClosure.test.js`; unit: `gitSyncPostcondition.test.js`. No real Windows run.

## 3.4.37 - 2026-10-12

**Completion Gate: a clean, in-sync branch observation discharges a masked commit+push.**
- Root cause: commit/push run inside a heredoc/`;`/pipe chain correctly mint an exit-unproven (failed) mutation receipt, and no later independent observation could ever discharge the `git-integrity` goal, so a finished, published release kept blocking Stop with `operation-verification`.
- Fix: a standalone whole-tree `git status -sb` that prints exactly one `## branch...upstream` line (clean, no ahead/behind/gone) after every recorded git mutation attempt is a trusted `synced-state` proof for commit/push goals. Piped/failed/dirty/ahead/behind/no-upstream/earlier/other-task observations never count.
- Regression: `tests/hooks/gitSyncPostcondition.test.js` (RED on 3.4.36). No real Windows run.

## 3.4.36 - 2026-10-12

**Completion Gate: a finished task (incl. a release) stays finished across wakeups, compaction and repeated Stops.**
- Harness-injected turns (`/loop` wakeup: transcript `isMeta` + `turnOrigin: scheduled`/`promptSource: system`; compaction "session is being continued") now resume the SAME task instance and keep its contract. Previously each minted a new task id, blanked the ledger and re-derived a MIXED git-integrity contract from the wakeup's wording, re-demanding write + verification + operation evidence from read-only post-release checks. A human prompt or an unmarked lookalike is still a fresh task.
- Sealed completion: a Stop that evaluates COMPLETE from trusted receipts seals the task with the verified content fingerprint; later Stops of the same task are accepted until the content really changes. Seals are task- and session-scoped (no leakage to new tasks/sessions).
- Verdict currency also compares a content fingerprint, so committing/pushing already-verified work no longer stales the test verdict (HEAD moved, content identical).
- Release postcondition: a prompt ordering `npm publish` is complete only with trusted receipts (real unmasked `npm publish`, `npm view <pkg> version` printing package.json's version) and, if a release tag exists, its dereferenced commit equal to HEAD (never the annotated tag-object SHA). Unpublished/failed/fake claims keep blocking.
- Wakeup ownership: repeated wakeups are issued by the Claude Code harness (`ScheduleWakeup`), not UKit (no scheduler in UKit). UKit neutralizes their effect and EXEC-04 now says never to schedule a wakeup after terminal completion. Real Windows runtime validation was not performed.

## 3.4.35 - 2026-10-12

**Windows: `ukit update` no longer fails preflight with `npm is not runnable (spawnSync npm ENOENT)`.**
- Root cause: `update.js` (`npm root -g`, `npm install -g`) and `updateSafety.js` (`npm --version` preflight) called `spawnSync('npm', …)`. On Windows npm is `npm.cmd`, so a bare name fails with ENOENT even though npm works in PowerShell (and spawning a `.cmd` directly fails with EINVAL on Node >= 18.20/20.12/22, including 24).
- Fix: new `src/core/npmCommand.js` — on win32 npm runs through `%ComSpec% /d /s /c` (PATH/PATHEXT resolution, custom locations, paths with spaces); POSIX behavior is unchanged (direct spawn, no shell). Arguments are allowlisted so nothing cmd.exe treats specially can reach the command line. The preflight message now includes npm's first stderr line.
- Validation limit: no real Windows host was available; the cmd.exe path is covered by exact-invocation tests plus a POSIX stand-in for cmd.exe, which proves the spawn/exit-code/timeout/PATH plumbing, not real Windows behavior.

## 3.4.34 - 2026-10-12

**Hook interference fixes (P1): task intent, operation evidence, heredoc data, containment reporting.**
- **Task intent.** Forensic, negated or deferred wording ("fix", "implement") is no longer read as a mutation order; `mutationOrder` is kept across tool events and "continue". Read-only and forensic tasks release at Stop without Edit/Write.
- **Operation evidence.** Git push/clean and service restart + probe complete on matching operation receipts (whole-tree git state after the mutation, matching target/probe path/status, session- and task-scoped); dry-run, stale, failed, masked-exit and cross-task receipts are ignored. Mixed implementation + deploy keeps write evidence.
- **Dangerous Command Guard.** A quoted heredoc fed to a plain text tool behind `cd x;` / `cd x &&` is data; interpreters, unquoted delimiters, substitution and pipe-to-shell stay blocked.
- **Safe Patch.** `post-edit-verify` reports an out-of-project target as a scope refusal (still non-zero, never read) instead of a hook crash.
- Project `.omp/config.yml` now carries the per-agent `task.agentCompactionThresholdOverrides` block that `ukit install` already generates, so a clean worktree install no longer modifies a tracked file.

## 3.4.33 - 2026-10-11

**OMP token optimization, adaptive task decomposition and Completion Gate reliability.** Verified with the full suite and `yarn release:verify`.
- **OMP project compaction.** Project `.omp/config.yml` defaults `compaction.thresholdTokens` to 90K; legacy 350K values migrate; install/update merge safely, preserve user overrides and per-agent compaction thresholds; uninstall is ownership-aware. Global OMP config is never touched (OMP 18.8.9 compatible).
- **Adaptive task decomposition.** Context budget policy, cost-aware decomposition, runtime plan dispatch enforcement for tagged subtasks, dependency handling, resume/progress preservation and parent acceptance criteria; no redundant replanning.
- **Completion Gate.** Status/result lookups are classified READ_ONLY (no fake write/verification evidence); coding tasks still require write and verification evidence. Contracts are bound to task, session and source snapshot; a read-only or answer-only reroute parks the running implementation contract and a continuation restores it; new task ids never inherit old evidence.

## 3.4.32 - 2026-10-11

**UNIC-Decision integration P1: safety floors, ordinal score contract, request caps.** Verified with the full suite (566 files) and `yarn release:verify`; no live inference was run (offline fixtures plus an offline run of the Laya server translator).
- **Sidecar is deterministic-only.** The six `workflow.*` sidecar decisions always return the deterministic answer at every stage; no adapter call is made. `modelAnswer`/`agreement` are no longer emitted; `--fixture`, `--list` and the result schema keys are unchanged.
- **Escalation floors.** Fix-loop escalation never lowers verification depth (depth = max(deterministic floor, model), order `none<runnable<review-round<escalate`), never swaps the lane, and never applies model output at `shadow`. Fixed in both the template and the live `src/index/fixLoopEscalation.js`.
- **Review safety floor.** The verdict floor always runs over all findings: critical → `CHANGES-REQUESTED`; important/unknown → at least `APPROVED-WITH-MINOR`; `Act on` buckets cannot be downgraded; `shadow` keeps the deterministic verdict.
- **Score contract.** Ordinal `score` questions are sent as a string enum of ordered labels (rubric in the function description) and decoded as `indexOf(label)+1`; numeric answers are rejected. Wire format of `route.rigor.v1`/`preflight.rigor.v1` is now labels (`r0`..`r4`); parsed values stay integer 1..N.
- **Request caps.** `decisionPlane.maxBatchQuestions` (default 8) and `maxEnumLabels` (default 11) are enforced before transport (`unsupported`, deterministic fallback); duplicate question keys are `invalid`. Route shadow and review use partial coverage in ONE batch: skipped decisions are reported (`coverage`, `skippedDecisions`, `outcomeClass: partial`) and keep deterministic results; no request splitting.
- Limits: oversize requests outside route shadow/review fall back deterministically; escalation lane model answers are never applied; the server-side `unic-decision` model alias is unchanged. Details: `docs/UNIC-DECISION-INTEGRATION-P1-FIX.md`.

## 3.4.31 - 2026-10-11

**Completion Gate: task-aware operational completion (fixes the CronDelete/CronList false positive).** Verified with the full suite (`yarn test`, 566 files) plus focused six-scenario routing → recorder → Stop regressions.
- **Task kinds.** CODE_IMPLEMENTATION / OPERATIONAL / READ_ONLY / CONFIGURATION / MIXED are classified independently of write activity. Implementation still requires a source write plus risk-based verification; mixed tasks keep both obligations.
- **Operational evidence.** New bounded, tool-agnostic proof bank (`operation-evidence.mjs`) and strict native-result normalization (`cron-operation-adapter.mjs`): completion needs an accepted execution, matching target/scope, a fresh verified postcondition and active-task evidence. Unsupported result shapes fail closed.
- **Task-instance isolation.** Each request gets its own task identity; identical repeated requests are distinct tasks, while continue/resume keeps identity. Evidence and journals from an earlier task cannot satisfy a new one.
- **Receipt retention / replay protection.** Failed operations survive receipt eviction; native tool-use IDs are tracked (bounded, fail-closed on saturation) so an overwritten observation cannot replay as fresh proof.
- **Claude Code / OMP.** The Claude recorder and settings matchers cover `CronDelete`/`CronList` success and failure events; the OMP bridge normalizes `cron_delete`/`cron_list` results. Codex uses the shared policy helper (no native Stop enforcement claimed).
- **Negation-aware classification.** "Xóa cron …, không thay đổi code, Git hoặc Docker" / "Delete cron …. Do not modify source code, Git or Docker." classify as OPERATIONAL; negated source instructions no longer become source requirements.
- **No-route mutation.** A prompt that ordered a change but matched no skill (no routed contract) now ends with an explicit "nothing was verified" notice instead of a silent stop. This is a notice, not a block — a known limitation.
- Loop-breaker release note no longer claims no verification ran; docs retry-guidance wording aligned in the template instructions.
- Limits: classifier is lexical; the Cron adapter does not support an "ensure presence" goal (fails closed); no live native end-to-end run was performed.

## 3.4.30 - 2026-10-10

**Orchestration: routing, goal/cycle continuation, task ownership, discovery, landing.** Verified with `yarn test:handoff` (184/184) and `yarn release:verify`; live Claude Code two-cycle run-all and the Claude create-only permission denial were exercised on disposable fixtures. Known limits: OMP permission denial is verified through the hook bridge only, and Codex has no pre-tool hook for ownership enforcement. No performance gain is claimed beyond removing the identified redundant Stop-denial / archive-repair round.
- **Stop-gate evidence capture (P0).** `isVerificationCommand`/`TEST_RUNNER_COMMAND` now accept subshell/group openers, so `(yarn test; echo "exit $?" >> log)` mints a receipt (it previously minted none → endless `missing verification-evidence`). `verdictHistory` retention never evicts the last satisfying PASS; a pipe-masked run is reported as "exit status unproven" instead of "fix the failure". Pipe-masked status is still rejected. Tests: `tests/hooks/stopGateReceiptCapture.test.js`.
- **F3 ↔ ExitPredicate.** `index:all-done` on a header-only INDEX now reads `archive/cycle-NN/TASK-*.md`; `run-all` additionally requires no pending queued blueprints. Finalizing a cycle never implies run-all completion. Test: `tests/handoff/f3FinalizationPredicate.test.mjs`.
- **Archive/Goal completion invariant.** F3 now runs `resumable-run.mjs archive-cycle <root> <NN>` before the INDEX reset: the verified INDEX rows are persisted to `archive/cycle-NN/INDEX.md` and terminal statuses stamped into archived task headers; `index:all-done` reads that snapshot (header only for legacy archives, missing row fails closed, rows immutable per cycle). Removes the stale-`ready` repair round. Receipt detection ignores quoted literals and sees `bash -c '<runner>'`. Tests: `archiveCompletionInvariant.test.mjs` (AR-01…15).
- **Main-agent task ownership.** During implement phases the main agent must hold a claim (`main:<session>` owner) via the existing registry; new CLI `resumable-run.mjs claim|release <root> <TASK-ID> --owner <owner>`.
- **Routing.** Deterministic greeting fast-path; Vietnamese edit verbs; REFERENCE / CLONE / SQL / REUSE / RUN-ALL signals stamped in the route summary; negated and plan-only prompts never imply implementation; "run all the tests" is a test run, "chạy hết pending tasks" is goal-level run-all; "use <symbol> from Core" stamps reuse-first. Explicit handoff commands keep authority over inferred intent.
- **Goal vs cycle.** `deriveGoalStatus`; default exit predicate `all(index:all-done)`; quota pause marks `Paused: yes` (structured error records only); a finalized cycle (done cursor + header-only INDEX) releases once.
- **Task ownership.** Per-task claims with task identity, lease renewal, owner fencing and takeover; wired through the Claude Code and OMP delegation hooks; per-session route-state sidecars fix a cross-session collision. The main agent takes part in the same registry (see above).
- **Discovery.** Index schema 9: fuzzy symbol candidates (never auto-substituted), global and SQL symbols, caller proof with `unverifiedImpact`, bounded fallback search that reports truncation instead of posing as exhaustive.
- **Reuse/reference/clone/SQL advisory.** `skill-router.sh` now emits one short source-resolution line for reuse-first, reference/clone and SQL prompts (including the previously silent no-route exit): resolve the named symbol with `query-index.mjs --symbol`, never invent a module, leave the reference untouched, alias vs real column. Found by a live OMP run that invented `import … from 'Core'`. `REFERENCE_TARGET_RE` also accepts "like the reviewed Customer dropdown".
- **`handoff-fullstack` F3.** Archive step now snapshots verified INDEX rows (`archive-cycle`) so a finished cycle never needs a post-`done` repair round; the final verification for `verify:pass` runs in-session (the receipt is per-session).
- **Playbook observability.** `ledger.playbookTrace`, `--playbook-status`.
- **Fixes.** `land-worktree` / `cleanup-task-worktree` accepted only `TASK-C97-NNN`, so every ordinary handoff task (`TASK-001`) was blocked at landing; they now accept `TASK-NNN` and `TASK-<cycle>-NNN` (still no separators or whitespace). `block-dangerous` no longer blocks a quoted-delimiter heredoc whose body merely documents a dangerous command; real commands, unquoted heredocs and heredocs piped to a shell stay denied. `handoff-fullstack` P3 no longer blocks the run when the lite commit agent has no shell. `handoff-create` headless rule.

## 3.4.29 - 2026-10-09

**Fixes (no new features).**
- `ukit install` inside the UKit source repo no longer overwrites the hand-curated root `CLAUDE.md` / `AGENTS.md` (repo-only Release Policy was lost). Self-install now seeds but never overwrites them, like `docs/`; downstream projects still get them refreshed. Regression: `tests/core/buildPlan.test.js`.
- `ukit status` no longer reads the ambient project's `context-capacity.json` (CLAUDE_PROJECT_DIR/cwd); the capacity record is scoped to the reported project root, so `statusCommand.test.js` passes with or without a live runtime cache.
- Completion gate: `yarn release:verify; echo "exit=$?"` (and `&&`/`|` variants without a space) is now recognised as a verification command, so the green run records `verification-evidence`. Failed runs still record as failed. Regression: `tests/hooks/executionLedgerReleaseVerify.test.js`.

## 3.4.28 - 2026-10-09

**Release-safety close-out: config preservation, safe `ukit update`, OMP eval/Bash hardening (local RC; not yet published).**
- **U1 `.claude/settings.json` ownership merge.** User `model`, `permissions.allow|deny|ask`, `permissions.defaultMode`, user environment entries, `statusLine`, plugins and unknown keys survive install/update. UKit-owned: `hooks` (safety wiring) and the template's own environment keys. Permission lists are a union (template entries always present). Behaviour change: user-added top-level keys no longer count as drift.
- **U2 `.ukit/storage/config.json` ownership merge** (`src/core/runtimeConfigMerge.js`). User values (model routing, `autonomy`, `orchestration.permissionMode`, thresholds, unknown keys) win; new template keys are filled; `version`/`agent`/`_help` follow the release. The opt-in `orchestration.allowUnsafeEval` is reset to `false` on every upgrade and reported. A merge that would produce an invalid config leaves the file untouched; a corrupt file is replaced (timestamped backup first).
- **F5 safe `ukit update`.** Preflight (npm runnable, install metadata readable, project writable), project snapshot with sha256 manifest before `npm install -g`, automatic restore + hash verification when the project refresh fails. The global package is **never** rolled back automatically: the output says so and prints `npm install -g @ngockhoale/ukit@<previous>`. Last 3 snapshots kept under `.claude/ukit/.ukit/update-snapshots/`.
- **F1 OMP `eval` payload** (`{language, code}`) is now seen by the Bash guard chain (was an empty command).
- **F2 OMP `eval` default-deny** in the bridge itself (independent of `.omp/config.yml`): allowed only with `orchestration.allowUnsafeEval=true`. The guard is best-effort for eval; threat model in `docs/release/MULTI-ENGINE-RELEASE-GATE.md`.
- **F4 OMP Bash/eval fail closed** on hook-runner transport failure (no verdict = no execution). Read/Grep/Glob stay fail-open. User escape hatch: `UKIT_OMP_BASH_FAIL_OPEN=1`. The Stop lane is unaffected (no Stop loop).
- Known limits: OMP tools `task`, MCP, `browser`, `user_bash`, `user_python` have no UKit guard chain; the Read/Grep secret guard is advisory on a runner outage.

## 3.4.27 - 2026-10-09

**Stop-gate evidence loop hardening and linked-worktree isolation (follow-up to 3.4.26).**
- `execution-ledger`: `yarn`/`npm`/`pnpm release:verify` is recorded as a verification receipt. A verification command piped through `| tail`/`| grep` no longer journals as a pass unless `pipefail`/`PIPESTATUS` proves the real exit status. Verification verdicts are scoped to the checkout they ran in, and path-qualified runners are recognised; Bash work in sibling worktrees is attributed to the right checkout.
- `stop-coordinator` / `handoff-resume`: the Stop/SessionStart handoff cursor is scoped to the git-verified linked worktree, so a run in one worktree no longer blocks or resumes another.
- `safe-patch` / `pre-edit-backup`: Edit/Write targets inside git-listed linked worktrees of the same repo are accepted; backups are isolated per worktree even when two worktrees share one relative path.
- `hook-chain-runner --emit-verdict`: multi-document JSON on stdout from chained hooks is coalesced into one valid document.
- `auto-allow-bash`: a burst of concurrent hooks no longer silently loses allow rules. Dropped rules are journaled and the bounded lock slice is widened. Trade-off: worst-case lock wait under contention rises from ~1.2 s to ~3 s.
- Dev tooling: `scripts/dev/worktree-preflight.mjs` bootstraps the gitignored runtime in a fresh worktree via `ukit install`, re-renders drifted gitignored `CLAUDE.md`/`AGENTS.md`, warns on a symlinked `node_modules`, and bounds its git/render children with explicit timeouts. `manifests/documentation.yaml` declares `WORKLOG_ARCHIVE.md` as `local_only`.
- Test-only: route-audit `tmpDir` cleanup retries so a detached decision-shadow child cannot fail `afterEach` with `ENOTEMPTY`.
- Known limits: 1 of 165 stress iterations of the concurrent auto-allow burst still lost a rule (cause not yet identified). Existing checkouts must re-run `ukit install` to pick up the new runtime.

## 3.4.26 - 2026-10-08

**P1 fix: completion gate no longer reports `missing write-evidence` for tracked-file changes made through Bash.**
- `execution-ledger`: a Bash receipt records a git workspace fingerprint (HEAD + hash of `git diff HEAD`, tracked files only). When it differs from the previous receipt, a synthetic write is applied. First observation, git failure/timeout, non-git directories and untracked files record nothing (fail-closed).
- Strictly read-only Bash (`ls`, `cat`, `git status`, ...) and verification commands absorb the delta into the baseline instead of earning a write, so a background process or subagent edit is not credited to the main agent.
- Evidence tier: a Bash-derived write is `inferred` (`evidenceTier: 'inferred'`, supporting evidence); only Edit/Write is direct. Inferred writes never satisfy `verification-evidence`.
- Known limits: the first Bash of a session only seeds the baseline, so a mutation made by that very command is not credited; a delta that coincides with a non-read-only Bash is still attributed to it (inferred, not proof).
- Regression tests: `tests/hooks/bashMutationEvidence.test.js` (12 cases).
- Not included: AWAITING_USER stop handling (separate bug); `isVerificationCommand` coverage for commands such as `yarn release:verify`.

## 3.4.25 - 2026-10-08

**P0 hotfix: Stop hook no longer force-continues a run the user paused or cancelled.**
- `stop-coordinator`: a genuine user pause/cancel turn ("pause", "cancel", "tạm dừng", "dừng lại", ...) now outranks every Stop lane (completion gate, task watchdog, handoff cursor). The stop is released with a visible note and run state (RUN.md, tasks, branches, worktrees) is left untouched. The signal is read only from real user turns in the host transcript, never from agent text, tool output, sub-agent reports or hook feedback; a later resume turn wins; an unreadable or over-budget scan means "no interruption", so enforcement is never relaxed by a lost read.
- Handoff cursor reentrancy valve: when `stop_hook_active` is set and the same cursor signature repeats, the stop is released once with an advisory instead of waiting for the stalled-block cap. A cursor that moved keeps blocking.
- Regression tests: `tests/hooks/stopHookInterruption.test.js` (15 cases).
- Documentation registry: `docs/analysis/SUBAGENT-COST-AUDIT.md` (C99) is now classified in `manifests/documentation.yaml`; 3.4.24's consistency suite flagged it as an unregistered/orphan doc.
- Not included: no change to evidence/ledger accounting or model routing.

## 3.4.24 - 2026-10-08

**Honest per-category token usage record + report** (C98; capability only — no producer exists yet, so real stores report `no_data`).
- Schema v1.3 (additive): `model.completed`/`model.failed` payloads may now carry `usage_categories` — the five typed `{value, source}` resources `fresh_input_tokens`, `cache_read_tokens`, `cache_write_tokens`, `output_tokens`, `reasoning_tokens`. Absent categories stay `UNKNOWN`/null — never 0, never estimated. The registry stays append-only; old records remain valid.
- `routeAdapter` maps provider-reported categories when a producer supplies `usage.categories`; numeric values are accepted only from `PROVIDER` sources, and the legacy aggregate-token mapping is byte-unchanged.
- New read-only `ukit telemetry usage [--json]`: scans the segment store non-destructively (corrupt segments are skipped and reported, never quarantined by a read), prints a readiness verdict `no_data | aggregate_only | categorized`, per-source totals only (never combined), record counts (not unique runs), and labels `cache.hit/miss` as UKit-internal lookups, not a provider prompt cache. Exit codes: 0 normal, 1 usage error, 2 typed store failure. Creates no files.
- `readSegments(..., {readOnly: true})` new option: default quarantine behavior is byte-for-byte unchanged.
- Privacy: the five category keys + `usage_categories` joined the support-projection allowlist and `REDACTION_VERSION` bumped to `df-redact-7` (existing support bundles invalidate once). Counts and source tags only — never content.
- Not included: a producer that actually records provider token categories (queued Q-C98-1/Q-C98-2 — needs evidence the host exposes usage), any cost/price model or provider identity fields (Q-C98-3). No token-savings or cost claims are made or implied.

## 3.4.23 - 2026-10-08

**Core hook/gate reliability repairs** (C97; each backed by baseline RED, GREEN and independent different-model review).
- `stale-spec-check`: containment errors for external/traversal targets are caught at the checker boundary instead of crashing the hook chain.
- `hook-chain-runner`: bounded failure provenance and diagnostics while staying fail-closed.
- `docContracts`: `checkRenderVars` and `collectScannableDocs` prune isolated worktree checkouts; the walk skips `node_modules` and breaks symlink cycles by realpath (live-repo contract check 12.4s -> 0.3s).
- Handoff intent: exact command-suffix boundary, `handoff-implement` recognized, torn newest JSONL entry yields unknown instead of an older opposite intent; `handoff-create`-owned runs stay planning-only through Stop/resume.
- `protect-files`: backslash path spellings get the same protection as slash paths.
- `land-worktree`: complete base-relative copy-back (committed, staged, deleted, renamed, newline paths).
- `cleanup-task-worktree`: receipt-gated, recoverable cleanup with source/destination authority containment; no forced removal.
- Vision: already-pending unread image is idempotent; a corrupt pending marker is retained with a diagnostic.
- `output-compression`: a subagent's raw tool output no longer charges the parent's compact-pressure session (hard-cap gates unchanged).
- Not included: shell create-scope detection (TASK-C97-007) and decision-log lock reclaim (TASK-C97-013) failed final review and were reverted to the 3.4.22 behavior.
- Packed-artifact size cap raised 3.16 MB -> 3.17 MB.

## 3.4.22 - 2026-10-07

**Windows: `.sh` hooks no longer deny every Edit/Write/Bash.**
- `.sh` hooks are now launched through Git for Windows bash: `UKIT_BASH_BIN` → `CLAUDE_CODE_GIT_BASH_PATH` →
  default Git install paths → absolute `PATH` entries. WSL's `bash.exe` and a cwd `bash.exe` are never used.
- On Windows a `.sh` hook whose bash cannot be found or started is reported as `spawn-unavailable` and warned
  instead of denying every Edit/Write/Bash. POSIX behaviour is unchanged; timeouts, real blocks, missing gate
  files and `block-dangerous.sh` stay fail-closed.
- `ukit doctor` flags Windows hook launch failures.
- `*.sh` is pinned to LF (repo `.gitattributes` and a shipped `.claude/.gitattributes`) so a CRLF checkout cannot
  break hook scripts. Troubleshooting added to `docs/INSTALL.md`.

## 3.4.21 - 2026-10-07

**Hook runtime no longer burns CPU/disk on every tool call** (five measured bugs, C95).
- Retention sweeps (tee cache, hook-latency telemetry, execution ledger, hook payloads, omp hook errors) only
  looked at the first 128 directory entries, so old files past that window were never pruned and the
  over-cap rule deleted newer files instead. The scan window now rotates.
- Chained `.sh` hooks no longer each spawn their own `node hook-telemetry.mjs --finish`; `hook-chain-runner.mjs`
  writes the per-step rows (an Edit chain went from 11 node spawns to 5, same telemetry rows).
- `unic-decision` now honours its persisted circuit breaker (closed/open/half-open, fail-open): a rejected key
  or dead endpoint no longer costs a failed call on every prompt.
- The context hard-cap gate probes the transcript incrementally instead of re-reading the last 4 MB and
  rewriting `compact-pressure.json` on ~95% of calls; invalid persisted probe state falls back to a full scan.

## 3.4.20 - 2026-10-06

**`ukit update` now displays the NEW version.** The running process is the old code, so the
banner used to print only the stale "Current version" and read like the update had not
worked. It now prints `Updated: <old> -> <new>` (version read from the freshly installed global
package.json) right after `npm install -g`, repeats the new version in the final line, and says
"already the latest" when nothing changed.

**Release/verify tooling no longer wastes minutes on trivial work.**
- `release:verify` now runs the cheap deterministic gates first (`docs:render:check`, `tests/consistency`) and
  stops the ~4 min core suite after 5 failures (`--bail 5`); a stale instruction render or template/active
  drift is reported in seconds, not after the full suite.
- Single-instance lock: a second concurrent `release:verify` for the same repo exits 3 naming the live pid
  instead of racing the first (two concurrent suites made both slow and flaky).
- `rollout.test.js` no longer re-runs the entire `release:verify` from inside `release:verify` (that one test
  took ~307 s, doubling the release gate).
- Instruction core: "Long commands run once" rule (never duplicate a backgrounded/timed-out long run).
- Fixed a comment in `handoff-model-guard.sh` that the watchdog-coverage scan mistook for an unarmed inline
  `node -e` block (shipped red in 3.4.18/3.4.19 because only the hooks suite was run before release).

## 3.4.19 - 2026-10-06

**Create-scope guard: more read-only shell false positives removed (found by replaying 4vn's real blocked commands).**
`2>/dev/null;` / `2>/dev/null|` (operator glued to the redirect target) was read as a write to a file
named `/dev/null;`; commands after shell keywords (`for ...; do jq ...`, `then`, `else`, `while`) skipped the
read-only interpreter mask. Real writes (`>src/a.js;`, write APIs) still block. Test 14 in createScopeGuard.

## 3.4.18 - 2026-10-06

**Stops the token-burning respawn loop at its source.**
- New `block-breaker.mjs`: the hook chain counts identical PreToolUse refusals per session
  (paths/ids normalized); from the 3rd, the refusal text gains a "STOP — report verbatim, do not
  retry or respawn" directive. Advisory + fail-open; off via `blockBreaker.enabled=false` or
  `UKIT_BLOCK_BREAKER=0`. Loaded dynamically so a partially-updated runtime cannot crash the chain.
- Create-scope guard: read-only inline `node -e` / `python3 -c` / `jq` / heredoc analysis is no
  longer misread as a shell write (arrow functions, `n>1750`, identifiers like `ln`/`cp`);
  scripts that use write APIs (`writeFile`, `os.system`, `open(..,'w')`, ...) still block.
- `handoff-planner` / `handoff-create`: write PLAN.md (with `PLANNER_MODEL` footer) first, report a
  refused write verbatim instead of retrying, never run in `isolation: "worktree"`.

## 3.4.17 - 2026-10-06

**Planners can revise an unimplemented task that still carries the skeleton Executor Report.**
`handoff-model-guard.sh` blocked every Edit/Write to an existing `TASK-xxx.md` whose
`## Executor Report` (or `## Reviewer Verdict`) was still the Phase-2 skeleton, demanding
`EXECUTOR_MODEL` — so `/ukit:handoff-create` could create a task but never amend it after
plan review. The model gate now fires only when the phase section itself changes to real
content; edits elsewhere, unchanged skeletons and inert placeholders (`Not started.`,
`KEY: -`) pass. Real executor/reviewer reports without a valid model, lite-tier models and
real-model demotion stay blocked. Regression: `tests/hooks/taskSkeletonAmendment.test.js`.

## 3.4.16 - 2026-10-05

**Create-scope guard no longer blocks planner subagents running in a git worktree.**
`handoff-model-guard.sh` classified write targets against the main project root, so a
`handoff-planner` isolated in a worktree (`.claude/worktrees/<n>/`, `.worktrees/<n>/`, or a
sibling checkout of the same repo) writing `docs/AI_HANDOFF/*` read as `deny-.claude` /
`outside-root` — an unfixable block the agent retried blind. Targets are now scoped against
that worktree's own root (same-repo verified via git common dir); source/config stay denied
inside the worktree and unrelated outside paths stay denied. Test: `tests/hooks/createScopeGuard.test.js` #13.

## 3.4.15 - 2026-10-05

**Hook chain no longer masks a real gate block (stops blind-retry token burn).**
When a mid-chain gate exited 2 with its own reason (e.g. `handoff-model-guard.sh`:
`PLAN.md has no valid PLANNER_MODEL`), `hook-chain-runner.mjs` treated the unrun later gate
as "chain broke before fail-closed gate(s) ran: context-hardcap-gate.sh" and discarded the
real reason. Agents (notably `handoff-planner`) could not tell what to fix and were respawned
repeatedly. A completed exit-2 gate is now the verdict: its stderr/systemMessage is surfaced
and later gates stay unrun. Infra failures (timeout/signal/budget) still fail closed with the
"chain broke" message. Regression test in `tests/hooks/hookChainFailureSurface.test.js`.

## 3.4.14 - 2026-10-04

**New `advisor-plan` skill, a create-session write-scope guard, and a deliberate-future queue contract.**
`advisor-plan` turns an advisor opinion, reference document, roadmap or replan request
into a plan and nothing else (planning-only; it never implements). It builds a requirement
LEDGER where every row is dispositioned (`feasible`/`adapted`/`deferred`/`blocker`),
backed by feasibility evidence read from the current source and `git log`/`diff`/`status`;
drafts 2-3 candidate plans and scores them before picking one; gives every task detailed
TDD test cases (happy, edge, error) instead of "tests pass"; and applies a queue
threshold — at most 10 active tasks, the rest become queued blueprints. Ledger coverage
means rows dispositioned, not implemented.

- **Create write-scope guard.** While a session's latest handoff intent is `create`
  (`/ukit:handoff-create`), `handoff-model-guard.sh` (`createScopeVerdict`) allows docs
  and test files only and blocks source/config/hook/agent/skill/command/`AGENTS.md`
  writes. Claude Code is enforced through the PreToolUse `Edit|Write` and `Bash` chains;
  omp is enforced for the tools its bridge maps (`apply_patch`/`ast_edit` → `Edit`);
  Codex has no pre-tool hooks, so the scope is advisory only (instruction-mediated) and
  is not enforced. Patch-body edits (`*** Update File:`, unified-diff headers) are parsed
  for their targets. Known gaps: the shell check is a regex, not a parser, so writes via
  `node -e`, `python -c`, `ruby -e`, `wget -O`, `tar -x`, `unzip`, `git pull|switch|worktree add`, git aliases, `eval`/`bash -c` indirection and similar slip through, and a `>` or
  the word `install` in an argument can block a harmless command; a missing transcript
  fails open silently and an inconclusive intent scan fails open with a systemMessage.
  Kill switch: `handoff.createScopeGuard`.
- **Automatic routing.** A deterministic EN/VN classifier (`classifyAdvisorRequest`, three
  identical copies) force-loads `advisor-plan` into the first active-skill slot for advisor /
  reference / replan hand-offs and explicit "plan this task" requests; implementation orders
  that merely mention a plan or advisor do not load it. Known gap: `unic-decision` is not
  consulted for this recognition (its `route.intent-kind.v1` has no advisor value); wiring it
  in is queued follow-up work.
- **Deliberate-future queue.** Queued blueprints under `docs/AI_HANDOFF/queued/<slug>/`
  may carry `QueueIntent: deliberate-future`, `QueueOrder`, `QueueDrain` and
  `QueueSource` in their `HANDOFF.md` header. `/ukit:handoff-fullstack` reports them as
  `Backlog: <slug>` instead of folding them into the current cycle (an explicit slug
  drains one); blueprints without the header keep the legacy fold-in behaviour. No new
  INDEX status was added.
- **Route catalog.** `advisor-plan` (order 12.15) with a matching `advisor-plan-skill`
  manifest item. `classifyAdvisorRequest` stamps `advisorIntent` (`advisor` | `reference` |
  `replan`) on the route summary in English and Vietnamese (diacritics folded; "advisory
  lock", "legal advisor" and bug-fix-verb prompts stay null); mirrored in `taskRouting.js`,
  `route-task.mjs` and `skill-router.sh`.
- Docs: `docs/HOST_CAPABILITY_MATRIX.md` gains a per-host "Create write-scope guard
  (C94)" note; `STATUS.md`, `CODE_MAP.md` and `skill-audits/advisor-plan/` updated.
  Tests: `advisorPlanSkill`, `createScopeGuard`, `advisorReleaseDocs`, `advisorIntentRouting`,
  `advisorStatusDocs`, `routeCatalog`.

## 3.4.13 - 2026-10-04

**`/ukit:handoff-create` is strictly planning-only; the Stop gate follows the session's CURRENT handoff intent.**
`handoff-create` writes SPEC/PLAN/task files under `docs/AI_HANDOFF/` and stops with tasks
`ready` (queued) — it never edits product code, launches executors, or escalates itself
into implementation, even when an unfinished `RUN.md` exists or after compact/resume.
New shared `handoff-intent.mjs` classifies a transcript by its MOST RECENT structured
intent (`/ukit:handoff-create` vs `/ukit:handoff-fullstack` command tag, `Skill` call,
SessionStart resume banner). The Stop gate and `handoff-resume.sh` both use it: a session
that planned after an earlier fullstack run is no longer bounced into the stale run,
while a session actually driving `handoff-fullstack` (including create → fullstack
re-acquire) is still held to completion — the completion gate and ExitPredicate are
unchanged. Unknown/unreadable/windowed-out transcripts stay fail-closed. Claude Code,
Codex and omp share the same runtime, with native transcript envelopes normalized.
Planning alongside a live run preserves its cursor, index and tasks and writes a
separate queued plan instead. Tests: `handoffIntentSeparation`,
`handoffResumeIntent`, `handoffCreateQueueing`.

## 3.4.12 - 2026-10-02

**Handoff Stop gate is session-scoped — a stale `RUN.md` no longer hijacks unrelated sessions.**
Before, any session in a repo was bounced with "CONTINUE IMMEDIATELY" whenever
`docs/AI_HANDOFF/RUN.md` carried a live `Phase:` (or a `done` whose ExitPredicate
failed, e.g. `git:clean` on a dirty tree) — even a fresh session opened only to plan.
`evaluateHandoffCursor` now takes the session `transcriptPath` and enforces the
gate only when that session itself drives the run, proven by STRUCTURED transcript
evidence (a real user turn with the `/ukit:handoff-fullstack` tag, a `Skill` call for
it, or a SessionStart attachment carrying the resume banner). Marker strings in tool
output, bash commands or source files do not count. An unreadable/oversized
transcript keeps the legacy block (a real run is never released by a lost read).
The omp bridge passes the transcript path too.

- `handoff-resume.sh`: `startup`/`clear` sessions get an informational note (ignore
  unless asked; `/ukit:handoff-fullstack` to continue, `/ukit:handoff-clear` to
  discard) instead of a resume order; `compact`/`resume` still resume automatically.
- New config `handoff.fullstack.stopGateScope`: `"session"` (default) | `"project"`
  (legacy repo-wide gate).
- `reset-compact-pressure.sh`: staged-payload read is async (was a sync
  `readFileSync` inside the hook deadline window; fixes BUG-C22-03 test).
- `async-lock.mjs`: an `EEXIST` from the lock's PARENT-directory mkdir (a regular file
  squatting on the store path) is a hard error, not lock contention — it used to spin
  out the whole acquisition budget and hang crash-path hooks (`reinject-context`,
  `output-compression`) for ~15 s instead of failing fast with a systemMessage.
- `skill-router.sh`: restored a missing `};` (v3.4.11 syntax error that silently
  disabled the whole router).
- Hook-deadline conventions: no sync-fs mention in `verification-guard.sh`/
  `observability-emit.mjs`, explicit timeout on the codex probe's `spawnSync`.
- Test/doc hygiene: tests follow the cycle-91 inventory archive move; baseline
  reconciliation pins the major.minor line instead of exact patch; decision-coverage
  allowlist covers `deriveTypedDelegationAdvice`.

## 3.4.11 - 2026-10-01

**Gate posture is answer-first; only explicit change orders mint work debt.**
The router now stamps `routingContext.planOnly` (new `isPlanOnlyRequest` —
"chỉ lên plan", "plan thôi", "just plan it", "plan … không implement") next to
`mutationOrder`. The completion gate's `no-mutation-order` valve covers both:
when a prompt ordered no mutation or asked only for a plan/answer, missing
`write-evidence` AND `verification-evidence` release loud instead of forcing
an Edit loop. A prompt that does order a change — or a turn that already
attempted an edit — keeps the normal gate. To implement a reviewed plan:
"implement", "sửa", "làm luôn", or `execute this plan`.

## 3.4.10 - 2026-10-01

**sensitive-data-guard reads .env placeholders.** `classifySecretFile` now
exempts every dotenv name carrying a distributable marker
(`example|examples|sample|template|dist`) — `.env.example.local`,
`.env.production.example`, `.env.sample`, `.env.dist`, `.env.template`
alongside the old `.env.example` — for Read/Grep and Bash lanes alike.
Real env files (`.env`, `.env.local`, `.env.production`) stay blocked.

## 3.4.8 - 2026-10-01

(3.4.7 and 3.4.9 were lost to npm staged-version E409 limbo; 3.4.8 landed and its `latest` tag was assigned via `npm dist-tag`.)


**Completion gate no longer demands an edit for read-only questions.** The
skill router now stamps `routingContext.mutationOrder` (was the prompt a real
mutation order?) and the Stop gate releases with a loud reason when a
no-mutation prompt was misrouted into a write-debt mode — ending the
Stop → "make an Edit" → AskUserQuestion → Stop loop on questions like
"nút Excel gọi hàm nào?". A real edit attempt keeps the normal gate.

## 3.4.6 - 2026-09-30

Republish of 3.4.4 — npm staged-version E409 limbo (same content, version bump only; 3.4.5 hit the same wall).

## 3.4.4 - 2026-09-30

**Stop-hook blocks are now user-visible.** When the Stop gate refuses a
premature stop (missing completion evidence, mid-flight handoff run, watchdog
budget), Claude Code previously received only the model-facing `reason` — the
turn looked like a silent stall and users had to type "continue" blindly.
Every blocked stop now also emits a `systemMessage` shown in the transcript:
`[UKit] Stop blocked — <policyOwner>: <reason first line>`.

## 3.4.3 - 2026-09-29

Republish of 3.4.2 — npm staged-version E409 limbo (same content, version bump only).

## 3.4.2 - 2026-09-29

**Bug-sweep cycles C91–C93 — 42 fixes.** Handoff cycles C91 (26), C92 (13) and
C93 (3) closed the confirmed-bug backlog across deny-gates, install/uninstall
data-loss paths, agent-runtime supervision, index integrity, codeintel
freshness, telemetry durability, routing floors, and runtime CLI locking.

- Deny gates: quote/splice/IFS bypasses and compact `-c`/`eval` operand
  recursion in the PreToolUse guards (templateHooks + audit tests).
- Install/uninstall: typed `InstallMetadataError` on corrupt `install.json`
  (doctor), uninstall refuses corrupt/unreadable ledger instead of silently
  proceeding, plus other destructive-path hardening.
- agentRuntime: supervisor pgid kill-target fix, `cancel_pending` edge,
  dead `recovery.js` cancelled-branch removal.
- Index/codeintel: integrity checks, freshness/retrieval guards.
- Handoff machinery: model-tier guard override anchor (task-file declaration +
  `.ukit/storage/tier-override` marker), Release Policy mirror restored into
  root `CLAUDE.md`/`AGENTS.md`.

## 3.4.1 - 2026-09-28

Republish of 3.4.0 — npm staged-version E409 limbo (same content, version bump only).

## 3.4.0 - 2026-09-28

**Playbook system + subagent orchestrator.** Handoff cycles C84–C89 shipped the
full playbook backlog and the queued orchestrator blueprint:

- **24 playbooks shipped to `template_user/playbooks/`** — bug-fix, investigation,
  small-feature, feature-implementation (renamed from issue-implementation),
  refactor, performance, runtime-forensics, session-pickup, verification,
  skill-evaluation, autonomous-run, architecture-decision, migration, release,
  prototype + sub-playbooks (hillclimb, babysit, shipping, orchestrate,
  autopilot-full, autopilot-stack, worktree-cleanup, open-pr) mapped onto
  existing work-groups via `SUB_PLAYBOOK_WORKGROUP`. `ukit playbook show|list`
  and `ukit playbook doctor` report all of them; manifest seeds keep installs
  current.
- **Routing + measurement**: shared `routeResolver`/`playbookRegistry` twins
  (byte-parity enforced), session-history extractor, verification-map table +
  consumers, review-policy decision plane, cross-check depth, fix-loop
  escalation (`debugLoopThreshold`), measured-reliability tier selection,
  advisory-turn stop escape (waiting/no-change turns never mint write debt).
- **`ukit vm run`**: evidence-gated live lane for the Agent VM — real
  VmEngine+supervisor execution gated behind `decisionRuntime.vm` stages
  (off→shadow refuse; canary/default required), `lane:'live'` evidence records.
- **Subagent orchestrator (SO-001..007)**: frozen baseline corpus, `subagent.usage`
  provenance telemetry (off-default, typed resource provenance, never invented
  usage), TaskContract/ResultEnvelope validators + bounded artifact refs with
  claim-level resolution, `probeSubagentCapabilities` host matrix (enforced /
  advisory / unsupported), typed delegation advice in shadow, context manifest
  builders (isolated/curated, `fork_unavailable` honest label), golden eval +
  rollout verdict harness (INCOMPARABLE when evidence < 9-run floor).
- **Release-cluster contract (RCC-01)**: `docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`
  — `gh`/git-over-Bash fallbacks for every release step + the land-authorization
  boundary (irreversible writes always ask; Codex gate is advisory).
- **`worktree-sweep.mjs`**: safety-gated stale-worktree reclamation
  (enumerate → classify → no-uncommitted/no-active-run gates → remove safe only).

Note: `npm pack` budgets raised once for the wave (packed 3.03MB, unpacked
9.88MB — attributed in `tests/integration/packageArtifact.test.js`).

## 2.8.0 - 2026-09-23

- **User-Level `.ukit` layer (cycle C46)**: new `~/.ukit/` layer resolved via `os.homedir()` (correct on Windows/Linux/macOS), immutable on `ukit update` (`level: "user"` manifests + `mergeStrategy: skip`).
  - Canonical API: `src/core/userPaths.js`, `src/core/memory/{recordStore,userMemory}.js`, `src/core/userPlaybooks.js`.
  - Merge-per-key precedence: project wins config keys, user wins personal data; `loadRuntimeConfig(projectRoot, {homeDir})` deep-merges defaults←user←project; invalid user-only config warns and falls back to defaults.
  - Install seeds the user layer (`manifests/platform.user.yaml` + `templates/user/`); router + `route-task.mjs` mirror are user-layer aware; new `ukit playbook` CLI; `ukit memory --user`; doctor user-layer section.
- **v3 pstack-derived specs**: playbook policies, principle index (15 leaf skills), `modelRoles`, typed verdicts + patch-id currency, decision log (`docs/pstack/SPEC-*.md`, `V3_RESHAPE.md`).
- **M01.1**: additive `ResolvedTaskRoute` v1 behind `routing.routeSchema.stage` (default `off` = byte-identical legacy route).

## 2.7.13 - 2026-09-22

- Same content as 2.7.12 (npm staged-publish never completed; re-published as 2.7.13).

## 2.7.12 - 2026-09-22

- **Token & latency diet (cycle C45)**:
  - Output compression now configurable: `tokenPipeline.outputMaxTokens` (default 600) and `outputMaxLines` (default 40); output already under budget passes through uncompressed — no tee file, no forced re-read.
  - omp sessions now write memory v2 episodes on session stop (`session-episode.sh` wired into the bridge), so memory recall accumulates under omp.
  - System prompt ~23% smaller (AGENTS.md 17.1KB → 13.1KB); all rule IDs preserved.
  - Unattended retry budget reduced to 2 attempts / 2 strategies (UNATTENDED-02).
  - Removed dead config: `memory.autoCapture`, all `advisor*` keys, `subagents.diffReview*`, `postEditReviewPolicy`, and the code-reviewer `REVIEW_TARGET_TYPE=diff` sidecar mode.
  - `memory.maxInjectionTokens` now honored within [160, 640] (was silently clamped to 320).
  - Hook deadline audit: all shipped hooks verified deadline-armed or bounded; watchdog coverage test extended.

## 2.7.11 - 2026-09-22

- **User permission mode is never overwritten**: `ukit install`/`ukit update`
  used to rewrite `.claude/settings.json` wholesale, so the template's
  `permissions.defaultMode: "bypassPermissions"` silently clobbered a
  user-chosen mode (e.g. `plan`) on every install. `defaultMode` is now
  user-owned in `merge_env_overwrite_with_backup`: excluded from the drift
  comparison and merged back into the written content. The template default
  still applies on fresh installs or when the user never set a mode.
  (`src/core/diffPlan.js`, +4 tests in `tests/core/diffPlan.test.js`)

## 2.7.8 - 2026-09-22

Stall/hang fixes — cycle C43 (TASK-001..008): the indefinite-stall producers
root-caused in `docs/AI_REPORT/archive/2026-09-21-NORMAL_CHAT_STALL.md` are fixed
across Claude Code, omp, and Codex runtimes.

- **CX-8**: route-state writes are atomic + locked — torn `skill-router-state.json`
  writes can no longer wedge the router.
- **OMP-3/F-2**: omp receipt dedupe — a tool result is recorded once; duplicate
  receipts no longer double-count execution records.
- **RC-4/OMP-1/F-3/F-4**: breaker-freeze family — budgeted reclaim, pstart
  stamps, fail-open streaks; continuation sidecar merge gate stamps
  `lastContinuationAt` strictly newer than its base and materializes counter
  state when the main ledger file is absent.
- **F-5/F-5b**: `withFileLock` policy + reclaim — stale locks reclaimed via
  pstart mismatch; recycled-pid regression tests added.
- **F-15**: verifier-classification — verification outcomes classified so a
  non-verification failure no longer masquerades as a test failure.
- **F-RC-2**: `hook-chain-runner` exits promptly after verdict — bounded stdout
  flush then `process.exit`; an abandoned in-proc step promise can no longer
  pin the event loop for the full registered timeout.
- **F-10/OMP-2**: omp Stop parity — omp sessions get the same handoff-cursor
  Stop-gate lane as Claude Code.
- **OMP-6/F-8/CX-10**: `createPayloadReference` staging runs under a deadline
  with fail-open to inline payload (never throws, host loop not frozen); omp
  SessionStart carries `session_id` so `reset-compact-pressure` no longer
  wipes every session's pressure records; codex `requiredBeforeCompletion`
  renders only commands that exist in `package.json`.
- Housekeeping: stale "Kilo" tool labels scrubbed from handoff docs, agent
  report contracts, and config help text (functional support was already
  removed; the regression tests and gateway comments documenting that removal
  are intentionally kept).

## 2.7.7 - 2026-09-21

Audit-report remediation + hook observability — cycle C42 (TASK-001..011): all 12
findings from the three 2026-09-20 reports closed; the reports moved to
`docs/AI_REPORT/archive/`.

- B1: `hook-chain-runner` short-circuits on a permission decision under
  `--emit-verdict`. A `hookSpecificOutput` decision on a step now owns the
  verdict and stops the chain there, so the decision JSON is emitted as the
  whole stdout instead of being concatenated in front of the next step's
  output, and a genuinely-skipped fail-closed gate is no longer exempted from
  the fail-closed verdict. C8 (same task): an invalid `:N` budget suffix
  (`:0`, `:-1`) warns and runs the step on its default budget instead of
  silently parsing; a non-numeric suffix stays a literal path.
- B2: `yarn test <files>` — the repo's dominant verification form — is now
  recognized by the verification-minutes estimator alongside `yarn vitest
  [run]`, so task budgets are no longer inflated by the 1-minute flat
  fallback.
- B3: doctor strips `{{...}}` placeholders before `parse()`ing the omp config
  template, so a placeholder in key position no longer makes the `yaml` lib
  emit "Keys with collection values will be stringified" on every run.
- C5: new scoped `scripts/install/sync-installed-mirror.mjs` (`--check` reports
  drift, bare run rewrites). It reuses the real install pipeline
  (`buildInstallPlan` → `diffInstallPlan` → `applyDiffResults`) so drift is
  decided by exactly the code `ukit install` uses, and it only ever touches
  `.claude/**`/`.omp/**` plan targets — never `src/`, `docs/`, or user-authored
  files. Parity coverage widened to `.claude/ukit/index/`.
- C7: hook-chain failure surfaces pinned by
  `tests/hooks/hookChainFailureSurface.test.js` (output overflow on a
  fail-closed gate, budget exhausted mid-chain, signal death); the decision to
  drop non-verdict stderr is documented in `UKIT_INTERNALS.md`.
- O1: telemetry wired into the four previously unmeasured hooks
  (`reinject-context`, `auto-prune-bash`, `reset-compact-pressure`,
  `session-episode`) via a no-staging arm path in the `hook-telemetry` engine.
  Four hooks now emit rows where they emitted none.
- O2: audit snapshots carry provenance (`generatedAt` + telemetry row/file
  counts), and `scripts/perf/diff-perf-findings.mjs` diffs two snapshots per
  finding id without touching live telemetry.
- O3: telemetry rows split stdin-stage time from execution time (`stageMs`),
  so a slow producer is distinguishable from a slow step.
- O4/O6: telemetry consumers audited and the consolidated row shape pinned
  (`tests/hooks/chainTelemetryRowShape.test.js`); doctor escalates when a
  failure actually landed on a chain carrying a fail-closed gate or exhausted
  its budget — purely additive to the existing detail/remedy.
- O5: telemetry append overhead measured; numbers recorded in
  `scripts/perf/perf-measure.md`.
- Fixed `tests/consistency/ompDocsSync.test.js` case 4: the frozen-history
  guard treated the `RULES.md` §Clear Handoff step-2 archive rotation (delete
  the oldest cycle, fold it into `HISTORY.md`) as tampering, so the test was
  red at HEAD and at the `v2.7.2`/`v2.7.5` tags. The guard now exempts a
  cycle-dir deletion only when a matching `HISTORY.md` row exists and the
  post-rotation archive is back within the 3-dir cap; rewrites, renames, and
  unrecorded deletions still fail.
- Fixed `src/core/memory/store.js`: the session-archive cap appended and
  `slice(-cap)`ed, so it evicted by insertion position instead of age — a
  session archived late carrying an older end time outlived a newer one written
  earlier. It now drops the oldest by end time (ties keep insertion order),
  matching the key `archiveSessions` already uses. The regression case in
  `tests/core/sessionArchiveBound.test.js` had a `Date.now()`-per-session
  fixture whose outcome depended on whether the clock ticked mid-array, so it
  passed on an unloaded box and failed under load; the fixture is now
  deterministic and the case fails against the old code.
- `withFileLock` (both `templates/.claude/ukit/runtime/token-utils.mjs` and its
  `src/core/fileOps.js` twin) is now fail-closed: a lock wait that exceeds
  `maxWaitMs` skips the mutation instead of running it unlocked, and the drop is
  journaled to `<file>.lock-drops.jsonl` (bounded 128-record JSONL). Both twins
  delegate to `async-lock.mjs`, so owner stamping (pid + token + pstart),
  recycled-pid detection, and claim+quarantine stale reclaim exist exactly once;
  a stale lock whose recorded pid was recycled is now reclaimed instead of
  wedging every mutation for that file. `writeJson`/`writeFileAtomic` fall back
  to copy+unlink when `rename` fails with EXDEV (cross-mount tmp dirs).

## 2.7.6 - 2026-09-20

Permission posture work — cycle C41 (TASK-001..004): omp prompts aligned to
Claude Code — routine commands auto-allow, gates kept only for destructive
operations.

- `rm -rf *` static catch-all removed from `templates/.omp/config.yml`
  `bash.patterns`, `templates/.claude/settings.json`, and
  `permissionPolicy.CANONICAL_DENY` (16→15). The `block-dangerous` hook remains
  the authority for generic `rm -rf <dir>` (fail-closed), so coverage for
  real destructive targets is unchanged while routine/safe cleanup paths no
  longer hit the static deny on both hosts.
- `ompConfigMerge` now coerces preserved legacy `prompt`/`ask` bash.patterns
  to `allow` instead of `deny` — under rendered `yolo` a broad preserved
  pattern (worst case `*`) could globally brick bash. Preserved `deny` still
  passes through; canonical deny + the hook still gate destructive commands.
- `permissionDoctor` new FAIL check `omp-approval-mode-not-pinned`: under
  `orchestration.permissionMode: unattended`, fires when omp `approvalMode`
  is missing or not `yolo`; plus an advisory audit of preserved bash.patterns.
  `applicable:false` when `.omp/config.yml` is absent or mode ≠ unattended.
- `sensitive-data-guard` added to `CANONICAL_PROTECTED` (no precedence
  change); new `tests/manifest/c41OmpPosture.test.js` asserts routine
  commands are not prompted, all destructive classes stay denied, and
  enumerates the full prompt-producing gate inventory (stale-spec-guard,
  sensitive-data-guard, bridge, FAIL_CLOSED).

## 2.7.5 - 2026-09-20

Hook performance work — cycle C40 (TASK-001..007): `.mjs` module steps,
fail-closed registry, and a hook budget guard.

- `hook-chain-runner` supports `"<path>.mjs[:N]"` module steps: the arg is
  imported in-proc and its `runHook(ctx)` is invoked with
  `{payload, payloadText, projectRoot, env, deadlineMs, signal}` — no child
  process spawn on the hot path. A throw reports `error`, a
  `deadlineMs`/`AbortSignal` breach reports `timeout` + `killed`; infra
  failures exit 2 when the step is fail-closed, else 1. Every step appends a
  `recordHookTiming` telemetry row under its `<name>.mjs` hook name, and
  `UKIT_HOOK_DEADLINE_MS` is scrubbed from `process.env`/`ctx.env` around the
  import so a stale host deadline cannot leak into module steps.
- Fail-closed registry extended: `sensitive-data-guard.mjs` and
  `block-dangerous.mjs` join `FAIL_CLOSED_SCRIPTS`, so module-step verdicts
  keep the same fail-closed posture as the `.sh` wrappers they replaced.
- `sensitive-data-guard`, `block-dangerous`, and `record-execution` ported to
  dual-mode modules: each `.mjs` exports `runHook(ctx)` for chain execution
  plus an `isDirectRun()` CLI path for standalone/debug invocation;
  `hookFailClosed` is exported per module (`true` for the two gates, `false`
  for the telemetry sink). The `.sh` files remain as thin wrappers — staging,
  salvage glue (`UKIT_SALVAGED_*` env), telemetry, then a single
  `node <module>.mjs` call — with byte-identical verdicts verified against the
  pre-port implementations. `record-execution.mjs` also exposes
  `setLedgerMessageEmitter` on `execution-ledger.mjs` so in-proc runs route
  the `noteSweepFailure` systemMessage through the emitter instead of fd 1.
- Settings + bridge wiring: `settings.json` chains and the omp bridge
  `HOOK_EVENT_MAP` now point at the `.mjs` steps; the bridge's
  `TIMEOUT_STAYS_CLOSED` / payload-stays-closed checks cover
  `block-dangerous.mjs` so verdicts stay identical after the swap.
- Hook budget guard: `tests/hooks/hookChainBudget.test.js` enforces ≤8 chain
  steps per group, requires a `:N` suffix on every `.sh|mjs` arg, and pins
  outer `timeout` ≥ Σ(:N) + 10s — adding or removing a hook without updating
  the outer fails loudly. The same suite asserts the settings↔bridge mirror
  1:1 for every event/matcher lane. The contract is documented under
  `UKIT_INTERNALS.md → Hook budget`.

## 2.7.4 - 2026-09-20

Deferred hook findings + residual risks — cycle C39 (TASK-001..005).

- `session-episode.sh` held-stdin stall fixed twice over: gate-first
  ordering — a pre-staging node probe evaluates
  `learning.episodes.autoWrite === true`; gate off / missing / corrupt
  config or absent node exits 0 immediately without touching stdin
  (~2084ms → ~14–40ms). The gate-on staged-read + `ukit memory episode`
  flow is unchanged. The gate probe itself is armed with an unref'd
  `UKIT_HOOK_DEADLINE_MS` deadline (default 2s → exit 0, gate-off safe
  default) so a wedged probe can never re-create the stall it prevents.
- SessionEnd residual spawn cost (`chain-sessionend-all`) resolved: the
  background watchdog subshell in `session-episode.sh` inherited the
  child's stdout/stderr pipes, blocking captured-stdio callers ~2s after
  script exit. Watchdog now detaches stdio (`>/dev/null 2>&1 &`) —
  residual 2050ms → ~40ms median; telemetry, per-script `:N` budgets,
  and fail-open posture preserved.
- Regression guard `chainTimeoutSuffixes`: every `"<path>.sh":N` budget
  suffix in template + installed `settings.json` is pinned against the
  script's original standalone timeout — drift in either direction
  (wrong N or missing suffix) fails the suite.
- `ukit doctor` gains a `Hook-chain checks` section
  (`src/core/hookChainDoctor.js`): bounded scan of recent
  `hook-latency/*.jsonl` rows reports fail-closed outcomes
  (timeout/error) as an advisory warning with remedy — never blocks,
  exit code untouched.

## 2.7.3 - 2026-09-20

AI freeze audit remediation — cycle C38 (TASK-001..007).

- OpenCode residual sweep: `rg -i opencode` inventory classified into
  keepers vs residuals; residual surfaces removed or steer-only, with a
  zero-residual manifest test guarding regressions.
- Unresolved-template-token repair: `mergeOmpConfig` + `diffPlan` detect
  literal `{{token}}` left in rendered artifacts, repair known tokens,
  report unknown ones via `unresolvedTokens` (never fabricate); install
  prints a repair line like the C35 migration line.
- `orchestration.allowUnsafeEval` (default `false`, optional-present):
  only an explicit `true` renders `tools.approval.eval: allow` in
  `.omp/config.yml` via the `omp.evalApproval` render variable; every
  other state renders `deny` — fail-closed, never prompt. Migrations
  never enable it; absence keeps the safe default.
- `src/core/permissionPolicy.js` — pure semantic compiler
  `compilePermissionPolicy({ permissionMode, allowUnsafeEval, host,
  surfaces? })`: canonical deny set + precedence tiers
  (hard-deny > protected-guard > host-deny > explicit-allow >
  mode-fallback), models `interactive`/`safe-auto`/`unattended` across
  claude/omp/codex, throws `UKIT_EPOLICY` on unknown mode. Render,
  doctor, and the matrix share it as single source of truth.
- `ukit doctor --permissions [--json]`: `src/core/permissionDoctor.js`
  compiles the policy against live surfaces and reports FAIL classes
  (unattended-prompt, deny-loss, unsafe-eval-mismatch,
  unrendered-token) with exit 1; reachable prompts under
  interactive/safe-auto report as INFO, absent host surfaces SKIP;
  compact section in the default doctor run, full table under the flag.
- No-freeze matrix (`tests/manifest/c38NoFreezeMatrix.test.js`):
  safe→allow, destructive→deny+recovery, unknown-in-unattended never
  asks, truncated payloads fail closed, merge idempotent, zero `{{`
  residuals.
- Canonical deny surfaces closed (R4.5 review): `templates/.claude/
  settings.json` now denies the full canonical destructive set
  (`git push -f`, `git clean -fd`, `git checkout .`, `git restore .`,
  `rm -rf .`, `rm -rf`, `dd if=/dev/`, `*> /dev/sda`, `mkfs`,
  fork-bomb) and the `gh pr create/comment` + `gh issue comment`
  entries moved `ask`→`deny` — static surfaces can't express
  ask-under-interactive-only, so deny is the only mode-safe posture
  (unattended runs must never reach a prompt). `templates/.omp/
  config.yml` gains `git push --force-with-lease*`. Report-only hosts
  (codex) no longer count toward doctor `deny-loss`.
- `ukit-bridge.js` (omp): `ask` verdicts now degrade to `block` with a
  recorded cause + recovery route instead of surfacing an interactive
  prompt under unattended mode (audit row 61).
- Docs: `docs/UKIT_INTERNALS.md` gains a Permission Modes + Unsafe Eval
  section — unattended ≠ all-destructive-allowed; a deny routes the
  agent to the next safer alternative, and the host-internal-wait
  guidance is unchanged.

## 2.7.2 - 2026-09-20

OpenCode adapter removal — cycle C37 (TASK-001..004).

- Removed the OpenCode adapter lane end to end: adapter registry key +
  aliases, `templates/adapter-presets/opencode/`, host-capability matrix
  entry, doc-benchmark `opencode.yaml` fixture + BMK-09, manifest/manifest
  wiring, `--tools` help listing, and root `opencode.json` dogfood file.
- Steer-not-break detection: a leftover `opencode.json` is a user file —
  install/status/doctor now detect it via `src/core/opencodeSteer.js` and
  print one canonical warning advising manual removal (`rm opencode.json`);
  the file is never written, merged, pruned, or auto-deleted.
- Legacy tolerance: stale `agent`/`agents`/`compact.agentContext.targets`
  values naming `opencode` are normalized away with a warning instead of
  hard-failing; `--tools=opencode` / `--adapter opencode` warn + ignore /
  fall back with exit 0; uninstall still removes a tracked `opencode.json`
  on explicit user request; `opencode.json` stays in gitignore advice.
- Packaging: `package.json` description/keywords/`files` and `.npmignore`
  no longer reference the deleted preset; `packageArtifact.test.js` asserts
  the tarball ships zero `adapter-presets/opencode` entries.

## 2.7.1 - 2026-09-20

omp native-tier steering — cycle C36 (TASK-001..005).

- `templates/.omp/config.yml` modelRoles now pins omp's native cost tiers
  `smol`/`default`/`slow` (→ `unic-lite`/`unic-code`/`unic-smart`) so omp's
  built-in tier steering resolves UKit's gateway aliases directly; `vision`
  stays `unic-vision` (capability lane — unic-code/unic-smart cannot read
  images on this gateway).
- Back-compat: `lite`/`code`/`smart` kept as independent alias keys (not
  references) resolving to the same unic-* values — a maintainer overriding
  a cost tier must edit the matching alias too.
- `.omp/agents/*.md` rebound from direct unic-* names to `@smol`/`@default`/
  `@slow`/`@vision` frontmatter so agents follow the modelRoles map.
- Migration: `mergeOmpConfig` merges `modelRoles` per key (user-pinned keys
  preserved, newly added template keys recorded via `addedModelRoleKeys`)
  instead of clobbering the whole map.
- `orchestration.modelTiers.*.ompRole` added to the runtime config template
  + `runtimeConfig.js` so each tier declares which modelRoles key it binds
  (lite→smol, code→default, smart→slow, vision→vision).

## 2.7.0 - 2026-09-20

OMP fully autonomous / unattended mode — cycle C35 (TASK-008..014).

- Product knob: `orchestration.permissionMode: "unattended"` declared in
  `.ukit/storage/config.json` (template + validation; `interactive`/`safe-auto`
  reserved for later cycles).
- omp approval surface: `templates/.omp/config.yml` pins
  `tools.approvalMode: yolo` + all ten `tools.approval.*: allow` — the C34
  key-omission decision is superseded now that unattended is a declared
  product mode (interactive global configs can no longer downgrade shipped
  installs to prompting).
- Migration: `mergeOmpConfig` + diffPlan wiring — installed `.omp/config.yml`
  upgrades preserve user `modelRoles`/keys/`bash.patterns`, strip legacy
  `prompt` policies, stay idempotent, and never clobber unparseable files.
- `ukit doctor`: new unattended section verifies `permissionMode`, the
  rendered approval map, zero residual `prompt` policies, and the deny set.
- Unattended completion loop: `## Unattended Completion Loop` guidance in
  core.md (rendered to CLAUDE.md/AGENTS.md) — turns end only on completion
  evidence, a real external blocker, or a deny; denies route to the next
  safer alternative instead of a question.
- `block-dangerous.sh`: name-allowlisted `rm` targets now require realpath
  containment inside the project root (symlink-out / `..` traversal closed;
  fail closed without realpath).
- Residuals recorded in `docs/AI_REPORT/AI_FREEZE_AUDIT.md` §8: eval stays
  `allow` ("dangerously autonomous, user-chosen" — eval-sandbox roadmap
  note); opencode `bash."*": "ask"` flip deferred pending deny-set
  expansion.

## 2.6.11 - 2026-09-20

Self-improvement roadmap phases 2–4 — cycle C32 (TASK-227..232).

- Feedback capture: `src/diagnostics/feedbackEvents.js` + shared
  `ledgerFiles.js` ledger helper record labeled wrong-route /
  manual-correction events; new `ukit feedback` CLI.
- Telemetry emitters: `skillIds` in route-audit entries
  (`route-task.mjs`); retriever lane stats appended to
  `.ukit/storage/cache/retriever-lanes.jsonl` (`retriever.js`).
- Metrics surfaces: `skillAccuracy.js` + `laneStats.js` collectors;
  `ukit metrics` gains `feedback`, `skills`, `retriever-lanes`, and
  `learning` sections (lazy-import, degrade to `n/a`).
- Memory promotion lanes: `ukit memory learn` mines failure-patterns into
  pending `ukit memory propose` candidates (`src/learning/patternProposals.js`);
  `ukit memory promote` writes approved project_rule/procedure records to
  MEMORY.md `## ukit-learned`; `ukit memory episode` writes a session-episode
  record (`--session`/`UKIT_SESSION_ID`/latest-ledger resolution) plus
  SessionEnd hook `session-episode.sh`.
- Tuning loop: `learning.*` config namespace (validated in runtimeConfig,
  template parity) + `src/learning/tuning.js` advisory lane-weight/threshold
  suggestions.
- Verification: per-task suites green on rerun; `.claude`↔`templates/.claude`
  parity diff-clean. 6/6 tasks approved, 0 fix rounds.

## 2.6.10 - 2026-09-20

Self-improvement roadmap phase 1 — cycle C31 (HK-401, SI-101..103).

- Hook contract fix: centralized `ukit_emit_permission_decision` in
  hook-input.sh (keyed on `UKIT_HOOK_CHAIN_RUNNER`); bypassPermissions probe
  replaced with locked fallback deny + exit 0 — dead `ask` path closed.
- Router v2-memory lane: `listMemoryItems` reads memory records.json;
  `record` branch added to buildMemorySegments.
- Outcome join: `routeOutcomes.js` joins route-audit × exec-ledger on
  requestKey; new `ukit metrics` command surfaces route accuracy.
- Failure mining: `failurePatterns.js` mines exec-ledger into
  failure-patterns.json (advisory, never-throws).
- Self-improvement surface audit + roadmap spec:
  `docs/research/2026-09-20_self-improvement-surface-audit.md`.

## 2.6.9 - 2026-09-19

Code Intelligence scale release — cycle C30 (CI-301..305, TASK-218..222).

- Vector lane: dep-free `vectorProvider.js` (FNV-1a feature-hashed embeddings,
  L2-normalized, cosine-ranked; injectable loader seam for real embeddings,
  degrade to hashed/null); wired as RRF lane w=0.6 between bm25 and semantic.
- Analogy lane: `analogy.js` fingerprints memory `procedure` records + index
  symbols/files; `analogy` compile mode ranks by Jaccard, hits land in
  packet.memory + L2 evidence.
- Co-change mining: `cochange.js` mines `git log --name-only` (spawnSync,
  bounded, core.quotePath=false) into `cochange.json`; impact sets gain a
  provenance-preserving co-change lane (kind:'cochange', confidence=count/10).
- L3 summaries: `summaries.js` extractive docblock/symbol summaries for
  deep_flow+analogy packets; `packetToText` renders `summary:` lines.
- Graph store: `graph.js` `codegraph.json` JsonGraphStore (imports+calls+
  cochange → nodes/edges, content-gated atomic write), contract-only
  scip/pdg/lsp stubs via `createGraphProvider`.
- Derived artifacts wired into `ukit index build|refresh`, stale-refresh,
  install, and index scripts via `buildDerivedIndexArtifacts` (config-gated,
  never fatal, outside the core build's atomic-rename contract).
- Config: `codeIntel.{embedding,analogy,cochange,summaries,graph}` +
  `retriever.weights.vector` validated in runtimeConfig with template parity;
  `enabled:false` honored for analogy/graph lanes.
- Verification: full suite 2720/2720 green; unpacked ceiling 6.9MB.

## 2.6.8 - 2026-09-19

Code Intelligence Plane + memory v2 release — cycles C26–C29
(TASK-001..011, CI-201..206, DOC-201..206, DOC-301..305).

- Memory v2: 4-type record model (`project_rule|derived_fact|episode|procedure`),
  atomic `records.json` store, backup-first idempotent migration from v1,
  `ukit memory v2` ops; legacy `.ukit/storage/memory/` layout and all
  `ukit memory *` subcommands stay compatible.
- Code Intelligence Plane: `compileContext` → Context Packet v1 with
  peek→expand→read levels and token budgets; Task Router v1; freshness
  identity (`HEAD + overlay + config`) with incremental dirty-gated reuse
  and per-branch snapshots; hybrid retriever (exact + symbol + BM25 + RRF
  rerank); `impact.js` multi-hop impact sets; post-edit `invalidation.js`
  dirty-set and `diagnostics.js` feeding packet `next_actions`;
  `TypeScriptSemanticProvider` (optional `typescript` import — no new deps,
  degrade-safe).
- CLI: `ukit code peek|search|context|impact` (`--depth`, `--diagnostics`),
  `ukit index status|doctor`, `ukit doctor --docs` (doc-contract checks).
- Docs governance: `docContracts.js` validator (links/stale-version/
  render-vars/commands/budgets/registry/templates/dead-docs/archive-suggestions),
  `context_layers` + `docs=` route segment, host capability matrix, BUG docs
  consolidated into `docs/BUG_INDEX.md`, PROMPT_CACHING canonical/vendor split,
  `templates/instructions/core.md` 210→157 lines.
- Benchmarks: `scripts/bench/runGold.mjs` scorecard + `--json` export.

## 2.6.7 - 2026-09-19

Canonical-instructions release — second roadmap slice (cycle C25,
DOC-101..107). Root instruction files are now generated from a single
canonical source; shipped contracts shrink ~25%; no runtime behavior
changes to install/update/uninstall flows.

- **DOC-102 — deterministic core/overlay renderer**: new
  `templates/instructions/` sources (`core.md` + host overlays +
  `layout.yaml`) rendered by `src/render/instructionRenderer.js` into
  `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md`
  (plus repo roots). `yarn docs:render` regenerates; `yarn docs:render:check`
  fails CI on drift. Byte-stable, duplicate-heading and unreferenced-section
  errors enforced.
- **DOC-101 — rule IDs + markers**: `manifests/instructionRules.yaml`
  declares 48 rule IDs (kind/anchor/marker_in); `<!-- RULE: ID -->` markers
  embedded in the 4 marker-bearing artifacts; `instructionRules.test.js`
  validates schema, marker coverage, and anchor presence.
- **DOC-103 — parity → semantic tests**: `contextDocsParity.test.js`
  rewritten to generated-artifact checks (drift, rule coverage, overlay
  heading allowlists, Release Policy boundary) + mutation tests that fail
  on dropped/duplicate critical rules; shared helpers in
  `tests/consistency/helpers/semanticParity.js`.
- **DOC-104 — root contract shrink ≥25%**: `templates/CLAUDE.md` 288→214
  lines, `templates/AGENTS.md` 305→229 (all critical rule markers + anchors
  preserved). Internal-orchestration detail moved to new shipped doc
  `templates/docs/UKIT_INTERNALS.md` (manifest item `docs-ukit-internals`);
  baselines recorded in `docs/_baseline/root-instruction-lines.txt`.
- **DOC-105 — WORKLOG rotation + MEMORY cleanup**: live worklog ≤500 lines,
  rotated entries preserved in `docs/WORKLOG_ARCHIVE.md` (regression-tested);
  MEMORY.md trimmed to durable protocol/decisions/constraints (≤200).
- **DOC-106 — PROJECT_IMPORTANT_SPEC archived**: shrunk to a decision
  record; full body at `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md`;
  `docArchiveLinks.test.js` guards link integrity.
- **DOC-107 — user-first README**: rewritten around `ukit install` +
  natural-language flow (115 lines); maintainer detail moved to linked docs.

## 2.6.6 - 2026-09-19

Documentation-hardening release — first slice of the
DOCUMENTATION_IMPROVEMENT_ROADMAP (cycle C24, DOC-001..006). No runtime
behavior changes: new manifest, new test lanes, doc cleanup, and a shipped
registry the remaining roadmap items build on.

- **DOC-001 — documentation ownership/source registry**: new
  `manifests/documentation.yaml` classifies every active/template/adapter
  documentation surface (owner, source_of_truth, merge_strategy, budget);
  `tests/consistency/docRegistry.test.js` enforces schema, coverage,
  manifest-skip consistency, and `error`-level budgets.
- **DOC-002 — cross-agent benchmark corpus**: spec + fixtures at
  `tests/fixtures/doc-benchmark/` (corpus index, 4 host files, 9+ task files);
  `tests/benchmarks/docBenchmarkCorpus.test.js` validates structure and
  registry cross-references. Host execution deferred — every host recorded
  `untested` (roadmap-permitted).
- **DOC-003 — artifact reference-integrity checks**:
  `tests/integration/artifactReferenceIntegrity.test.js` fails when a shipped
  instruction/skill doc references an internal command/file that does not
  resolve into the `npm pack` artifact (or the declared runtime-generated
  allowlist); wired into `yarn test:artifact`.
- **DOC-004 — owner-file preservation lifecycle tests**:
  `tests/integration/ownerPreservation.test.js` proves install/update/uninstall
  preserve exact bytes and symlink posture of every registry
  `merge_strategy: skip` file, including BOM/CRLF and absent-seed cases.
- **DOC-005 — STATUS.md live snapshot**: `docs/STATUS.md` shrunk to a ≤150-line
  live snapshot; historical body preserved verbatim at
  `docs/archive/status/STATUS-2026-09-19.md` with two-way links; registry
  budget for STATUS.md flipped to `error`.
- **DOC-006 — adapter stale-version cleanup**: zero stale `vX.Y.Z` literals on
  adapter doc surfaces (`templates/.codex/README.md`, `.codex/README.md`,
  `templates/ukit/README.md`, `.ukit/README.md`); Codex-specific mechanics
  retained; `tests/consistency/staleVersionProse.test.js` enforces.

## 2.6.5 - 2026-09-19

Stability release — third full audit pass on the 2.6.4 base (cycle C23). 15
confirmed hang / freeze / silent-idle / silent-hook defects fixed with root
causes (full register: `docs/AI_HANDOFF/BUGS-2.6.5.md`). Headline: the
cycle-lockout mechanism observed live — stall-breaker streak erased on every
Stop (BUG-C23-08) — is fixed, plus every blocking/degrading hook exit now
announces on stdout per the §8 contract.

- **Handoff stall-breaker streak erased every Stop (BUG-C23-08)**: the
  stop-coordinator dedupe write dropped the `handoff` streak slot, so a wedged
  RUN.md blocked forever; the merge now preserves the slot.
- **Silent non-zero hook failures (BUG-C23-01, -03, -07)**: stderr-only crash
  reasons in `output-compression`/`reinject-context`/`post-edit-verify`/
  `stale-spec-check` + safe-patch exit-2 blocks + skill-router/vision-router/
  task-watchdog crash paths now emit a stdout `systemMessage` before exit —
  stderr reaches the model, not reliably the user.
- **Lost/silent deadline emissions (BUG-C23-02, -04)**: compact-threshold's
  same-tick `stdout.write` + `process.exit(0)` discarded the announce on pipes
  (now `writeSync(1)`); deadline-expiry `exit 0` in four called `.mjs` modules
  and `handoff-resume.sh` now announces the abandoned work.
- **Fail-open/crash-posture defects (BUG-C23-05, -06)**: context-hardcap-gate's
  internal-error catch now announces its fail-open degrade on stdout;
  completion-gate's stop-coordinator spawn is deadline-bounded with forced
  kill routed to the crash-streak path.
- **Silent data loss + hot-path waste (BUG-C23-09, -10, -13, -15)**:
  compact-threshold double capacity read collapsed to one; sweep failures
  announce (bounded) instead of `.catch(() => {})` swallow; unguarded `main()`
  no longer runs on `import()`; route-audit merges stage to an append-only
  sidecar with a locked + exit fold instead of silently dropping entries.
- **Unbounded growth + unbounded stalls (BUG-C23-11, -12, -14)**: memory
  project archives capped; `permission-audit.log` rotates inside the prune
  pass; `bin/ukit` runCli got an overall deadline watchdog.

Regression gate: 138 files / 2360 tests green, liveness 120/120, §8 sweep
clean, template↔installed parity byte-identical, async-caller census clean,
all 25 C22 verdicts re-confirmed.

## 2.6.4 - 2026-09-19

Stability release — second full audit pass on the 2.6.3 base (cycle C22). 25
confirmed hang / freeze / silent-idle / silent-hook defects fixed with root causes
(full register: `docs/AI_HANDOFF/BUGS-2.6.4.md`), including the two carried C21
residual lineages: **R1** (sync fs inside the hardcap-gate deadline → BUG-C22-01)
and **R2** (sync fs inside handoff-resume deadline → BUG-C22-02).

- **Stalled-mount freeze in the compact/hardcap chain (R1, BUG-C22-01)**: the entire
  compact-threshold fs path (`readNegotiatedCapacity`, `buildCompactThresholds`,
  `resolveCompactPhase`, `buildCompactPressureState`, pressure registration, compact
  plan) converted to async `fsp`; every caller in hooks, `src/core/compact`, and
  `src/core/status.js` now awaits; `isDirectRun` in `execution-ledger.mjs` /
  `stop-coordinator.mjs` guards `realpathSync` behind a basename check so module
  import no longer does sync fs on the deadline path.
- **handoff-resume sync fs inside its deadline (R2, BUG-C22-02)** plus the same
  sync-fs-under-deadline class in `reset-compact-pressure` (BUG-C22-03),
  `auto-prune-bash` (BUG-C22-04) and `auto-allow-bash` (BUG-C22-06) — sync calls
  inside armed unref'd hook deadlines parked the event loop so the deadline itself
  could never fire.
- **Stop-gate crash → block-forever (BUG-C22-05)**: a `completion-gate` coordinator
  crash used to produce an unconditional `decision:block` on every subsequent stop.
  New crash-streak breaker (`.ukit/storage/cache/completion-gate-crash.streak`,
  byte-append counter, cap `handoff.fullstack.stopGateMaxCrashStreaks` default 3)
  fails closed up to the cap then releases *loud*; omp bridge got the identical
  try/catch + streak parity.
- **Silent `exit 0` / `exit(0)` clusters now announce (§8 contract)**: missing-script
  silent exits in 4 hooks (BUG-C22-07), deadline-expiry silent exits on 3 gated
  hooks plus the hardcap-gate sites (BUG-C22-08), and `verification-guard`
  stderr-only catch-all (BUG-C22-09) all emit the fail-open §8 JSON + stderr
  announcement instead of going quiet.
- **Unbounded spawned children get self-deadlines**: `compact-threshold.mjs`
  `runCli` (BUG-C22-15, `UKIT_COMPACT_CLI_DEADLINE_MS` default 4s — bounds the
  skill-router spawn too), `verify-release.mjs` spawn watchdog + tree-kill
  (BUG-C22-20), `parallel-agents.mjs` per-level `UKIT_BENCH_LEVEL_TIMEOUT_MS`
  30 min deadline with detached process-group SIGKILL (BUG-C22-21).
- **`withFileLock` busy-spin on persistent stat errors (BUG-C22-16 runtime twin /
  BUG-C22-17 core twin)**: a stat error inside the retry loop skipped both the
  `maxWaitMs` check and the backoff sleep → tight spin for the process lifetime.
  The budget check now lives inside the catch path in both copies.
- **Sweep caps that could never fire (BUG-C22-10/11/12/13)**: tee sweep,
  hook-telemetry sweep, exec-ledger sweep and omp hook-errors sweep computed the
  overflow from the scanned *sample* instead of the eligible count, so configured
  max-file caps (e.g. `TEE_MAX_FILES=500`) were unreachable.
- **Vision receipts eaten / orphaned (BUG-C22-14/18)**: the vision marker-dir sweep
  deleted `analyzed-*` receipts early → vision gate re-fired on every image; legacy
  top-level `vision/analyzed-*.json` orphans had no pruner at all. Both prunes are
  now TTL-coordinated with `isAlreadyAnalyzed`.
- **Unbounded `.bak` backup writer (BUG-C22-19)**: `.claude/ukit/.ukit/backups/`
  had no pruner; `pruneOldBackups` is now bounded.
- **Registered timeout < internal worst case (BUG-C22-22/23/24/25)**:
  `auto-allow-bash` 12→15s (internal worst 13s), `skill-router` 8→20s (worst
  ~18s), `stale-spec-guard` 8→11s, and omp chain child budget 4000→12000ms with
  ceiling 16000→52000ms — a hook can no longer be killed mid-work by a budget
  smaller than its own declared worst case.

Full fixed-bug enumeration (register `docs/AI_HANDOFF/BUGS-2.6.4.md`, all rows
`verified`):

- BUG-C22-01 (R1) — sync fs inside hardcap-gate deadline (compact-threshold + execution-ledger)
- BUG-C22-02 (R2) — sync fs inside handoff-resume deadline
- BUG-C22-03 — reset-compact-pressure: swallow-all + sync fs inside deadline
- BUG-C22-04 — auto-prune-bash: invisible prune failure + sync fs inside deadline
- BUG-C22-05 — completion-gate: persistent coordinator crash → block-forever (crash-streak breaker)
- BUG-C22-06 — auto-allow-bash: sync fs inside deadline
- BUG-C22-07 — missing-script silent `exit 0` cluster (4 hooks)
- BUG-C22-08 — deadline-expiry silent `exit(0)` on gated hooks (+ hardcap sites)
- BUG-C22-09 — verification-guard catch-all degrade on stderr only
- BUG-C22-10 — tee sweep count cap unreachable (`TEE_MAX_FILES=500` never enforced)
- BUG-C22-11 — hook-telemetry sweep count cap unreachable
- BUG-C22-12 — exec-ledger sweep count cap unreachable
- BUG-C22-13 — omp hook-errors sweep count cap unreachable
- BUG-C22-14 — vision marker-dir sweep deletes `analyzed-*` receipts → vision gate re-fires
- BUG-C22-15 — skill-router spawns `node compact-threshold.mjs prompt` unbounded (CLI self-deadline)
- BUG-C22-16 — `withFileLock` busy-spin, runtime twin (token-utils.mjs)
- BUG-C22-17 — `withFileLock` busy-spin, core twin (fileOps.js)
- BUG-C22-18 — legacy top-level `vision/analyzed-*.json` orphans never pruned
- BUG-C22-19 — `.claude/ukit/.ukit/backups/` `.bak` writer had no pruner
- BUG-C22-20 — `verify-release.mjs` spawns with no timeout (watchdog + tree-kill)
- BUG-C22-21 — `parallel-agents.mjs` N children, no timeout, partial-settle hang
- BUG-C22-22 — auto-allow-bash registered timeout < internal worst case (12→15s)
- BUG-C22-23 — skill-router registered timeout < internal worst case (8→20s)
- BUG-C22-24 — stale-spec-guard registered timeout zero margin (8→11s)
- BUG-C22-25 — omp chain child budget < every staged hook's worst case (4000→12000ms, ceiling 16000→52000ms)

## 2.6.3 - 2026-09-18

- **Informational side-questions no longer self-block at the Stop gate.** A no-route
  question ("còn task nào dang dở không", "is anything left?") carries the previous
  prompt's `routeSummary` + completion contract forward by design — but the prompt
  re-key also empties the effective ledger, so the gate unconditionally demanded
  write+verification evidence that a text answer can never produce. `evaluateCompletion`
  now releases silently when the turn is informational (routed `executionMode` or the
  no-route branch's `routingContext.executionMode` marker). The carried contract stays
  on disk, so real work after the question is still gated. One fix covers Claude Code
  and omp (shared `execution-ledger.mjs`). 3 regression tests.

## 2.6.2 - 2026-09-18

Stability release — 17 confirmed hang / silent-idle / silent-hook defects fixed with
root causes (full register: `docs/AI_HANDOFF/BUGS-2.6.2.md`), focused on the "system
goes quiet and does nothing" failure class.

- **No more silent degraded input (§8 contract, BUG-C21-01/02/03)**: every hook that
  stages stdin now *announces* when staging fails, stalls, or refuses — fail-closed
  hooks (`block-dangerous`, `protect-files`, `context-hardcap-gate`,
  `sensitive-data-guard`) emit an `ask`/`systemMessage` JSON + stderr `BLOCKED` +
  `exit 2`; advisory hooks emit a `systemMessage` + `exit 0`. The old bounded-cut
  silently truncated and proceeded. `sensitive-data-guard` now also fails closed
  (exit 2) on any non-refusal staging failure and mirrors its deadline block to
  stderr so the reason survives `process.exit` truncation.
- **Sync-fs defeats inside self-deadlines removed (BUG-C21-04)**: the
  deadline-guarded node blocks in `context-window-guard.sh` and
  `context-hardcap-gate.sh` no longer call synchronous `fs.*Sync` inside the kill
  window — a stalled `.ukit` mount can no longer freeze the gate so the unref'd
  deadline can never fire. (Residual call-frame past the grant boundary recorded
  as BUG-C21-R1/R2 for the next cycle.)
- **Host timeouts now cover internal budgets (BUG-C21-05)**: every hook registered
  in `settings.json` gets `timeout ≥ stage bound + node deadline + margin`; the
  regression test iterates *all* registered hooks instead of a hand-picked list,
  and four under-budgeted hooks (`auto-allow-bash`, `vision-router`,
  `auto-prune-bash`, `reset-compact-pressure`) were raised to 12s.
- **Missing `await` in skill-router (review major)**: an un-awaited async context
  snapshot could leave the router writing a stale/partial decision silently.
- **CLI hangs eliminated (BUG-C21-12/13)**: `ukit update`/`install` `spawnSync`
  calls now carry timeouts with `killSignal: 'SIGKILL'` (SIGTERM alone keeps
  waiting on signal-resistant children); a wedged `npm root -g` now reports
  `global-root-query-timeout` instead of hanging forever. `promptYesNo` resolves
  on stdin EOF / `ERR_USE_AFTER_CLOSE` instead of hanging or crashing.
- **Unbounded growth bounded (BUG-C21-07/09/10/11)**: `tee/` cache, hook-errors
  jsonl, hook-latency and exec-ledger session files now have count caps; the
  ledger protects receipt files (`.journal`, `.quarantine`, gate crash counter)
  from count-cap eviction, and the overflow basis uses `entries.length`
  (post-filter) everywhere.
- **Handoff machinery (BUG-C21-15)**: all four `RUN.md` `Phase:` consumers treat
  `done`/`blocked` as terminal — dead runs no longer nag forever.
- **Wiring/parity (BUG-C21-06/08/14/16/17)**: stale-spec-guard deadline exits
  distinguish "stall" from "match"; `provision-worktree` spawnSync calls carry
  timeouts; `task-budget-validator.mjs` is manifest-covered so the documented
  command works on fresh installs; `verification-guard.sh` is actually registered
  on PreToolUse Bash; shipped `config.json` regained `codex-context-budget` and a
  parity test now guards every array field under `subagents`.


## 2.6.0 - 2026-09-18

handoff-fullstack v2 — autonomous create→implement→review loop that runs to 100%
completion of all unfinished work, with a mandatory detailed SPEC gate.

- **Never-stall Stop gate**: `stop-coordinator.mjs` gained a `handoff-cursor` lane that
  reads `docs/AI_HANDOFF/RUN.md` and blocks stop while `Phase:` is not `done`/`blocked`,
  carrying the cursor's `Next:` step. Liveness breaker releases after
  `handoff.fullstack.stopGateMaxStalledBlocks` (default 12) un-advancing blocks; the lane
  is advisory-on-failure and `stopGateEnabled` disables it. This fixes the observed
  stall where runs went idle after a recap.
- **Mandatory SPEC.md**: `handoff-create` now writes `docs/AI_HANDOFF/SPEC.md` — a
  15-section template (FRs with Given/When/Then, fullstack scope, data model, API
  contract, test matrix, acceptance criteria, migration, chosen defaults) — before task
  files. Tasks carry `Spec references`; `handoff-model-guard.sh` hard-blocks fresh task
  creation without a filled SPEC (`handoff.fullstack.specRequired=false` bypasses).
- **Autonomous loop contract**: only `HANDOFF FULLSTACK COMPLETE` / `HANDOFF FULLSTACK
  BLOCKED` may end a run; `CHECKPOINT — WORK CONTINUING` replaces bare recaps. Phase 0
  sweeps INDEX, task files, HISTORY/archive, `docs/TASKS.md` Ready-for-AI, and
  uncommitted WIP. Stuck tasks recover via `cancelled_superseded` + `TASK-xxx-R<n>`
  replacement tasks. `idleWatchdogMin` (default 5) scheduled wakeups keep the loop
  alive off-Claude-Code; `quietScansRequired` (default 2) guards completion; Phase F
  runs docs sync → `archive/cycle-NN/` → `Phase: done` → marker report.
- **Agent + command wiring**: `handoff-planner` gained legacy-sweep and SPEC-authoring
  phases; `code-reviewer` reviews SPEC+PLAN against a 7-point spec quality gate;
  `feature-implementer` treats `Spec references` as outranking task-file wording;
  `handoff-implement`/`handoff-review` codify spec-is-the-contract and `-R<n>`
  recovery. `handoff-clear` archives SPEC and must close RUN.md; `handoff-status`
  reports run phase + spec presence.
- **Config**: `handoff.fullstack.*` keys (`stopGateEnabled`, `stopGateMaxStalledBlocks`,
  `quietScansRequired`, `idleWatchdogMin`, `autoArchive`, `specRequired`) with `_help`
  notes, in both config trees.

## 2.5.1 - 2026-09-18

Post-release fixes from C20 reviewer advisories.

- **`projectImportant` symlink fallback**: the odd-open-error fallback imported
  `stat` as `lstat`, which follows symlinks — a broken symlink degraded to `missing`
  and a symlink-to-file to `unreadable` instead of the correct `unsafe-type`
  (spec §6.1). Now uses real `lstat`; fixed in `src/core/projectImportant.js` and both
  installed-runtime mirrors (parity-locked).
- **`inspectProjectImportant` guard**: a non-string `projectRoot` threw `TypeError`
  before the try block instead of degrading to `unreadable`, violating the
  "no documented entry point throws" contract. Guard added (src + mirrors).
- **Uninstall backup exhaustion surfaced**: when all 101 backup-name candidates are
  occupied, `PROJECT_IMPORTANT.md` was silently preserved without a backup. Now emits
  a `backupWarnings` line telling the user to free a slot and rerun.
- **Test tightening**: the packed-install smoke now asserts `project-important.sh`
  occupies SessionStart index 0 (spec: must run first); corrected a stale "~5%
  headroom" comment on the unpacked-size ceiling.

## 2.5.0 - 2026-09-18

C20 feature release (14 handoff tasks + 3-lane review): project-owner instructions via a
seeded root `PROJECT_IMPORTANT.md`, delivered once per context epoch on every supported
host.

- **`PROJECT_IMPORTANT.md` seed-once ownership**: `ukit install` creates the file only
  when missing (`mergeStrategy: skip`, exclusive `'wx'` create, `lstat`-based existence);
  it is never rewritten, merged, chmodded, tracked in `install.json.files`, or deleted —
  reinstalls preserve it byte-for-byte, and delete + reinstall re-seeds.
- **Once-per-epoch injection**: Claude Code `SessionStart` (including
  `source:'compact'` post-compact) and omp `session_start`/`session_compact` (steer only
  — exactly one copy per epoch) render the file into advisory context; Codex and OpenCode
  get a static read-the-file pointer in `AGENTS.md` (pointer, not runtime delivery).
- **Bounded deterministic render** (`src/core/projectImportant.js` + installed-runtime
  mirror): 6,000-Unicode-code-point limit with an explicit oversized warning, strict
  UTF-8 decode (malformed input is never injected), BOM excluded from count and body,
  `O_NOFOLLOW`/`O_NONBLOCK` open so symlinks/FIFOs/devices are never followed or hung on,
  and a byte-identical envelope (no volatile metadata) for identical input.
- **Fail-closed secret gate** (`src/core/sensitiveValueScanner.js`): the exact body to
  be injected is scanned for high-confidence secret shapes; blocks report labels only —
  never a value, excerpt, or hash.
- **Uninstall backup**: `ukit uninstall` backs the file up to a sibling
  `PROJECT_IMPORTANT.md.ukit-backup[.n]` at project root (`COPYFILE_EXCL`, bounded suffix
  walk, byte-identical reuse, dry-run plans only) and aborts before any managed deletion
  if the backup cannot be made.
- **Honest-status surface**: `ukit status`/`ukit doctor` report per-check remediation
  classes (`owner-action`/`install-repairable`/`advisory-host-limit`) and label local
  prompt-cache stats as `Local p-cache` — provider telemetry is reported `unknown`, never
  zero.

## 2.2.1 - 2026-08-22

UKit gains a fourth runtime and loses one. omp (Oh My Pi) reaches full parity with the Claude Code workspace — same agents, same skills, same hooks, same `/ukit:*` commands — and the Antigravity adapter, unused and unmaintained, is gone. The parity is deliberate rather than incidental: the port reuses the existing `.claude/` assets wherever omp's discovery can already reach them, so there is one source of truth per capability, not two that drift.

### Added

- **omp (Oh My Pi) adapter — `ukit install --tools=omp`** (alias `--tools=oh-my-pi`).
- **All six shared agents ported to omp's task-agent contract**: `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer`, `ukit-vision-analyst`.
- **UNIC model names survive the port.** `.omp/config.yml` ships `modelRoles` with all four lanes intact:
- **Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then executes the **existing** `.claude/hooks/*.sh` scripts. The 20 shell hooks are not duplicated, forked, or rewritten for omp; a fix to one fixes both runtimes.
- **Auto-compact parity.** `compact.agentContext.targets` gains an `omp` entry using `mode:
- **`agent-code-reviewer` manifest item.** `templates/.claude/agents/code-reviewer.md` had shipped as a template with no manifest item since it was introduced, and `autoDiscoverTemplates:

### Changed

- **`/ukit:*` commands are phrased for whichever runtime is reading them.** The command bodies no longer assume Claude Code's spawn mechanics;
- **`ukit status` reports `Oh My Pi (omp)`** and checks `.omp/config.yml`; the Antigravity row is gone.
- **`.omp/` is TCC-protected** (`applyPlan.js`) and **git-ignored** by the managed `.gitignore` block, alongside `.claude/` and `.codex/`.

### Removed

- **The Antigravity adapter.** `templates/.antigravity/`, `templates/adapter-presets/antigravity/`, the five `multi-antigravity-*` manifest items, its entry in `src/cli/adapters.js`, and every user-facing mention — in `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, and in the installed workspace itself: `AGENTS.md`, `.codex/README.md` and the four `/ukit:handoff-*` command files all named Antigravity as a tool you could use. `--tools=antigravity` now fails fast with `Antigravity has been removed as a UKit adapter.` plus the list of adapters that do exist, rather than silently installing nothing.
- **Legacy cleanup is retained, not removed.** `ukit uninstall` still cleans `.antigravity/`, and `.antigravity/` keeps its TCC protection, because a stale pre-2.2.0 install still has the directory.

### Fixed

- **Deselecting omp no longer orphans its agents.** `OPTIONAL_ADAPTERS`' `managedPaths` listed `.omp/agents` as a single entry, copying the shape of Codex's `.codex/agents`.
- **The `--tools=antigravity` regression test was passing vacuously.** It asserted on a directory the install pipeline had never been pointed at, so the "no partial write" half would have held even if the error path did write. It now runs the real `bin/ukit`, and checks the exit code, the stderr text, the absence of a stack frame, and that not even the always-on `.claude/` adapter was written.

**Known gap:** omp was not installed on the machine this release was built on. Every omp assertion in the test suite is against the generated `.omp/` tree and the bridge module's shape — the packed-tarball test confirms `templates/.omp/**` actually publishes, but nothing here observes omp's runtime behaviour. The three open verification items (does omp emit `session_start` on a post-compact continuation; omp's real base-URL key; omp's real auto-compact-window key) are recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

Entries for 3.0.0 through 3.3.3 are archived in the repository at `docs/archive/CHANGELOG-3.0.0-3.3.3.md`. Entries for 2.1.0 through 2.2.16 (except 2.2.1) are archived in the repository at `docs/archive/CHANGELOG-2.1.0-2.2.16.md`; entries for 1.0.0 through 2.0.7 at `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (neither is shipped in the npm package).
