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
| `contextWindowTokens` | `200000` | Rendered as `CLAUDE_CODE_MAX_CONTEXT_TOKENS`; another value scales every number of this table the owner did not change, up or down. |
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

### A Project's Own Window (owners)

Set `compact.contextWindowTokens` in the project's `.ukit/storage/config.json` and run `ukit install`; updates keep
it. From 100000 to 1000000 (the largest accepted) all other numbers move with it: 400000 gives 200k/300k/400k/500k,
host 375000, omp and Codex 340000; 1000000 gives 500k/750k/1M/1.25M, host 960000, omp and Codex 850000; 150000 gives
75k/112.5k/150k/187.5k, host 131250, omp and Codex 127500 (the host number is never under 100000, the least Claude
Code takes; it compacts about 33,000 below that number, omp and Codex at theirs). A number the owner changed stays. It
reaches Claude Code (`.claude/settings.json`), omp (`.omp/config.yml`, unless the owner edited the threshold there)
and Codex: `model_context_window` and `model_auto_compact_token_limit` in a marked block at the top of
`.codex/config.toml`, which Codex reads only in a trusted project. The model must really accept the window.
`CLAUDE_CODE_DISABLE_1M_CONTEXT` in the user's own Claude settings holds only models Claude Code knows by name to
200000; names of a gateway get the window with it set (measured with 2.1.332). Install and `ukit doctor` mention the
key, UKit never edits that file. `SHIPPED_WINDOW` in `context-capacity.mjs` repeats the shipped numbers; change both
together.

Some values do not count as the owner's window; UKit then uses 200000 and install and doctor say so: anything that is
not a whole number (`"400000"` in quotes), anything under 100000 (Claude Code's own minimum), and 250000 next to
`hardCapTokens`, `tokenThreshold` or `autoCompactWindowRatio` (3.5.10-3.5.17 wrote it, and an update kept it). Codex
gets its block only for the window, not for the other numbers. The old compact numbers in the user's
`~/.ukit/storage/config.json` come from UKit's seed file and are ignored. A window there is not used either, because
every project has its own; install and doctor say so when it differs.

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

- **By itself:** right after a compaction, when there were 3 or more automatic ones in the last hour, when at least 3
  recent compactions left the context half full or more, or when a later cycle typically holds under 5 rounds. At most once an hour per session, after 15 minutes when clearly
  worse (state: `.ukit/storage/cache/compact-report.json`). Any doubt is silence.
- **Rounds:** a round is one message of the owner with everything done for it; the goal is 10 per compaction, at least 5.
  The report gives the rounds before the first compaction and the median between later ones, the tokens a round adds, and
  for each option the rounds to expect: (trigger - baseline) / (mean growth of a round x what the option leaves). It says
  when an option alone stays under 5 and which window would reach 5 and 10. Two of its shares are estimates from real
  sessions of 2026-12: 2.2 characters per token of command output, and 0.7 of the long output really cut (JSON, failed
  commands and second looks stay whole). Runs of 8 or more requests in a row that only read (files, or with commands
  on a short list of read-only ones) and add 8,000 tokens or more count as work for a subagent, which leaves 2,000
  tokens. An edit, any other command, a delegation and a new owner message end a run; waiting, tests and builds do not
  count. This share is an upper bound: the work will not go to a subagent every time.
- **Advice during the work:** the same definition (`.claude/ukit/runtime/read-runs.mjs`) gives the main agent one line
  per run, at the request that reaches both numbers, on Claude Code and omp. There the size is the results' characters
  divided by 2.2. It blocks nothing and is silent in subagents and after an owner message that wants no agents.
  `tokenPipeline.delegationAdvice: false` turns it off. Codex has no hooks and keeps the guidance in `AGENTS.md`.
- **On demand:** `ukit status --compact [--session <id|file>] [--vi|--en]`, newest session of the project by default.
- **Language:** `language.delivery` in `.ukit/storage/config.json` (Vietnamese unless set to another language, then English).
- **"At least N":** the part of the file that was read does not reach back a full hour.

| Host | By itself | Recorded by the host |
| --- | --- | --- |
| Claude Code | `systemMessage` of the start hook after a compaction | trigger, sizes, duration, automatic or manual |
| omp | screen notification from the bridge | sizes; not the duration, nor automatic or manual |
| Codex | no hooks: on demand only | sizes; not the duration, nor automatic or manual |
