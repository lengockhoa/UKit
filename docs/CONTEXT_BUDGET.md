# Context Budget

> Moved verbatim from `README.md` as part of the DOC-107 user-first README refactor (2026-09-19).

## Retuning The Context Budget (maintainers)

Switching to a model with a different context window is a **three-number edit in one file**:
`template_project/ukit/storage/config.json` → `compact`.

| Key | Default | What it means |
| --- | --- | --- |
| `tokenThreshold` | `150000` | Soft advisory. Past this UKit starts recommending compaction. |
| `hardCapTokens` | `500000` | Absolute ceiling — 50% of a 1M window. `context-hardcap-gate` blocks Edit/Write/Bash here. |
| `autoCompactWindowRatio` | `0.7` | Auto-compact fires at this fraction of the cap (→ `350000`). Must be `< 1`. |

Everything else is derived — do **not** hand-edit these:

- `.claude/settings.json` → `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`
- `.omp/config.yml` → `compaction.thresholdTokens`
- the code-side defaults in `src/core/runtimeConfig.js` and `src/core/compact/threshold.js`

They are all rendered/read from the three keys above via `src/core/compact/contextBudget.js`.
Edit the three numbers, rerun **`ukit install`**, and Claude Code and omp both follow.

`hardCapTokens` must stay **below the model's real context window**, otherwise the API rejects
the request before the gate can ever fire. Sizing at 50% of the window keeps room for the
response plus the estimator's own undercount:

| Model window | `hardCapTokens` | derived auto-compact |
| --- | --- | --- |
| 1M | `500000` | `350000` |
| 256k | `128000` | `89600` |
| 200k | `100000` | `70000` |
