# PLAN — Cycle 8: omp (Oh My Pi) adapter + Antigravity removal

- Cycle: `C8`
- Date: 2026-08-21
- Base branch: `main`
- Planner: claude-opus-5

---

## §1 Intent

**Problem.** UKit ships adapters for Claude Code, OpenAI Codex, OpenCode and Antigravity. Two
things are wrong with that set today:

1. There is no adapter for **omp** (`@oh-my-pi/pi-coding-agent`, binary `omp`), even though omp
   already reads most of UKit's Claude-Code assets unchanged. The parts it does *not* read are
   exactly the parts that carry UKit's quality guarantees — agents, hooks, root `CLAUDE.md`, model
   tiers. Running UKit on omp today therefore silently degrades: no vision gate, no protect-files,
   no model-tier contract, no `/ukit:*` agent delegation.
2. **Antigravity** is dead weight. It costs 5 manifest items, an adapter registration, two template
   files, and assertions across 8 test files, and the user has explicitly authorised its removal.

**Success looks like.**

- `ukit install --tools=omp` produces a `.omp/` workspace where the six UKit agents, the `/ukit:*`
  commands, the hook gates, the model tiers and the vision lane all behave the same as on Claude Code.
- `/ukit:handoff-fullstack` and its five siblings produce the *same output quality* on omp as on
  Claude Code, because the agent names, the tier split and the delegation semantics are preserved
  across both runtimes.
- **The auto-compact parity contract is implemented on omp; runtime parity stays unverified until the
  post-cycle smoke test.** The bridge maps the full compaction lane, `reinject-context.sh` runs on the
  way in, the `session_start` resume path restores the handoff cycle on the way out, compact pressure
  stays internal orchestration that is never surfaced to the end user, and the pipeline never pauses
  mid-cycle to ask a human for `/compact`. What this cycle **cannot** establish is that omp emits the
  events the contract binds to — omp is not installed here (Known gaps), so every omp-side assertion
  is static or synthetic. A green suite therefore means "the bridge handles the event correctly", not
  "the event arrives". The `TODO(verify)` items in D11 and D13, resolved by TASK-008's manual smoke
  test on a real omp session, are what convert this into observed parity.
- `ukit install`, `ukit uninstall`, `ukit status` and `ukit doctor` no longer know about Antigravity
  as a supported adapter, while still cleaning up `.antigravity/` left behind by older installs.
- `yarn test` is green.

---

## §2 Scope

### In scope

**Component A — omp adapter (full parity)**

- `templates/.omp/AGENTS.md` — thin `@../AGENTS.md` import (native, priority 100).
- `templates/.omp/RULES.md` — sticky always-apply hard rules.
- `templates/.omp/config.yml` — `modelRoles` (3 tiers + vision), `tools.approvalMode`,
  `tools.approval.<tool>` (including `eval`), `bash.patterns`, `memory.backend: off`
  (see D12), and the auto-compact-window equivalent (see D13).
- `templates/.omp/agents/*.md` — all **six** agents ported with a written differential analysis.
- `templates/.omp/hooks/pre/ukit-bridge.js` — event/tool bridge that executes the existing
  `.claude/hooks/*.sh` scripts. One source of truth, two runtimes.
- `templates/.omp/README.md`.
- Manifest items in `manifests/platform.full.yaml` (one explicit item per file —
  `autoDiscoverTemplates: false`).
- `omp` in `src/cli/adapters.js` (`OPTIONAL_ADAPTERS`, `TOOL_ALIASES`, `TOOLS_FLAG_HELP`) and in
  `OPTIONAL_ADAPTER_ITEM_IDS` in `src/manifest/selectItems.js`.
- omp lifecycle wiring: gitignore, uninstall, status, TCC-protected prefixes, `VALID_AGENTS`,
  route catalog.
- Cross-runtime phrasing in `templates/.claude/commands/ukit/*.md`.
- Tests for all of the above.

**Component C — auto-compact parity on omp** *(amendment, folded in after the first draft)*

- The bridge (`templates/.omp/hooks/pre/ukit-bridge.js`) must carry the **compaction lane**, not just
  the tool lane: `session.compacting` → `reinject-context.sh`, and `session_start` →
  `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `handoff-resume.sh`. Without `session_start`,
  a compacted mid-cycle handoff run silently loses its `RUN.md` cursor — the exact failure this
  pipeline exists to prevent (see D11).
- `templates/.omp/config.yml` gets omp's auto-compact-window equivalent (see D13) and
  `memory.backend: off` (see D12).
- A **fourth `omp` target** under `compact.agentContext.targets` in `src/core/runtimeConfig.js`
  defaults and in both `config.json` copies (`.ukit/storage/config.json`,
  `templates/ukit/storage/config.json`), with `mode: "precompact-reinject"` (see D14), plus the
  matching **Vietnamese** `_help.compact.agentContext.targets.omp` documentation block — that
  `_help` tree documents every key and `tests/consistency/configDocsSync.test.js` guards it.

**Component B — Antigravity removal**

- Remove the adapter registration, the 5 manifest items, `templates/adapter-presets/antigravity/`,
  the empty `templates/.antigravity/`, the `--tools` alias and help token, the `ukit status`
  adapter check, and every Antigravity assertion in the test suite.
- **Retain a removal-only legacy path** (see §3, Decision D5) so repos that already installed
  Antigravity are cleaned rather than orphaned.
- Update user-facing docs and package metadata.

### Out of scope — do not touch

- **Historical records must not be rewritten**: `docs/AI_HANDOFF/archive/**`, `docs/RELEASE_*.md`,
  `docs/research/**` (existing files — adding one *new* research file is allowed and is part of
  TASK-002), `docs/plans/**`, `docs/UKIT_CODEV_PRINCIPLES.md`, `docs/_baseline/test-output.txt`.
  These record what shipped at the time; editing them falsifies history.
- The `.codex/skills` symlink and the whole Codex/OpenCode adapter surface. omp dedups skills by
  `realpath`, so the existing symlink is already safe. Do not touch it.
- Any new omp capability beyond parity with the Claude Code experience (no omp-only features).
- Creating a live repo-root `.omp/` mirror. `.claude/` in this repo is install output, not a tracked
  source tree (only `.claude/commands/ukit/handoff-fullstack.md` is tracked). `.omp/` appears when
  a maintainer runs `ukit install`; no task creates it by hand.

### Same-file constraint (wave safety)

`src/cli/adapters.js`, `src/cli/index.js`, `src/manifest/selectItems.js` and
`manifests/platform.full.yaml` are touched by **both** components. They are therefore assigned
exclusively to TASK-001 in wave 1, and every omp task that needs them (TASK-006, TASK-007) declares
`Dependencies: TASK-001`. No two tasks in the same wave share a file.

**Wave→task map** (derived from each task's `Dependencies`; published here so the constraint above is
checkable from PLAN.md alone rather than only from the nine task files):

| Wave | Tasks | Shared-registry files touched |
|---|---|---|
| 1 | TASK-001, TASK-002, TASK-003, TASK-004, TASK-005 | TASK-001 exclusively owns all four registry files; TASK-002/003/004/005 touch none of them |
| 2 | TASK-006, TASK-007 | both depend on TASK-001; TASK-006 owns `manifests/platform.full.yaml` + `src/cli/adapters.js` + `src/cli/index.js` + `src/manifest/selectItems.js`, TASK-007 owns the lifecycle modules (`ensureGitignore.js`, `uninstall.js`, `status.js`, `applyPlan.js`, `runtimeConfig.js`, `routeCatalog.js`) — disjoint |
| 3 | TASK-008 | none (integration tests only) |
| 4 | TASK-009 | none (docs + `package.json` metadata) |

One file is touched by two tasks in **different** waves: `templates/docs/PROJECT.md` line 40, by
TASK-001 (wave 1, because the §4 file-set assertion needs it) and again by TASK-009 (wave 4, which
verifies rather than re-edits it). Different waves never run concurrently, so this is not a collision;
it is recorded here so neither task treats the other's edit as unexpected.

Verified by pairwise comparison of every same-wave task's `Target Files`: **0 collisions in every
wave**. The Phase 3 I2 conflict check re-derives this from the task files at run time and will
serialize any pair that slipped through, so this table is documentation, not the enforcement point.

---

## §3 Approach

### Decision D1 — bridge, don't fork, the hooks

omp only executes JS/TS factory modules from `<configDir>/hooks/pre/` and `<configDir>/hooks/post/`;
the `hooks` key in `.claude/settings.json` is loaded as opaque data and never executed, and
`.claude/hooks/*.sh` is never run. The **18** shell hooks encode UKit's entire enforcement surface
(protect-files, vision-gate, handoff-model-guard, block-dangerous, verification-guard, …).

> Count verified by `ls -1 templates/.claude/hooks/`: **18 `.sh` scripts + 1 `session-start.md`
> prompt file = 19 entries**. Earlier drafts said "20"; both "20 hooks" and "19 `.sh` scripts" are
> wrong. The executable surface the bridge must reproduce is **18 scripts**.

**Chosen:** a single `templates/.omp/hooks/pre/ukit-bridge.js` that maps omp events to Claude Code
hook events, synthesises the same stdin JSON payload the shell hooks already parse
(`{tool_name, tool_input, session_id, ...}` with `CLAUDE_PROJECT_DIR` in the env), `pi.exec()`s the
existing scripts in the order `settings.json` declares, and translates the result back.

**Rejected:** porting all 18 hooks to JS. That creates a second source of truth for security-critical
logic and guarantees drift — the exact failure mode `tests/consistency/configDocsSync.test.js` exists
to prevent for `.claude` templates.

**Event/hook mapping — right column verified, left column not.** The Claude Code events and their
script lists are read directly from `templates/.claude/settings.json` and are verified. The omp event
names come from omp's published docs and cannot be verified in this repo (omp is not installed), so
treat the left column as a `TODO(verify)` resolved by TASK-008's manual smoke test:

| omp event | Claude Code event | scripts (in declared order) |
|---|---|---|
| `tool_call` | `PreToolUse` | matcher `Read\|Grep\|Glob` → skill-router; `Edit\|Write` → protect-files, stale-spec-guard, pre-edit-backup, skill-router, handoff-model-guard, vision-gate, context-hardcap-gate; `Bash` → verification-guard, auto-allow-bash, skill-router, block-dangerous, handoff-model-guard, context-hardcap-gate |
| `tool_result` | `PostToolUse` | `Edit\|Write` → post-edit-verify; `Bash` → compress-output |
| `turn_start` | `UserPromptSubmit` | skill-router, vision-router, context-window-guard |
| `session.compacting` | `PreCompact` | reinject-context |
| `session_start` | `SessionStart` | auto-prune-bash, reset-compact-pressure, handoff-resume |

### Decision D2 — tool-name mapping must include `ast_edit` and `eval`

omp's write surface is `edit`, `write` **and `ast_edit`**. Mapping only `edit`/`write` silently
bypasses the vision gate and protect-files for every `ast_edit` call. Separately, omp's `eval` tool
can spawn a shell and is **not** covered by `bash.patterns`.

**Chosen mapping** (the bridge's single source of truth):

| omp tool | synthesised `tool_name` | why |
|---|---|---|
| `read` | `Read` | |
| `grep` | `Grep` | |
| `glob` | `Glob` | |
| `edit` | `Edit` | |
| `write` | `Write` | |
| `ast_edit` | `Edit` | **trap 1** — must hit the same `Edit\|Write` gates |
| `bash` | `Bash` | |
| `eval` | `Bash` | shell-capable, so it must pass block-dangerous + verification-guard |

`eval` additionally gets `tools.approval.eval: prompt` in `config.yml`, because `bash.patterns` does
not cover it. Belt and braces: the bridge gates it, and approval mode gates it.

### Decision D3 — per-hook fail direction, not a blanket rule

Claude Code semantics: exit 2 = block (stderr is the reason), other non-zero = non-blocking error.
omp semantics: a thrown `tool_call` handler fails **closed**. Blindly adopting either is wrong —
`vision-gate.sh` documents that it fails CLOSED, `vision-router.sh` documents that it fails OPEN.

**Chosen:** the bridge carries an explicit classification table.

- exit `0` → allow.
- exit `2` → block, `reason` = stderr.
- other non-zero / timeout / bridge-internal throw →
  - **gate class** (`protect-files`, `stale-spec-guard`, `handoff-model-guard`, `vision-gate`,
    `context-hardcap-gate`, `block-dangerous`, `verification-guard`) → **block** (fail closed);
  - **advisory class** (`skill-router`, `auto-allow-bash`, `pre-edit-backup`, `vision-router`,
    `context-window-guard`, `post-edit-verify`, `compress-output`, `reinject-context`,
    `auto-prune-bash`, `reset-compact-pressure`, `handoff-resume`) → **allow**, log via `pi.logger`.
- First `{block: true}` short-circuits, matching omp's documented `tool_call` behaviour.

### Decision D4 — `.omp/AGENTS.md` must be a thin import

`.omp/AGENTS.md` is a **native** context source (priority 100) and shadows root `AGENTS.md`
(agents-md provider, priority 10) at depth 0. Duplicating content there means root `AGENTS.md`
silently stops being loaded and the two drift.

**Chosen:** `.omp/AGENTS.md` contains a short header plus `@../AGENTS.md`. omp resolves `@` imports
relative to the importing file's own directory, so `../AGENTS.md` from `.omp/` is the project root
file. Max 5 hops, cycles skipped — one hop is well inside budget. A test asserts the file is small
and carries the import rather than the body text.

Root `CLAUDE.md` is unreadable by omp (its claude provider reads only `~/.claude/CLAUDE.md` and
`<cwd>/.claude/CLAUDE.md`, never root `CLAUDE.md`). The always-apply subset of it therefore lives in
`.omp/RULES.md`, which omp re-attaches near the current turn and only reads from native locations.

### Decision D5 — Antigravity: remove the adapter, keep the cleanup

Deleting every trace would orphan `.antigravity/` in repos that already installed it: `ukit install`
would stop pruning it and `ukit uninstall` would leave it behind.

**Chosen — per-file decision table** (this table is the specification TASK-001 implements):

| File | Decision |
|---|---|
| `src/cli/adapters.js` | REMOVE the `antigravity` adapter entry, the two aliases, the help token. Add a dedicated error for `--tools=antigravity` naming the removal. |
| `src/cli/index.js` | REMOVE `antigravity` from the `--tools` help lines. |
| `src/manifest/selectItems.js` | REMOVE the 5 `multi-antigravity-*` ids. |
| `manifests/platform.full.yaml` | REMOVE the 5 items and the `--- Google Antigravity ---` block. |
| `templates/adapter-presets/antigravity/` | DELETE (README.md, rules.md). |
| `templates/.antigravity/` | DELETE **recursively** — it holds an empty `rules/` subdir, so `rmdir` fails. |
| `templates/docs/PROJECT.md` | REMOVE `Antigravity` from the `Shared adapters:` line (line 40) — **in TASK-001, wave 1**, because the §4 file-set assertion is red without it. TASK-009 owns the remaining doc mentions in wave 4; the two `PROJECT.md` copies are not mirror-tested, so the divergence between waves 1 and 4 is legitimate. |
| `src/core/uninstall.js` | **KEEP** `.antigravity/` in the managed roots, `filePaths` and `linkPaths` — legacy cleanup. Add a `legacy: Antigravity adapter removed in v2.2.0` comment. |
| `src/core/applyPlan.js` | **KEEP** `.antigravity/` in `TCC_PROTECTED_PREFIXES` — a stale dir must stay TCC-protected. Comment it. |
| `src/core/ensureGitignore.js`, `templates/.gitignore` | **KEEP** `.antigravity/` — leftovers must stay ignored. Comment it. |
| `src/core/runtimeConfig.js` | **KEEP** `'antigravity'` in `VALID_AGENTS` — existing `config.json` files must not become invalid. Comment it. |
| `src/core/status.js` | REMOVE the `{ label: 'Antigravity', path: '.antigravity/README.md' }` adapter check. **KEEP** the `agentKey === 'antigravity'` label mapping (legacy config). |
| `src/index/routeCatalog.js` | **KEEP** `\.antigravity\/` in the repo-maintenance file regex — a stale `.antigravity/` dir is precisely a "stale workspace" signal. |

Rejected alternative: a one-shot migration that deletes `.antigravity/` on next install. Too
aggressive — the dir may contain user content, and `uninstall.js` already refuses to delete
non-symlink managed dirs for exactly that reason.

### Decision D6 — model tiers as omp `modelRoles`

Frontmatter `model: sonnet|haiku|opus` is meaningless to omp. `config.yml` defines four roles and
every ported agent references one by `@role` alias:

| role | model | UKit tier | agents |
|---|---|---|---|
| `@lite` | `unic-lite` | lite | ukit-small-task-maintainer |
| `@code` | `unic-code` | code | bug-debugger, feature-implementer |
| `@smart` | `unic-smart` | smart | code-reviewer, handoff-planner |
| `@vision` | `unic-vision` | capability lane, **not** a cost tier | ukit-vision-analyst |

`unic-vision` is a real gateway model name, not an alias, and must never be "fixed" to sonnet/opus.

### Decision D7 — vision gateway detection on omp

`templates/.claude/ukit/index/unic-gateway.mjs` decides `unicMode` purely from
`ANTHROPIC_BASE_URL` (env, project `.claude/settings.json`, home `.claude/settings.json`). omp does
not use that variable at all, so on omp the probe always returns false and the vision lane silently
disables itself.

**Chosen:** add omp-native probes to the existing probe chain rather than forking the module. The
probes are additive and key-scoped, recorded with a distinct `source` value, and only consulted when
the omp runtime is the caller. The existing Claude-Code probe order and the existing regression cases
(Codex `config.toml`, Kilo `secrets.json`, `OPENAI_BASE_URL` must never flip `unicMode`) stay exactly
as they are. Both mirror copies (`templates/.claude/ukit/index/unic-gateway.mjs` and
`.claude/ukit/index/unic-gateway.mjs`) must be updated — `tests/handoff/cycle4/unic-gateway.test.mjs`
asserts they are byte-identical.

**`TODO(verify)` — the omp env-var name is NOT verified.** omp is not installed on this machine and
no omp source or schema is vendored here (see Known gaps). `OMP_BASE_URL` is a *plausible-looking
guess and must not be shipped as though it were confirmed.* TASK-004 writes the probe with an
explicit `TODO(verify)` marker on the env-var name, exactly as D13 requires for the auto-compact
window key. The same discipline applies to the `.omp/config.yml` probe path: if the key that carries
omp's outbound endpoint cannot be confirmed, it is marked, not guessed silently.

**Degrade path — this is what makes an unverified name survivable.** If the env-var name is wrong,
the omp probe contributes no sources, `unicMode` stays `false`, and the vision lane disables itself.
That is a *silent* failure, which is unacceptable for this specific lane — so the degrade must not
rest on the probe alone:

1. **The shipped `config.yml` already carries the UNIC names statically** (D15). So even with a
   completely dead probe, `@vision` still resolves to `unic-vision` on a UNIC gateway, and the vision
   lane still routes correctly. The probe is a *refinement*, not the load-bearing mechanism.
2. **When the probe is inconclusive, `vision-gate.sh` stays closed** rather than opening. No analysis
   receipt is written, so an edit that depends on an unread image is blocked, loudly. Degrades to
   "blocked until a human looks", never to "edit proceeds on a guessed image".
3. A maintainer with omp installed resolves the `TODO(verify)` in the post-cycle manual smoke test
   (TASK-008 Discussion), at which point the probe becomes a real refinement.

**Scope boundary — D7 and D15 govern different things; do not conflate them.** This decision is
about `unic-gateway.mjs`'s **runtime `unicMode` boolean**, whose existing binary semantics
(`unicMode = sources.length > 0`) are preserved unchanged, including every false-positive regression
case above. D15 is about **which model names are written into the shipped `templates/.omp/config.yml`**,
which is a static install-time choice with no probe involved. The "inconclusive resolves to UNIC"
rule belongs to D15's static default only. It must **not** be implemented by flipping
`unic-gateway.mjs`'s default, which would change `unicMode` for every runtime — Claude Code, Codex
and Kilo included — and break the very regression cases this decision promises to keep.

### Decision D8 — `/ukit:*` commands: additive, runtime-neutral phrasing

**Four** of the six commands hard-code Claude-Code phrasing (`call the Agent tool with
subagent_type: "..."`), across 14 sites: `handoff-create.md` (3), `handoff-fullstack.md` (9),
`handoff-implement.md` (1), `handoff-review.md` (1). `handoff-clear.md` and `handoff-status.md`
contain **zero** `subagent_type:` sites and must be left untouched — editing them would dirty two
mirror pairs for no benefit. On omp the equivalent is the `task` tool with an `agent:` parameter.

**Chosen:** keep the existing Claude Code sentence intact and append a parenthetical omp equivalent,
e.g. `… call the Agent tool with subagent_type: "handoff-planner" (omp: the task tool with agent: "handoff-planner")`.
The ported `.omp/agents/*.md` reuse the **exact same six agent names**, so the command text stays
valid verbatim on both runtimes and the tier contract (lite/code/smart) holds via `modelRoles`.

**Rejected:** rewriting the commands into runtime-agnostic prose. That would degrade the Claude Code
path, which is the primary runtime, and the "MANDATORY, do this before anything else" imperative is
load-bearing — softening it is how the delegation contract gets skipped.

**Mirror constraint (verified):** `tests/consistency/configDocsSync.test.js` asserts every
`templates/.claude/**/*.md` without `{{` is byte-identical to its `.claude/**` copy. Editing the six
command templates therefore requires editing the six active copies too. `.claude/commands/ukit/handoff-fullstack.md`
is additionally tracked by git.

### Decision D9 — no lint/typecheck script exists

`package.json` `scripts` defines: `start`, `doctor`, `diff`, `index:build`, `index:refresh`,
`index:query`, `bug:triage`, `skill:audit`, `test:artifact`, `test:release-core`, `release:verify`,
`test`, `test:watch`. **There is no `lint` and no `typecheck` script**, and no ESLint/TypeScript
config in the repo. §5 therefore carries no lint command — this is an explicit finding, not an
omission. `yarn release:verify` is the closest static gate and is used at the cycle boundary.

`tests/handoff/**` is excluded from vitest (`vitest.config.js`), so those specs run as plain node
scripts: `node tests/handoff/cycle4/unic-gateway.test.mjs`.

### Decision D10 — install only what omp cannot already see; no redundant symlinks

The Codex and Antigravity adapters symlink `.claude/skills` and `.claude/ukit` into their own
discovery roots. omp does not need that: its **claude** provider (priority 80) already reads
`.claude/skills/*/SKILL.md` and `.claude/commands/**/*.md` (namespaced, so `/ukit:handoff-fullstack`
resolves), and `.claude/ukit/index/*.mjs` are plain node scripts invoked by path.

**Chosen:** the omp adapter installs **only** the 11 files omp cannot otherwise see — the three
context/config files, the README, the bridge, and the six agents. No `.omp/skills`, `.omp/commands`
or `.omp/ukit` link.

Rationale: a `.omp/skills` link would be a **native** source (priority 100) competing with the claude
provider (80) for the same capability keys. omp dedups skills by `realpath` so it would in fact
resolve to the same files and be harmless — but it is redundant discovery surface added for no gain,
and redundant surface is where priority/dedup bugs live. `.omp/agents/` is *not* a link for the
opposite reason: omp explicitly skips `.claude/agents/*.md`
(`TASK_AGENT_CONFIG_SOURCE = ".omp"`), and the ported frontmatter differs, so those must be real
files. A test asserts the three link paths are absent so a future "consistency with Codex" edit does
not add them back.

### Decision D11 — the compaction lane is part of the bridge, and `handoff-resume` is load-bearing

Auto-compact on omp is not a separate feature; it is three of the five event rows in D1 that a
tool-only bridge would quietly drop. The compaction lane comprises **six** scripts across two events:

| omp event | Claude Code event | scripts (declared order) | what breaks if it does not fire |
|---|---|---|---|
| `session.compacting` | `PreCompact` | `reinject-context.sh` | the post-compact window loses UKit's routed context, memory and status; the model re-derives them by re-reading docs, i.e. the compact saves nothing |
| `session_start` | `SessionStart` | `auto-prune-bash.sh` | pruned bash transcript noise comes back and re-inflates the fresh window |
| `session_start` | `SessionStart` | `reset-compact-pressure.sh` | `compact-pressure.json` keeps the pre-compact estimate, so the very next turn re-triggers pressure on an already-clean window (compact loop) |
| `session_start` | `SessionStart` | `handoff-resume.sh` | **highest-value failure** — a compacted mid-cycle handoff run loses its `RUN.md` cursor and either restarts the cycle or stalls waiting for a human |

`handoff-resume.sh` is what makes a compacted handoff cycle resumable from `docs/AI_HANDOFF/RUN.md`.
On omp it hangs off `session_start`. The resume script is idempotent (it reads the cursor and
re-prints it; it does not advance state), so firing it on both a cold start and a resume is safe
either way.

**`TODO(verify)` — "omp fires `session_start` on a post-compact continuation" is UNPROVEN.** omp is
not installed here (see Known gaps) and its docs do not state this. §4's post-compact case feeds the
bridge a *synthetic* event, so it goes green whether or not omp really emits one — it proves the
bridge handles the event, not that the event arrives. Do not let that green be read as parity
evidence; TASK-004 must label the case accordingly.

**Degrade path if the premise is false.** Then no post-compact `session_start` arrives, the cursor is
not re-surfaced, and a compacted mid-cycle run stalls — D11's own "highest-value failure". Two things
bound the damage: the cursor is still **on disk** in `RUN.md` (nothing is lost, only un-surfaced, and
the next cold start recovers it), and `session.compacting` → `reinject-context.sh` fires *before*
compaction, so the routed-context half of the lane is unaffected. Neither makes the gap acceptable
long-term, which is why it is the first item in TASK-008's post-cycle manual smoke test: run a real
omp session past the compaction threshold mid-cycle and confirm the cursor reappears. If it does not,
the follow-up is to hang the resume off whichever event omp *does* emit (`session_compact` /
`auto_compaction_end` are the candidates) — a one-row change to the bridge's mapping table, which is
why this is safe to defer rather than block on.

**Chosen:** `session_start` and `session.compacting` are first-class rows in the bridge's mapping
table, with the same declared-order execution and the same advisory-class fail-open classification as
in D3 (all six are advisory: a failed resume must never block the session from starting). TASK-004
carries a **required** test case that a compacted-session `session_start` event runs
`handoff-resume.sh` and surfaces the `RUN.md` cursor.

### Decision D12 — omp `memory.backend` stays `off`

omp has its own memory subsystem (`memory.backend: off | local | hindsight | mnemopi`) that injects
recalled context into the window. UKit already has one at `.ukit/storage/memory/`, surfaced through
`ukit memory recall` and `reinject-context.sh`.

**Chosen: leave `memory.backend: off`**, with an explanatory comment in `config.yml`.

Rationale: enabling it would put **two independent memory systems writing into the same context
window** — omp's recall and UKit's reinject — with no shared eviction policy, no shared relevance
model, and duplicate content competing for exactly the budget auto-compact exists to protect. That
is a net loss on a lane whose entire purpose is context economy. UKit's memory stays the single
source of truth; the comment tells maintainers why, so a future reader does not "fix" the `off`.

**Rejected:** `memory.backend: local`. It looks like free parity but degrades the compact lane it is
supposed to help.

### Decision D13 — omp's auto-compact-window key is unverified; specify a safe degrade

`templates/.claude/settings.json` sets `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW: "180000"`, which is what
makes the Claude client auto-compact *before* `context-hardcap-gate.sh` (`compact.hardCapTokens`,
default `220000`) starts blocking tool calls. The ordering `autoCompactWindow < hardCapTokens` is the
whole reason a long session degrades gracefully instead of wedging.

The omp runtime is **not installed on this machine** (see Known gaps) and no omp source or schema is
vendored in this repo, so the equivalent `config.yml` key name could not be verified.

**Chosen:** TASK-003 writes the key with an explicit `TODO(verify)` marker naming the uncertainty,
**and** the plan specifies the degrade path so the failure mode is bounded:

- If the key name is wrong, omp ignores an unknown config key (it does not hard-fail on one), so the
  session simply runs without an early auto-compact and `context-hardcap-gate.sh` remains the
  backstop — the bridge still gates at `hardCapTokens`, with `hardCapGraceCalls` (default `10`)
  still letting an in-flight `RUN.md` cycle commit its cursor before the hard block. **Degrades to
  "later, harder compact", never to "no gate".**
- The value must stay strictly below `compact.hardCapTokens`; TASK-003 mirrors the Claude number
  (`180000` vs `220000`) rather than inventing a new one.
- A maintainer with omp installed resolves the `TODO(verify)` in the post-cycle manual smoke test
  (TASK-008 Discussion).

**Rejected:** guessing a plausible key name silently. An unmarked wrong key is indistinguishable from
a working one until a session wedges in production.

### Decision D14 — the `omp` compact target uses `mode: "precompact-reinject"`, like claude

`compact.agentContext.targets` currently has three entries with three different modes: `claude`
(`precompact-reinject`), `opencode` (`native-auto-prune`), `codex` (`soft-handoff`). The amendment
adds a fourth, `omp`.

**Chosen: `mode: "precompact-reinject"`** — the same mode as `claude`, not codex's `soft-handoff`.

Rationale: `soft-handoff` exists for Codex Desktop precisely because UKit **cannot** hook Codex's
internals — it can only maintain an external summarised state file. omp is the opposite case: it
exposes real pre-compaction hook events. `session_before_compact` can **cancel** a compaction, and
`session.compacting` can inject `context` / `prompt` / `preserveData` into the compacted window.
That is strictly more capable than Claude Code's `PreCompact`, which can only reinject. Since omp can
do everything `precompact-reinject` requires and more, modelling it as `soft-handoff` would throw
away a real hook lane and force a needless external state file.

`preserveExistingHooks: true` mirrors the claude target, for the same reason: UKit must not remove a
user's own `hooks/pre/` modules when it installs its bridge.

The Vietnamese `_help.compact.agentContext.targets.omp` block documents `autoCompact`, `mode` and
`preserveExistingHooks` in the existing style of the sibling entries (short imperative sentences,
key name quoted inline). It must not restyle the neighbouring `claude`/`opencode`/`codex` blocks.

### Decision D15 — UNIC model names survive the omp port; UNIC is the fail-safe default

The user's constraint: when a UNIC gateway config is in force, omp must resolve UKit's roles to the
literal gateway names `unic-lite` / `unic-code` / `unic-smart` / `unic-vision` — never silently
substituted with vendor names. `orchestration.modelTiers` is already dual-named for exactly this
(verified in `.ukit/storage/config.json` and mirrored in `src/core/runtimeConfig.js:180-189`):

| tier | `claudeModel` | `genericModel` | notes |
|---|---|---|---|
| `lite` | `claude-haiku-4-5` | `unic-lite` | |
| `code` | `claude-sonnet-5` | `unic-code` | |
| `smart` | `claude-opus-5` | `unic-smart` | |
| `vision` | **`unic-vision`** | `unic-vision` | `fallbackModel: claude-sonnet-5`, `capabilityTier: true` — the one tier whose `claudeModel` is *already* a UNIC name, because `unic-code`/`unic-smart` physically cannot read images on this gateway |

**Two facts I verified that decide the design** (both contradict the obvious approach):

1. **omp's `config.yml` cannot express a conditional role mapping**, and inventing YAML syntax for one
   is forbidden. The natural alternative is install-time value selection — and UKit's installer does
   render templates: `src/core/buildPlan.js:206` applies `renderTemplateString()` to **every**
   non-binary template file unconditionally (there is no per-item `render:` flag), and
   `src/render/buildVariables.js:43` already exposes `providers.unic`.
2. **…but `providers.unic` is not a real probe.** `src/context/detectProviders.js` is a **stub that
   hardcodes `supported: true`** and ignores its `_projectRoot` argument entirely. It detects
   nothing. So `{{ providers.unic }}` would render `true` on every machine, which is not a decision —
   it is a constant wearing a decision's clothes.

**Chosen: ship the UNIC names as the static installed default**, and treat that as the fail-safe
direction. Non-UNIC values are *documented*, not auto-selected, sourced from
`orchestration.modelTiers[*].claudeModel`, with `vision` staying `unic-vision` (its `claudeModel`
already is that) and `claude-sonnet-5` appearing only as the documented `fallbackModel`.

**Why UNIC-by-default is the safe direction — the asymmetry is the whole argument:**

- Default to UNIC names when the gateway is *absent* → `unic-vision` does not resolve → omp fails
  **loudly** on that role, and `vision-gate.sh` keeps blocking edits because no analysis receipt was
  ever written. Visible failure, no bad edit.
- Default to vendor names when the gateway is *present* → `@vision` resolves to `claude-sonnet-5`,
  which **cannot read images on the UNIC gateway**. The analyst returns a guess, the receipt is
  written anyway, `vision-gate.sh` unblocks, and an edit lands based on an image nobody saw. **Silent
  wrong answer.** This is precisely the failure CLAUDE.md's "must never guess at image contents"
  warning exists to prevent.

A loud failure beats a silent wrong answer, so inconclusive detection resolves to UNIC.

**Deferred, and why:** install-time selection driven by real gateway detection is the correct
long-term shape — teach `detectProviders()` to run the same `ANTHROPIC_BASE_URL` probe
`detectUnicGateway()` uses, then add derived `models.{lite,code,smart,vision}` variables in
`buildVariables.js` so `templates/.omp/config.yml` can carry `lite: "{{ models.lite }}"`. That is a
**new capability** (it makes a stub into a real detector, changing behaviour for every existing
adapter, not just omp), and §2 scopes this cycle to parity. It is recorded as a Known gap with the
concrete shape above so the follow-up cycle does not have to re-derive it.

**Also in force on omp** (these already carry UNIC names and must keep resolving): `subagents.smallTaskModel`
= `unic-lite`, `subagents.diffReviewModel` = `unic-smart`, `subagents.visionModel` = `unic-vision`,
`handoff.reviewer.model` = `unic-smart` (with `mustDifferFromExecutor: true`),
`handoff.executor.cheapSmartModelHint` = `unic-code`. These are read from `config.json` at runtime by
the same node scripts under both runtimes, so they port for free — but TASK-002's agents must not
hardcode a vendor name where a `@role` alias belongs, or the tier contract breaks at the agent layer
while `config.json` still looks correct.

---

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | `ukit install --tools=omp` installs the full `.omp/` tree | exactly these 11 paths exist: `.omp/AGENTS.md`, `.omp/RULES.md`, `.omp/config.yml`, `.omp/README.md`, `.omp/hooks/pre/ukit-bridge.js`, `.omp/agents/{bug-debugger,code-reviewer,feature-implementer,handoff-planner,ukit-small-task-maintainer,ukit-vision-analyst}.md`; and **no** `.omp/skills`, `.omp/commands` or `.omp/ukit` link is created (see §3 D10) |
| happy | `ukit install --tools=all` (default) selects omp and not antigravity | `formatSelectedTools` returns `Claude Code, OpenAI Codex, OpenCode, Oh My Pi (omp)`; `resolveOptionalToolKeys(null)` contains `'omp'` and not `'antigravity'` |
| happy | all six agents port with correct tier + tool grant | `.omp/agents/code-reviewer.md` has `model: "@smart"` and `tools` without `edit`/`write`/`ast_edit`; `ukit-vision-analyst.md` has `model: "@vision"`; `ukit-small-task-maintainer.md` has `model: "@lite"` and `blocking: false` |
| happy | bridge maps every settings.json hook | for each of `tool_call`/`tool_result`/`turn_start`/`session.compacting`/`session_start`, the bridge's table lists exactly the scripts `templates/.claude/settings.json` declares for the corresponding Claude Code event, in the same order |
| happy | `/ukit:*` commands carry both runtimes' delegation syntax | each of the 14 verified `subagent_type:` sites in `templates/.claude/commands/ukit/*.md` is followed by an `omp: the task tool with agent:` parenthetical naming the same agent |
| happy | the bridge carries the compaction lane | `mapEvent('session.compacting')` yields exactly `['reinject-context.sh']`; `mapEvent('session_start')` yields exactly `['auto-prune-bash.sh','reset-compact-pressure.sh','handoff-resume.sh']` in that order — matching `templates/.claude/settings.json`'s `PreCompact` and `SessionStart` arrays |
| happy | omp is the fourth `compact.agentContext` target | `loadRuntimeConfig()` on a repo with no user config returns `compact.agentContext.targets.omp = {autoCompact: true, mode: 'precompact-reinject', preserveExistingHooks: true}`; both `.ukit/storage/config.json` and `templates/ukit/storage/config.json` contain the same three keys |
| edge — **state loss after compaction** | a post-compact `session_start` still resumes the handoff cycle | with `docs/AI_HANDOFF/RUN.md` present and `Phase: P2`, a `session_start` event carrying a `compacted`/resume flag executes `handoff-resume.sh` (not skipped as "already started") and the bridge's returned `context` contains the `RUN.md` cursor line; running it twice produces the same cursor (idempotent, no state advance) |
| edge — **misconfiguration degrades, does not wedge** | an unknown auto-compact-window key leaves the hard gate intact | with the `config.yml` window key removed entirely, the bridge still routes `Edit` through `context-hardcap-gate.sh`, and a payload estimated above `compact.hardCapTokens` still returns `{block: true}` after `hardCapGraceCalls` is exhausted — i.e. the D13 fallback path is exercised, not assumed |
| edge — **model-name substitution (UNIC names must survive)** | a ported agent's effective model resolves to a `unic-*` name, not a vendor name | with the installed `.omp/config.yml` as shipped, resolving each ported agent's `@role` through `modelRoles` yields `unic-lite`/`unic-code`/`unic-smart`/`unic-vision`; **no** `templates/.omp/agents/*.md` frontmatter contains the literal `sonnet`, `opus`, `haiku`, `claude-sonnet-5`, `claude-opus-5` or `claude-haiku-4-5`; `ukit-vision-analyst.md` resolves to `unic-vision` and carries the "real gateway model name, NOT an alias … do NOT 'fix' this to sonnet/opus" warning verbatim |
| edge — **documentation completeness (Vietnamese `_help`)** | the omp target is documented like its siblings | `_help.compact.agentContext.targets.omp` exists in both `config.json` copies with keys `autoCompact`, `mode`, `preserveExistingHooks`; each value is a non-empty Vietnamese string; the `claude`, `opencode` and `codex` `_help` blocks are byte-identical to their pre-change content |
| edge — **boundary/aliasing** | `ast_edit` is gated exactly like `edit`/`write` | `mapToolName('ast_edit') === 'Edit'`; a `tool_call` for `ast_edit` with a pending vision marker returns `{block: true}` with vision-gate's reason — identical to the `edit` case |
| edge — **shadowing / content identity** | `.omp/AGENTS.md` does not duplicate root `AGENTS.md` | installed `.omp/AGENTS.md` contains the literal `@../AGENTS.md`, is < 40 lines, and shares no 200-character run with root `AGENTS.md` |
| edge — **failure propagation (fail closed)** | a gate-class hook exiting non-zero blocks the tool | a stub `protect-files.sh` exiting `1` yields `{block: true}` with a diagnostic reason; a stub `skill-router.sh` (advisory class) exiting `1` yields no block and one `pi.logger` warning |
| edge — **rejected input** | `ukit install --tools=antigravity` fails cleanly | exit code non-zero, stderr contains `Antigravity` and `removed`, no stack trace, no partial `.antigravity/` write |
| edge — **legacy migration** | a repo with a stale `.antigravity/` is still cleaned | `ukit uninstall` removes `.antigravity/README.md` and `.antigravity/rules/rules.md` and the `.antigravity/skills` symlink, while leaving a user file under a non-symlink `.antigravity/skills/` untouched |
| edge — **byte-level mirror** | `.claude` ↔ `templates/.claude` stay identical | `tests/consistency/configDocsSync.test.js` passes after the command edits; `tests/handoff/cycle4/unic-gateway.test.mjs`'s "mirror parity: the two copies are byte-identical" case passes after the gateway edit |
| edge — **manifest completeness** | every `.omp/` template has an explicit manifest item | for every file under `templates/.omp/`, `manifests/platform.full.yaml` contains an item whose `sourceTemplate` resolves to it (`autoDiscoverTemplates: false` means a missing item = a silently un-installed file) |
| regression | adapter registries stay in sync | `tests/manifest/adapterSync.test.js` passes: `OPTIONAL_ADAPTER_ITEM_IDS` ≡ union of `OPTIONAL_ADAPTERS[].itemIds`, with no `multi-antigravity-*` on either side and all `multi-omp-*` on both |
| regression | no Antigravity **adapter** surface remains, while every D5 legacy-retention site survives | **File-set assertion, not an occurrence count.** A recursive walk of `src/ manifests/ templates/` that **descends dot-directories** returns *exactly* this 11-file allowlist, no more and no less: `src/cli/adapters.js` (rejection message only), `src/core/applyPlan.js`, `src/core/ensureGitignore.js`, `src/core/runInstallPipeline.js`, `src/core/runtimeConfig.js`, `src/core/status.js`, `src/core/uninstall.js`, `src/index/routeCatalog.js`, `templates/.claude/ukit/index/route-catalog.mjs`, `templates/.claude/ukit/index/route-task.mjs`, `templates/.gitignore`. Absence is asserted separately and positively: `manifests/platform.full.yaml`, `src/cli/index.js`, `src/manifest/selectItems.js` and `templates/docs/PROJECT.md` must return **zero** matches, and `templates/adapter-presets/antigravity/` and `templates/.antigravity/` must not exist. See the note below on why this is not an occurrence count. |

> **Why the last row is a file-set assertion and not "only N remaining mentions."** D5 deliberately
> *retains* the Antigravity legacy-cleanup path — six `src/` files plus `templates/.gitignore` keep a
> live `antigravity` reference, and TASK-001 *adds* one more in `adapters.js` (the `--tools=antigravity`
> rejection message). Counting occurrences would therefore assert a number no correct implementation
> can hit, and the obvious way to make such a test pass is to delete the retention D5 requires — the
> opposite of the intent. The allowlist above pins *which files may mention it* (removal is complete
> where it must be, retention is intact where D5 says it must be) without constraining how many times
> each file does. TASK-001 owns this test; if it finds the tree disagrees with the allowlist, it
> updates the allowlist and says so in its report rather than deleting a retention site to go green.
>
> **Amended 2026-08-22 (executor), 8 files → 11.** The original allowlist was derived from
> `grep -rlniI "antigravity" src/ manifests/ templates/`, and this box ran that command against a
> shell where `grep` is a ripgrep-backed function that **skips dot-directories by default**. The
> whole of `templates/.claude/` and `templates/.codex/` was therefore invisible when the plan was
> written. A real recursive walk (`/usr/bin/grep -rlniI`, and the walker the test now uses) finds
> six more files. Three are genuine retention and joined the allowlist:
> `src/core/runInstallPipeline.js` (the `AUTO_PRUNE_OBSOLETE_PREFIXES` entry TASK-008 added),
> `templates/.claude/ukit/index/route-catalog.mjs` (byte-identical mirror of `src/index/routeCatalog.js`)
> and `templates/.claude/ukit/index/route-task.mjs` (`--adapter antigravity` stays accepted for
> legacy invocations). The other **three were stale user-facing copy that D5 never sanctioned and
> that shipped straight into user projects** — `templates/.claude/commands/ukit/handoff-{create,implement,review}.md`
> ("Claude Code / Codex / **Antigravity** / Kilo / OpenCode"), `templates/.codex/README.md` and
> `templates/AGENTS.md` ("and Antigravity when installed", plus an `.antigravity/skills/` mirror
> example). Those were rewritten to name omp instead. The test walks the tree itself rather than
> shelling out to `grep`, precisely so a developer's shell configuration can never hide a file again.

---

## §5 Verification

Run from the repo root. Package manager is **yarn**.

```bash
# Full suite (wave/cycle boundary regression net)
yarn test

# Release-core subset (per-task floor when a narrowed selection resolves to <1 file)
yarn test:release-core

# Packed-artifact integration (slow; cycle boundary only)
yarn test:artifact

# Release static gate — the closest thing this repo has to lint (see §3 D9)
yarn release:verify

# tests/handoff/** is excluded from vitest — run those as plain node scripts
node tests/handoff/cycle4/unic-gateway.test.mjs

# Manual smoke for the omp install path
node ./bin/ukit install --tools=omp
node ./bin/ukit status
node ./bin/ukit doctor
```

**No `lint` or `typecheck` script exists in this repo** (`package.json` `scripts` verified in full —
see §3 D9). No task may cite one.

---

## §6 Acceptance

- [ ] `ukit install --tools=omp` creates every file listed in §4 row 1. *(TASK-006, TASK-008)*
- [ ] `ukit install` with no `--tools` includes omp and excludes Antigravity. *(TASK-001, TASK-006)*
- [ ] All six agents exist under `templates/.omp/agents/` with a justified `model: "@role"`, `tools`
      grant, and read-only / non-blocking properties preserved. *(TASK-002)*
- [ ] A written differential analysis of the six agents exists and covers, per agent: tier, tool
      grant, read-only vs write, blocking vs sidecar, daily/handoff dual mode, output contract.
      *(TASK-002)*
- [ ] `.omp/AGENTS.md` is a thin `@../AGENTS.md` import and does not duplicate root `AGENTS.md`.
      *(TASK-003)*
- [ ] `.omp/config.yml` defines `@lite`/`@code`/`@smart`/`@vision` and sets
      `tools.approval.eval`. *(TASK-003)*
- [ ] **UNIC model names survive the port.** `modelRoles` ships the four `unic-*` names as the
      installed default; the non-UNIC values are documented (from `orchestration.modelTiers[*].claudeModel`,
      `vision` staying `unic-vision`) rather than auto-substituted; no ported agent hardcodes a vendor
      model name where a `@role` alias belongs; and an inconclusive gateway probe still leaves the
      shipped `modelRoles` values UNIC, **without** flipping `unic-gateway.mjs`'s runtime default —
      per §3 D15 and D7's scope boundary. *(TASK-002, TASK-003, TASK-004)*
- [ ] The bridge maps `ast_edit` → `Edit` and `eval` → `Bash`, and its event/script table matches
      `templates/.claude/settings.json` exactly. *(TASK-004)*
- [ ] The bridge fails **closed** for gate-class hooks and **open** for advisory-class hooks.
      *(TASK-004)*
- [ ] The bridge maps the **compaction lane**: `session.compacting` → `reinject-context.sh`, and
      `session_start` → `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `handoff-resume.sh`, in
      `settings.json` order. *(TASK-004)*
- [ ] A post-compact `session_start` runs `handoff-resume.sh` and surfaces the `RUN.md` cursor;
      running it twice does not advance cycle state. *(TASK-004)*
- [ ] `.omp/config.yml` sets `memory.backend: off` with the D12 rationale as a comment, and carries
      the auto-compact-window equivalent whose value is strictly below `compact.hardCapTokens`
      (marked `TODO(verify)` if the key name is unverified). *(TASK-003)*
- [ ] `compact.agentContext.targets.omp` exists with `mode: "precompact-reinject"` in
      `src/core/runtimeConfig.js` defaults and in both `config.json` copies, and
      `_help.compact.agentContext.targets.omp` documents all three keys in Vietnamese without
      restyling the sibling blocks. *(TASK-007)*
- [ ] `unic-gateway.mjs` detects the UNIC gateway under the omp runtime, both mirror copies stay
      byte-identical, and no existing false-positive regression case flips. *(TASK-004)*
- [ ] All 14 `subagent_type:` sites — in the **four** commands that have them (`handoff-create`,
      `handoff-fullstack`, `handoff-implement`, `handoff-review`) — carry an omp `task`-tool
      equivalent; `handoff-clear.md` and `handoff-status.md` are unmodified; and
      `tests/consistency/configDocsSync.test.js` still passes. *(TASK-005)*
- [ ] `ukit install --tools=antigravity` exits non-zero with a message naming the removal, no stack
      trace. *(TASK-001)*
- [ ] `ukit uninstall` still cleans a legacy `.antigravity/` install. *(TASK-001, TASK-007)*
- [ ] A dot-directory-descending recursive walk of `src/ manifests/ templates/` returns exactly the
      §4 **11-file** allowlist — the D5 legacy-retention files plus `adapters.js`'s rejection message
      — and zero matches in `manifests/platform.full.yaml`, `src/cli/index.js`,
      `src/manifest/selectItems.js`, `templates/docs/PROJECT.md`. Not an occurrence count, and not a
      `grep` shell-out; see the note under §4, including the 2026-08-22 amendment. *(TASK-001)*
- [ ] Every file under `templates/.omp/` has an explicit manifest item, and no `.omp/skills`,
      `.omp/commands` or `.omp/ukit` link is created. *(TASK-006, TASK-008)*
- [ ] `templates/.omp/README.md` documents the installed tree, the four model roles, the bridge and
      the "omp already reads `.claude/skills` and `.claude/commands`" rationale. *(TASK-006)*
- [ ] README, QUICK_START, CHANGELOG, `docs/PROJECT.md`, `templates/docs/PROJECT.md` and
      `package.json` metadata describe omp and no longer advertise Antigravity. *(TASK-009)*
- [ ] `yarn test` green; `yarn release:verify` green. *(TASK-008, TASK-009)*

---

## §7 Global Constraints

Every `TASK-xxx.md` inherits this section by reference. Do not restate it inside task files.

- **Node ≥ 20**, ESM (`"type": "module"`). Package manager is **yarn**. Only runtime dependency
  allowed is the existing `yaml@^2.8.2`; add no new dependencies.
- **No lint/typecheck script exists.** Never cite `yarn lint` or `yarn typecheck` in any task.
- **Mirror rule:** every `templates/.claude/**/*.md` file without `{{` must stay byte-identical to
  its `.claude/**` copy (`tests/consistency/configDocsSync.test.js`). The same applies to
  `.claude/ukit/index/unic-gateway.mjs` (`tests/handoff/cycle4/unic-gateway.test.mjs`).
- **`autoDiscoverTemplates: false`** — every template file needs an explicit manifest item, or it is
  silently never installed. `type: link` resolves `sourceTemplate` relative to `projectRoot`, not to
  `templates/`.
- **Agent names are a cross-runtime contract.** The six names
  (`bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`,
  `ukit-small-task-maintainer`, `ukit-vision-analyst`) must be identical on Claude Code and omp.
- **Tier aliases:** `@lite`→`unic-lite`, `@code`→`unic-code`, `@smart`→`unic-smart`,
  `@vision`→`unic-vision`. `unic-vision` is a capability lane, never a cost tier, and never an alias.
- **Never substitute a vendor model name for a UNIC one.** `unic-lite`/`unic-code`/`unic-smart`/`unic-vision`
  are literal gateway model names. No task may "fix" one to sonnet/opus/haiku, and no ported agent may
  hardcode a vendor name where a `@role` alias belongs (§3 D15). `orchestration.modelTiers` is the
  single source for the non-UNIC equivalents; do not restate them anywhere else.
- **When UNIC detection is inconclusive, the shipped `modelRoles` values stay UNIC** (§3 D15). Failing
  loudly on an unresolvable `unic-vision` is strictly safer than routing an image to a model that
  cannot see it and returns a confident guess.
  **This rule governs the static values written into `templates/.omp/config.yml` only.** It must not
  be implemented by changing `unic-gateway.mjs`'s runtime default: that module's semantics stay
  binary (`unicMode = sources.length > 0`, default `false`) on every runtime, because flipping the
  default would break the Codex `config.toml` / Kilo `secrets.json` / `OPENAI_BASE_URL`
  false-positive regression cases that §3 D7 explicitly promises to preserve. See D7's
  "Scope boundary" paragraph.
- **Every non-binary template is rendered through `renderTemplateString()`** (`src/core/buildPlan.js:206`)
  — there is no opt-out flag. A literal `{{ token }}` in any new template file is substituted if the
  token is known and left verbatim if it is not. Do not write incidental `{{` into `templates/.omp/**`.
- **`compactTarget` is measured in LINES, not tokens.** Verified in `.ukit/storage/config.json`:
  `compactTarget: 150`, `compactTargetUnit: "lines"`, `compactTargetRecommendedRange: [120, 170]`,
  `compactTargetMax: 170` — on both `compact.codexContext` and `compact.agentContext.targets.codex`.
  Default `150` means ~150 handoff lines. Never reinterpret it as a token budget, and never copy the
  key onto the new `omp` target — it is codex-only and the omp target has no `compactTarget` at all.
  (Note: `CLAUDE.md` phrases the preferred band as "120-150"; the config's machine-readable
  `compactTargetRecommendedRange` is `[120, 170]`. Tests must assert against the config, never
  against a number restated in prose — `tests/consistency/configDocsSync.test.js` exists for exactly
  that failure.)
- **Compact pressure is internal orchestration and is never surfaced to the end user.** No new
  command, no new prompt, no "your context is getting long" message. The user surface stays
  `ukit install` plus natural language.
- **`_help` in `config.json` is Vietnamese and documents every key.** Any new config key needs a
  matching `_help` entry in the same language and style, in both `config.json` copies.
- **The two `config.json` copies are only partially guarded.** `tests/consistency/configDocsSync.test.js`
  compares `active.handoff` against `template.handoff` and **nothing else** (verified, line 49) — the
  `compact` subtree can drift between `.ukit/storage/config.json` and `templates/ukit/storage/config.json`
  with every test still green. Any task adding a `compact.*` key must add its own two-copy assertion.
- **Historical docs are frozen** — see §2 Out of scope.
- **Surgical edits only.** No drive-by reformatting, no quote-style changes, no added type hints.
- `tests/handoff/**` is excluded from vitest; run those with `node <path>`.
- Preserve UTF-8 BOM/no-BOM and LF/CRLF on existing files.

---

## Planner Self-Audit

Checklist: 12/12 pass

- **1 (criteria → tasks)** — every §6 checkbox carries its owning task ID inline.
- **2 (tasks → intent)** — all nine tasks trace to §1 or §2; none adds unrequested scope.
- **3 (delivers §1)** — the unhappy paths (legacy `.antigravity/`, rejected `--tools=antigravity`,
  gate-hook failure, agent-name drift) are planned, not just the feature.
- **4 (unhappy path)** — covered by §4 rows 6, 8, 9, 10.
- **5 (paths verified)** — every source path was confirmed with `ls`/`grep`/`Read`; all
  `templates/.omp/**` files are marked `(new)`.
- **6 (commands verified)** — every command in §5 is a real script in `package.json` or a verified
  node invocation; `node tests/handoff/cycle4/unic-gateway.test.mjs` was executed and passed;
  `yarn test tests/cli/adapters.test.js` was executed and passed.
- **7 (same-wave file sharing)** — checked file-by-file; the four shared files are confined to
  TASK-001 and released to TASK-006/TASK-007 in wave 2.
- **8 (missing-task deps)** — TASK-006's manifest items consume files produced by TASK-002/003/004,
  which is why TASK-008 (end-to-end) depends on all of them.
- **9–12 (test quality)** — every task carries ≥1 happy + ≥2 edge cases of different kinds
  (boundary/aliasing, shadowing, failure propagation, rejected input, legacy migration, byte-level
  identity); every `Expected` names a concrete value, path or exit condition; none can pass against
  an empty implementation.

Fixed during audit:
- Moved `templates/.gitignore` out of TASK-001 and into TASK-007 so it lands with
  `src/core/ensureGitignore.js`, whose `UKIT_ENTRIES` list it mirrors — split across two tasks it
  would have produced a transient cross-file inconsistency.
- Reassigned `tests/integration/installPipeline.test.js` wholly to TASK-001 (it referenced both the
  adapter items *and* the `.antigravity/ukit/index/route-task.mjs` native-helper lane, which nearly
  landed in two different tasks).
- Discovered `vitest.config.js` excludes `tests/handoff/**`; corrected every affected Verification
  Command from `yarn test <path>` to `node <path>`.
- Discovered `tests/consistency/configDocsSync.test.js` enforces byte-identical
  `templates/.claude` ↔ `.claude`; added the mirror requirement to §7 and to TASK-004/TASK-005.
- Discovered `tests/cli/install-prune.test.js` and `tests/manifest/validateManifest.test.js` use
  `.antigravity/` only as arbitrary path fixtures; TASK-001 now explicitly leaves them unchanged
  rather than churning them.

Fixed during the auto-compact amendment (second pass):
- Added **Component C** to §2 and decisions **D11–D14** covering the compaction lane, `memory.backend`,
  the unverified auto-compact-window key, and the `omp` compact target's mode.
- **Corrected the hook count.** The plan said "20 hooks"; the coordinator's amendment said "19 `.sh`
  scripts". Both are wrong — `ls -1 templates/.claude/hooks/` returns **18 `.sh` files plus
  `session-start.md`** (19 entries total). D1 now states 18 and shows the derivation, so the executor
  does not reconcile two wrong numbers at implementation time.
- Discovered that the original D1 mapping table already listed `session.compacting` and
  `session_start`, but **no test case covered them** — a lane that would have shipped unverified.
  Added four §4 rows (two happy, two edge) and two §6 checkboxes; `handoff-resume.sh` on a
  post-compact `session_start` is now a required TASK-004 case.
- Verified `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = "180000"` in `templates/.claude/settings.json` and
  `hardCapTokens` default `220000` in `_help`, confirming the `window < hardCap` ordering that D13's
  fallback preserves.
- Confirmed the existing `_help.compact.agentContext.targets` tree is Vietnamese with exactly three
  entries; the new `omp` entry must match that style and language (§7).
- **Found an untested drift hole while verifying the amendment.** `tests/consistency/configDocsSync.test.js`
  compares only the `handoff` subtree between the two `config.json` copies (line 49), so a
  `compact.*` key added to one copy and not the other ships silently. Recorded in §7 and given a
  dedicated test case (TASK-007 case 11) rather than assumed covered.
Fixed during the UNIC-naming amendment (third pass):
- Added **D15** (UNIC names survive the port; UNIC is the fail-safe default), one §4 row, one §6
  checkbox and four §7 constraints.
- **Discovered `src/context/detectProviders.js` is a stub** — it hardcodes `unic: { supported: true }`
  and ignores `_projectRoot`. The obvious design (render `templates/.omp/config.yml` from
  `{{ providers.unic }}`) would therefore have produced a constant, not a decision, on every machine.
  D15 rejects it for that reason and ships the static UNIC default instead. Without this check the
  plan would have specified an install-time conditional that silently never varies.
- **Verified rendering is unconditional**: `src/core/buildPlan.js:206` runs `renderTemplateString()`
  on every non-binary template with no per-item opt-out, and unknown tokens are left verbatim
  (`src/render/renderTemplate.js:29`). Recorded in §7 so nobody writes a stray `{{` into
  `templates/.omp/**`.
- Confirmed `orchestration.modelTiers` is already dual-named in **both** `.ukit/storage/config.json`
  and `src/core/runtimeConfig.js:180-189`, so the non-UNIC values have exactly one source and no task
  needs to restate them.
- Re-checked wave safety a second time: this amendment adds **no new target file to any task**. It
  only constrains files TASK-002/003/004 already own, and those three remain disjoint.
- Corrected the §7 `compactTarget` wording: the machine-readable
  `compactTargetRecommendedRange` is `[120, 170]`, while `CLAUDE.md` prose says "120-150". Tests
  assert against the config, never against the prose.
- **Re-checked wave safety after the amendment**: the three newly-touched files
  (`templates/.omp/config.yml` → TASK-003, `.ukit/storage/config.json` +
  `templates/ukit/storage/config.json` → TASK-007) are each owned by exactly one task, and
  `templates/.omp/hooks/pre/ukit-bridge.js` / `src/core/runtimeConfig.js` were already owned by
  TASK-004 / TASK-007. No file gained a second owner; no `Dependencies` field changed; the wave
  structure is unchanged.

Known gaps:
- The omp runtime is not installed on this machine, so no task can execute `omp` end-to-end. Every
  omp-side assertion is a **static/contract** test against the generated `.omp/` tree and the
  bridge's pure functions. The first real `omp` session is a manual post-cycle smoke test; this is
  stated in TASK-008's Discussion.
- `.omp/config.yml`'s `modelRoles` values ship the UNIC gateway names as the static default (§3 D15).
  On a non-UNIC omp provider a maintainer must edit them; TASK-003 documents this in `RULES.md`/README
  rather than auto-detecting. **The concrete follow-up, for whoever picks this up next:** teach
  `src/context/detectProviders.js` (today a stub returning `supported: true` unconditionally) to run
  the same `ANTHROPIC_BASE_URL` probe as `detectUnicGateway()`, then add derived
  `models.{lite,code,smart,vision}` variables in `src/render/buildVariables.js` so
  `templates/.omp/config.yml` can carry `lite: "{{ models.lite }}"`. Deferred here because making a
  stub into a real detector changes behaviour for **every** adapter, not just omp, which is a new
  capability rather than parity.
- **omp's auto-compact-window config key name is unverified** (no omp install, no vendored schema).
  TASK-003 writes it with `TODO(verify)`; D13 specifies the degrade path (falls back to
  `context-hardcap-gate.sh` + `hardCapGraceCalls`, i.e. "later, harder compact", never "no gate")
  and TASK-008's manual smoke test is where a maintainer resolves it.
- Likewise, `session_before_compact`'s cancel semantics are **not used** this cycle. The bridge only
  implements `session.compacting` (reinject). Cancelling a compaction is a capability omp has and
  Claude Code does not; using it would be an omp-only feature, which §2 puts out of scope.
- The bridge synthesises the Claude Code stdin payload from omp's event data. Fields omp does not
  provide (e.g. `transcript_path`) are omitted; hooks that read them degrade to their
  missing-field branch. TASK-004 enumerates which fields are synthesised and which are absent.

---

## Planner Report
PLANNER_MODEL: claude-opus-5
PLAN_REVIEW: 2 rounds (loop cap reached). Round 1 Issues Found → revised; Round 2 Issues Found →
findings applied without re-review, per the P2.5 loop cap. Both rounds by claude-opus-5 in
independent sessions. See `## Plan Review Log`.

---

## Plan Review Log

### Round 1 — 2026-08-22
Status: Issues Found
REVIEWER_MODEL: claude-opus-5

Findings:

  blocking:
  - **§3 D7 — unverified gateway probe key, no `TODO(verify)`, no degrade path, silent failure.**
    D7 specifies "an `OMP_BASE_URL`-style env probe" — the "-style" hedge admits the key name was not
    verified, yet unlike D13 it carries no `TODO(verify)` marker and no stated behaviour when the key
    is wrong. `unic-gateway.mjs` is binary (`unicMode = sources.length > 0`; the catch path returns
    `unicMode: false`), so a wrong key name means: probe never fires → `unicMode: false` → the vision
    lane self-disables → an image is never analysed → an edit lands on content nobody read. That is
    exactly the silent-wrong-answer D15 argues is the unacceptable direction, and because every
    omp-side assertion in §4 is static, **no test in this plan can detect it**. D13 sets the standard
    the plan then breaks: "guessing a plausible key name silently … is indistinguishable from a
    working one until a session wedges."
    Required: mark the probe key `TODO(verify)`, name the second probe (`.omp/config.yml` key +
    distinct `source` value) explicitly, and state what happens when neither probe resolves.

  important:
  - **§3 D7 vs §6 (line 528) and §7 (lines 587-589) — mutually contradictory instructions to TASK-004.**
    D7: "the existing Claude-Code probe order and the existing regression cases … stay exactly as they
    are." §7: "When UNIC detection is inconclusive, UNIC mode wins." The module has no tri-state — a
    non-matching probe *is* `false`. Implementing the §7 sentence literally flips the default for every
    runtime and breaks the Codex `config.toml` / Kilo `secrets.json` / `OPENAI_BASE_URL` false-positive
    cases D7 promises to preserve. D15's body actually argues about *which model names ship in
    `.omp/config.yml`*, not about the probe's boolean; §6/§7 over-generalise it.
    Required: scope "inconclusive → UNIC" to the shipped `modelRoles` values, and state that
    `unic-gateway.mjs`'s boolean default stays `false`.
  - **§4 final regression row + §6 (line 553) — the "four commented legacy sites" count is impossible.**
    D5's own table KEEPs six `src/` files (`uninstall.js`, `applyPlan.js`, `ensureGitignore.js`,
    `runtimeConfig.js`, `status.js` label mapping, `routeCatalog.js`) **plus** `templates/.gitignore`
    **plus** the new `--tools=antigravity` rejection message D5 adds to `adapters.js` — 8 files, ~12
    occurrences (measured on the current tree). `grep -rn "antigravity" src/ manifests/ templates/`
    can never return four sites. The test is unpassable as specified, and the tempting way to make it
    pass is deleting retention D5 explicitly requires.
    Required: drop the number; assert the exact file allow-list from D5.
  - **§1 / §3 D11 — auto-compact parity is claimed as achieved on an unverified premise.**
    The whole compaction lane rests on "omp fires `session_start` on a post-compact continuation as
    well as on a cold start" (D11), stated as fact with no `TODO(verify)`. omp is not installed, and
    §4's post-compact case feeds the bridge a **synthetic** event, so it goes green whether or not omp
    ever emits that event. If the premise is false, a compacted mid-cycle run loses its `RUN.md` cursor
    — the "highest-value failure" D11 names — with a fully green suite. Same class of overclaim applies
    to D1's heading "Verified event/hook mapping": only the right-hand (Claude Code) column is verified
    from `settings.json`; the omp event names are not verifiable in this repo.
    Required: mark the premise `TODO(verify)`, add it to TASK-008's manual smoke, and soften §1 to
    "parity contract implemented; runtime parity unverified until the post-cycle smoke test."

  minor:
  - §3 D8 — "All six commands hard-code Claude-Code phrasing" is false: `handoff-clear.md` and
    `handoff-status.md` contain **zero** `subagent_type:` sites (14 sites across the other four,
    matching §4). §6's "every `subagent_type:` site in the six commands" invites edits to two files
    that need none, dirtying two mirror pairs for no reason.
  - §3 — D9 is placed after D15, out of sequence, while §5 and §7 both reference it.
  - §2/§3 — the wave→task map is never published (only TASK-001 → wave 1 and TASK-006/007 → wave 2 are
    located). The four genuinely shared registry files are named and exclusively assigned, so the risk
    is bounded, but "no two tasks in the same wave share a file" is not verifiable from PLAN.md alone.

Rationale: This is a strong, unusually well-evidenced plan — I independently confirmed D9 (no
`lint`/`typecheck` script), D1's 18 `.sh` hooks / 19 entries, the 14 `subagent_type:` sites, the three
existing `compact.agentContext.targets`, and the `detectProviders.js` stub; all check out, and §2's
out-of-scope list correctly freezes `archive/**`, `RELEASE_*.md`, `research/**` and `plans/**`. §4's
edge cases are genuinely distinct kinds (state loss, misconfiguration degrade, aliasing, shadowing,
fail-closed propagation, rejected input, legacy migration, byte identity), not rewordings. D5 is
coherent, not contradictory: removing the *adapter* while keeping `.antigravity/` in uninstall,
gitignore and TCC prefixes is the only way existing installs get cleaned rather than orphaned. Nine
tasks is at the upper bound of one cycle, but the port and the removal collide on the same four
registry files, so splitting them would create two conflicting edits to `adapters.js` /
`selectItems.js` / `platform.full.yaml` — the coupling is justified, not a hidden second cycle. The
blocking issue is narrow and local: D13 established the right discipline for an unverified key, and D7
is the one place the plan does not follow its own rule.

### Round 1 — revision applied

REVISED_BY: claude-opus-5 (orchestrator; the `handoff-planner` agent terminated mid-revision on an
API spend limit, so the revision was performed directly at the same tier the pipeline contracts
planning to — recorded here rather than left implicit)
Date: 2026-08-22
Findings addressed: 1 blocking, 3 important, 3 minor — **all seven**. No finding was rejected.

| finding | resolution |
|---|---|
| **blocking** — D7 probe key unverified, no `TODO(verify)`, no degrade | D7 rewritten: explicit `TODO(verify)` on both the env-var name and the `config.yml` key path; three-step degrade path added; TASK-004 now requires a literal `TODO(verify)` comment at each definition and carries it as an acceptance criterion. The key correction is that the probe is documented as a **refinement, not the load-bearing mechanism** — the vision lane routes correctly on the static `@vision: unic-vision` even with a completely dead probe, which is what makes an unverified name survivable. |
| **important** — D7 ↔ §6:528 ↔ §7:587-589 contradiction on "inconclusive → UNIC" | Resolved in D7's favour, as the reviewer proposed. New "Scope boundary" paragraph in D7 separates the two things that were conflated: `unic-gateway.mjs`'s runtime boolean (binary, default `false`, unchanged on every runtime) vs. the static `modelRoles` values in `config.yml` (UNIC, no probe involved). §6 and §7 both rewritten to scope the rule to the static values and to state the boolean default explicitly. TASK-004's case 13 now asserts **both** halves, so neither can drift; TASK-004's comment thread carries an append-only correction to the earlier planner entry that had it backwards. |
| **important** — "only the four commented legacy sites" is arithmetically unsatisfiable | Replaced everywhere (§4 row, §6 checkbox, TASK-001 case 7 + verification block) with a **file-set allowlist**, plus a note explaining why a count is the wrong shape here. The reviewer's count was right and the plan's was wrong: 8 files, because D5's six retained `src/` files + `templates/.gitignore` are joined by the rejection message TASK-001 *adds* to `adapters.js` — which the old TASK-001 list had omitted. Absence is now asserted positively and separately on the three files that must be clean. TASK-001 is told explicitly to update the allowlist rather than delete a retention site to go green. |
| **important** — auto-compact parity claimed on an unverified premise | §1 softened to "parity contract implemented; runtime parity unverified until the post-cycle smoke test", with the reason (every omp-side assertion is static or synthetic) stated inline. D11 carries a `TODO(verify)` plus a bounded degrade (cursor is un-surfaced, not lost; the `session.compacting` half is unaffected; the fix is a one-row mapping change). D1's "Verified event/hook mapping" heading corrected — right column verified from `settings.json`, left column not. TASK-004 case 11 must now label itself bridge-side-only in the test file. TASK-008 gains a **post-cycle manual smoke checklist** that names all three `TODO(verify)` items in priority order, with the post-compact `session_start` question first. |
| minor — D8 "all six commands" is false | Corrected to four commands / 14 sites, with the per-file counts inline. §6's checkbox and TASK-005 now require `handoff-clear.md` and `handoff-status.md` to come out **byte-unchanged**, asserted via `git diff --name-only`. |
| minor — D9 out of sequence | Moved from after D15 to between D8 and D10. Content unchanged. |
| minor — wave→task map never published | §2 now carries the full wave→task table with the shared-registry ownership per wave, and states that Phase 3's I2 conflict check — not the table — is the enforcement point. |

Net effect on scope: **none.** Nine tasks, four waves, 0 same-wave file collisions — unchanged. No
decision was weakened to clear a finding; D7 and D15 both end up stating more precisely what they
already intended, and the one place the plan contradicted itself now resolves in the direction that
preserves the existing regression cases.

### Round 2 — 2026-08-22
Status: Issues Found
REVIEWER_MODEL: claude-opus-5

Round 1 re-check: **all seven findings landed, and landed correctly.** Verified in the body, not from
the revision table: D7 now carries `TODO(verify)` on both the env-var name and the `config.yml` key
path, a three-step degrade path, and the "Scope boundary" paragraph separating `unic-gateway.mjs`'s
runtime boolean (binary, `unicMode = sources.length > 0`, default `false`, unchanged) from the static
`modelRoles` values; §6 (line 606-611) and §7 (line 673-681) both now scope "inconclusive → UNIC" to
the shipped static values and state the boolean default explicitly, so the D7↔§6↔§7 contradiction is
gone; §1 no longer claims observed auto-compact parity and D11 carries the `TODO(verify)` plus a
bounded degrade; D9 sits between D8 and D10; D8 is corrected to four commands / 14 sites; the wave→task
map is published. I independently re-verified the load-bearing facts: 18 `.sh` hooks + `session-start.md`
(19 entries), 14 `subagent_type:` sites split 3/9/1/1 with zero in `handoff-clear.md`/`handoff-status.md`,
5 `multi-antigravity-*` manifest items, `detectProviders.js` is a stub hardcoding `unic.supported: true`,
`buildPlan.js:204-206` renders every non-binary template unconditionally, `compact.agentContext.targets`
has exactly `claude`/`opencode`/`codex` with matching `_help` keys, no `lint`/`typecheck` script, and
every one of the 22 test files cited across §5 and the four spot-checked tasks exists on disk.

COMPLETENESS:
  - **blocking — the 8-file Antigravity allowlist is wrong against the real tree.** I ran the
    assertion. Post-removal the case-insensitive grep over `src/ manifests/ templates/` returns
    **nine** files, not eight: the eight allowlisted ones plus `templates/docs/PROJECT.md:40`
    (`- Shared adapters: Claude Code, OpenAI Codex, Antigravity`). That file is inside the search root
    and is owned by **TASK-009 (wave 4)**, while the assertion is owned by **TASK-001 (wave 1)**, so
    the required test cannot be green when it is written. TASK-001 case 7's escape hatch ("if the tree
    disagrees, update the allowlist") makes this worse rather than better: adding the file in wave 1
    turns the exact-set assertion red again in wave 4 when TASK-009 removes the mention and
    `yarn test` runs. This is Round 1's finding recurring — the allowlist inherited Round 1's file
    enumeration instead of being re-derived from a fresh grep. Fix, concretely: add the single-line
    edit of `templates/docs/PROJECT.md:40` to TASK-001's Target Files (no test mirrors
    `templates/docs/` against `docs/`, so the two copies may diverge for three waves; TASK-009 still
    owns the rest of that file's omp prose and `docs/PROJECT.md:41`), and keep the allowlist at 8.
  - minor — §3 D5 and TASK-001 Target Files both describe `templates/.antigravity/` as "(empty dir)".
    It contains an empty `rules/` subdirectory, so a literal `rmdir` fails; the delete must be
    recursive.

CONSISTENCY:
  - **important — TASK-005 Interfaces → Produces contradicts D10.** It says the edited commands are
    "consumed by TASK-006's `multi-omp-commands-link` manifest item (`.omp/commands` →
    `.claude/commands`)". No such item may exist: D10 forbids it, §4 row 1 and §6 (line 641-642)
    assert its absence, TASK-006 case 6 asserts `items.filter(type === 'link' && targetPath
    startsWith '.omp/')` is empty, and TASK-006's acceptance says "none of `type: link`". A stale
    sentence naming a forbidden artifact is exactly how an executor reintroduces it. Delete the
    parenthetical; the real consumer is omp's claude provider reading `.claude/commands/**`.
  - **important — TASK-005 Discussion contradicts TASK-005 Acceptance Criteria.** Target Files and
    Acceptance require `handoff-clear.md` / `handoff-status.md` to come out byte-unchanged, asserted
    via `git diff --name-only`; the Discussion tells the executor "if either contains other
    Claude-Code-only phrasing, fix it under the same additive rule and note it here". The revision
    added the absolute criterion without reconciling the pre-existing paragraph, so the executor gets
    two opposite instructions for the same condition. Reword the Discussion to "record any such
    phrasing in Discussion as a follow-up; do not edit the file in this task".
  - minor — TASK-001's acceptance bullet says the grep "returns only the commented legacy sites
    enumerated in case 7". `src/cli/adapters.js` is in the allowlist but is *not* a commented legacy
    site — it is the new rejection message. The wording reintroduces the ambiguity case 7 was
    rewritten to remove.

CLARITY:
  - **blocking (same defect as above, second half) — the grep flags differ across the three places
    the assertion is written, and the flags decide pass/fail.** §4's row and §6 line 637 write
    `grep -rln "antigravity" ...` with the parenthetical "(case-insensitive)"; TASK-001 case 7 and its
    Verification Commands write `grep -rlniI`. Literal `-rln` misses `templates/docs/PROJECT.md`
    (`Antigravity`, capital A) and the 8-file allowlist passes; `-rlniI` catches it and the allowlist
    fails. Pick one literal command — `grep -rlniI` — and use it verbatim in all three places.

SCOPE:
  - **important — TASK-004 case 13(b) creates an undeclared same-wave dependency on TASK-003.** It
    asserts "the shipped `templates/.omp/config.yml` still resolves `@vision` to the literal
    `unic-vision`", but that file is created by TASK-003, which runs in the **same wave 1**, and
    TASK-004 declares `Dependencies: (none)`. TASK-004's own Interfaces says "Neither task edits the
    other's file, so they stay in the same wave" — true for writes, false for this read. Under
    parallel wave execution case 13 fails on a missing file for a reason unrelated to the code under
    test, and the tempting fix is to delete the half of the case that pins the fail-safe direction.
    TASK-005 case 6 already solves this shape correctly ("skipped with a message if absent, so this
    task stays independent of TASK-002"); apply the identical skip-if-absent guard to 13(b), or move
    13(b) to TASK-003 (which owns the file) and leave 13(a) in TASK-004.
  - Otherwise unchanged and sound: nine tasks, four waves, TASK-006's `Dependencies` really does list
    TASK-001/002/003/004, so TASK-008's "transitive via TASK-006/TASK-007" claim holds. Pairwise
    same-wave target-file disjointness re-checked; no collisions.

YAGNI:
  - none. Nothing was added to clear a Round 1 finding — D7 and D15 both narrowed rather than grew,
    the `session_before_compact` cancel capability stays explicitly unused, and §2's "no omp-only
    features" boundary is still honoured. The revision added no target file to any task.

NOTES: Round 1 was right on every point and I found no over-correction — no decision was weakened to
clear a finding, and the "inconclusive → UNIC" resolution landed in the direction that preserves the
Codex/Kilo/`OPENAI_BASE_URL` false-positive regressions. My one substantive disagreement is with the
*replacement* for Round 1's finding 3: swapping an occurrence count for a file-set allowlist was the
right shape, but the allowlist was copied from Round 1's prose instead of being re-derived by running
the grep, so it reproduces the same class of unpassable assertion one wave later. All four
non-minor findings here are single-line edits to a task file or one added Target File entry; none
touches the plan's structure, and none should change the wave map.

### Round 2 — findings applied without re-review

APPLIED_BY: claude-opus-5 (orchestrator)
Date: 2026-08-22
Reason: the P2.5 loop cap is two rounds. Round 2 was the final gate, so its findings are applied
directly and the cycle proceeds to P3 rather than opening a third round.
Findings addressed: 1 blocking, 3 important, 2 minor — **all six**. None rejected.

The reviewer's blocking finding was **independently re-verified before applying**, by running the
grep on the current tree rather than trusting either round's prose. It returns 14 files today; after
TASK-001's removals, nine remain, not eight. The ninth is `templates/docs/PROJECT.md:40`
(`- Shared adapters: Claude Code, OpenAI Codex, Antigravity`). The reviewer is right, and its
diagnosis of *why* Round 1's fix failed is the useful part: the allowlist had the correct shape but
was transcribed from prose instead of measured, so it reproduced an unsatisfiable assertion one wave
later. `templates/.antigravity/rules` was likewise confirmed to exist, so the "(empty dir)" note was
also wrong.

| finding | resolution |
|---|---|
| **blocking** — allowlist returns 9 files, not 8; TASK-001 (wave 1) owns the assertion but TASK-009 (wave 4) owns the ninth file | The one-line `templates/docs/PROJECT.md:40` edit moves into **TASK-001's** Target Files, so the assertion is satisfiable in the wave that makes it. Allowlist stays at 8. Safe because no consistency test mirrors `templates/docs/` against `docs/` — verified — so the two copies may diverge for three waves; TASK-009 is told to *verify, not re-edit*, and not to treat the interim divergence as drift. §2 records the cross-wave file share explicitly (different waves never run concurrently, so it is not a collision). §3 D5's table gains the row. Case 7's escape hatch is narrowed: a file another task owns must be fixed there, never allowlisted here. |
| **blocking (same finding)** — grep flags differ across the three sites, and the flags decide the result | `grep -rlniI` is now used verbatim in all three places (§4, §6, TASK-001 Verification), each with an explicit note that the flags are load-bearing. |
| **important** — TASK-005 Interfaces names `multi-omp-commands-link`, an item D10 forbids | Sentence rewritten: no manifest item consumes the command templates, and the absence of `.omp/commands` is stated with its reason (omp's `claude` provider at priority 80 already reads `.claude/commands`), cross-referencing D10 and TASK-006 case 6. |
| **important** — TASK-005 Discussion invites edits to `handoff-clear.md`/`handoff-status.md`, contradicting its own new byte-unchanged criterion | Rewritten to a hard rule: leave both untouched; genuinely runtime-specific phrasing found there is an Executor Report follow-up candidate, not an edit. |
| **important** — TASK-004 case 13(b) hard-reads a file TASK-003 writes in the same wave | 13(b) is now skip-if-absent with a printed message (the shape TASK-005 case 6 already uses); 13(a) stays unconditional. TASK-004's `Dependencies: none` therefore stays honest. |
| minor — `templates/.antigravity/` is not an empty dir | Both PLAN.md §3 D5 and TASK-001 now say **delete recursively**, noting the empty `rules/` subdir makes `rmdir` fail. |
| minor — TASK-001 acceptance bullet calls all 8 files "commented legacy sites" | Reworded: seven legacy-retention sites **plus** `src/cli/adapters.js`, which carries the new rejection message and is not a legacy site. |

Scope unchanged: nine tasks, four waves, 0 same-wave collisions. No decision weakened.

**P2.5 gate closed.** Two independent strong-tier review passes shaped this plan; Round 1's findings
were applied in full and Round 2 confirmed all seven landed correctly while catching a transcription
error in one of the fixes. Proceeding to P3.
