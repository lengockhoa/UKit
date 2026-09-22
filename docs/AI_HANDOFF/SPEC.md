# SPEC — Cycle C45: Token & latency diet (output budget, prompt diet, retry cap, stall resilience, memory honesty)

## 1. Problem and context

User-reported: UKit feels slow, tokens hit limit repeatedly, and sessions stall
("đang chạy là đứng im"; observed socket-close mid-turn). Measured this session:

- `compress-output.sh` truncates every Bash output >180 tokens / >10 lines into
  `.ukit/storage/cache/tee/*.log` and shows only a summary — the agent then
  re-reads the file (~8 occurrences in one 25-min session). Net effect on
  mid-size output is negative: 500-token output → 180 shown + 500 re-read.
- System prompt ≈ 21KB/turn (AGENTS.md 17KB + .omp/RULES.md 4KB + repo overlay).
- UNATTENDED-02 permits 5 attempts × 3 recovery strategies per failure — each
  retry is a full turn carrying the whole system prompt.
- omp bridge `HOOK_EVENT_MAP` lacks a session-end mapping → `session-episode.sh`
  never runs under omp → `memory/v2/records.json` stays empty → memory recall
  injects nothing; the memory system cannot fulfill its purpose (fewer
  re-explorations).
- `memory.autoCapture` is a dead config flag (no consumer).
- `memory.maxInjectionTokens` documented as a free knob but clamped to
  [160, 320] in `reinject-context.mjs` — config lies.
- Not all shipped hooks visibly carry a bounded self-deadline; a wedged hook
  is one stall class (the other is transport, out of scope).

## 2. Goals

- Mid-size Bash output passes through uncompressed; tee files are written only
  for genuinely large output.
- Rendered AGENTS.md shrinks ~30% with every rule ID preserved.
- Unattended retry budget is 2 attempts / 2 strategies.
- omp session end writes a memory v2 episode (memory starts accumulating).
- Every shipped hook has a bounded deadline or documented fail-open posture.
- Config surface contains no dead/misleading memory keys.

## 3. Non-goals

- Model/gateway latency, socket transport fixes (omp binary, out of repo).
- Removing memory or index features; changing index build pipeline.
- Re-adding any advisor/diff-review surface (removed earlier today, C45-adjacent).
- npm publish mechanics beyond the standing release policy.

## 4. User journeys

- Agent runs `yarn test <file>` (~400 tokens output) → (before) truncated to
  180 + tee file + forced re-read; (after) full output inline, no tee write.
- Agent runs full `yarn test` (~50k tokens) → still compressed + tee'd.
- omp session ends → (before) nothing recorded; (after) `session-episode.sh`
  appends a v2 record → next session's recall has material.
- A hook's runtime import wedges → (before) hook may hang to the chain timeout;
  (after) every hook self-exits at its deadline or is documented fail-open.
- Verification fails → (before) up to 5×3 retry turns; (after) 2 attempts then
  report/escalate.

## 5. Functional requirements

- FR-001: `tokenPipeline.outputMaxTokens` (number, default 600) and
  `tokenPipeline.outputMaxLines` (number, default 40) in config defaults,
  template, `_help`, and validation. Both optional-present: absent → defaults.
- FR-002: `output-compression.mjs` and `src/core/output/index.js` (kept in
  lockstep) honor the configured budget instead of hardcoded 180/10.
- FR-003: When `estimateTokenCount(rawText) <= outputMaxTokens`, the hook exits
  0 with no compression, no tee write, no history entry.
- FR-004: `templates/instructions/core.md` rewritten to ~30% shorter; every
  `<!-- RULE: XXX -->` marker and every `manifests/instructionRules.yaml`
  `anchor` string preserved verbatim; detail moves to
  `templates/docs/UKIT_INTERNALS.md` + `docs/UKIT_INTERNALS.md` (keep both in
  sync). `yarn docs:render` regenerates AGENTS.md/CLAUDE.md + templates copies.
  `.omp/RULES.md` renders from `templates/instructions/overlays/omp-rules.md`,
  NOT core.md — it is unaffected by this diet.
- FR-005: UNATTENDED-02 text reads `maxAttemptsPerFailure: 2` and
  `maxRecoveryStrategies: 2`.
- FR-006: `ukit-bridge.js` maps omp's session-end event — RESOLVED: omp emits
  `session_stop` (handler at ukit-bridge.js:1146; no `session_end` event exists)
  — to `session-episode.sh` via `HOOK_EVENT_MAP.session_stop` +
  `ADVISORY_SCRIPTS`. The chain runs inside `runSessionStop` ONLY on
  released-stop paths (`return undefined` exits): `ukit memory episode` dedupes
  on meta.ledgerKey and skips existing records, so an episode written on a
  blocked stop would freeze a partial summary. Episode append must be bounded
  (chain-runner budget) and non-blocking (advisory: failure exits 0).
- FR-007: Every file in `templates/.claude/hooks/` either contains a bounded
  self-deadline (`HOOK_DEADLINE_MS`/equivalent) or is documented fail-open in
  its header comment. Audit output is a table in the task file; gaps get the
  standard watchdog pattern added.
- FR-008: `memory.autoCapture` removed from defaults, template, `_help`,
  validation (if validated), and tests. `memory.maxInjectionTokens`: RESOLVED —
  widen the `reinject-context.mjs` clamp to [160, 640] and lower the default to
  320 (today's effective ceiling), so default behavior is unchanged while the
  knob becomes real; `_help` text states the real range.
- FR-009: No regression: `yarn test` green except the pre-existing
  docContracts/docRegistry/ompDocsSync failures verified on the clean tree
  (docs/pstack orphans, missing tasks/_TEMPLATE.md — now restored, HISTORY.md
  mtime check).

## 6. Interfaces

- `loadRuntimeConfig(projectRoot)` → `config.tokenPipeline.outputMaxTokens`,
  `outputMaxLines` consumed by both compression implementations.
- Bridge: `HOOK_EVENT_MAP['session_stop' | 'session_end']` → `['session-episode.sh']`.
- No new exported symbols beyond config keys.

## 7. Data & state

- `.ukit/storage/config.json` gains `tokenPipeline.outputMaxTokens`,
  `outputMaxLines`; loses `memory.autoCapture`.
- `.ukit/storage/memory/v2/records.json` gains episode records on session end.
- Rendered docs shrink; `manifests/instructionRules.yaml` markers unchanged.

## 8. Error handling

- Compression config unreadable → defaults (600/40), never throw in hook path.
- Episode append failure → exit 0 with stderr note (advisory).
- Missing hook deadline → add watchdog; audit must not fail the build on
  documented fail-open hooks.

## 9. Performance

- Hook budget unchanged: compression skip path must be cheaper than today
  (early return before tee write).
- Rendered prompt target: AGENTS.md ≤ ~12KB.

## 10. Security

- No permission/deny changes. `sensitive-data-guard` untouched.
- Episode content must respect existing `memory.redactSecrets` posture.

## 11. Compatibility / migration

- Old configs with `autoCapture`/`advisorModel` keys: tolerated (unknown keys
  ignored) — no migration needed; validator must not error on their absence.
- `maxInjectionTokens` semantic change is doc-level or clamp-widening only.

## 12. Test plan

Per PLAN.md §4 + per-task Test Cases. Wave boundary: full `yarn test`.

## 13. Rollout

Single cycle; `ukit install` regenerates mirrors; release policy applies
(version bump + npm publish at cycle end).

## 14. Acceptance criteria

PLAN.md §6 checklist.

## 15. Open questions

- RESOLVED: omp session-end event is `session_stop` (ukit-bridge.js:1146; omp
  emits session_id/session_file/stop_hook_active on it). No `session_end` event.
- RESOLVED (FR-008): clamp widened to [160, 640], default 320.
