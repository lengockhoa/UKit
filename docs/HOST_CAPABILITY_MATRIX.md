# Host Capability Matrix

Provenance: hand-authored mirror of `manifests/hostCapabilities.yaml` (DOC-202).
Consistency enforced by `tests/consistency/hostCapabilityMatrix.test.js` — edit both files together.

| Capability | Claude Code | Codex | omp |
|---|---|---|---|
| skills | tested | observed | observed |
| subagents | tested | observed | tested |
| hooks | tested | unknown | tested |
| session-start-injection | tested | unknown | tested |
| stop-gate | tested | unknown | tested |
| slash-commands | tested | unknown | observed |
| owner-file-injection | tested | observed | unknown |
| settings-env | tested | tested | observed |
| context-files | tested | tested | observed |

## Legend

- **tested** — an automated test under `tests/**` exercises the shipped capability; the manifest cell names the evidence file.
- **observed** — the shipped artifact exists and has been reviewed by hand, but no dedicated automated test covers it; the manifest cell carries a `note`/`evidence` string.
- **unknown** — not verified in this repo; no claim is made.

## Evidence pointers

- Claude Code rows: `tests/integration/installPipeline.main1.test.js`, `tests/integration/artifactReferenceIntegrity.test.js`, `tests/consistency/{instructionRender,mappingFingerprint}.test.js`, `tests/hooks/{skillRouterHook,reinjectContextHook,stopCoordinator}.test.js`, `tests/core/repairBrokenHooks.test.js`.
- Codex `tested` rows: `tests/integration/installPipeline.main1.test.js` (asserts `.codex/settings*.json`, `AGENTS.md` artifacts).
- omp rows: `tests/consistency/ompAgentParity.test.js`, `tests/consistency/ompCommandParity.test.js`, `tests/hooks/ompHookBridge.test.js`.
- Codex ceiling (TASK-006, BL-008): `advisoryContract` block in the manifest —
  instruction-mediated routing is the only codex path, outcome records carry
  `enforcement: advisory`, and no CX cell may claim `PROVEN LIVE`.

## Subagent orchestration (TASK-C89-004 / SPEC §12)

Per-lane truth table for delegated-child control — what a host (or the
owned VM lane) can actually do before UKit promises lazy disclosure, tool
scoping, model binding, or a real fork. Mirrors
`manifests/hostCapabilities.yaml` → `subagentOrchestration`; probe owner is
`probeSubagentCapabilities` in `src/core/agentRuntime/adapters.js`.

| Capability | Claude Code | Codex | omp | Owned VM |
|---|---|---|---|---|
| spawn | unverified | unverified | unverified | supported |
| toolFiltering | advisory | unsupported | advisory | unsupported |
| skillCatalog | advisory | advisory | advisory | unsupported |
| agentCatalog | advisory | advisory | advisory | unsupported |
| writeScope | advisory | unsupported | advisory | advisory |
| modelBind | advisory | unsupported | advisory | unsupported |
| fork | unsupported | unsupported | unsupported | unsupported |
| usageCache | advisory | unsupported | advisory | unsupported |
| completionSignal | supported | supported | supported | supported |

Status legend (probe vocabulary — distinct from the install table above):

- **supported** — UKit owns the mechanism (durable completion journal via
  `eventStore`, evidenced by real-subprocess tests) or cited live evidence
  proves it. A `supported` cell always carries an `evidenceRef`.
- **advisory** — a surface exists (frontmatter tool lists, skill/agent
  catalog mirrors, `modelRoles`, `artifactDir` scoping) but UKit cannot
  bound how the host consumes it. Fixed bound: evidence does not promote
  advisory cells.
- **unsupported** — the capability does not exist on this lane: no host
  API. Evidence can never fabricate one (no fake filtering/fork/model
  switch — FR-06).
- **unverified** — reachable in principle but unproven here (fixture-only
  or no declared live E2E); the only promotable class. `spawn` on engine
  lanes promotes only via `opts.liveHostE2E` + a per-cell evidenceRef —
  the same bar `probeHostAdapter` enforces.

Notes:

- **spawn** is the owned-runner subprocess primitive — identical on every
  engine lane and `unverified` until live host E2E is declared. On
  `owned-vm` it is `supported`: `runLivePlan` (`ukit vm run` live lane,
  gated at `decisionRuntime.vm` canary/default) launches real
  `createSupervisor` children — evidence
  `tests/core/agentRuntime/shadowRun.test.js`.
- **completionSignal** is `eventStore-journal` on every lane
  (`OWNED_COMPLETION_API`) — no engine exposes a host-owned durable
  completion API, and none is claimed.
- **fork** is `unsupported` on every lane: no host state-inheritance API
  exists at HEAD; SPEC §7 `fork_unavailable` is the honest mode.
- Codex never rises above **advisory** on host-exposed controls — the C84
  probe ceiling (`docs/pstack/c84/codex-capability-probe.md`, codex CLI
  absent); instruction-mediated routing only.

## Create write-scope guard (C94)

While a session's latest recognized handoff intent is `create`
(`/ukit:handoff-create`, planning-only), `handoff-model-guard.sh` blocks writes
to source/config/hook/agent/skill/command/`AGENTS.md` paths and conservative
shell write patterns (SPEC §7.1/§7.2 of the C94 handoff). Docs and test files
stay writable. This is a prose note, not a capability row: the table and the
status legend above are unchanged. Per host:

- **Claude Code** — enforced through the PreToolUse `Edit|Write` and `Bash`
  chains that already run the guard (direct tools plus the conservative shell
  check).
- **omp** — enforced for tools the bridge maps (`apply_patch` / `ast_edit` →
  `Edit`, path-bearing mutators); shell paths the bridge cannot map are best
  effort. For `apply_patch` the guard reads the targets from the patch body
  itself (`input.input` / `input.patch` / `input.diff`): `*** Add|Update|Delete
  File:` and `*** Move to:` headers plus unified-diff `diff --git` / `---` / `+++`
  headers are each classified like a direct path, and a patch-like body with no
  parseable path is denied.
- **Codex** — advisory only. Codex has no pre-tool hooks, so the scope is
  instruction-mediated (AGENTS/command prose plus the skill) and is never
  claimed as enforced.

Limits that apply on every enforcing host: the shell check is a regex, not a
parser. Covered: output redirects (including fd-numbered `1>f`, `3>f`, `&>f`, `>&f`;
`2>&1`, `>&2` and `/dev/null` stay allowed), `tee`, `sed -i`, `perl -i`, `touch`,
`patch`, `curl -o/-O/--output`, `awk -i inplace`, `cp|mv|rm|install|...`, package-manager
installs, and `git` mutators including with global options (`git -c k=v commit`,
`git --no-pager commit`, `git -C dir commit`). Accepted gap, not blocked: writes via
interpreter one-liners (`node -e`, `python -c`, `ruby -e`, `perl -e` without `-i`),
`wget -O`, `tar -x`, `unzip`, `git pull|switch|worktree add`, `git` aliases, `mkdir`, `eval`/`bash -c` indirection, and commands assembled from
variables. A `>` or the word `install` inside an argument can block a harmless command; a missing or unreadable transcript fails open silently, and
an inconclusive intent scan (transcript beyond the 32 MiB window with no recent
`handoff-create` entry) fails open with a systemMessage. The tier-override
marker never bypasses scope. Disable per project with
`handoff.createScopeGuard=false` in `.ukit/storage/config.json`.
