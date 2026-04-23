# RTK vs UKit overlap matrix + minimal apply plan for v1.1.4

Date: 2026-04-23
Author: Codex research pass
Purpose: prevent duplicated work when adapting RTK-style ideas into the current UKit source.

## Executive summary

The safest answer is:

- **do not build a new subsystem** for RTK-inspired work
- **extend the output-compression subsystem UKit already has**
- **avoid any release goal that requires equivalent command-rewrite hooks in all 4 agents right now**
- **ship one narrow improvement**: recovery-safe output compaction

If UKit tries to adopt RTK too broadly, it will repeat work that already exists in the repo under different names.

The current codebase already contains most of the infrastructure needed:
- runtime config
- output compression profiles
- prompt-cache reuse
- output-history metrics
- compact-pressure integration
- route-state reuse of recent output
- status/doctor visibility

The main missing piece is **raw-output recovery**, not a whole new optimization architecture.

---

## What UKit already has that overlaps RTK

| RTK pattern | UKit current source evidence | Status in UKit | Recommendation |
| --- | --- | --- | --- |
| Per-command output compaction | `src/core/output/index.js` has `OUTPUT_PROFILES` for search, paths, package-install, test-runner, git, docker-logs | **Already has** | Do not re-invent filter categories |
| Anchor-preserving compression | `compressToolOutput()` keeps anchor lines and has fallback `anchor-first` / `forced-anchors` modes | **Already has** | Keep; extend only for recovery |
| Output history / savings tracking | `summarizeOutputHistory()` + `src/core/status.js` report output savings by profile | **Already has** | Extend status instead of adding a new `gain`-style user lane |
| Prompt-cache reuse for repeated command outputs | `captureCompressedToolOutput()` reuses prompt cache entries of kind `tool-output` | **Already has** | Reuse this mechanism; do not add another cache layer |
| Recent output injected into routing memory | `templates/.claude/ukit/index/route-task.mjs` reads `ukit/storage/cache/output-history.json` and emits `recent-output:` | **Already has** | Feed richer metadata into this lane; do not create a second “recent command” system |
| Hook-based output interception | Claude has `PostToolUse -> compress-output.sh` in `templates/.claude/settings.json` | **Partial** | Extend the existing Claude lane first; do not over-promise parity via forced rewrites elsewhere |
| Runtime config for token pipeline | `src/core/runtimeConfig.js` + `templates/ukit/storage/config.json` | **Already has** | Put new toggles here; do not add a separate config file unless truly needed |
| Runtime health/observability | `src/cli/commands/status.js`, `src/core/status.js`, `src/cli/commands/doctor.js` | **Already has** | Extend these surfaces instead of adding new end-user analytics commands |

---

## What RTK has that UKit does not really have yet

### 1) Raw output recovery / tee preservation

Current UKit behavior:
- stores compressed summary in `output-history.json`
- stores cached summary in `prompt-cache.json`
- does **not** keep a first-class raw log artifact path for later inspection

Implication:
- once output is compacted, UKit may need to rerun the command to recover omitted detail
- that is exactly the gap RTK's tee recovery helps solve

### 2) Shared single source of truth for rewrite/filter behavior across all runtime surfaces

Current UKit behavior:
- source logic exists in `src/core/output/index.js`
- installed Claude runtime logic exists again in `templates/.claude/ukit/runtime/output-compression.mjs`

Implication:
- output-compression behavior already has **duplication inside UKit itself**
- if v1.1.4 adds recovery/overrides naively, the duplication gets worse

### 3) Maintainer override lane for filter rules

Current UKit behavior:
- command profiles are hardcoded
- runtime config only exposes broad booleans (`inputCompression`, `outputCompression`, `promptCache`)

Implication:
- repo-specific noise tuning is not first-class yet

### 4) Explicit bypass rules for unsafe-to-compact commands

Current UKit behavior:
- compaction is command-profile aware
- but there is no clear config-level `never compact these commands` policy

Implication:
- quality-risky edge cases are handled heuristically, not policy-first

---

## Duplication risk already present in UKit

This is the most important part for avoiding repeated work.

## Duplication hotspot A — source logic vs installed Claude runtime logic

Two places currently implement very similar output-compression behavior:
- `src/core/output/index.js`
- `templates/.claude/ukit/runtime/output-compression.mjs`

If you add:
- tee recovery
- custom profile config
- bypass rules
- richer metrics

in both places independently, you will create the exact maintenance pain you want to avoid.

### Practical rule

For any v1.1.4 work in this area:

- first define **one shared data model** for output entries and recovery metadata
- then update source + installed runtime in the smallest possible coordinated change
- avoid making profile heuristics diverge between the two files

## Duplication hotspot B — “analytics” already partially exists as `status`

UKit already has output-compression observability in `status`.
So adding a brand-new user-facing command similar to RTK's `gain` / `discover` would likely duplicate existing value.

### Practical rule

Prefer:
- extend `ukit status`
- maybe extend maintainer docs

Avoid:
- shipping a second analytics surface just because RTK has one

## Duplication hotspot C — route recent-output already exists

UKit route memory already consumes recent compressed output.
So if raw-output recovery is added, it should **extend the same lane**.

### Practical rule

Prefer:
- attach optional `rawPath` / `recoveryHint` metadata to output-history entries
- allow route/context helpers to reuse it

Avoid:
- inventing a separate “recent command artifact store” disconnected from `output-history.json`

---

## Minimal v1.1.4 slice that avoids duplication

## Recommendation: ship only “recovery-safe output compaction”

That means:

1. keep existing compression heuristics
2. add raw-output preservation for risky cases
3. expose minimal metadata through the same runtime surfaces
4. do **not** add a brand-new proxy layer, analytics product, or multi-agent rewrite engine

### Why this is the right minimum slice

Because it reuses what UKit already has:
- `output-history.json`
- prompt cache
- compact history
- compact pressure
- route recent-output snapshot
- `ukit status`
- `ukit doctor`

And it only adds the missing safety net.

---

## Proposed implementation shape in the current source code

## Step 1 — extend runtime paths, not product surface

Add a tee/recovery cache directory under the existing runtime tree.

Suggested addition:
- `ukit/storage/cache/tee/`

Likely files to touch:
- `src/core/runtimePaths.js`
- `templates/.claude/ukit/runtime/token-utils.mjs`
- maybe install/runtime README docs if needed

### Why this is better than a new top-level concept

Because UKit already treats `ukit/storage/cache/` as the local runtime cache layer.
This keeps the feature invisible to end users and consistent with current architecture.

## Step 2 — extend the output-history entry schema

Current entry fields already include:
- `command`
- `profile`
- `summary`
- `tokensBefore`
- `tokensAfter`
- `savedTokens`
- `timestamp`

Suggested optional new fields:
- `rawPath`
- `rawSaved` (boolean)
- `rawBytes`
- `recoveryReason` (`failure`, `large-output`, `forced-preserve`)
- `truncated` (boolean)

Likely files to touch:
- `src/core/output/index.js`
- `templates/.claude/ukit/runtime/output-compression.mjs`
- tests covering normalization and history summarization

### Why this avoids duplication

It upgrades the **existing** artifact instead of creating a separate metadata store.

## Step 3 — add tee preservation only for high-value cases

Do **not** save raw output for every command.
That would be exactly the “nhét tất cả vào” trap.

Recommended first policy:
- save raw output when `exitCode != 0`
- or when `tokensBefore` is above a threshold
- or when `savedTokens` is above a threshold and anchors indicate truncation risk

Suggested config defaults:
- `saveOnFailure: true`
- `saveWhenTokensBefore >= 600`
- `saveWhenSavedTokens >= 250`
- `maxEntries: 20`
- `maxBytesPerEntry` guard

### Why narrow policy first

Because most successful short commands do not need recovery.
This keeps disk usage and implementation complexity low.

## Step 4 — surface recovery through the existing summary, not a new command

When raw output is preserved, append one compact line to the summary, for example:
- `- Full output: ukit/storage/cache/tee/2026-04-23T...-vitest.log`

Likely files to touch:
- `src/core/output/index.js`
- `templates/.claude/ukit/runtime/output-compression.mjs`

### Why this matters

The existing route recent-output bridge already reads summary text.
So a compact `Full output:` line automatically piggybacks on existing routing memory without inventing another retrieval system.

## Step 5 — extend status / doctor, do not add RTK-style extra user commands

Suggested additions to `ukit status`:
- tee entries count
- recent preserved raw outputs count
- maybe top profiles that triggered recovery

Suggested additions to `ukit doctor`:
- check `ukit/storage/cache/tee/` exists when feature is enabled

Likely files to touch:
- `src/core/status.js`
- `src/cli/commands/doctor.js`
- related tests

---

## What not to implement in v1.1.4 if you want to stay lean

### Do not implement full RTK-style rewrite parity across all four agents

Why:
- current UKit output interception is strongest in Claude
- Codex/OpenCode/Antigravity have orchestration/config support, but not equivalent hook parity in the current code
- trying to force exact parity now would expand scope massively

### Do not add a separate analytics command family

Why:
- `status` already exposes savings and lane metrics
- a second analytics surface would split attention and duplicate value

### Do not import RTK's DSL idea immediately

RTK's TOML filter DSL is interesting, but in UKit right now it would likely be premature.

Why:
- first prove that recovery-safe compaction is worth it
- only then add maintainer overrides if there is real pressure from repo-specific noise

### Do not create a second config root just for output rules

Why:
- UKit already has `ukit/storage/config.json`
- introducing another config root now increases mental and maintenance overhead

---

## If you later want phase 2, here is the leanest path

Only after tee recovery proves useful:

### Phase 2A — introduce bypass policy

Add optional config keys such as:
- `excludeCommands`
- `preserveRawCommands`
- `disableCompressionForStructuredOutput`

But keep them maintainer-facing and local.

### Phase 2B — extract shared output profile registry

If v1.1.4 touches many profile rules, then it becomes worth creating a shared profile registry module consumed by both:
- `src/core/output/index.js`
- `templates/.claude/ukit/runtime/output-compression.mjs`

That should be done **only if** the heuristic tables start diverging or growing significantly.

### Phase 2C — maintainer override file

Only if needed, add a small project-local override file for compaction rules.
Not before.

---

## Concrete file-first apply plan

### Smallest useful implementation order

1. Runtime path support
   - `src/core/runtimePaths.js`
   - `templates/.claude/ukit/runtime/token-utils.mjs`

2. Core recovery metadata + tee write/prune logic
   - `src/core/output/index.js`
   - tests in `tests/core/outputCompression.test.js`

3. Claude installed runtime parity
   - `templates/.claude/ukit/runtime/output-compression.mjs`
   - `tests/hooks/outputCompressionHook.test.js`

4. Runtime visibility
   - `src/core/status.js`
   - `src/cli/commands/doctor.js`
   - `tests/cli/statusCommand.test.js`
   - `tests/cli/doctorCommand.test.js`

5. Optional route awareness
   - `templates/.claude/ukit/index/route-task.mjs`
   - only if you want route memory to expose raw recovery hints better than the summary line already does

---

## Final decision rule

Before adding anything RTK-inspired to UKit, ask:

1. Is this already present under another UKit mechanism?
2. Can it extend `output-history`, `status`, `route recent-output`, or runtime config instead of creating a new subsystem?
3. Does it preserve the one-command UX (`ukit install`)?
4. Does it improve quality first, not just token savings?

If the answer is “yes”, it is probably a good UKit feature.
If it needs a new command family, a second analytics product, or hook parity across every agent immediately, it is probably too much for v1.1.4.

---

## Recommendation in one sentence

**For UKit v1.1.4, do not import RTK wholesale; just add raw-output recovery to the output-compression system UKit already has, and wire it through the same runtime artifacts you already maintain.**

## Sources consulted

### RTK official sources
- https://github.com/rtk-ai/rtk
- https://github.com/rtk-ai/rtk/blob/master/README.md
- https://github.com/rtk-ai/rtk/blob/master/CHANGELOG.md
- https://github.com/rtk-ai/rtk/releases

### UKit local source evidence
- `src/core/output/index.js`
- `src/core/runtimePaths.js`
- `src/core/runtimeConfig.js`
- `src/core/status.js`
- `src/cli/commands/doctor.js`
- `templates/.claude/settings.json`
- `templates/.claude/ukit/runtime/output-compression.mjs`
- `templates/.claude/ukit/index/route-task.mjs`
- `manifests/platform.full.yaml`
- `tests/core/outputCompression.test.js`
- `tests/hooks/outputCompressionHook.test.js`
- `tests/cli/statusCommand.test.js`
- `tests/cli/doctorCommand.test.js`
