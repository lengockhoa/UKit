# Mission Continuity — Minimal Compatible Architecture (advisor phases 4–12)

Source of intent: `docs/plans/2026-11-21-mission-continuity-advisor.md` (authoritative). Already shipped/queued in 3.5.18: context tiers (100k/150k/200k/250k, host auto-compact inside 150–200k, never ask the user for /compact), PreCompact resume intent + SessionStart(compact) restoration, omp session_compact restore, per-prompt shell-watch.

Key decision: `skill-router.sh` keeps minting `taskInstanceId` as today. A capture step running *after* the router binds each `taskInstanceId` to a stable mission task; blockers/AC/identity are keyed on mission ids, so a freshly minted task id can never dodge a blocker.

## 1. Layout — `template_project/.claude/ukit/runtime/mission/` (Node ESM, no deps)
| File | Role |
|---|---|
| store.mjs | paths, append-only JSONL writer, 4 MiB segment rotation (never delete journal), `withAsyncLock` (async-lock.mjs, 600 ms slice), snapshot + replay from seq |
| journal.mjs | Level A prompt journal: recordPrompt / getPrompt / listPrompts(range) |
| classify.mjs | deterministic requirement extraction + relation classifier; `registerReclassifier` unic-decision hook point (off hot path) |
| graph.mjs | Level B: requirements, workstreams, tasks, AC, typed edges, taskInstanceId bindings, blockers |
| working.mjs | Level C reconstruction (focus, active task, recent decisions, files, pending, next step) |
| checkpoint.mjs | semantic checkpoint with typed buckets |
| recall.mjs | Level D term index + progressive disclosure (index → detail → raw) |
| restore.mjs | verified restoration renderer, hard cap 6000 chars, hash dedupe |
| drift.mjs | graph-only drift detectors |
| gate.mjs | evaluateMissionGate, missionBlockerFor |
| metrics.mjs | injection size, compaction interval, thrash detector |
| redact.mjs | redactText (patterns exported from sensitive-value-scanner.mjs) |

Also: `template_project/.claude/hooks/mission-capture.mjs` (in-proc fail-open chain step, shape like shell-watch.mjs), `src/cli/commands/mission.js`, `tests/mission/*.test.js`, `tests/fixtures/mission/*.json`.

Extension points: sensitive-value-scanner.mjs:62 (export TOKEN_PATTERNS, add redactText) · reinject-context.mjs:171-178 (after writeResumeIntent → checkpoint.writeCheckpoint + drift.run, best-effort) · handoff-resume.sh:126-165 emitOrdinaryResume (append restore.render(); mission-only path when no resume intent but ready tasks) · settings.json (UserPromptSubmit mission-capture after skill-router, before shell-watch; PostToolUse `TodoWrite|TaskCreate|TaskUpdate`; PreCompact metric step) · ukit-bridge.js:82/83/88 + tool_result + runSessionStop (~2075) · stop-coordinator.mjs:3340-3350 (evaluateMissionGate after reconcilePretoolDenial, before applyLoopBreak) · execution-ledger.mjs:2152/2175/2191/3482 and episodes.js:58 (keep 240-char cut, add promptId refs) · observability registry.js:225 (append V1_4 events) · src/cli/index.js (~106) dispatch `mission` · instructions/core.md Long-Run Continuity (Codex rules → yarn docs:render).

## 2. Storage `.ukit/storage/mission/`
- `active.json` `{v, projectKey, repoRoot, remoteHash, activeMissionId, sessions:{<sessionKey>:{missionId,lastSeq,lastInjectHash,lastInjectAt}}}`
- `<mid>/journal.jsonl` (Level A, never rewritten), `<mid>/events.jsonl`, `<mid>/graph.json` (open items + counters + rev/lastSeq; closed → `graph-archive.NNNN.json`), `<mid>/bindings.json` (taskInstanceId → {taskId, reqIds}, LRU 2000), `<mid>/terms.json` (≤512 KiB), `<mid>/working.json`, `<mid>/checkpoints/<seq>.json` (keep 5), `<mid>/gate.json`.

Prompt: `{v:1,promptId:"P-17",missionId,seq,ts,sessionKey,engine,text,textSha256,truncated(cap 32 KiB),redactions[],origin:"user|system",ownerStop,relation:{type:extends|refines|supersedes|independent|defect|question|priority|ambiguous,targets[],score,method},extracted:{requirements[],constraints[],prohibitions[],files[],features[],priority},links:{taskIds[],decisionIds[]}}`

Event: `{v:1,seq,id:sha1(kind|dedupeKey),ts,hostTs,missionId,sessionKey,engine,kind,ref:{promptId,taskId,reqId},data}` — kinds: prompt, req.add/revise/supersede, task.add/status/bind/owner, ac.add/evidence/stale, decision.add/reject, blocker.set/clear, op.denied, git.head, compaction, checkpoint, drift. Dedupe ring of last 512 ids; order = seq under lock.

Requirement `{id:"R-n",promptId,text,kind:feature|constraint|prohibition|test|ui|defect|question,status:active|superseded|answered|conflict,revisions[{promptId,text,seq}],supersededBy,scope,priority,workstream}`
Task `{id:"T-n",reqIds,workstream,parent,title,outcome,status:pending|ready|in_progress|blocked|done_unverified|verified|invalidated|cancelled,owner,paths,acIds,blocker:{code,reason,deniedOps[]},lastVerifiedRev}`
AC `{id:"AC-n",taskId,reqId,text,status:unverified|verified|failed|stale,evidence[{kind:receipt|test|commit,ref,gitRev,ts}]}`
Edge `{from,to,type:DEPENDS_ON|BLOCKS|IMPLEMENTS|RELATES_TO|MODIFIES|SUPERSEDES|REGRESSES|VERIFIED_BY,promptId}`
Checkpoint `{seq,graphRev,trigger,objective:{promptId:"P-1"},facts[{text,src}],activeReqIds,decisions[{id,text,status}],hypotheses[],assumptions[],pending[],failures[],restrictions[],activeTaskId,nextAction,git:{head,branch,dirty},stop:{ownerStop,blockers[]}}` — buckets never merge; hypothesis → fact only via ac.evidence/verification event.

Classifier (pure, ~2 ms, Vietnamese folding): question w/o imperative → question (no task); supersede cues (instead/no longer/change X to/thay vì/đổi) + best-overlap target → supersedes; fix/bug/lỗi → defect + REGRESSES; also/include/thêm with overlap ≥0.25 → extends, ≥0.5 + edit verb → refines; else independent (new workstream). Ties / sub-threshold supersede → ambiguous (keep both, status conflict, never block).

## 3. Wiring
Claude Code: UserPromptSubmit mission-capture — redact → lock-free journal append first → under lock classify, mutate graph, bind route-state taskInstanceId; lock timeout → spool pending.jsonl (cap 500). additionalContext ≤300 chars. origin system/gate text journaled, not classified. PostToolUse todo/task tools mirror into tasks (stable hash). PreCompact: checkpoint + drift + compaction metric. SessionStart(compact|resume): verified restoration. Stop: mission gate + incremental evidence sync from ledger receipts.
omp: same scripts via HOOK_EVENT_MAP; restoration delivered once via runSessionCompact steer.
Codex: `ukit mission record|status|resume|show <id> [--raw]|recall <q>|checkpoint|drift|task add|start|done|verify|block|stats|reclassify`; core.md tells Codex to record each prompt and resume after reset (best-effort).
Restoration order: identity check (mission, repo+remote hash, session, branch, HEAD vs checkpoint) → owner STOP/blockers → pending subagents → active task + AC → active reqs (≤12) → decisions → pending/failures → labelled hypotheses/assumptions → next action → recall pointers. Mismatch → `RECONCILE BEFORE MUTATING: …`. Same hash as last inject → one-line pointer.

## 4. Gate rules
1. Runs only when merged decision is already release, no owner STOP, not blocked, no pretool denial. Never relaxes a block.
2. May turn release into mission-continuation block only if autonomy allows, a ready task exists (deps verified, unblocked, not auth-gated, not owned by a running subagent), graph.rev/evidence advanced since last mission block, and <20 continuations per session. Else release + advisory.
3. Blockers belong to mission tasks; a new taskInstanceId bound to a blocked task inherits it; denied op fingerprints listed, never re-proposed.
4. AC verified only via ledger receipts or commit evidence — never from summary text.
5. MODIFIES on a verified task's paths → its AC stale, task invalidated; unrelated work untouched.
6. Mission complete only when every active requirement's AC verified.
7. Compaction is never a stop reason. 8. Owner STOP pauses mission until a new owner prompt; context refresh never re-authorizes.
Drift: req w/o IMPLEMENTS task, orphan task, duplicate (reqId+title hash), stale done_unverified, stale AC, active req missing from latest checkpoint, writes to verified paths w/o new prompt, priority inversion.

## 5. Work packages
- WP1 store/journal/redact/classify — scenarios 2,5,6,7,12,28,31,32,33,34,35
- WP2 graph/drift — 3,4,5,9,14,15,40 (§9 five-prompt fixture; 1000 tasks snapshot <256 KiB)
- WP3 working/checkpoint/recall/restore — 10,11,12,13,16,17,19,21,29,36
- WP4 hook wiring Claude+omp — 10,24,25,31,39
- WP5 gate + ledger provenance — 8,9,18,20,26,27,30,37,40
- WP6 CLI/observability/Codex/episodes — 16,22,23,38,39 (thrash: ≥3 compactions/10 min or <5 tool calls between)
WP1+WP2 freeze APIs first; WP3–6 build on them.

## 5b. Advisor coverage matrix (compaction-critical sections)
| Advisor § | Requirement | Where | Honest limit |
|---|---|---|---|
| §4 continuous capture | durable write before ack, bounded queue, dedupe | WP1 store (fsync append, pending.jsonl cap 500, dedupe ring 512) | Codex capture is instruction-driven |
| §6 adaptive compaction | checkpoint ≠ consolidation ≠ compaction; bands 30/40/50/60% | metrics.mjs pressure band → light checkpoint every prompt; consolidation (working.json rebuild) at ≥30% and at task boundaries; compaction *preference* signal at ≥40–60% at next safe boundary | Claude Code exposes no API to start compaction from a hook; real compaction = native auto-compact (CLAUDE_CODE_AUTO_COMPACT_WINDOW / autoCompact window) — UKit never pretends a threshold change compacts |
| §7 semantic compaction | typed buckets, hypothesis ≠ fact, planned ≠ done | checkpoint.mjs buckets + PreCompact summary instructions (stdout custom instructions where host supports them) | summary text is never authoritative; restore reads graph |
| §8 restoration | identity/repo/session/git/STOP verify, no repeated inject | restore.mjs + SessionStart(compact) / omp session_compact; hash dedupe | PostCompact is observation only |
| §11 multi-day | explicit session ids, resume cursor, context refresh ≠ auth refresh | active.json sessions map + gate rule 8 | rollover via supported CLI only (rescue design) |
| §12 STOP | compaction never a stop reason; no loops | gate rules 1–8, 20-continuation cap | — |
| §13 cost | no transcript scans per tool call, injection metrics, thrash | metrics.mjs thrash (≥3/10 min) + injection-size events | — |

## 6. Risks
UserPromptSubmit budget (+1 step) · classifier misses (keep both on ambiguity; reclassify CLI) · binding gaps on router early-exit · concurrent writers (single lock, idempotent ids) · storage growth (journal kept forever, rest bounded) · mocks ≠ real host proof (scenarios 10/11/25 need real runs) · Codex capture is instruction-dependent · regex redaction is not complete.
