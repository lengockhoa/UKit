# Context Budget

> Moved verbatim from `README.md` as part of the DOC-107 user-first README refactor (2026-09-19).

## Retuning The Context Budget (maintainers)

Switching to a model with a different context window is a **config-only edit in one file**:
`template_project/ukit/storage/config.json` → `compact`.

| Key | Default | What it means |
| --- | --- | --- |
| `bestTokens` | `150000` | Green below this: silent. Legacy `tokenThreshold`, when still set, maps here. |
| `okTokens` | `180000` | Yellow `150k-180k`: one-line advisory (delegate broad reads, short replies). |
| `mandatoryTokens` | `210000` | Orange `180k-210k`: staying under 210k is required (land, defer to disk, delegate, nothing new inline). `210k-240k` is an escalating red warning. |
| `stopTokens` | `240000` | STOP: `context-hardcap-gate` blocks new work (exit 2) except persist-to-disk writes (`docs/STATUS.md`, `docs/AI_HANDOFF/**`, `.ukit/**`). Legacy `hardCapTokens`, when still set, maps here and wins, except the old shipped values (`500000`, `235000`, `185000`), which are stripped like `tokenThreshold` `150000`/`115000` and ratio `0.7`/`0.8`. |
| `contextWindowTokens` | `240000` | Rendered as `CLAUDE_CODE_MAX_CONTEXT_TOKENS`; another value scales every number of this table the owner did not change, up or down. |
| `hostAutoCompactTokens` | `220000` | `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (Claude Code subtracts its summary buffer, so it fires around 187k-207k). Inside the 180k-240k band, `< stopTokens` (except at the smallest windows, where Claude Code's own 100k floor wins). |
| `ompCompactionThresholdTokens` | `200000` | omp `compaction.thresholdTokens` and, with a window other than the shipped one, Codex `model_auto_compact_token_limit` (project `.omp/config.yml` overrides `~/.omp`). Always under `stopTokens` and the host window. |

The tiers are UKit policy and do not depend on any model's context window. Compaction is
always automatic: no tier asks the user to run `/compact`. At `>= stopTokens` the agent
persists state to disk; the host auto-compaction fires and UKit restores the work. UKit never
writes `DISABLE_AUTO_COMPACT` and keeps `autoCompactEnabled: true`. Legacy `autoCompactWindowRatio`
only applies when an install still pins `hardCapTokens`.

**Model choice is separate from the threshold.** Claude Code does not document a
supported selector for the model used by native auto-compaction; UKit leaves that
choice to the host. Don't change the main session's model to tune auto-compaction.
In a workflow that explicitly lets you choose a separate summarizer, start by
comparing Sonnet with Opus on the same representative long sessions. Sonnet is a
candidate for lower latency, not a proven quality match for Opus; don't default to
Haiku for state that is hard to reconstruct. Compare compaction time and whether
the resumed agent retains decisions, exact refs, constraints, unfinished work,
and verification evidence. Keep original evidence retrievable locally under the
host's retention and privacy settings rather than relying on the summary alone.

Everything the host needs is derived - do **not** hand-edit:

- `.claude/settings.json` -> `env.CLAUDE_CODE_MAX_CONTEXT_TOKENS` + `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`
- `.omp/config.yml` -> `compaction.thresholdTokens`
- the code-side defaults in `src/core/runtimeConfig.js` and `src/core/compact/threshold.js`

All are rendered/read from the keys above via `src/core/compact/contextBudget.js`; edit
the numbers and rerun **`ukit install`**.

### A Project's Own Window (owners)

Set `compact.contextWindowTokens` in the project's `.ukit/storage/config.json` and run `ukit install`; updates keep
it. From 100000 to 1000000 (the largest accepted) all other numbers move with it: 400000 gives 250k/300k/350k/400k,
host 376000, omp and Codex 333333; 1000000 gives 625k/750k/875k/1M, host 961000, omp and Codex 833333; 150000 gives
93.75k/112.5k/131.25k/150k, host 132250, omp and Codex 125000 (the host number is never under 100000, the least Claude
Code takes; it compacts about 33,000 below that number, omp and Codex at theirs). A number the owner changed stays. It
reaches Claude Code (`.claude/settings.json`), omp (`.omp/config.yml`, unless the owner edited the threshold there)
and Codex: `model_context_window` and `model_auto_compact_token_limit` in a marked block at the top of
`.codex/config.toml`, which Codex reads only in a trusted project. The model must really accept the window.
`CLAUDE_CODE_DISABLE_1M_CONTEXT` in the user's own Claude settings holds only models Claude Code knows by name to
200000; names of a gateway get the window with it set (measured with 2.1.332). Install and `ukit doctor` mention the
key, UKit never edits that file. `SHIPPED_WINDOW` in `context-capacity.mjs` repeats the shipped numbers; change both
together.

Some values do not count as the owner's window; UKit then uses 240000 and install and doctor say so: anything that is
not a whole number (`"400000"` in quotes), anything under 100000 (Claude Code's own minimum), and 250000 next to
`hardCapTokens`, `tokenThreshold` or `autoCompactWindowRatio` (3.5.10-3.5.17 wrote it, and an update kept it). Codex
gets its block only for the window, not for the other numbers. The old compact numbers in the user's
`~/.ukit/storage/config.json` come from UKit's seed file and are ignored. A window there is not used either, because
every project has its own; install and doctor say so when it differs.

The shipped numbers used to be 100k/150k/200k/250k with a 200000 window (host 180000, omp 170000). A project whose
`compact` block still holds exactly those tiers (the window either 200000 or one of the 3.5.10-3.5.17 values dropped as
above) is treated as UKit's, not the owner's, and moves to the shipped 240k numbers on `ukit install`/`ukit update`; one
different tier number keeps the whole block. The file on disk is not rewritten; the numbers are replaced when read.

Ordering invariant: `bestTokens <= okTokens <= mandatoryTokens <= stopTokens` and
`hostAutoCompact < stopTokens`, so the host compacts before the gate ever blocks. Exception: Claude Code has its own 100k floor, so for windows or stops <= 100k the host number may equal or exceed `stopTokens`; the omp threshold is always clamped below `stopTokens`.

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
- **On demand:** `ukit status --compact [--session <id|file>] [--vi|--en]`, newest session of the project by default.
- **Language:** `language.delivery` in `.ukit/storage/config.json` (Vietnamese unless set to another language, then English).
- **"At least N":** the part of the file that was read does not reach back a full hour.

| Host | By itself | Recorded by the host |
| --- | --- | --- |
| Claude Code | `systemMessage` of the start hook after a compaction | trigger, sizes, duration, automatic or manual |
| omp | screen notification from the bridge | sizes; not the duration, nor automatic or manual |
| Codex | no hooks: on demand only | sizes; not the duration, nor automatic or manual |
