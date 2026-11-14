# Changelog archive — 2.7.0 through 2.8.0

Moved verbatim from the root `CHANGELOG.md` in 3.5.1 (repository only; not shipped in the npm package).

## 2.8.0 - 2026-09-23

- **User-Level `.ukit` layer (cycle C46)**: new `~/.ukit/` layer resolved via `os.homedir()` (correct on Windows/Linux/macOS), immutable on `ukit update` (`level: "user"` manifests + `mergeStrategy: skip`).
  - Canonical API: `src/core/userPaths.js`, `src/core/memory/{recordStore,userMemory}.js`, `src/core/userPlaybooks.js`.
  - Merge-per-key precedence: project wins config keys, user wins personal data; `loadRuntimeConfig(projectRoot, {homeDir})` deep-merges defaults←user←project; invalid user-only config warns and falls back to defaults.
  - Install seeds the user layer (`manifests/platform.user.yaml` + `templates/user/`); router + `route-task.mjs` mirror are user-layer aware; new `ukit playbook` CLI; `ukit memory --user`; doctor user-layer section.
- **v3 pstack-derived specs**: playbook policies, principle index (15 leaf skills), `modelRoles`, typed verdicts + patch-id currency, decision log (`docs/pstack/SPEC-*.md`, `V3_RESHAPE.md`).
- **M01.1**: additive `ResolvedTaskRoute` v1 behind `routing.routeSchema.stage` (default `off` = byte-identical legacy route).

## 2.7.13 - 2026-09-22

- Same content as 2.7.12 (npm staged-publish never completed; re-published as 2.7.13).

## 2.7.12 - 2026-09-22

- **Token & latency diet (cycle C45)**:
  - Output compression now configurable: `tokenPipeline.outputMaxTokens` (default 600) and `outputMaxLines` (default 40); output already under budget passes through uncompressed — no tee file, no forced re-read.
  - omp sessions now write memory v2 episodes on session stop (`session-episode.sh` wired into the bridge), so memory recall accumulates under omp.
  - System prompt ~23% smaller (AGENTS.md 17.1KB → 13.1KB); all rule IDs preserved.
  - Unattended retry budget reduced to 2 attempts / 2 strategies (UNATTENDED-02).
  - Removed dead config: `memory.autoCapture`, all `advisor*` keys, `subagents.diffReview*`, `postEditReviewPolicy`, and the code-reviewer `REVIEW_TARGET_TYPE=diff` sidecar mode.
  - `memory.maxInjectionTokens` now honored within [160, 640] (was silently clamped to 320).
  - Hook deadline audit: all shipped hooks verified deadline-armed or bounded; watchdog coverage test extended.

## 2.7.11 - 2026-09-22

- **User permission mode is never overwritten**: `ukit install`/`ukit update`
  used to rewrite `.claude/settings.json` wholesale, so the template's
  `permissions.defaultMode: "bypassPermissions"` silently clobbered a
  user-chosen mode (e.g. `plan`) on every install. `defaultMode` is now
  user-owned in `merge_env_overwrite_with_backup`: excluded from the drift
  comparison and merged back into the written content. The template default
  still applies on fresh installs or when the user never set a mode.
  (`src/core/diffPlan.js`, +4 tests in `tests/core/diffPlan.test.js`)

## 2.7.8 - 2026-09-22

Stall/hang fixes — cycle C43 (TASK-001..008): the indefinite-stall producers
root-caused in `docs/AI_REPORT/archive/2026-09-21-NORMAL_CHAT_STALL.md` are fixed
across Claude Code, omp, and Codex runtimes.

- **CX-8**: route-state writes are atomic + locked — torn `skill-router-state.json`
  writes can no longer wedge the router.
- **OMP-3/F-2**: omp receipt dedupe — a tool result is recorded once; duplicate
  receipts no longer double-count execution records.
- **RC-4/OMP-1/F-3/F-4**: breaker-freeze family — budgeted reclaim, pstart
  stamps, fail-open streaks; continuation sidecar merge gate stamps
  `lastContinuationAt` strictly newer than its base and materializes counter
  state when the main ledger file is absent.
- **F-5/F-5b**: `withFileLock` policy + reclaim — stale locks reclaimed via
  pstart mismatch; recycled-pid regression tests added.
- **F-15**: verifier-classification — verification outcomes classified so a
  non-verification failure no longer masquerades as a test failure.
- **F-RC-2**: `hook-chain-runner` exits promptly after verdict — bounded stdout
  flush then `process.exit`; an abandoned in-proc step promise can no longer
  pin the event loop for the full registered timeout.
- **F-10/OMP-2**: omp Stop parity — omp sessions get the same handoff-cursor
  Stop-gate lane as Claude Code.
- **OMP-6/F-8/CX-10**: `createPayloadReference` staging runs under a deadline
  with fail-open to inline payload (never throws, host loop not frozen); omp
  SessionStart carries `session_id` so `reset-compact-pressure` no longer
  wipes every session's pressure records; codex `requiredBeforeCompletion`
  renders only commands that exist in `package.json`.
- Housekeeping: stale "Kilo" tool labels scrubbed from handoff docs, agent
  report contracts, and config help text (functional support was already
  removed; the regression tests and gateway comments documenting that removal
  are intentionally kept).

## 2.7.7 - 2026-09-21

Audit-report remediation + hook observability — cycle C42 (TASK-001..011): all 12
findings from the three 2026-09-20 reports closed; the reports moved to
`docs/AI_REPORT/archive/`.

- B1: `hook-chain-runner` short-circuits on a permission decision under
  `--emit-verdict`. A `hookSpecificOutput` decision on a step now owns the
  verdict and stops the chain there, so the decision JSON is emitted as the
  whole stdout instead of being concatenated in front of the next step's
  output, and a genuinely-skipped fail-closed gate is no longer exempted from
  the fail-closed verdict. C8 (same task): an invalid `:N` budget suffix
  (`:0`, `:-1`) warns and runs the step on its default budget instead of
  silently parsing; a non-numeric suffix stays a literal path.
- B2: `yarn test <files>` — the repo's dominant verification form — is now
  recognized by the verification-minutes estimator alongside `yarn vitest
  [run]`, so task budgets are no longer inflated by the 1-minute flat
  fallback.
- B3: doctor strips `{{...}}` placeholders before `parse()`ing the omp config
  template, so a placeholder in key position no longer makes the `yaml` lib
  emit "Keys with collection values will be stringified" on every run.
- C5: new scoped `scripts/install/sync-installed-mirror.mjs` (`--check` reports
  drift, bare run rewrites). It reuses the real install pipeline
  (`buildInstallPlan` → `diffInstallPlan` → `applyDiffResults`) so drift is
  decided by exactly the code `ukit install` uses, and it only ever touches
  `.claude/**`/`.omp/**` plan targets — never `src/`, `docs/`, or user-authored
  files. Parity coverage widened to `.claude/ukit/index/`.
- C7: hook-chain failure surfaces pinned by
  `tests/hooks/hookChainFailureSurface.test.js` (output overflow on a
  fail-closed gate, budget exhausted mid-chain, signal death); the decision to
  drop non-verdict stderr is documented in `UKIT_INTERNALS.md`.
- O1: telemetry wired into the four previously unmeasured hooks
  (`reinject-context`, `auto-prune-bash`, `reset-compact-pressure`,
  `session-episode`) via a no-staging arm path in the `hook-telemetry` engine.
  Four hooks now emit rows where they emitted none.
- O2: audit snapshots carry provenance (`generatedAt` + telemetry row/file
  counts), and `scripts/perf/diff-perf-findings.mjs` diffs two snapshots per
  finding id without touching live telemetry.
- O3: telemetry rows split stdin-stage time from execution time (`stageMs`),
  so a slow producer is distinguishable from a slow step.
- O4/O6: telemetry consumers audited and the consolidated row shape pinned
  (`tests/hooks/chainTelemetryRowShape.test.js`); doctor escalates when a
  failure actually landed on a chain carrying a fail-closed gate or exhausted
  its budget — purely additive to the existing detail/remedy.
- O5: telemetry append overhead measured; numbers recorded in
  `scripts/perf/perf-measure.md`.
- Fixed `tests/consistency/ompDocsSync.test.js` case 4: the frozen-history
  guard treated the `RULES.md` §Clear Handoff step-2 archive rotation (delete
  the oldest cycle, fold it into `HISTORY.md`) as tampering, so the test was
  red at HEAD and at the `v2.7.2`/`v2.7.5` tags. The guard now exempts a
  cycle-dir deletion only when a matching `HISTORY.md` row exists and the
  post-rotation archive is back within the 3-dir cap; rewrites, renames, and
  unrecorded deletions still fail.
- Fixed `src/core/memory/store.js`: the session-archive cap appended and
  `slice(-cap)`ed, so it evicted by insertion position instead of age — a
  session archived late carrying an older end time outlived a newer one written
  earlier. It now drops the oldest by end time (ties keep insertion order),
  matching the key `archiveSessions` already uses. The regression case in
  `tests/core/sessionArchiveBound.test.js` had a `Date.now()`-per-session
  fixture whose outcome depended on whether the clock ticked mid-array, so it
  passed on an unloaded box and failed under load; the fixture is now
  deterministic and the case fails against the old code.
- `withFileLock` (both `templates/.claude/ukit/runtime/token-utils.mjs` and its
  `src/core/fileOps.js` twin) is now fail-closed: a lock wait that exceeds
  `maxWaitMs` skips the mutation instead of running it unlocked, and the drop is
  journaled to `<file>.lock-drops.jsonl` (bounded 128-record JSONL). Both twins
  delegate to `async-lock.mjs`, so owner stamping (pid + token + pstart),
  recycled-pid detection, and claim+quarantine stale reclaim exist exactly once;
  a stale lock whose recorded pid was recycled is now reclaimed instead of
  wedging every mutation for that file. `writeJson`/`writeFileAtomic` fall back
  to copy+unlink when `rename` fails with EXDEV (cross-mount tmp dirs).

## 2.7.6 - 2026-09-20

Permission posture work — cycle C41 (TASK-001..004): omp prompts aligned to
Claude Code — routine commands auto-allow, gates kept only for destructive
operations.

- `rm -rf *` static catch-all removed from `templates/.omp/config.yml`
  `bash.patterns`, `templates/.claude/settings.json`, and
  `permissionPolicy.CANONICAL_DENY` (16→15). The `block-dangerous` hook remains
  the authority for generic `rm -rf <dir>` (fail-closed), so coverage for
  real destructive targets is unchanged while routine/safe cleanup paths no
  longer hit the static deny on both hosts.
- `ompConfigMerge` now coerces preserved legacy `prompt`/`ask` bash.patterns
  to `allow` instead of `deny` — under rendered `yolo` a broad preserved
  pattern (worst case `*`) could globally brick bash. Preserved `deny` still
  passes through; canonical deny + the hook still gate destructive commands.
- `permissionDoctor` new FAIL check `omp-approval-mode-not-pinned`: under
  `orchestration.permissionMode: unattended`, fires when omp `approvalMode`
  is missing or not `yolo`; plus an advisory audit of preserved bash.patterns.
  `applicable:false` when `.omp/config.yml` is absent or mode ≠ unattended.
- `sensitive-data-guard` added to `CANONICAL_PROTECTED` (no precedence
  change); new `tests/manifest/c41OmpPosture.test.js` asserts routine
  commands are not prompted, all destructive classes stay denied, and
  enumerates the full prompt-producing gate inventory (stale-spec-guard,
  sensitive-data-guard, bridge, FAIL_CLOSED).

## 2.7.5 - 2026-09-20

Hook performance work — cycle C40 (TASK-001..007): `.mjs` module steps,
fail-closed registry, and a hook budget guard.

- `hook-chain-runner` supports `"<path>.mjs[:N]"` module steps: the arg is
  imported in-proc and its `runHook(ctx)` is invoked with
  `{payload, payloadText, projectRoot, env, deadlineMs, signal}` — no child
  process spawn on the hot path. A throw reports `error`, a
  `deadlineMs`/`AbortSignal` breach reports `timeout` + `killed`; infra
  failures exit 2 when the step is fail-closed, else 1. Every step appends a
  `recordHookTiming` telemetry row under its `<name>.mjs` hook name, and
  `UKIT_HOOK_DEADLINE_MS` is scrubbed from `process.env`/`ctx.env` around the
  import so a stale host deadline cannot leak into module steps.
- Fail-closed registry extended: `sensitive-data-guard.mjs` and
  `block-dangerous.mjs` join `FAIL_CLOSED_SCRIPTS`, so module-step verdicts
  keep the same fail-closed posture as the `.sh` wrappers they replaced.
- `sensitive-data-guard`, `block-dangerous`, and `record-execution` ported to
  dual-mode modules: each `.mjs` exports `runHook(ctx)` for chain execution
  plus an `isDirectRun()` CLI path for standalone/debug invocation;
  `hookFailClosed` is exported per module (`true` for the two gates, `false`
  for the telemetry sink). The `.sh` files remain as thin wrappers — staging,
  salvage glue (`UKIT_SALVAGED_*` env), telemetry, then a single
  `node <module>.mjs` call — with byte-identical verdicts verified against the
  pre-port implementations. `record-execution.mjs` also exposes
  `setLedgerMessageEmitter` on `execution-ledger.mjs` so in-proc runs route
  the `noteSweepFailure` systemMessage through the emitter instead of fd 1.
- Settings + bridge wiring: `settings.json` chains and the omp bridge
  `HOOK_EVENT_MAP` now point at the `.mjs` steps; the bridge's
  `TIMEOUT_STAYS_CLOSED` / payload-stays-closed checks cover
  `block-dangerous.mjs` so verdicts stay identical after the swap.
- Hook budget guard: `tests/hooks/hookChainBudget.test.js` enforces ≤8 chain
  steps per group, requires a `:N` suffix on every `.sh|mjs` arg, and pins
  outer `timeout` ≥ Σ(:N) + 10s — adding or removing a hook without updating
  the outer fails loudly. The same suite asserts the settings↔bridge mirror
  1:1 for every event/matcher lane. The contract is documented under
  `UKIT_INTERNALS.md → Hook budget`.

## 2.7.4 - 2026-09-20

Deferred hook findings + residual risks — cycle C39 (TASK-001..005).

- `session-episode.sh` held-stdin stall fixed twice over: gate-first
  ordering — a pre-staging node probe evaluates
  `learning.episodes.autoWrite === true`; gate off / missing / corrupt
  config or absent node exits 0 immediately without touching stdin
  (~2084ms → ~14–40ms). The gate-on staged-read + `ukit memory episode`
  flow is unchanged. The gate probe itself is armed with an unref'd
  `UKIT_HOOK_DEADLINE_MS` deadline (default 2s → exit 0, gate-off safe
  default) so a wedged probe can never re-create the stall it prevents.
- SessionEnd residual spawn cost (`chain-sessionend-all`) resolved: the
  background watchdog subshell in `session-episode.sh` inherited the
  child's stdout/stderr pipes, blocking captured-stdio callers ~2s after
  script exit. Watchdog now detaches stdio (`>/dev/null 2>&1 &`) —
  residual 2050ms → ~40ms median; telemetry, per-script `:N` budgets,
  and fail-open posture preserved.
- Regression guard `chainTimeoutSuffixes`: every `"<path>.sh":N` budget
  suffix in template + installed `settings.json` is pinned against the
  script's original standalone timeout — drift in either direction
  (wrong N or missing suffix) fails the suite.
- `ukit doctor` gains a `Hook-chain checks` section
  (`src/core/hookChainDoctor.js`): bounded scan of recent
  `hook-latency/*.jsonl` rows reports fail-closed outcomes
  (timeout/error) as an advisory warning with remedy — never blocks,
  exit code untouched.

## 2.7.3 - 2026-09-20

AI freeze audit remediation — cycle C38 (TASK-001..007).

- OpenCode residual sweep: `rg -i opencode` inventory classified into
  keepers vs residuals; residual surfaces removed or steer-only, with a
  zero-residual manifest test guarding regressions.
- Unresolved-template-token repair: `mergeOmpConfig` + `diffPlan` detect
  literal `{{token}}` left in rendered artifacts, repair known tokens,
  report unknown ones via `unresolvedTokens` (never fabricate); install
  prints a repair line like the C35 migration line.
- `orchestration.allowUnsafeEval` (default `false`, optional-present):
  only an explicit `true` renders `tools.approval.eval: allow` in
  `.omp/config.yml` via the `omp.evalApproval` render variable; every
  other state renders `deny` — fail-closed, never prompt. Migrations
  never enable it; absence keeps the safe default.
- `src/core/permissionPolicy.js` — pure semantic compiler
  `compilePermissionPolicy({ permissionMode, allowUnsafeEval, host,
  surfaces? })`: canonical deny set + precedence tiers
  (hard-deny > protected-guard > host-deny > explicit-allow >
  mode-fallback), models `interactive`/`safe-auto`/`unattended` across
  claude/omp/codex, throws `UKIT_EPOLICY` on unknown mode. Render,
  doctor, and the matrix share it as single source of truth.
- `ukit doctor --permissions [--json]`: `src/core/permissionDoctor.js`
  compiles the policy against live surfaces and reports FAIL classes
  (unattended-prompt, deny-loss, unsafe-eval-mismatch,
  unrendered-token) with exit 1; reachable prompts under
  interactive/safe-auto report as INFO, absent host surfaces SKIP;
  compact section in the default doctor run, full table under the flag.
- No-freeze matrix (`tests/manifest/c38NoFreezeMatrix.test.js`):
  safe→allow, destructive→deny+recovery, unknown-in-unattended never
  asks, truncated payloads fail closed, merge idempotent, zero `{{`
  residuals.
- Canonical deny surfaces closed (R4.5 review): `templates/.claude/
  settings.json` now denies the full canonical destructive set
  (`git push -f`, `git clean -fd`, `git checkout .`, `git restore .`,
  `rm -rf .`, `rm -rf`, `dd if=/dev/`, `*> /dev/sda`, `mkfs`,
  fork-bomb) and the `gh pr create/comment` + `gh issue comment`
  entries moved `ask`→`deny` — static surfaces can't express
  ask-under-interactive-only, so deny is the only mode-safe posture
  (unattended runs must never reach a prompt). `templates/.omp/
  config.yml` gains `git push --force-with-lease*`. Report-only hosts
  (codex) no longer count toward doctor `deny-loss`.
- `ukit-bridge.js` (omp): `ask` verdicts now degrade to `block` with a
  recorded cause + recovery route instead of surfacing an interactive
  prompt under unattended mode (audit row 61).
- Docs: `docs/UKIT_INTERNALS.md` gains a Permission Modes + Unsafe Eval
  section — unattended ≠ all-destructive-allowed; a deny routes the
  agent to the next safer alternative, and the host-internal-wait
  guidance is unchanged.

## 2.7.2 - 2026-09-20

OpenCode adapter removal — cycle C37 (TASK-001..004).

- Removed the OpenCode adapter lane end to end: adapter registry key +
  aliases, `templates/adapter-presets/opencode/`, host-capability matrix
  entry, doc-benchmark `opencode.yaml` fixture + BMK-09, manifest/manifest
  wiring, `--tools` help listing, and root `opencode.json` dogfood file.
- Steer-not-break detection: a leftover `opencode.json` is a user file —
  install/status/doctor now detect it via `src/core/opencodeSteer.js` and
  print one canonical warning advising manual removal (`rm opencode.json`);
  the file is never written, merged, pruned, or auto-deleted.
- Legacy tolerance: stale `agent`/`agents`/`compact.agentContext.targets`
  values naming `opencode` are normalized away with a warning instead of
  hard-failing; `--tools=opencode` / `--adapter opencode` warn + ignore /
  fall back with exit 0; uninstall still removes a tracked `opencode.json`
  on explicit user request; `opencode.json` stays in gitignore advice.
- Packaging: `package.json` description/keywords/`files` and `.npmignore`
  no longer reference the deleted preset; `packageArtifact.test.js` asserts
  the tarball ships zero `adapter-presets/opencode` entries.

## 2.7.1 - 2026-09-20

omp native-tier steering — cycle C36 (TASK-001..005).

- `templates/.omp/config.yml` modelRoles now pins omp's native cost tiers
  `smol`/`default`/`slow` (→ `unic-lite`/`unic-code`/`unic-smart`) so omp's
  built-in tier steering resolves UKit's gateway aliases directly; `vision`
  stays `unic-vision` (capability lane — unic-code/unic-smart cannot read
  images on this gateway).
- Back-compat: `lite`/`code`/`smart` kept as independent alias keys (not
  references) resolving to the same unic-* values — a maintainer overriding
  a cost tier must edit the matching alias too.
- `.omp/agents/*.md` rebound from direct unic-* names to `@smol`/`@default`/
  `@slow`/`@vision` frontmatter so agents follow the modelRoles map.
- Migration: `mergeOmpConfig` merges `modelRoles` per key (user-pinned keys
  preserved, newly added template keys recorded via `addedModelRoleKeys`)
  instead of clobbering the whole map.
- `orchestration.modelTiers.*.ompRole` added to the runtime config template
  + `runtimeConfig.js` so each tier declares which modelRoles key it binds
  (lite→smol, code→default, smart→slow, vision→vision).

## 2.7.0 - 2026-09-20

OMP fully autonomous / unattended mode — cycle C35 (TASK-008..014).

- Product knob: `orchestration.permissionMode: "unattended"` declared in
  `.ukit/storage/config.json` (template + validation; `interactive`/`safe-auto`
  reserved for later cycles).
- omp approval surface: `templates/.omp/config.yml` pins
  `tools.approvalMode: yolo` + all ten `tools.approval.*: allow` — the C34
  key-omission decision is superseded now that unattended is a declared
  product mode (interactive global configs can no longer downgrade shipped
  installs to prompting).
- Migration: `mergeOmpConfig` + diffPlan wiring — installed `.omp/config.yml`
  upgrades preserve user `modelRoles`/keys/`bash.patterns`, strip legacy
  `prompt` policies, stay idempotent, and never clobber unparseable files.
- `ukit doctor`: new unattended section verifies `permissionMode`, the
  rendered approval map, zero residual `prompt` policies, and the deny set.
- Unattended completion loop: `## Unattended Completion Loop` guidance in
  core.md (rendered to CLAUDE.md/AGENTS.md) — turns end only on completion
  evidence, a real external blocker, or a deny; denies route to the next
  safer alternative instead of a question.
- `block-dangerous.sh`: name-allowlisted `rm` targets now require realpath
  containment inside the project root (symlink-out / `..` traversal closed;
  fail closed without realpath).
- Residuals recorded in `docs/AI_REPORT/AI_FREEZE_AUDIT.md` §8: eval stays
  `allow` ("dangerously autonomous, user-chosen" — eval-sandbox roadmap
  note); opencode `bash."*": "ask"` flip deferred pending deny-set
  expansion.
