# Context Budget

> Moved verbatim from `README.md` as part of the DOC-107 user-first README refactor (2026-09-19).

## Retuning The Context Budget (maintainers)

Switching to a model with a different context window is a **config-only edit in one file**:
`template_project/ukit/storage/config.json` → `compact`.

| Key | Default | What it means |
| --- | --- | --- |
| `bestTokens` | `100000` | Green below this: silent. Legacy `tokenThreshold`, when still set, maps here. |
| `okTokens` | `150000` | Yellow `100k-150k`: one-line advisory (delegate broad reads, short replies). |
| `mandatoryTokens` | `200000` | Orange `150k-200k`: staying under 200k is required (land, defer to disk, delegate, nothing new inline). `200k-250k` is an escalating red warning. |
| `stopTokens` | `250000` | STOP: `context-hardcap-gate` blocks new work (exit 2) except persist-to-disk writes (`docs/STATUS.md`, `docs/AI_HANDOFF/**`, `.ukit/**`). Legacy `hardCapTokens`, when still set, maps here and wins. |
| `contextWindowTokens` | `200000` | Rendered as `CLAUDE_CODE_MAX_CONTEXT_TOKENS`; clamps the host numbers below only. It never lowers the four tiers. |
| `hostAutoCompactTokens` | `180000` | `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (Claude Code subtracts its summary buffer, so it fires around 150k-167k). Inside the 150k-200k band, always `< stopTokens`. |
| `ompCompactionThresholdTokens` | `170000` | omp `compaction.thresholdTokens` (project `.omp/config.yml` overrides `~/.omp`). |

The tiers are UKit policy and do not depend on any model's context window. Compaction is
always automatic: no tier asks the user to run `/compact`. At `>= stopTokens` the agent
persists state to disk; the host auto-compaction fires and UKit restores the work. UKit never
writes `DISABLE_AUTO_COMPACT` and keeps `autoCompactEnabled: true`. Legacy `autoCompactWindowRatio`
only applies when an install still pins `hardCapTokens`.

Everything the host needs is derived - do **not** hand-edit:

- `.claude/settings.json` -> `env.CLAUDE_CODE_MAX_CONTEXT_TOKENS` + `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`
- `.omp/config.yml` -> `compaction.thresholdTokens`
- the code-side defaults in `src/core/runtimeConfig.js` and `src/core/compact/threshold.js`

All are rendered/read from the keys above via `src/core/compact/contextBudget.js`; edit
the numbers and rerun **`ukit install`**.

Ordering invariant: `100k <= bestTokens <= okTokens <= mandatoryTokens <= stopTokens` and
`hostAutoCompact < stopTokens`, so the host compacts before the gate ever blocks.

Per engine: Claude Code and omp get the tier guard (UserPromptSubmit) and the STOP gate
(PreToolUse, via the omp bridge exit-2 path); Codex has no hooks, so the tiers are rendered
as text in the instructions ("Long-Run Continuity").

## Compaction Report For The Owner

`template_project/.claude/ukit/runtime/compact-report.mjs` measures one session from the host's own session file (the
last 64 MB at most) and never changes a setting. It keeps two units apart: trigger and baseline are tokens the host
measured, what fills the context is characters of text (pictures are not counted). What the host did not write is
"not measured".

- **By itself:** right after a compaction, when there were 3 or more automatic ones in the last hour, or when at least 3
  recent compactions left the context half full or more. At most once an hour per session, after 15 minutes when clearly
  worse (state: `.ukit/storage/cache/compact-report.json`). Any doubt is silence.
- **On demand:** `ukit status --compact [--session <id|file>] [--vi|--en]`, newest session of the project by default.
- **Language:** `language.delivery` in `.ukit/storage/config.json` (Vietnamese unless set to another language, then English).
- **"At least N":** the part of the file that was read does not reach back a full hour.

| Host | By itself | Recorded by the host |
| --- | --- | --- |
| Claude Code | `systemMessage` of the start hook after a compaction | trigger, sizes, duration, automatic or manual |
| omp | screen notification from the bridge | sizes; not the duration, nor automatic or manual |
| Codex | no hooks: on demand only | sizes; not the duration, nor automatic or manual |
