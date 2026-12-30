# /ukit:ci-check — Manual cross-platform CI (Windows · macOS · Linux)

**Role: ORCHESTRATOR**
**Tool: Bash (`git`, `gh`, `node`)**
**Model: code model** (sonnet · unic-code)

---

GitHub Actions CI never runs by itself in this project: `cross-platform-ci.yml` is `workflow_dispatch` only. **Only the user typing `/ukit:ci-check` (run mode) approves a dispatch.** Implement, commit, push, merge, review, release and handoff NEVER invoke this command implicitly.

All work is done by one helper; run it yourself, do not ask the user to:

```
node .claude/ukit/index/ci-check.mjs [status [<runId>] | run] [--ref <branch>] [--dry-run] [--explicit] [--wait] [--json]
```

## Modes

| User typed | You run | Dispatches? |
|---|---|---|
| `/ukit:ci-check` | `run --explicit --json` then `status --wait --max-wait 540` (repeat until complete) | **max 1** |
| `/ukit:ci-check status` | `status --wait --max-wait 540` (read-only) | never |
| `/ukit:ci-check --ref <branch>` | `run --explicit --ref <branch> --json` then `status --wait --max-wait 540` (repeat until complete) | **max 1** |
| `/ukit:ci-check --dry-run` | `run --dry-run --json` (no `--explicit`) | never |

`--explicit` is passed ONLY because the user typed the command in run mode. Never add it for status/dry-run, never from another workflow.

## Steps

1. **Run the helper once.** It performs: A. precheck (git repo/remote/branch, `gh auth`, every workflow manual-only, commit exists on origin, no duplicate/in-flight run, default-branch registration, budget guard) → B. local preflight (referenced files tracked, docs registry; cheap only, no full suite) → C. exactly one `gh workflow run`, run id written to the project runtime storage (ci-check state file) *before and right after* the dispatch.
2. **If it reports `BLOCKED` / `PREFLIGHT_FAILED` / `DISPATCH_FAILED`: stop and report the blockers verbatim.** No dispatch happened (or one failed). Do NOT retry, do NOT push, do NOT edit the workflow to work around it. A branch missing on origin, or a local commit not on origin, needs the user's separate approval to push. A missing default-branch registration needs a bootstrap PR to the default branch adding the workflow file as a manual-only `workflow_dispatch` stub with a no-op job (GitHub dispatches the version found on the chosen `--ref`); propose it, never do it silently.
3. **Monitor** with `status --wait --max-wait 540` (one Bash call is capped at 10 min; if the report is `INCOMPLETE` with `timedOutWaiting`, call it again, never dispatch) until the run completes (long wait: say `Waiting for GitHub Actions — run <id>`). If you are interrupted, the run id is on disk: resume with `/ukit:ci-check status` — it can never dispatch.
4. **Report** exactly this shape (helper output already contains the data):

```
CROSS_PLATFORM_CI: PASS | FAIL | INCOMPLETE
WINDOWS: <verdict> · stages · tests · time · job URL
MACOS:   ...
LINUX:   ...
Tests total / skipped (names) · failing stages · root cause WITH log evidence
Runner usage (billed-minute equivalent) · issues to fix · recommended next action
```

   A missing platform or an unfinished job is `INCOMPLETE`, never `PASS`. One failed platform makes the whole result `FAIL`. Root causes must quote log lines; if the logs do not show it, say so.

## Hard limits

- At most ONE dispatch per invocation; no auto-retry, no re-run of failed jobs, no second dispatch for "just one more try".
- Standard GitHub-hosted runners only; the budget guard fails closed (unknown runner, missing timeout, > `ciCheck.maxJobs` / `maxBilledMinutes`). Never edit `ciCheck.*` in `.ukit/storage/config.json` to get past a failed guard.
- Never push, merge, publish, bump versions, change billing, or enable `push` / `pull_request` / `schedule` triggers.
- The helper only reads/writes its own state under the project runtime storage; it never touches the real User Layer.

Works the same on Claude Code, Codex and omp (plain `node` + `gh`, no engine-specific tools).
