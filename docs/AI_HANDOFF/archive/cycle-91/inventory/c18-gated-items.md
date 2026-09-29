# C18 gated items — blocked-with-evidence inventory

Cycle: C77 (2026-09-25). Source queue:
`docs/AI_HANDOFF/archive/PROPOSAL-C18-benchmark-fixtures.md` (proposal items
2, 3, 5). Every item below is **externally gated**: the offline portion is
done and on disk; the remaining work needs a prerequisite this cycle cannot
supply (funded pilot, live model dispatch, spending cap, live hosts).

## Blocked items

| # | Proposal item | Gated work | Status | Blocking prerequisite | Offline evidence on disk |
|---|---|---|---|---|---|
| 1 | Item 2 — lifecycle scenarios L01–L04 | Build L01–L04 fixtures (compact/resume persistence, worker propagation, session isolation, opt-out scope) | **blocked** | Funded-pilot GO on lifecycle claims — only built if the pilot hypothesis includes runtime/lifecycle claims; instruction-only GO makes them moot (roadmap PT-06 decision rule) | 12 core instruction-discipline fixtures complete: `tests/fixtures/solution-discipline/F01…F12`; acceptance runner + self-checking good/bad references land in cycles C74–C77 |
| 2 | Item 3 — live pressure validation of C17 wording | RED→GREEN loop on skill-quality wording: dispatch real subagents on F09/F11 pressure scenarios without the wording (RED) then with it (GREEN); trigger-accuracy positives/negatives (EN + VI) | **blocked** | Live model dispatch — no live sessions permitted this cycle | Pressure fixtures ready for the loop: `tests/fixtures/solution-discipline/F09-keep-failure-path`, `tests/fixtures/solution-discipline/F11-required-interface`; scoring harness `tests/benchmarks/solution-discipline/protocol.mjs`; verified host drivers `tests/benchmarks/solution-discipline/drivers.mjs`; contamination sentinel `tests/benchmarks/solution-discipline/contamination.test.mjs` |
| 3 | Item 5 — PT-06 pilot execution + PT-09 confirmatory design | Run arms A/B/C under Q0–Q2 quality gates; budgets from observed p95 cost; explicit GO-INSTRUCTION-ONLY / GO-LIFECYCLE-EXPERIMENT / INCONCLUSIVE / NO-GO verdict | **blocked** | Approved spending cap + live benchmark hosts | Driver layer ready: `drivers.mjs` (runArm argv-contract, usage derivation, outcome classification; claude/omp argv `--help`-verified 2.1.261 / v18.3.0, codex honest-unprobed); `protocol.mjs` record validation + aggregation; 12 fixture dirs as the pilot corpus |

## Packaging check record (proposal item 6)

- `npm pack --dry-run --json` run 2026-09-25 in `.worktrees/task-004`.
- Result: **648 files, zero `tests/` and zero `docs/` entries** in the
  tarball. The `files:` whitelist in `package.json` (`bin/`, `src/`,
  `scripts/`, `template_project/`, `template_user/`, `manifests/`,
  `schemas/`, docs at root) already excludes all benchmark workspaces,
  fixtures, and transcripts. No `package.json` change required; no
  packaging exclusion test added (no gap to pin).

## Host probing record (proposal item 4)

- `claude --help` probed on this host: **claude 2.1.261** — adapter argv
  verified verbatim (`-p`, `--output-format stream-json`, `--verbose`,
  `--permission-mode dontAsk`, `--permission-prompts none`, `--settings`).
- `omp --help` probed on this host: **omp v18.3.0** — adapter argv verified
  verbatim (`-p`, `--mode json`, `--no-session`, `--auto-approve`,
  `--profile`).
- `codex` is **not on PATH** this host: `codexAdapter` stays
  `realCliVerified:false`, `argvForRun` throws `honest-unprobed`.
- Honesty boundary: flags are `help-probed`; the stream-json / `--mode
  json` event schemas were NOT probed — `parseEventStream` stays tolerant
  and no schema claim is made.
