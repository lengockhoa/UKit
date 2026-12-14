# V5-02 native Goal adapter: observed host state, one continuation owner

Requirements: V5-02 #082, #083, #086, #092, #102, #282, #284, #287.
Raw record: `docs/release/evidence/v5-02-native-goal-2026-12-15.json`.
Command: `node scripts/bench/native-goal-probe.mjs --claude-transcript <session.jsonl>... --out <file>`. The probe makes no model calls.

## What UKit does and does not do

- **Reads only.** UKit reads the host's own Goal state. It never sets, changes or clears a native goal. Only the owner does that: in Claude Code with `/goal <condition>` or by approving the `set_goal` dialog, in Codex with `/goal` or `thread/goal/set`.
- **UKit task state stays the authority** (#084, #087). A native goal that is "met" or cleared is recorded as an input. It never closes a UKit mission. Only `ukit mission close-check` does that.
- **Proposes a condition.** `ukit mission goal condition` builds a compact English condition (#083) that names the mission, the original prompt and the closure predicate. It is `authorized: false` until the owner sets it on the host.
  - An English prompt is quoted directly.
  - A Vietnamese prompt is summarized only from its stored English normalization. When no normalization is stored, the summary is left out rather than machine-guessed.
- **One continuation owner.** Each Claude Stop records which component starts the next action (#086, #284) as a `goal.continuation` mission event. The stop decision itself is unchanged.

## Host surfaces (installed versions, verified 2026-12-15)

| Host | Version | How UKit observes the goal | Host operations | Condition limit |
|---|---|---|---|---|
| Claude Code | 2.1.332 (`cli` and `sdk-cli` entrypoints) | Session transcript records: `attachment {type:'goal_status', met, sentinel?, condition, reason?}` and `system/local_command {commandRun:{command:'goal'}}` ("Goal set: …", "Goal cleared: …") | `/goal <condition>`, `/goal`, `/goal clear`, `set_goal` (owner approval) | 4000 chars |
| Codex | codex-cli 0.172.0 | `codex app-server` JSON-RPC `thread/goal/get` (`experimentalApi`), from a separate process | `thread/goal/get`, `thread/goal/set`, `thread/goal/clear`, `/goal` | 4000 chars ("goal objective must be at most 4000 characters") |
| omp | 18.20.0 | none: `--goal` is interactive-only and leaves no record UKit can read | `--goal=<value>` (interactive terminal only) | n/a |

Module: `.claude/ukit/runtime/mission/native-goal.mjs` (adapter version 1). The goal-support record is `goal.mjs` `GOAL_ADAPTER_VERSION` 2.

## When the state is read (#102)

The native state is read **before** the UKit goal attaches, at the first Agent/Task dispatch, and recorded on `goal.activate`. It is not read again on later dispatches.

- **Claude:** `transcript_path` from the hook payload is read lazily at activation, and once more on each Stop.
  - The scan goes backward in 256 KiB chunks and is bounded at 8 MiB.
  - "No goal" is reported only after a whole-file scan. A bounded scan that found nothing is `unknown` (`no-goal-record-in-scanned-tail`).
- **Codex:** has no hooks. `ukit mission dispatch start` reads the goal of the session's `CODEX_THREAD_ID` through `thread/goal/get`, bounded at 3 s, and passes it to the activation.
- **omp:** recorded as `unobservable`. UKit continuation applies.

What is recorded (#287): `host`, `adapterVersion`, `mode` (`native` | `ukit-continuation`), `operation`, `nativeVersion`, `nativeState` (status, condition, observedAt), `goalId` binding, `continuationOwner`, `fallbackReason` and `limits`.

- Native mode is recorded only when the host goal was actually read as `active`.
- Otherwise the reason is named: `native-goal-not-set`, `native-state-unknown`, `native-unavailable`, `native-unverified` or `native-goal-not-probed`.

## The one continuation owner (#086, #284)

| UKit Stop gate | Native goal | Owner of the next action |
|---|---|---|
| blocks | any | `ukit-stop-gate` (UKit obligations are the authority) |
| releases | active | `host-native-goal` (the host evaluator decides) |
| releases | met / cleared / none / unknown | `none` (the turn ends) |

Every other signal is recorded as an input, for example `inputs: ['ukit-stop:block(mission-gate)', 'native-goal:active']`. A met or cleared native goal is marked `nativeMetIsNotClosure: true`. Replays are deduplicated.

## Live evidence (2026-12-15, darwin-arm64, Node v22.22.1)

### Claude Code 2.1.332

Both runs read real session transcripts.

| Transcript | Records | Adapter result |
|---|---|---|
| `-p` session (`sdk-cli`) | 1 `/goal` set, 1 initial sentinel, 10 evaluator not-met, 1 met sentinel, 1 `/goal clear` | `cleared` (0.4 ms default scan, 0.7 ms full scan) |
| Interactive session (`cli`) | 56 sentinel and 192 evaluator not-met records, goal still active | `active` (3.0 ms default scan, 3.5 ms full scan) |

The Stop path also ran on the live interactive transcript (`runStopCoordinator`, throwaway project). It recorded one `goal.continuation` with owner `ukit-stop-gate` and inputs `['ukit-stop:block(fail-closed)', 'native-goal:active']`. The block came from the throwaway project having no installed runtime. This Stop check is not part of the raw record; the Stop owner logic is covered by `tests/mission/w150NativeGoalBinding.test.js`.

### Codex 0.172.0

An isolated `CODEX_HOME` app-server stood in for the owner. The adapter read from a separate process.

| Step | Result |
|---|---|
| Read before any goal (unpersisted thread) | `unknown` / `thread-not-found` (15.4 ms) |
| Owner sets a UKit-format condition | ok |
| Read after set | `active`, the exact condition (14.4 ms) |
| Real `ukit mission capture` + `dispatch start` with `CODEX_THREAD_ID` | exit 0 in 190.9 ms. `goal.activate` support: mode `native`, operation `app-server:thread/goal/get`, nativeVersion `0.172.0`, continuationOwner `host-native-goal` |
| Owner sets a 4001-char condition | rejected: "goal objective must be at most 4000 characters" |
| Owner clears, then read | `none` (14.8 ms) |
| Unknown thread id | `unknown` / `thread-not-found` (44.4 ms) |

### omp 18.20.0

`omp -p --goal …` exits 2 with "Error: --goal requires an interactive terminal (not --print or --mode)." The adapter reports `unobservable`, and the UKit continuation applies (#095).

## Visible limits

- UKit never sets or clears the native goal, and a native "met" is never UKit closure.
- The native state is read at goal activation and, on Claude only, at each Stop. Codex has no Stop hook, so no `goal.continuation` is recorded there.
- **Codex:** a thread that has never been persisted answers "thread not found", which UKit records as `unknown`, not "no goal". The probe runs only on the `ukit mission dispatch start` CLI path, where `CODEX_THREAD_ID` is set.
- **Claude:** a goal record more than 8 MiB from the end of the transcript is reported as `unknown`.
- **omp:** the native goal is not observable in any mode.
- Single host only (darwin-arm64). Windows and Linux runs of the live probe are not recorded.

## Tests

- `tests/mission/w150NativeGoalAdapter.test.js`: transcript parser (set, not-met, met, clear, sidechain, chunk/multi-byte boundaries), Codex reader against a fake app-server, owner matrix, condition builder.
- `tests/mission/w150NativeGoalBinding.test.js`: goal support from observed state, lazy probe, the Claude, omp and Codex dispatch paths, Stop continuation recording.
- `tests/cli/w150MissionGoalCli.test.js`: `ukit mission goal native|condition`.
