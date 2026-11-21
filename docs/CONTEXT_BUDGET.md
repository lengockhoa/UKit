# Context Budget

> Moved verbatim from `README.md` as part of the DOC-107 user-first README refactor (2026-09-19).

## Retuning The Context Budget (maintainers)

Switching to a model with a different context window is a **config-only edit in one file**:
`template_project/ukit/storage/config.json` → `compact`.

| Key | Default | What it means |
| --- | --- | --- |
| `contextWindowTokens` | `200000` | Operator ceiling for the model window, even when the provider accepts 1M. Rendered as `CLAUDE_CODE_MAX_CONTEXT_TOKENS` so gateway aliases (e.g. `unic-opus`) are not guessed as 200k/1M. Raising it is discouraged. |
| `tokenThreshold` | `115000` | Soft advisory. Past this UKit starts recommending compaction (hard advisory = 1.6× → `184000`). |
| `hardCapTokens` | `185000` | Absolute ceiling, `≤ contextWindowTokens`. `context-hardcap-gate` only emits a once-per-cooldown advisory here (never blocks; the host auto-compacts). |
| `autoCompactWindowRatio` | `0.8` | Auto-compact fires at this fraction of the cap (→ `148000`). Must be `< 1`. |

Everything else is derived — do **not** hand-edit these:

- `.claude/settings.json` → `env.CLAUDE_CODE_MAX_CONTEXT_TOKENS` + `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`
- `.omp/config.yml` → `compaction.thresholdTokens`
- the code-side defaults in `src/core/runtimeConfig.js` and `src/core/compact/threshold.js`

They are all rendered/read from the keys above via `src/core/compact/contextBudget.js`.
Edit the numbers, rerun **`ukit install`**, and Claude Code and omp both follow.

Ordering invariant: `autoCompactWindow < hardCapTokens ≤ contextWindowTokens`. Claude Code
compacts on its own at the auto-compact window (minus its summary buffer), long before the
gate or the provider limit. An explicit `contextWindowTokens` is honoured as declared (not
halved); only env/model-table evidence uses the conservative half-window estimate.

| Model window | `contextWindowTokens` | `hardCapTokens` | derived auto-compact |
| --- | --- | --- | --- |
| default (opus-class) | `200000` | `185000` | `148000` |
| 200k | `200000` | `185000` | `148000` |
