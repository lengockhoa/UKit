# Changelog

All notable changes to UKit are documented here.

## 5.3.4 - 2027-01-01

### Fixes
- **Unnamed subagents no longer inherit Opus**: a built-in subagent dispatched without a `model` (general-purpose, claude, or no `subagent_type`, and project agents whose `model:` is missing or `inherit`) used to run on the main session's model, so 82 general-purpose dispatches in 14 days ran on Opus. UKit already computed a lane tier for each dispatch; it now applies it. Chores (plain git sync/commit/push, scripts, reads) run on Haiku and code work on Sonnet, and Opus stays the orchestrator. The tier is set through `updatedInput.model` on Claude Code with no permission decision, so no permission is granted just to route a model. An explicit `model`, `fork`, `Explore`, `Plan`, `claude-code-guide`, `statusline-setup`, plugin agent types, omp/Codex and batch dispatches are left as before. Turn it off with `orchestration.bindInheritingDispatch: false` (default on).
- **Doctrine**: the SUBAG-01 rule and the 3-Tier Model Routing section now say that a Tier 3 (Opus) main orchestrates: multi-step mechanical work and code changes go to a worker dispatched without `model`, and Opus keeps single-call answers, plan, root cause, review verdict and acceptance.

## 5.3.3 - 2026-12-31

### Fixes
- **Feedback ledger selection**: when several run ledgers had the same modification time (written in one clock tick), which of them `collectFeedbackEvents` / diagnostics kept under `limitLedgers` depended on the directory read order, so the feedback events (for example a repeat stall) changed from machine to machine. Ties are now broken by file name.
- **A ban next to an order**: a narrow ban followed by an unrelated order ("Do not rename anything. Optimize the loop in src/a.js", "Do not touch anything. Optimize ...", "Don't change anything, just bump the version") was classified read-only, so the Stop gate did not ask for verification of the change. The order now counts; a ban followed only by a read ("Do not delete anything, just read src/a.js") stays read-only.
- **Read, then delete**: "Read src/a.js and delete the old file" (also remove, rename, drop, erase, wipe, purge, uninstall, discard) was classified read-only because it starts with a read word, so Stop did not ask for verification of the change. An English order to delete or rename after a read word is now an implementation task, including "remove anything unused" and "delete anything older than 30 days". "Remove nothing", bans and questions stay read-only, and so does a leading ban followed by a read order ("Do not delete anything, just read src/a.js"); "delete no files" is a negation, not an order.
- **grep/rg context lines**: when a search with -A, -B or -C produced a large output, compression dropped the context lines and the `--` separators the command asked for. Searches with context flags now keep their context groups in the compacted output, including repeated identical lines in different groups. The flags are read from the last grep/rg stage of a `|` pipeline (every command of a `;`, `&&` or `||` list counts), with quotes (`rg 'a|b' -C2`), `--` and option values handled (`rg -j4 foo` is a thread count, not context).
- **Flaky critical-path test**: test 083 in tests/trace/b39/lane5-subagent-c.test.js could fail on a fast machine with "invalid interval for span dispatch:d-short", because a synthetic start time (t0 + 5) could be later than the real end time. Both synthetic starts are now in the past, so the order is deterministic. Test name and id are unchanged.
