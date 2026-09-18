# Lane-D audit — wiring, state machinery, config drift

- Task: TASK-052 (C21 wave-1 audit, read-only)
- Date: 2026-09-18
- Surface: `.claude/settings*.json` (installed), `templates/.claude/settings*.json`,
  `templates/.omp/config.yml` + installed `.omp/config.yml`, `templates/.omp/hooks/pre/ukit-bridge.js`,
  `manifests/platform.full.yaml`, `docs/AI_HANDOFF/{RUN,ACTIVE,INDEX}.md` semantics +
  all RUN.md consumers, `templates/ukit/storage/config.json` vs `src/core/runtimeConfig.js`,
  `templates/adapter-presets/**`.

## Seed verdicts (SPEC §1 lane-D items)

| Seed | Verdict | Proof |
|------|---------|-------|
| Stale `RUN.md` live cursor → Stop gate rejects every stop forever, no staleness/expiry | **cleared-with-observation** | `templates/.claude/ukit/runtime/stop-coordinator.mjs:496-542` — `evaluateHandoffCursor` bumps a persisted stall streak (`bumpHandoffStallCount`, state in `.ukit/storage/cache/stop-coordinator/state.json`) keyed on signature `phase\|cursor\|next`; at `streak > stopGateMaxStalledBlocks` (default 12, `HANDOFF_CURSOR_DEFAULTS.maxStalledBlocks`, clamped `Math.max(1,…)` at :433-435) the gate releases with a loud advisory naming `/ukit:handoff-fullstack` and `/ukit:handoff-clear`. Terminal path exists per FR-004 — but see BUG-LD-03: a *closed* (`Phase: blocked`) run is still treated as live by 3 of 4 RUN.md consumers. |
| Settings/matcher duplication | **cleared** | No duplicate script within one matcher in `templates/.claude/settings.json` or installed `.claude/settings.json`. `sensitive-data-guard.sh`/`handoff-model-guard.sh` appearing under several matchers is per-event registration, not double-fire. All timeouts explicit (4–10 s). Every registered script exists in `templates/.claude/hooks/`. |
| Config defaults drift | **1 confirmed diff** | BUG-LD-04 below; `version={{ukit.version}}` is a render placeholder (expected). |
| `verification-guard.sh` shipped+manifested but registered nowhere | **confirmed bug** | BUG-LD-02 below. |
| Manifest ↔ shipped-file coverage | **1 confirmed gap** | BUG-LD-01 below. |

## Indefinite-block mechanism inventory (FR-004 terminal-path verdicts)

| Mechanism | Cap / terminal path | Verdict |
|---|---|---|
| RUN.md handoff-cursor Stop block | `stopGateMaxStalledBlocks` (default 12) → release-with-notice (`stop-coordinator.mjs:513-523`) | terminal-path OK |
| task-watchdog hard-block | `HARD_BLOCK_CAP = 2` (`task-watchdog.mjs:69`); ≥cap → `describeDegraded` advisory, never blocks again (:445-460) | terminal-path OK |
| Continuation cap / vibecode breaker | `execution-ledger.mjs` MAX_CONTINUATIONS + TASK-026 vibecode liveness breaker — loud capped stop naming missing evidence | terminal-path OK |
| Once-per-stop dedupe | `DEDUPE_WINDOW_MS = 2000` (`stop-coordinator.mjs:166`) — a skipped duplicate releases silently; recovery turn >>2 s so no suppression | OK |
| Coordinator deadline | self-kill at `UKIT_HOOK_DEADLINE_MS` (3 s) emits fixed redacted fail-closed block; SIGKILLs evaluator children | terminal-path OK |
| **completion-gate.sh infra-failure path** | non-zero coordinator exit → `decision:block` fixed redacted reason (`completion-gate.sh:72-78`). **No streak breaker**: a *persistent* crash (corrupt module file, unresolvable import) blocks every Stop in every session indefinitely — loud each time, but no release ever | **suspect — see BUG-LD-05** (loud, so severity low; mechanism lacks the stall-breaker its sibling lanes have) |

## Confirmed bugs

### BUG-LD-01 · manifest drops `task-budget-validator.mjs` — documented command 404s on fresh installs

- Status: confirmed
- Severity: medium
- Lane: D
- Surface: `manifests/platform.full.yaml` (item list; gap), `templates/.claude/agents/handoff-planner.md:154`
- Symptom: silent-skip (installed file absent; agent-facing documented command fails `ENOENT`)
- Root cause: `autoDiscoverTemplates: false` (manifest :3) means only manifest-listed paths ship. `.claude/ukit/index/` is itemized file-by-file (:1315-…); `task-budget-validator.mjs` was never added (unlike `runtime/` which got a directory-scan item `ukit-runtime-scripts` at :1234 after C19 TASK-035 hit the same bug class). `templates/.claude/agents/handoff-planner.md:154` and `templates/.omp/agents/handoff-planner.md:153` instruct executors to run `node .claude/ukit/index/task-budget-validator.mjs …` — a file that is never installed.
- Evidence: `grep -n 'task-budget' manifests/platform.full.yaml` → no item; `comm` of `find templates -type f` vs all `sourceTemplate:` values → `task-budget-validator.mjs` uncovered (only gap under `.claude/ukit/index/`). Installed `.claude/ukit/.ukit/install.json` `files[]` lists 15 index files, validator absent; the installed copy (Sep 12) predates manifest tracking / arrived via pre-TASK-035 auto-discovery.
- Note: fixing this (add manifest item) is lane-D wave-3 work; fix spec: add `hook`/`config` item `sourceTemplate: .claude/ukit/index/task-budget-validator.mjs` — or a directory item for `.claude/ukit/index` mirroring `ukit-runtime-scripts`, which also immunizes the next added index module.

### BUG-LD-02 · `verification-guard.sh` shipped + installed + manifest-listed, registered on zero events

- Status: confirmed
- Severity: low-medium
- Lane: D
- Surface: `templates/.claude/settings.json` `hooks.*` (absent), `templates/.omp/hooks/pre/ukit-bridge.js:33-60` `HOOK_EVENT_MAP` (absent), `manifests/platform.full.yaml:1107-1112`
- Symptom: silent-skip (configured-by-manifest work that can never execute)
- Root cause: the hook is installed by manifest (`hook-verification-guard`) and documented as a PreToolUse gate enforcing routed verification policy (script header; `templates/.omp/README.md:73` names it among "gates; a broken gate must not open"), but no matcher in `settings.json` and no entry in the omp bridge event map ever invokes it — so the policy it enforces is silently dead on every harness.
- Evidence: `grep 'verification-guard' templates/.claude/settings.json` → 0 hits; absent from `HOOK_EVENT_MAP`/`FAIL_CLOSED_SCRIPTS`/`ADVISORY_SCRIPTS` in ukit-bridge.js; `git log -S verification-guard -- templates/.claude/settings.json` → never registered.
- Fix spec (lane D wave 3): register under `PreToolUse` `Bash` matcher (its stated scope is verification-command policy) in `templates/.claude/settings.json` + add to bridge `tool_call.Bash` chain and `ADVISORY_SCRIPTS` (or `FAIL_CLOSED_SCRIPTS` per its exit contract), or remove it from the manifest if intentionally retired. Deviation decision belongs to consolidation.

### BUG-LD-03 · `Phase: blocked` treated as live by 3 of 4 RUN.md consumers → dead runs nag/block forever

- Status: confirmed
- Severity: medium
- Lane: D
- Surface: `templates/.claude/hooks/handoff-resume.sh:135`, `templates/.claude/hooks/context-window-guard.sh:385`, `templates/.claude/hooks/context-hardcap-gate.sh:123`
- Symptom: idle-loop (perpetual "run mid-flight — DO NOT stop" injections on every SessionStart/UserPromptSubmit for the life of the repo after a run is *correctly* closed as blocked; also any stale/abandoned RUN.md)
- Root cause: only `stop-coordinator.mjs:507` treats `/^blocked\b/i` as terminal. The other three consumers exempt only `/^done\b/i`, so `Phase: blocked` — the sanctioned terminal state for an externally-stuck run — reads as in-flight forever. None of the four consumers has any staleness/mtime check, so an abandoned cursor (crashed machine, deleted session, repo shared across teammates) also stays "live" indefinitely; the Stop gate alone escapes via its 12-stall breaker, but the SessionStart resume injection and the context-window-guard "DO NOT stop/DO NOT compact" nagging never terminate.
- Evidence: `handoff-resume.sh:135` `if (!phase || /^done\b/i.test(phase))` exits early — `blocked` falls through to full resume injection; identical pattern at `context-window-guard.sh:385` and `context-hardcap-gate.sh:123` (hardcap gate uses it to *allow* grace calls — milder, but still wrong semantics). Contrast `stop-coordinator.mjs:507`: `/^done\b/i.test(phase) || /^blocked\b/i.test(phase)`.
- Fix spec (lane D wave 3): align the three consumers on the coordinator's predicate (`done`/`blocked` ⇒ not in flight); optionally add an mtime-age guard (e.g. cursor older than N days → advisory "stale run cursor" once, not silent resume-forever).

### BUG-LD-04 · shipped `config.json` `subagents.decisionPolicy.decisions` missing `codex-context-budget`

- Status: confirmed
- Severity: low
- Lane: D
- Surface: `templates/ukit/storage/config.json` `subagents.decisionPolicy.decisions` vs `src/core/runtimeConfig.js` `buildDefaultRuntimeConfig()` same key
- Symptom: silent-skip (installed config lacks one decision class the code default carries; the small-task sidecar's decision-policy list is config-authoritative post-install, so `codex-context-budget` decisions may fall through the routed policy)
- Root cause: code default list = `[fast-vs-slow-lane, safe-vs-risky-lane, skill-routing-needed, step-budget-enough, compact-now-or-later, codex-context-budget, summarize-docs-or-keep-detail]`; shipped template list omits `codex-context-budget`. Drift introduced when the codex-context lane was added to defaults without updating the shipped file.
- Evidence: programmatic flatten-diff of `buildDefaultRuntimeConfig()` vs `templates/ukit/storage/config.json` — the only semantic DIFF besides the `version` render placeholder.
- Fix spec: add `codex-context-budget` to the shipped array (or delete from defaults if intentionally un-routed).

## Suspect — not fixable without more proof

### BUG-LD-05 · fail-closed infra-failure Stop block has no streak breaker

- Status: suspect
- Severity: low
- Surface: `templates/.claude/hooks/completion-gate.sh:72-78`
- Mechanism: persistent coordinator crash (non-zero exit) → `{"decision":"block","reason":"…blocked fail-closed…run: ukit install"}` on every Stop, forever. Unlike the handoff-cursor lane there is no consecutive-failure cap → no release path. Mitigations: every block is loud with instructions (`block-with-instructions` arguably satisfies FR-004's terminal contract); a persistent crash requires sustained filesystem/runtime damage, which no repro demonstrated. Left as suspect — consolidation may still want a crash-streak release for symmetry with `stopGateMaxStalledBlocks`.

## Template ↔ installed drift table (test case 3)

| Path | Diff | Verdict |
|---|---|---|
| `.claude/settings.json` | template `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW={{compact.autoCompactWindow}}` → installed `350000`; installed also carries `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK=0`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS=120000` absent from template; installed lacks trailing newline | manifest-explained: window rendered from `compact.hardCapTokens`×0.7 (`templates/ukit/storage/config.json:436` documents derivation); extra keys injected by `src/core/gatewayResilienceEnv.js:34-35` (gateway resilience, C18). Trailing-newline loss = cosmetic normalization, noted. |
| `.omp/config.yml` | `thresholdTokens` placeholder → `350000` | manifest-explained (same derived render, config.yml:82-87) |
| `.claude/hooks/session-start.md`, `.omp/README.md` | `{{project.*}}` placeholders → rendered values | manifest-explained |
| `.claude/ukit/` | installed-only cache/state files (`route-cache.json`, `skill-router-state.json`, `permission-*`, `query-index-cache*`, `.ukit/`) | runtime state, gitignored — expected |
| `.claude/ukit/.smbdeleteAAA*` | 3 SMB orphan files on the external volume | environment artifact, not shipped-source drift — noted only |
| `.claude/settings.local.json` | installed has ~40 extra `Bash(*)` allows vs preset | user-owned, `mergeStrategy: skip` (manifest :1014-…) — expected |
| `task-budget-validator.mjs` | present installed, absent from manifest `files[]` in install.json | → BUG-LD-01 |
| `verification-guard.sh` | installed, unregistered | → BUG-LD-02 |

## State-semantics notes (test case 4 — data, not code)

- `docs/AI_HANDOFF/INDEX.md`: all C17–C20 rows `done`, C21 rows `ready` — no stale `in_progress` rows found. Clean.
- `docs/AI_HANDOFF/RUN.md`: live cursor `Phase: P3` for the current C21 run — legitimate, mid-flight.
- `docs/AI_HANDOFF/ACTIVE.md`: `Status: planning_done` consistent with RUN.md `Phase: P3`.

## Announcement-contract spot check (FR-003/FR-004 on lane-D surfaces)

- `completion-gate.sh`: missing coordinator → `systemMessage` advisory (:65); crash → redacted `decision:block` reason (:76). Contract-compliant.
- `stop-coordinator.mjs`: stall-release advisory names recovery commands (:516-522); cursor block reason carries Goal/Phase/Cursor/Next + CONTINUE instructions (:525-540). Compliant.
- `task-watchdog` PostToolUse: advisories via `systemMessage` only, never emits a PostToolUse decision (`task-watchdog.sh:209-214`). Compliant.
- `handoff-resume.sh`: advisory-only, deadline-armed, async I/O, fail-open. Compliant.
